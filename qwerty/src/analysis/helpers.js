const DONE_STATUSES = new Set(['done', 'closed', 'resolved']);
const HIGH_PRIORITIES = new Set(['highest', 'high', 'critical']);
const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'into', 'when',
  'will', 'are', 'not', 'add', 'fix', 'use', 'api', 'new', 'update'
]);

/**
 * Returns true when a Jira status represents completed work.
 */
export function isDoneStatus(status) {
  return DONE_STATUSES.has((status || '').trim().toLowerCase());
}

/**
 * Returns true when a Jira priority is considered high/critical.
 */
export function isHighPriority(priority) {
  return HIGH_PRIORITIES.has((priority || '').trim().toLowerCase());
}

/**
 * Escapes regex metacharacters in a string.
 */
function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Checks whether text mentions a Jira key as a whole token (e.g., ENG-1 does not match ENG-12).
 */
export function containsIssueKey(text, issueKey) {
  if (!text || !issueKey) return false;
  const regex = new RegExp(`\\b${escapeRegex(issueKey.trim())}\\b`, 'i');
  return regex.test(text);
}

/**
 * Extracts unique Jira issue keys (e.g., ENG-12) found in a string.
 */
export function extractIssueKeys(text, projectPrefix = 'ENG') {
  if (!text || typeof text !== 'string') return [];
  const regex = new RegExp(`\\b${escapeRegex(projectPrefix)}-\\d+\\b`, 'gi');
  const matches = text.match(regex) || [];
  return [...new Set(matches.map((k) => k.toUpperCase()))];
}

/**
 * Extracts meaningful lowercase keywords from a summary for similarity matching.
 */
export function tokenizeSummary(text) {
  if (!text || typeof text !== 'string') return new Set();
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOP_WORDS.has(w) && !/^eng-\d+$/i.test(w));
  return new Set(words);
}

/**
 * Creates a standardized EngiLens insight object.
 */
export function makeInsight({
  type,
  severity,
  issueKeys,
  title,
  evidence,
  suggestedAction
}) {
  return {
    type,
    severity,
    issueKeys: [...new Set(issueKeys)],
    title,
    evidence,
    suggestedAction
  };
}
