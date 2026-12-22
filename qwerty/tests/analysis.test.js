import test from 'node:test';
import assert from 'node:assert/strict';

import {
  detectOverdueIssues,
  detectBlockerChains,
  detectUnassignedHighPriority,
  detectDoneWithoutCode,
  detectOpenPrWithoutDoc,
  runAllDetectors
} from '../src/analysis/detectors.js';
import {
  buildRequirementEvidenceBundle,
  findRelatedWork
} from '../src/analysis/evidence.js';

const REFERENCE_DATE = new Date('2026-12-21T00:00:00Z');

const sampleIssues = [
  {
    key: 'ENG-1',
    summary: 'Setup ShopEasy project skeleton',
    status: 'Done',
    priority: 'Medium',
    assignee: 'Alice',
    dueDate: '2026-12-01',
    description: 'Initial backend setup.',
    issueLinks: []
  },
  {
    key: 'ENG-4',
    summary: 'Implement checkout discount calculation',
    status: 'In Progress',
    priority: 'High',
    assignee: 'Bob',
    dueDate: '2026-12-10',
    description: 'Apply promo codes during checkout.',
    issueLinks: []
  },
  {
    key: 'ENG-5',
    summary: 'Fix payment webhook signature validation',
    status: 'To Do',
    priority: 'Highest',
    assignee: null,
    dueDate: '2026-12-30',
    description: 'Verify Stripe webhook HMAC signature.',
    issueLinks: []
  },
  {
    key: 'ENG-6',
    summary: 'Legacy order export cleanup',
    status: 'Done',
    priority: 'Low',
    assignee: 'Alice',
    dueDate: null,
    description: 'Clean up old CSV export.',
    issueLinks: []
  },
  {
    key: 'ENG-11',
    summary: 'Configure payment gateway API keys',
    status: 'In Progress',
    priority: 'High',
    assignee: 'Bob',
    dueDate: '2026-12-25',
    description: 'Unblocks ENG-12 payment flow.',
    issueLinks: [
      { type: 'Blocks', direction: 'outward', relationship: 'blocks', targetKey: 'ENG-12' }
    ]
  },
  {
    key: 'ENG-12',
    summary: 'Build Stripe payment intent endpoint',
    status: 'To Do',
    priority: 'High',
    assignee: 'Alice',
    dueDate: '2026-12-15',
    description: 'Must support idempotency keys.',
    issueLinks: [
      { type: 'Blocks', direction: 'inward', relationship: 'is blocked by', targetKey: 'ENG-11' },
      { type: 'Blocks', direction: 'outward', relationship: 'blocks', targetKey: 'ENG-13' }
    ]
  },
  {
    key: 'ENG-13',
    summary: 'Build checkout payment confirmation UI',
    status: 'To Do',
    priority: 'Medium',
    assignee: 'Carol',
    dueDate: '2026-12-28',
    description: 'Depends on payment intent endpoint.',
    issueLinks: [
      { type: 'Blocks', direction: 'inward', relationship: 'is blocked by', targetKey: 'ENG-12' }
    ]
  },
  {
    key: 'ENG-14',
    summary: 'Add rate limiting to auth endpoint',
    status: 'To Do',
    priority: 'High',
    assignee: null,
    dueDate: null,
    description: 'Prevent brute-force login attempts.',
    issueLinks: []
  },
  {
    key: 'ENG-17',
    summary: 'Update onboarding runbook',
    status: 'Done',
    priority: 'Low',
    assignee: 'Carol',
    dueDate: null,
    description: 'Docs task.',
    issueLinks: []
  },
  {
    key: 'ENG-18',
    summary: 'Implement order refund endpoint',
    status: 'In Progress',
    priority: 'Medium',
    assignee: 'Bob',
    dueDate: '2026-12-18',
    description: 'Refunds for cancelled orders.',
    issueLinks: []
  },
  {
    key: 'ENG-20',
    summary: 'Add undocumented cart cache layer',
    status: 'In Progress',
    priority: 'Medium',
    assignee: 'Alice',
    dueDate: '2026-12-29',
    description: 'Speed up cart reads.',
    issueLinks: []
  }
];

const samplePages = [
  {
    id: '101',
    title: 'ShopEasy Requirements',
    bodyText: 'ENG-4: Checkout must apply percentage and flat promo codes.\nENG-12: Payment intents must enforce idempotency keys and log failures.'
  },
  {
    id: '102',
    title: 'Architecture Decision: Payments',
    bodyText: 'ENG-11 and ENG-12 use Stripe PaymentIntents API.'
  }
];

const sampleBranches = [
  { name: 'feat/ENG-12-stripe-intent', hash: 'abc1234' },
  { name: 'feat/ENG-20-cart-cache', hash: 'def5678' }
];

const sampleCommits = [
  { hash: '1111111aaaa', message: 'ENG-12: add payment intent route' },
  { hash: '2222222bbbb', message: 'ENG-1: initial repo setup' }
];

const samplePullRequests = [
  {
    id: 1,
    title: 'ENG-12: Stripe payment intent endpoint',
    state: 'OPEN',
    sourceBranch: 'feat/ENG-12-stripe-intent',
    description: 'Adds basic intent creation without idempotency key yet.'
  },
  {
    id: 2,
    title: 'ENG-20: Redis cart cache',
    state: 'OPEN',
    sourceBranch: 'feat/ENG-20-cart-cache',
    description: 'Adds caching for cart endpoints.'
  }
];

test('1. detectOverdueIssues catches ENG-4, ENG-12, ENG-18 and skips Done issues', () => {
  const results = detectOverdueIssues(sampleIssues, REFERENCE_DATE);
  const keys = results.flatMap((r) => r.issueKeys);

  assert.deepEqual(keys.sort(), ['ENG-12', 'ENG-18', 'ENG-4']);
  assert.equal(results.every((r) => r.type === 'overdue'), true);
});

test('2. detectBlockerChains computes transitive count for ENG-11 -> ENG-12 -> ENG-13', () => {
  const results = detectBlockerChains(sampleIssues);
  const eng11Chain = results.find((r) => r.issueKeys[0] === 'ENG-11');

  assert.ok(eng11Chain);
  assert.equal(eng11Chain.severity, 'high');
  assert.deepEqual(eng11Chain.issueKeys, ['ENG-11', 'ENG-12', 'ENG-13']);
  assert.ok(eng11Chain.evidence.some((e) => e.includes('Transitively blocked (2): ENG-12, ENG-13')));
});

test('3. detectUnassignedHighPriority catches ENG-5 and ENG-14', () => {
  const results = detectUnassignedHighPriority(sampleIssues);
  const keys = results.flatMap((r) => r.issueKeys).sort();

  assert.deepEqual(keys, ['ENG-14', 'ENG-5']);
  assert.equal(results.every((r) => r.severity === 'high'), true);
});

test('4. detectDoneWithoutCode catches ENG-6 and ENG-17 but not ENG-1', () => {
  const results = detectDoneWithoutCode(sampleIssues, {
    branches: sampleBranches,
    commits: sampleCommits,
    pullRequests: samplePullRequests
  });
  const keys = results.flatMap((r) => r.issueKeys).sort();

  assert.deepEqual(keys, ['ENG-17', 'ENG-6']);
});

test('5. detectOpenPrWithoutDoc catches ENG-20 open PR with no Confluence page', () => {
  const results = detectOpenPrWithoutDoc(sampleIssues, samplePullRequests, samplePages);
  assert.equal(results.length, 1);
  assert.deepEqual(results[0].issueKeys, ['ENG-20']);
  assert.equal(results[0].type, 'open_pr_without_doc');
});

test('6. buildRequirementEvidenceBundle collects structured evidence without judging', () => {
  const eng12 = sampleIssues.find((i) => i.key === 'ENG-12');
  const bundle = buildRequirementEvidenceBundle('ENG-12', {
    issue: eng12,
    pages: samplePages,
    pullRequests: samplePullRequests,
    branches: sampleBranches,
    commits: sampleCommits
  });

  assert.equal(bundle.issueKey, 'ENG-12');
  assert.equal(bundle.jira.description, 'Must support idempotency keys.');
  assert.equal(bundle.confluenceEvidence.length, 2);
  assert.equal(bundle.pullRequestEvidence.length, 1);
  assert.equal(bundle.pullRequestEvidence[0].title, 'ENG-12: Stripe payment intent endpoint');
  assert.deepEqual(bundle.missingSources, []);
});

test('7. findRelatedWork finds linked issues, shared keys, similar summaries, pages, and PRs', () => {
  const eng12 = sampleIssues.find((i) => i.key === 'ENG-12');
  const related = findRelatedWork('ENG-12', {
    targetIssue: eng12,
    allIssues: sampleIssues,
    pages: samplePages,
    pullRequests: samplePullRequests,
    branches: sampleBranches,
    commits: sampleCommits
  });

  const relatedKeys = related.relatedIssues.map((i) => i.key).sort();
  assert.ok(relatedKeys.includes('ENG-11'));
  assert.ok(relatedKeys.includes('ENG-13'));
  assert.equal(related.relatedPages.length, 2);
  assert.equal(related.relatedCode.pullRequests.length, 1);
  assert.equal(related.relatedCode.branches.length, 1);
  assert.equal(related.relatedCode.commits.length, 1);
});

test('runAllDetectors returns insights sorted by severity', () => {
  const all = runAllDetectors({
    issues: sampleIssues,
    pages: samplePages,
    branches: sampleBranches,
    commits: sampleCommits,
    pullRequests: samplePullRequests,
    referenceDate: REFERENCE_DATE
  });

  assert.ok(all.length >= 9);
  const firstMediumIdx = all.findIndex((i) => i.severity === 'medium');
  const lastHighIdx = all.findLastIndex((i) => i.severity === 'high');
  assert.ok(lastHighIdx < firstMediumIdx);
});
