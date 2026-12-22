const BITBUCKET_API_BASE = 'https://api.bitbucket.org/2.0';
const DEFAULT_WORKSPACE = 'tanishq-shopeasy';
const DEFAULT_REPO = 'shopeasy-backend';

/**
 * Builds the Authorization header from the encrypted BITBUCKET_TOKEN env var.
 * Supports Bearer tokens (Repository/Workspace Access Tokens) and Basic auth
 * if the token is formatted as "username:app_password".
 */
function buildAuthHeader() {
  const token = process.env.BITBUCKET_TOKEN;
  if (!token) return null;

  if (token.includes(':')) {
    const encoded = Buffer.from(token, 'utf8').toString('base64');
    return `Basic ${encoded}`;
  }

  return `Bearer ${token}`;
}

/**
 * Escapes special regex characters so issue keys match safely as whole tokens.
 */
function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Fetches paginated results from a Bitbucket Cloud REST API 2.0 endpoint.
 * Never throws: returns { values, warning }.
 */
async function fetchBitbucketPaginated(initialUrl, maxPages = 5) {
  const authHeader = buildAuthHeader();
  if (!authHeader) {
    return {
      values: [],
      warning: 'Bitbucket token is not configured (set BITBUCKET_TOKEN via forge variables set --encrypt).'
    };
  }

  const values = [];
  let nextUrl = initialUrl;

  try {
    for (let page = 0; page < maxPages && nextUrl; page += 1) {
      const response = await fetch(nextUrl, {
        method: 'GET',
        headers: {
          'Authorization': authHeader,
          'Accept': 'application/json'
        }
      });

      if (!response.ok) {
        const errorText = await response.text();
        return {
          values,
          warning: `Bitbucket API error (${response.status}): ${errorText.slice(0, 200)}`
        };
      }

      const data = await response.json();
      if (Array.isArray(data.values)) {
        values.push(...data.values);
      }

      nextUrl = data.next || null;
    }

    return { values, warning: null };
  } catch (error) {
    return {
      values,
      warning: `Bitbucket request failed: ${error.message}`
    };
  }
}

/**
 * Lists branches in the Bitbucket repository.
 * Never throws: returns { branches, warning }.
 */
export async function listBranches(
  workspace = DEFAULT_WORKSPACE,
  repoSlug = DEFAULT_REPO
) {
  const url = `${BITBUCKET_API_BASE}/repositories/${workspace}/${repoSlug}/refs/branches?pagelen=50`;
  const { values, warning } = await fetchBitbucketPaginated(url);

  const branches = values.map((b) => ({
    name: b.name || '',
    hash: b.target?.hash || null,
    date: b.target?.date || null
  }));

  return { branches, warning };
}

/**
 * Lists commits (with messages) in the Bitbucket repository.
 * Never throws: returns { commits, warning }.
 */
export async function listCommits(
  workspace = DEFAULT_WORKSPACE,
  repoSlug = DEFAULT_REPO
) {
  const url = `${BITBUCKET_API_BASE}/repositories/${workspace}/${repoSlug}/commits?pagelen=50`;
  const { values, warning } = await fetchBitbucketPaginated(url);

  const commits = values.map((c) => ({
    hash: c.hash || '',
    message: (c.message || '').trim(),
    author: c.author?.raw || c.author?.user?.display_name || null,
    date: c.date || null
  }));

  return { commits, warning };
}

/**
 * Lists pull requests (open, merged, and declined) in the Bitbucket repository.
 * Never throws: returns { pullRequests, warning }.
 */
export async function listPullRequests(
  workspace = DEFAULT_WORKSPACE,
  repoSlug = DEFAULT_REPO
) {
  const url =
    `${BITBUCKET_API_BASE}/repositories/${workspace}/${repoSlug}/pullrequests` +
    `?state=OPEN&state=MERGED&state=DECLINED&pagelen=50`;
  const { values, warning } = await fetchBitbucketPaginated(url);

  const pullRequests = values.map((pr) => ({
    id: pr.id,
    title: pr.title || '',
    state: pr.state || '',
    description: (pr.description || '').trim(),
    sourceBranch: pr.source?.branch?.name || null,
    destinationBranch: pr.destination?.branch?.name || null,
    author: pr.author?.display_name || null,
    updatedOn: pr.updated_on || null,
    url: pr.links?.html?.href || null
  }));

  return { pullRequests, warning };
}

/**
 * Returns all branches, commits, and pull requests that mention a given Jira key
 * (in branch names, commit messages, or PR titles).
 * Never throws: returns { issueKey, branches, commits, pullRequests, warnings }.
 */
export async function findByJiraKey(
  issueKey,
  workspace = DEFAULT_WORKSPACE,
  repoSlug = DEFAULT_REPO
) {
  if (!issueKey || typeof issueKey !== 'string') {
    return {
      issueKey: '',
      branches: [],
      commits: [],
      pullRequests: [],
      warnings: ['No Jira issue key provided for Bitbucket lookup.']
    };
  }

  const keyRegex = new RegExp(`\\b${escapeRegex(issueKey.trim())}\\b`, 'i');

  const [branchRes, commitRes, prRes] = await Promise.all([
    listBranches(workspace, repoSlug),
    listCommits(workspace, repoSlug),
    listPullRequests(workspace, repoSlug)
  ]);

  const warnings = [
    branchRes.warning,
    commitRes.warning,
    prRes.warning
  ].filter(Boolean);

  return {
    issueKey: issueKey.trim().toUpperCase(),
    branches: branchRes.branches.filter((b) => keyRegex.test(b.name)),
    commits: commitRes.commits.filter((c) => keyRegex.test(c.message)),
    pullRequests: prRes.pullRequests.filter(
      (pr) => keyRegex.test(pr.title) || keyRegex.test(pr.sourceBranch || '')
    ),
    warnings: [...new Set(warnings)]
  };
}
