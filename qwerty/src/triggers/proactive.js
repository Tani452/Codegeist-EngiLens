import { fetchAllProjectIssues, fetchIssueByKey } from '../clients/jira.js';
import { searchPagesInSpace } from '../clients/confluence.js';
import {
  listBranches,
  listCommits,
  listPullRequests,
  findByJiraKey
} from '../clients/bitbucket.js';
import {
  detectOverdueIssues,
  detectBlockerChains,
  detectUnassignedHighPriority,
  detectDoneWithoutCode,
  detectOpenPrWithoutDoc
} from '../analysis/detectors.js';
import {
  getConfig,
  upsertProjectInsights,
  upsertSingleIssueInsights
} from '../storage/store.js';

/**
 * Splits an array into fixed-size chunks to keep processing bounded.
 */
function chunkArray(items, chunkSize = 25) {
  const chunks = [];
  for (let i = 0; i < items.length; i += chunkSize) {
    chunks.push(items.slice(i, i + chunkSize));
  }
  return chunks;
}

/**
 * Scheduled trigger handler: scans the configured project in chunks,
 * runs all rule-based detectors, and saves results to Forge KVS.
 */
export async function runScheduledScan() {
  const config = await getConfig();
  const scanTimestamp = new Date().toISOString();

  const [jiraRes, confluenceRes, branchRes, commitRes, prRes] = await Promise.all([
    fetchAllProjectIssues(config.projectKey, { asApp: true }),
    searchPagesInSpace('', config.confluenceSpace, { asApp: true }),
    listBranches(),
    listCommits(),
    listPullRequests()
  ]);

  const issues = jiraRes.issues || [];
  const pages = confluenceRes.pages || [];
  const branches = branchRes.branches || [];
  const commits = commitRes.commits || [];
  const pullRequests = prRes.pullRequests || [];

  // Process per-issue detectors in chunks to stay well within Forge limits
  const perIssueInsights = [];
  const chunks = chunkArray(issues, config.chunkSize);
  for (const chunk of chunks) {
    perIssueInsights.push(
      ...detectOverdueIssues(chunk),
      ...detectUnassignedHighPriority(chunk),
      ...detectDoneWithoutCode(chunk, { branches, commits, pullRequests })
    );
  }

  // Cross-issue detectors require the full project graph / PR list
  const crossIssueInsights = [
    ...detectBlockerChains(issues),
    ...detectOpenPrWithoutDoc(issues, pullRequests, pages)
  ];

  const allDetected = [...crossIssueInsights, ...perIssueInsights];
  const { newlyAdded, resolved } = await upsertProjectInsights(
    config.projectKey,
    allDetected,
    scanTimestamp
  );

  console.log(
    `SCHEDULED SCAN | time=${scanTimestamp} | project=${config.projectKey} | issues=${issues.length} | insights=${allDetected.length} | new=${newlyAdded.length} | resolved=${resolved.length}`
  );

  return {
    projectKey: config.projectKey,
    scanTimestamp,
    scannedIssues: issues.length,
    activeCount: allDetected.length,
    newCount: newlyAdded.length,
    resolvedCount: resolved.length
  };
}

/**
 * Jira issue event trigger handler (created, updated, link created):
 * re-analyzes only the affected issue and updates KVS.
 */
export async function onJiraIssueEvent(event = {}) {
  const config = await getConfig();
  const scanTimestamp = new Date().toISOString();

  let issueKey = event.issue?.key || null;

  // Issue-link events provide numeric sourceIssueId / destinationIssueId
  if (!issueKey && event.sourceIssueId) {
    const lookup = await fetchIssueByKey(event.sourceIssueId, { asApp: true });
    issueKey = lookup.issue?.key || null;
  }

  if (!issueKey || !issueKey.startsWith(`${config.projectKey}-`)) {
    return;
  }

  const [issueRes, confluenceRes, bbRes] = await Promise.all([
    fetchIssueByKey(issueKey, { asApp: true }),
    searchPagesInSpace('', config.confluenceSpace, { asApp: true }),
    findByJiraKey(issueKey)
  ]);

  if (!issueRes.issue) {
    console.warn(`[EngiLens Event] Could not fetch ${issueKey}: ${issueRes.warning}`);
    return;
  }

  const singleIssueList = [issueRes.issue];
  const detectedForIssue = [
    ...detectOverdueIssues(singleIssueList),
    ...detectUnassignedHighPriority(singleIssueList),
    ...detectDoneWithoutCode(singleIssueList, {
      branches: bbRes.branches,
      commits: bbRes.commits,
      pullRequests: bbRes.pullRequests
    }),
    ...detectOpenPrWithoutDoc(
      singleIssueList,
      bbRes.pullRequests,
      confluenceRes.pages
    )
  ];

  await upsertSingleIssueInsights(
    config.projectKey,
    issueKey,
    detectedForIssue,
    scanTimestamp
  );

  console.log(
    `[EngiLens Event] ${event.eventType} on ${issueKey}: ${detectedForIssue.length} active insight(s)`
  );
}
