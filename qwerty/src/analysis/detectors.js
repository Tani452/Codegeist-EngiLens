import {
  containsIssueKey,
  extractIssueKeys,
  isDoneStatus,
  isHighPriority,
  makeInsight
} from './helpers.js';

/**
 * Formats a Date into YYYY-MM-DD (UTC) for consistent due-date comparisons.
 */
function toIsoDate(date) {
  const d = date instanceof Date ? date : new Date(date);
  return d.toISOString().slice(0, 10);
}

/**
 * Computes whole days between two YYYY-MM-DD strings (later - earlier).
 */
function daysBetween(earlierIso, laterIso) {
  const msPerDay = 86400000;
  return Math.floor((Date.parse(laterIso) - Date.parse(earlierIso)) / msPerDay);
}

/**
 * 1. Overdue detector: due date in the past and status not Done.
 */
export function detectOverdueIssues(issues = [], referenceDate = new Date()) {
  const todayIso = toIsoDate(referenceDate);
  const insights = [];

  for (const issue of issues) {
    if (!issue.dueDate || isDoneStatus(issue.status)) continue;

    const dueIso = issue.dueDate.slice(0, 10);
    if (dueIso < todayIso) {
      const daysOverdue = daysBetween(dueIso, todayIso);
      const severity =
        daysOverdue >= 7 || isHighPriority(issue.priority) ? 'high' : 'medium';

      insights.push(
        makeInsight({
          type: 'overdue',
          severity,
          issueKeys: [issue.key],
          title: `${issue.key} is overdue by ${daysOverdue} day(s): ${issue.summary}`,
          evidence: [
            `Due date: ${dueIso} (today: ${todayIso})`,
            `Status: ${issue.status || 'Unknown'}`,
            `Assignee: ${issue.assignee ? 'Assigned' : 'Unassigned'}`
          ],
          suggestedAction:
            `Review ${issue.key} with ${issue.assignee ? 'the assignee' : 'the team'} to update the due date or unblock completion.`
        })
      );
    }
  }

  return insights;
}

/**
 * 2. Blocker chain detector: issues blocked by an unresolved issue,
 * computing how many downstream issues are transitively blocked.
 */
export function detectBlockerChains(issues = []) {
  const issueMap = new Map(issues.map((i) => [i.key, i]));
  // Map: blockerKey -> Set of directly blocked issueKeys
  const blocksGraph = new Map();

  const addEdge = (blockerKey, blockedKey) => {
    if (!blockerKey || !blockedKey || blockerKey === blockedKey) return;
    if (!blocksGraph.has(blockerKey)) {
      blocksGraph.set(blockerKey, new Set());
    }
    blocksGraph.get(blockerKey).add(blockedKey);
  };

  for (const issue of issues) {
    for (const link of issue.issueLinks || []) {
      const rel = (link.relationship || '').toLowerCase();
      const type = (link.type || '').toLowerCase();

      if (link.direction === 'outward' && (rel.includes('blocks') || type === 'blocks')) {
        addEdge(issue.key, link.targetKey);
      } else if (link.direction === 'inward' && rel.includes('blocked by')) {
        addEdge(link.targetKey, issue.key);
      }
    }
  }

  const insights = [];

  for (const [blockerKey, directBlocked] of blocksGraph.entries()) {
    const blocker = issueMap.get(blockerKey);
    // Only report if the blocker is unresolved (or unknown/missing from project)
    if (blocker && isDoneStatus(blocker.status)) continue;

    // BFS to compute all transitively blocked issues, guarding against cycles
    const visited = new Set([blockerKey]);
    const queue = [...directBlocked];
    const transitiveKeys = [];

    while (queue.length > 0) {
      const current = queue.shift();
      if (visited.has(current)) continue;
      visited.add(current);
      transitiveKeys.push(current);

      const nextSet = blocksGraph.get(current);
      if (nextSet) {
        for (const nextKey of nextSet) {
          if (!visited.has(nextKey)) {
            queue.push(nextKey);
          }
        }
      }
    }

    if (transitiveKeys.length === 0) continue;

    const severity =
      transitiveKeys.length >= 2 ||
      transitiveKeys.some((k) => isHighPriority(issueMap.get(k)?.priority))
        ? 'high'
        : 'medium';

    const directList = [...directBlocked].join(', ');

    insights.push(
      makeInsight({
        type: 'blocker_chain',
        severity,
        issueKeys: [blockerKey, ...transitiveKeys],
        title: `${blockerKey} blocks ${transitiveKeys.length} downstream issue(s)`,
        evidence: [
          `Unresolved blocker: ${blockerKey} (${blocker?.status || 'External/Unknown'})`,
          `Directly blocks: ${directList}`,
          `Transitively blocked (${transitiveKeys.length}): ${transitiveKeys.join(', ')}`
        ],
        suggestedAction:
          `Prioritize resolving ${blockerKey} to unblock ${transitiveKeys.join(', ')}.`
      })
    );
  }

  return insights;
}

/**
 * 3. Unassigned high-priority detector: high-priority issues not Done with no assignee.
 */
export function detectUnassignedHighPriority(issues = []) {
  const insights = [];

  for (const issue of issues) {
    if (isDoneStatus(issue.status)) continue;
    if (!issue.assignee && isHighPriority(issue.priority)) {
      insights.push(
        makeInsight({
          type: 'unassigned_high_priority',
          severity: 'high',
          issueKeys: [issue.key],
          title: `${issue.key} is ${issue.priority} priority with no assignee`,
          evidence: [
            `Priority: ${issue.priority}`,
            `Status: ${issue.status || 'Unknown'}`,
            'Assignee: Unassigned'
          ],
          suggestedAction: `Assign an owner to ${issue.key} immediately.`
        })
      );
    }
  }

  return insights;
}

/**
 * 4. Done without code detector: Done issues with no Bitbucket branch, commit, or PR.
 */
export function detectDoneWithoutCode(
  issues = [],
  { branches = [], commits = [], pullRequests = [] } = {}
) {
  const insights = [];

  for (const issue of issues) {
    if (!isDoneStatus(issue.status)) continue;

    const hasBranch = branches.some((b) => containsIssueKey(b.name, issue.key));
    const hasCommit = commits.some((c) => containsIssueKey(c.message, issue.key));
    const hasPr = pullRequests.some(
      (pr) =>
        containsIssueKey(pr.title, issue.key) ||
        containsIssueKey(pr.sourceBranch, issue.key)
    );

    if (!hasBranch && !hasCommit && !hasPr) {
      insights.push(
        makeInsight({
          type: 'done_without_code',
          severity: 'medium',
          issueKeys: [issue.key],
          title: `${issue.key} is Done but has no linked Bitbucket code`,
          evidence: [
            `Status: ${issue.status}`,
            `No Bitbucket branch, commit message, or PR mentions ${issue.key}`
          ],
          suggestedAction:
            `Verify whether ${issue.key} was implemented under another key, is non-code work, or needs a PR/commit reference.`
        })
      );
    }
  }

  return insights;
}

/**
 * 5. Documentation gap detector: Open PR for a not-Done issue with no Confluence page mentioning its key.
 */
export function detectOpenPrWithoutDoc(issues = [], pullRequests = [], pages = []) {
  const issueMap = new Map(issues.map((i) => [i.key, i]));
  const insights = [];

  for (const pr of pullRequests) {
    if ((pr.state || '').toUpperCase() !== 'OPEN') continue;

    const mentionedKeys = extractIssueKeys(`${pr.title || ''} ${pr.sourceBranch || ''}`);
    for (const key of mentionedKeys) {
      const issue = issueMap.get(key);
      if (!issue || isDoneStatus(issue.status)) continue;

      const hasConfluenceDoc = pages.some(
        (page) =>
          containsIssueKey(page.title, key) ||
          containsIssueKey(page.bodyText, key)
      );

      if (!hasConfluenceDoc) {
        insights.push(
          makeInsight({
            type: 'open_pr_without_doc',
            severity: 'medium',
            issueKeys: [key],
            title: `Open PR #${pr.id} for ${key} has no Confluence requirement`,
            evidence: [
              `Open PR: "${pr.title}" (branch: ${pr.sourceBranch || 'unknown'})`,
              `Jira status: ${issue.status || 'Unknown'}`,
              `No page in Confluence Engineering space mentions ${key}`
            ],
            suggestedAction:
              `Document requirements for ${key} in Confluence before merging PR #${pr.id}.`
          })
        );
      }
    }
  }

  return insights;
}

/**
 * Runs all 5 proactive detectors and returns a combined list sorted by severity.
 */
export function runAllDetectors({
  issues = [],
  pages = [],
  branches = [],
  commits = [],
  pullRequests = [],
  referenceDate = new Date()
}) {
  const severityRank = { high: 0, medium: 1, low: 2 };

  const all = [
    ...detectBlockerChains(issues),
    ...detectOverdueIssues(issues, referenceDate),
    ...detectUnassignedHighPriority(issues),
    ...detectDoneWithoutCode(issues, { branches, commits, pullRequests }),
    ...detectOpenPrWithoutDoc(issues, pullRequests, pages)
  ];

  return all.sort((a, b) => severityRank[a.severity] - severityRank[b.severity]);
}
