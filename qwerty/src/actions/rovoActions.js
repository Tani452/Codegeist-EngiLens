import { fetchAllProjectIssues, fetchIssueByKey } from '../clients/jira.js';
import { searchPagesInSpace } from '../clients/confluence.js';
import {
  listBranches,
  listCommits,
  listPullRequests,
  findByJiraKey
} from '../clients/bitbucket.js';
import {
  detectBlockerChains,
  runAllDetectors
} from '../analysis/detectors.js';
import {
  buildRequirementEvidenceBundle,
  findRelatedWork
} from '../analysis/evidence.js';
import { getNewRisksSinceLastScan } from '../storage/store.js';

const DEFAULT_PROJECT = 'ENG';
const DEFAULT_CONFLUENCE_SPACE = 'Engineering';
const PROJECT_KEY_RE = /^[A-Z][A-Z0-9_]{0,19}$/;
const ISSUE_KEY_RE = /^[A-Z][A-Z0-9_]{0,19}-\d+$/;

function normalizeProjectKey(raw) {
  const cleaned = (raw || DEFAULT_PROJECT).trim().toUpperCase();
  return PROJECT_KEY_RE.test(cleaned) ? cleaned : null;
}

function normalizeIssueKey(raw) {
  const cleaned = (raw || '').trim().toUpperCase();
  return ISSUE_KEY_RE.test(cleaned) ? cleaned : null;
}

/**
 * Loads Jira, Confluence, and Bitbucket data in parallel for project-wide analysis.
 */
async function loadProjectContext(projectKey = DEFAULT_PROJECT) {
  const cleanProject = (projectKey || DEFAULT_PROJECT).trim().toUpperCase();

  const [jiraRes, confluenceRes, branchRes, commitRes, prRes] = await Promise.all([
    fetchAllProjectIssues(cleanProject),
    searchPagesInSpace('', DEFAULT_CONFLUENCE_SPACE),
    listBranches(),
    listCommits(),
    listPullRequests()
  ]);

  const warnings = [
    ...new Set(
      [
        jiraRes.warning,
        confluenceRes.warning,
        branchRes.warning,
        commitRes.warning,
        prRes.warning
      ].filter(Boolean)
    )
  ];

  return {
    projectKey: cleanProject,
    issues: jiraRes.issues,
    pages: confluenceRes.pages,
    branches: branchRes.branches,
    commits: commitRes.commits,
    pullRequests: prRes.pullRequests,
    warnings
  };
}

/**
 * Formats any non-fatal source warnings as a short footer.
 */
function formatWarnings(warnings) {
  if (!warnings || warnings.length === 0) return '';
  return `\nWarnings:\n${warnings.map((w) => `- ${w}`).join('\n')}`;
}

/**
 * Rovo Action: get-project-risks(projectKey)
 * Returns top rule-based risks with issue keys, severity, evidence, and next steps.
 */
export async function getProjectRisks(payload = {}) {
  const projectKey = normalizeProjectKey(payload.projectKey);
  if (!projectKey) {
    return 'Invalid projectKey. Please provide a valid Jira project key such as ENG.';
  }

  try {
    const ctx = await loadProjectContext(projectKey);
    const insights = runAllDetectors(ctx);

    if (insights.length === 0) {
      return `No project risks detected in ${ctx.projectKey} (${ctx.issues.length} issues scanned).${formatWarnings(ctx.warnings)}`;
    }

    const topInsights = insights.slice(0, 12);
    const lines = topInsights.map((item, idx) => {
      const evidenceText = item.evidence.join(' | ');
      return (
        `${idx + 1}. [${item.severity.toUpperCase()}] ${item.title}\n` +
        `   Keys: ${item.issueKeys.join(', ')}\n` +
        `   Evidence: ${evidenceText}\n` +
        `   Suggested action: ${item.suggestedAction}`
      );
    });

    return (
      `Top ${topInsights.length} of ${insights.length} risk(s) in ${ctx.projectKey}:\n` +
      lines.join('\n') +
      formatWarnings(ctx.warnings)
    );
  } catch (error) {
    console.error('[EngiLens getProjectRisks] Unexpected error:', error);
    return `Unable to scan project ${projectKey} due to an unexpected error: ${error.message}`;
  }
}

/**
 * Rovo Action: summarize-blockers(projectKey)
 * Summarizes unresolved blocker chains and transitive downstream impact.
 */
export async function summarizeBlockers(payload = {}) {
  const cleanProject = normalizeProjectKey(payload.projectKey);
  if (!cleanProject) {
    return 'Invalid projectKey. Please provide a valid Jira project key such as ENG.';
  }

  try {
    const { issues, warning } = await fetchAllProjectIssues(cleanProject);
    const chains = detectBlockerChains(issues);
    const warnings = warning ? [warning] : [];

    if (chains.length === 0) {
      return `No unresolved blocker chains found in ${cleanProject} (${issues.length} issues scanned).${formatWarnings(warnings)}`;
    }

    const lines = chains.map(
      (c, idx) =>
        `${idx + 1}. [${c.severity.toUpperCase()}] ${c.title}\n` +
        `   ${c.evidence.join(' | ')}\n` +
        `   Suggested action: ${c.suggestedAction}`
    );

    return (
      `Blocker chains in ${cleanProject} (${chains.length} found):\n` +
      lines.join('\n') +
      formatWarnings(warnings)
    );
  } catch (error) {
    console.error('[EngiLens summarizeBlockers] Unexpected error:', error);
    return `Unable to summarize blockers for ${cleanProject}: ${error.message}`;
  }
}

/**
 * Rovo Action: find-related-context(issueKey)
 * Finds related Jira issues, Confluence pages, and Bitbucket PRs/branches/commits.
 */
export async function findRelatedContext(payload = {}) {
  const issueKey = normalizeIssueKey(payload.issueKey);
  if (!issueKey) {
    return 'Invalid or missing issueKey. Please provide a valid Jira issue key such as ENG-12.';
  }

  try {

  const [targetRes, allJiraRes, confluenceRes, bbRes] = await Promise.all([
    fetchIssueByKey(issueKey),
    fetchAllProjectIssues(issueKey.split('-')[0] || DEFAULT_PROJECT),
    searchPagesInSpace('', DEFAULT_CONFLUENCE_SPACE),
    findByJiraKey(issueKey)
  ]);

  const warnings = [
    ...new Set(
      [
        targetRes.warning,
        allJiraRes.warning,
        confluenceRes.warning,
        ...bbRes.warnings
      ].filter(Boolean)
    )
  ];

  const related = findRelatedWork(issueKey, {
    targetIssue: targetRes.issue,
    allIssues: allJiraRes.issues,
    pages: confluenceRes.pages,
    pullRequests: bbRes.pullRequests,
    branches: bbRes.branches,
    commits: bbRes.commits
  });

  const issueLines =
    related.relatedIssues.length > 0
      ? related.relatedIssues
          .map((i) => `- ${i.key} (${i.status}): ${i.summary} [${i.reasons.join('; ')}]`)
          .join('\n')
      : '- None found';

  const pageLines =
    related.relatedPages.length > 0
      ? related.relatedPages.map((p) => `- ${p.title} (page ID: ${p.id})`).join('\n')
      : '- None found';

  const prLines =
    related.relatedCode.pullRequests.length > 0
      ? related.relatedCode.pullRequests
          .map((pr) => `- PR #${pr.id} [${pr.state}]: ${pr.title}`)
          .join('\n')
      : '- None found';

  const branchText =
    related.relatedCode.branches.length > 0
      ? related.relatedCode.branches.join(', ')
      : 'None';

  const commitText =
    related.relatedCode.commits.length > 0
      ? related.relatedCode.commits.map((c) => `${c.hash} (${c.message})`).join('; ')
      : 'None';

  const header = targetRes.issue
    ? `${issueKey} (${targetRes.issue.status}): ${targetRes.issue.summary}`
    : `${issueKey} (Jira issue details unavailable)`;

  return (
    `Related context for ${header}\n\n` +
    `Related Jira Issues:\n${issueLines}\n\n` +
    `Confluence Pages:\n${pageLines}\n\n` +
    `Bitbucket PRs:\n${prLines}\n` +
    `Bitbucket Branches: ${branchText}\n` +
    `Bitbucket Commits: ${commitText}` +
    formatWarnings(warnings)
  );
  } catch (error) {
    console.error(`[EngiLens findRelatedContext] Error for ${issueKey}:`, error);
    return `Unable to load related context for ${issueKey}: ${error.message}`;
  }
}

/**
 * Rovo Action: get-requirement-evidence(issueKey)
 * Returns Confluence requirement lines, Jira issue description, and Bitbucket PR/code
 * evidence so Rovo can compare requirements vs implementation without guessing.
 */
export async function getRequirementEvidence(payload = {}) {
  const issueKey = normalizeIssueKey(payload.issueKey);
  if (!issueKey) {
    return 'Invalid or missing issueKey. Please provide a valid Jira issue key such as ENG-12.';
  }

  try {

  const [issueRes, confluenceRes, bbRes] = await Promise.all([
    fetchIssueByKey(issueKey),
    searchPagesInSpace('', DEFAULT_CONFLUENCE_SPACE),
    findByJiraKey(issueKey)
  ]);

  const warnings = [
    ...new Set(
      [issueRes.warning, confluenceRes.warning, ...bbRes.warnings].filter(Boolean)
    )
  ];

  const bundle = buildRequirementEvidenceBundle(issueKey, {
    issue: issueRes.issue,
    pages: confluenceRes.pages,
    pullRequests: bbRes.pullRequests,
    branches: bbRes.branches,
    commits: bbRes.commits
  });

  const jiraSection = bundle.jira
    ? `Summary: ${bundle.jira.summary}\nStatus: ${bundle.jira.status}\nDescription: ${bundle.jira.description || '(empty)'}`
    : 'Not found or inaccessible.';

  const confluenceSection =
    bundle.confluenceEvidence.length > 0
      ? bundle.confluenceEvidence
          .map(
            (c) =>
              `- Page "${c.pageTitle}":\n  ${c.matchingLines.map((l) => `> ${l}`).join('\n  ')}`
          )
          .join('\n')
      : 'No Confluence requirement lines mention this issue key.';

  const prSection =
    bundle.pullRequestEvidence.length > 0
      ? bundle.pullRequestEvidence
          .map(
            (pr) =>
              `- PR #${pr.id} [${pr.state}] "${pr.title}" (branch: ${pr.sourceBranch || 'unknown'})\n` +
              `  Description: ${pr.description || '(no PR description)'}`
          )
          .join('\n')
      : 'No Bitbucket PRs mention this issue key.';

  const commitSection =
    bundle.relatedCommits.length > 0
      ? bundle.relatedCommits.map((c) => `${c.hash}: ${c.message}`).join(' | ')
      : 'None';

  const missingSection =
    bundle.missingSources.length > 0
      ? `\nMissing Evidence:\n${bundle.missingSources.map((m) => `- ${m}`).join('\n')}`
      : '';

  return (
    `Evidence Bundle for ${issueKey}\n\n` +
    `1) Jira Issue:\n${jiraSection}\n\n` +
    `2) Confluence Requirements:\n${confluenceSection}\n\n` +
    `3) Bitbucket PRs:\n${prSection}\n` +
    `Branches: ${bundle.relatedBranches.join(', ') || 'None'}\n` +
    `Commits: ${commitSection}` +
    missingSection +
    formatWarnings(warnings)
  );
  } catch (error) {
    console.error(`[EngiLens getRequirementEvidence] Error for ${issueKey}:`, error);
    return `Unable to gather requirement evidence for ${issueKey}: ${error.message}`;
  }
}

/**
 * Rovo Action: get-new-risks(projectKey)
 * Returns risks newly detected in the latest scheduled scan from Forge KVS.
 */
export async function getNewRisks(payload = {}) {
  const cleanProject = normalizeProjectKey(payload.projectKey);
  if (!cleanProject) {
    return 'Invalid projectKey. Please provide a valid Jira project key such as ENG.';
  }

  try {
    const result = await getNewRisksSinceLastScan(cleanProject);

    if (result.message) {
      return `${result.message} Run a scheduled scan or ask for current project risks.`;
    }

    if (result.newRisks.length === 0) {
      return `No new risks since the previous scan (last scan: ${result.lastScanAt}).`;
    }

    const lines = result.newRisks.map(
      (r, idx) =>
        `${idx + 1}. [${r.severity.toUpperCase()}] ${r.title} (Keys: ${r.issueKeys.join(', ')})`
    );

    return (
      `New risks in ${cleanProject} since previous scan (last scan: ${result.lastScanAt}):\n` +
      lines.join('\n')
    );
  } catch (error) {
    console.error(`[EngiLens getNewRisks] Error for ${cleanProject}:`, error);
    return `Unable to read new risks for ${cleanProject}: ${error.message}`;
  }
}
