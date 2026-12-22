import Resolver from '@forge/resolver';
import { fetchIssueByKey } from '../clients/jira.js';
import { searchPagesInSpace } from '../clients/confluence.js';
import { findByJiraKey } from '../clients/bitbucket.js';
import {
  detectOverdueIssues,
  detectUnassignedHighPriority,
  detectDoneWithoutCode,
  detectOpenPrWithoutDoc
} from '../analysis/detectors.js';
import { containsIssueKey } from '../analysis/helpers.js';
import {
  getStoredInsights,
  selectNewRisks,
  upsertSingleIssueInsights
} from '../storage/store.js';
import { runScheduledScan } from '../triggers/proactive.js';

const resolver = new Resolver();
const SEVERITY_RANK = { high: 0, medium: 1, low: 2 };

/**
 * Issue Panel resolver: fetches live Jira/Confluence/Bitbucket context for an issue,
 * runs rule-based detectors, updates KVS for that issue, and returns structured UI data.
 */
resolver.define('getIssueIntelligence', async ({ context, payload }) => {
  const issueKey = (
    payload?.issueKey ||
    context?.extension?.issue?.key ||
    ''
  )
    .trim()
    .toUpperCase();

  if (!issueKey) {
    return { error: 'No Jira issue key found in context.' };
  }

  try {
    const projectKey = issueKey.split('-')[0] || 'ENG';

  const [issueRes, confluenceRes, bbRes, stored] = await Promise.all([
    fetchIssueByKey(issueKey),
    searchPagesInSpace('', 'Engineering'),
    findByJiraKey(issueKey),
    getStoredInsights(projectKey)
  ]);

  const warnings = [
    ...new Set(
      [issueRes.warning, confluenceRes.warning, ...bbRes.warnings].filter(Boolean)
    )
  ];

  // Run single-issue detectors live so "Re-analyze" always reflects current state
  const liveRisks = issueRes.issue
    ? [
        ...detectOverdueIssues([issueRes.issue]),
        ...detectUnassignedHighPriority([issueRes.issue]),
        ...detectDoneWithoutCode([issueRes.issue], {
          branches: bbRes.branches,
          commits: bbRes.commits,
          pullRequests: bbRes.pullRequests
        }),
        ...detectOpenPrWithoutDoc(
          [issueRes.issue],
          bbRes.pullRequests,
          confluenceRes.pages
        )
      ]
    : [];

  if (issueRes.issue) {
    await upsertSingleIssueInsights(
      projectKey,
      issueKey,
      liveRisks,
      new Date().toISOString()
    );
  }

  // Include any stored blocker_chain risks involving this issue
  const storedChainRisks = (stored.insights || []).filter(
    (i) =>
      i.status === 'active' &&
      i.type === 'blocker_chain' &&
      (i.issueKeys || []).includes(issueKey)
  );

  const combinedRisks = [...storedChainRisks, ...liveRisks].sort(
    (a, b) => (SEVERITY_RANK[a.severity] ?? 9) - (SEVERITY_RANK[b.severity] ?? 9)
  );

  const relatedPages = (confluenceRes.pages || [])
    .filter(
      (p) =>
        containsIssueKey(p.title, issueKey) ||
        containsIssueKey(p.bodyText, issueKey)
    )
    .map((p) => ({ id: p.id, title: p.title }));

  return {
    issueKey,
    summary: issueRes.issue?.summary || '',
    status: issueRes.issue?.status || '',
    risks: combinedRisks,
    relatedPages,
    pullRequests: bbRes.pullRequests,
    branches: bbRes.branches,
    commits: bbRes.commits.slice(0, 5),
    warnings
  };
  } catch (error) {
    console.error(`[EngiLens uiResolver getIssueIntelligence] Error for ${issueKey}:`, error);
    return { error: `Failed to analyze ${issueKey}: ${error.message}` };
  }
});

/**
 * Project Page resolver: returns stored KVS risk counts, top risks sorted by
 * severity, and new risks since the last scan. Supports forceScan for on-demand refresh.
 */
resolver.define('getProjectDashboard', async ({ context, payload }) => {
  const projectKey = (
    payload?.projectKey ||
    context?.extension?.project?.key ||
    'ENG'
  )
    .trim()
    .toUpperCase();

  try {
    let stored = await getStoredInsights(projectKey);

    // Run an on-demand scan if requested or if KVS has no scan yet
    if (payload?.forceScan || !stored.lastScanAt) {
      await runScheduledScan();
      stored = await getStoredInsights(projectKey);
    }

    const activeRisks = (stored.insights || [])
      .filter((i) => i.status === 'active')
      .sort(
        (a, b) => (SEVERITY_RANK[a.severity] ?? 9) - (SEVERITY_RANK[b.severity] ?? 9)
      );

    const counts = {
      total: activeRisks.length,
      high: activeRisks.filter((r) => r.severity === 'high').length,
      medium: activeRisks.filter((r) => r.severity === 'medium').length,
      low: activeRisks.filter((r) => r.severity === 'low').length
    };

    // Select new risks using newRiskIds + any interim event-trigger detections
    const newRisks = selectNewRisks(stored);

    return {
      projectKey,
      lastScanAt: stored.lastScanAt,
      previousScanAt: stored.previousScanAt,
      counts,
      topRisks: activeRisks.slice(0, 20),
      newRisks
    };
  } catch (error) {
    console.error(`[EngiLens uiResolver getProjectDashboard] Error for ${projectKey}:`, error);
    return { error: `Failed to load dashboard for ${projectKey}: ${error.message}` };
  }
});

export const uiResolverHandler = resolver.getDefinitions();
