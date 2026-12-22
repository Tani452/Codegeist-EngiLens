import { containsIssueKey, extractIssueKeys, tokenizeSummary } from './helpers.js';

/**
 * 6. Requirement evidence bundle: collects Confluence requirement lines,
 * Jira issue description, and related PR titles/descriptions for an issue key.
 * Does NOT judge whether they match; returns structured evidence for Rovo.
 */
export function buildRequirementEvidenceBundle(
  issueKey,
  { issue = null, pages = [], pullRequests = [], branches = [], commits = [] } = {}
) {
  const normalizedKey = (issueKey || '').trim().toUpperCase();

  const confluenceEvidence = [];
  for (const page of pages) {
    const lines = (page.bodyText || '').split('\n').map((l) => l.trim()).filter(Boolean);
    const matchingLines = lines.filter((line) => containsIssueKey(line, normalizedKey));
    const titleMatches = containsIssueKey(page.title, normalizedKey);

    if (titleMatches || matchingLines.length > 0) {
      confluenceEvidence.push({
        pageId: page.id,
        pageTitle: page.title,
        matchingLines: matchingLines.length > 0 ? matchingLines : lines.slice(0, 5)
      });
    }
  }

  const relatedPrs = pullRequests
    .filter(
      (pr) =>
        containsIssueKey(pr.title, normalizedKey) ||
        containsIssueKey(pr.sourceBranch, normalizedKey) ||
        containsIssueKey(pr.description, normalizedKey)
    )
    .map((pr) => ({
      id: pr.id,
      title: pr.title,
      state: pr.state,
      sourceBranch: pr.sourceBranch,
      description: pr.description || ''
    }));

  const relatedBranches = branches
    .filter((b) => containsIssueKey(b.name, normalizedKey))
    .map((b) => b.name);

  const relatedCommits = commits
    .filter((c) => containsIssueKey(c.message, normalizedKey))
    .map((c) => ({ hash: c.hash.slice(0, 7), message: c.message }));

  const missingSources = [];
  if (!issue) missingSources.push(`Jira issue ${normalizedKey} not found`);
  if (confluenceEvidence.length === 0) missingSources.push('No Confluence requirement lines mention this key');
  if (relatedPrs.length === 0) missingSources.push('No Bitbucket PRs mention this key');

  return {
    issueKey: normalizedKey,
    jira: issue
      ? {
          key: issue.key,
          summary: issue.summary,
          status: issue.status,
          description: issue.description || ''
        }
      : null,
    confluenceEvidence,
    pullRequestEvidence: relatedPrs,
    relatedBranches,
    relatedCommits,
    missingSources
  };
}

/**
 * 7. Related work finder: finds related Jira issues (links, shared keys in text,
 * similar summary words), Confluence pages, and Bitbucket PRs/branches/commits.
 */
export function findRelatedWork(
  issueKey,
  { targetIssue = null, allIssues = [], pages = [], pullRequests = [], branches = [], commits = [] } = {}
) {
  const normalizedKey = (issueKey || '').trim().toUpperCase();
  const targetTokens = tokenizeSummary(targetIssue?.summary || '');
  const linkedKeys = new Set((targetIssue?.issueLinks || []).map((l) => l.targetKey));
  const keysInTargetText = new Set(
    extractIssueKeys(`${targetIssue?.summary || ''} ${targetIssue?.description || ''}`)
  );

  const relatedIssues = [];
  for (const candidate of allIssues) {
    if (candidate.key === normalizedKey) continue;

    const reasons = [];
    if (linkedKeys.has(candidate.key)) {
      reasons.push('direct issue link');
    }
    if (
      keysInTargetText.has(candidate.key) ||
      containsIssueKey(`${candidate.summary} ${candidate.description}`, normalizedKey)
    ) {
      reasons.push('shared issue key in text');
    }

    const candidateTokens = tokenizeSummary(candidate.summary);
    const sharedWords = [...targetTokens].filter((w) => candidateTokens.has(w));
    if (sharedWords.length >= 2) {
      reasons.push(`similar summary words (${sharedWords.join(', ')})`);
    }

    if (reasons.length > 0) {
      relatedIssues.push({
        key: candidate.key,
        summary: candidate.summary,
        status: candidate.status,
        reasons
      });
    }
  }

  const relatedPages = pages
    .filter(
      (p) =>
        containsIssueKey(p.title, normalizedKey) ||
        containsIssueKey(p.bodyText, normalizedKey)
    )
    .map((p) => ({ id: p.id, title: p.title }));

  const relatedPullRequests = pullRequests
    .filter(
      (pr) =>
        containsIssueKey(pr.title, normalizedKey) ||
        containsIssueKey(pr.sourceBranch, normalizedKey) ||
        containsIssueKey(pr.description, normalizedKey)
    )
    .map((pr) => ({ id: pr.id, title: pr.title, state: pr.state }));

  const relatedBranches = branches
    .filter((b) => containsIssueKey(b.name, normalizedKey))
    .map((b) => b.name);

  const relatedCommits = commits
    .filter((c) => containsIssueKey(c.message, normalizedKey))
    .map((c) => ({ hash: c.hash.slice(0, 7), message: c.message }));

  return {
    issueKey: normalizedKey,
    relatedIssues,
    relatedPages,
    relatedCode: {
      pullRequests: relatedPullRequests,
      branches: relatedBranches,
      commits: relatedCommits
    }
  };
}
