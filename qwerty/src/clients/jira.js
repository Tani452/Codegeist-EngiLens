import api, { route } from '@forge/api';

const ISSUE_FIELDS = [
  'summary',
  'issuetype',
  'status',
  'priority',
  'assignee',
  'duedate',
  'updated',
  'description',
  'issuelinks'
];

/**
 * Recursively extracts plain text from Jira Atlassian Document Format (ADF).
 * Handles plain strings, null/undefined, and nested ADF nodes safely.
 */
function adfToPlainText(node) {
  if (!node) return '';
  if (typeof node === 'string') return node;

  if (node.type === 'text' && typeof node.text === 'string') {
    return node.text;
  }

  if (node.type === 'hardBreak') {
    return '\n';
  }

  if (!Array.isArray(node.content)) {
    return '';
  }

  const blockTypes = new Set([
    'paragraph',
    'heading',
    'listItem',
    'blockquote',
    'codeBlock',
    'tableRow'
  ]);

  const parts = node.content.map((child) => adfToPlainText(child)).filter(Boolean);
  const joined = parts.join(node.type === 'doc' ? '\n' : '');

  return blockTypes.has(node.type) ? `${joined}\n` : joined;
}

/**
 * Normalizes a raw Jira REST API v3 issue into a clean EngiLens object.
 */
function normalizeIssue(raw) {
  const fields = raw?.fields || {};

  // Flatten outward and inward issue links into a uniform array
  const issueLinks = (fields.issuelinks || []).map((link) => {
    if (link.outwardIssue) {
      return {
        type: link.type?.name || 'Related',
        direction: 'outward',
        relationship: link.type?.outward || 'relates to',
        targetKey: link.outwardIssue.key,
        targetSummary: link.outwardIssue.fields?.summary || '',
        targetStatus: link.outwardIssue.fields?.status?.name || ''
      };
    }

    if (link.inwardIssue) {
      return {
        type: link.type?.name || 'Related',
        direction: 'inward',
        relationship: link.type?.inward || 'is related to',
        targetKey: link.inwardIssue.key,
        targetSummary: link.inwardIssue.fields?.summary || '',
        targetStatus: link.inwardIssue.fields?.status?.name || ''
      };
    }

    return null;
  }).filter(Boolean);

  return {
    key: raw.key,
    summary: fields.summary || '',
    type: fields.issuetype?.name || null,
    status: fields.status?.name || null,
    priority: fields.priority?.name || null,
    assignee: fields.assignee?.displayName || null,
    dueDate: fields.duedate || null,
    updatedDate: fields.updated || null,
    description: adfToPlainText(fields.description).trim(),
    issueLinks
  };
}

/**
 * Returns the Forge API client in either user or app context.
 */
function getClient(asApp = false) {
  return asApp ? api.asApp() : api.asUser();
}

/**
 * Fetches all issues in a Jira project using the v3 /search/jql endpoint.
 * Never throws: returns { issues, warning }.
 */
export async function fetchAllProjectIssues(projectKey = 'ENG', { asApp = false } = {}) {
  const issues = [];
  let nextPageToken = undefined;
  const maxPages = 20;

  try {
    for (let page = 0; page < maxPages; page += 1) {
      const body = {
        jql: `project = "${projectKey}" ORDER BY key ASC`,
        maxResults: 50,
        fields: ISSUE_FIELDS
      };

      if (nextPageToken) {
        body.nextPageToken = nextPageToken;
      }

      const response = await getClient(asApp).requestJira(route`/rest/api/3/search/jql`, {
        method: 'POST',
        headers: {
          'Accept': 'application/json',
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(body)
      });

      if (!response.ok) {
        const errorText = await response.text();
        return {
          issues,
          warning: `Jira search failed (${response.status}): ${errorText}`
        };
      }

      const data = await response.json();
      const batch = (data.issues || []).map(normalizeIssue);
      issues.push(...batch);

      if (data.isLast || !data.nextPageToken) {
        break;
      }

      nextPageToken = data.nextPageToken;
    }

    return { issues, warning: null };
  } catch (error) {
    return {
      issues,
      warning: `Jira fetchAllProjectIssues error: ${error.message}`
    };
  }
}

/**
 * Fetches a single Jira issue by its key or numeric ID (for example, "ENG-12").
 * Never throws: returns { issue, warning }.
 */
export async function fetchIssueByKey(issueKey, { asApp = false } = {}) {
  if (!issueKey) {
    return { issue: null, warning: 'No issue key provided.' };
  }

  const keyOrId = String(issueKey);

  try {
    const fieldsParam = ISSUE_FIELDS.join(',');
    const response = await getClient(asApp).requestJira(
      route`/rest/api/3/issue/${keyOrId}?fields=${fieldsParam}`,
      {
        method: 'GET',
        headers: { 'Accept': 'application/json' }
      }
    );

    if (!response.ok) {
      const errorText = await response.text();
      return {
        issue: null,
        warning: `Jira issue ${issueKey} lookup failed (${response.status}): ${errorText}`
      };
    }

    const raw = await response.json();
    return { issue: normalizeIssue(raw), warning: null };
  } catch (error) {
    return {
      issue: null,
      warning: `Jira fetchIssueByKey error for ${issueKey}: ${error.message}`
    };
  }
}
