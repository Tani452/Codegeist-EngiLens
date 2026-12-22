import api, { route } from '@forge/api';

/**
 * Converts Confluence storage-format XHTML into readable plain text.
 */
function storageToPlainText(html) {
  if (!html || typeof html !== 'string') return '';

  return html
    // Turn block boundaries into newlines before stripping remaining tags
    .replace(/<\/(p|div|h[1-6]|li|tr|blockquote)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    // Decode common HTML entities
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    // Collapse extra spaces and blank lines
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim();
}

/**
 * Extracts the pagination cursor token from a Confluence v2 _links.next URL.
 */
function extractCursor(nextLink) {
  if (!nextLink) return null;
  try {
    const parsed = new URL(nextLink, 'https://placeholder.local');
    return parsed.searchParams.get('cursor');
  } catch {
    return null;
  }
}

function getClient(asApp = false) {
  return asApp ? api.asApp() : api.asUser();
}

/**
 * Finds a Confluence space by display name or space key (case-insensitive).
 * Never throws: returns { space, warning }.
 */
async function findSpace(spaceNameOrKey = 'Engineering', { asApp = false } = {}) {
  const target = spaceNameOrKey.trim().toLowerCase();
  let cursor = null;
  const maxPages = 10;

  try {
    for (let page = 0; page < maxPages; page += 1) {
      const endpoint = cursor
        ? route`/wiki/api/v2/spaces?limit=50&cursor=${cursor}`
        : route`/wiki/api/v2/spaces?limit=50`;

      const response = await getClient(asApp).requestConfluence(endpoint, {
        method: 'GET',
        headers: { 'Accept': 'application/json' }
      });

      if (!response.ok) {
        const errorText = await response.text();
        return {
          space: null,
          warning: `Confluence spaces lookup failed (${response.status}): ${errorText}`
        };
      }

      const data = await response.json();
      const match = (data.results || []).find(
        (s) =>
          s.name?.toLowerCase() === target ||
          s.key?.toLowerCase() === target
      );

      if (match) {
        return { space: match, warning: null };
      }

      cursor = extractCursor(data._links?.next);
      if (!cursor) {
        break;
      }
    }

    return {
      space: null,
      warning: `Confluence space "${spaceNameOrKey}" not found.`
    };
  } catch (error) {
    return {
      space: null,
      warning: `Confluence findSpace error: ${error.message}`
    };
  }
}

/**
 * Fetches a single Confluence page by ID and returns its body as plain text.
 * Never throws: returns { page, warning }.
 */
export async function fetchPageBodyAsText(pageId, { asApp = false } = {}) {
  if (!pageId) {
    return { page: null, warning: 'No Confluence page ID provided.' };
  }

  try {
    const response = await getClient(asApp).requestConfluence(
      route`/wiki/api/v2/pages/${pageId}?body-format=storage`,
      {
        method: 'GET',
        headers: { 'Accept': 'application/json' }
      }
    );

    if (!response.ok) {
      const errorText = await response.text();
      return {
        page: null,
        warning: `Confluence page ${pageId} lookup failed (${response.status}): ${errorText}`
      };
    }

    const raw = await response.json();
    const bodyText = storageToPlainText(raw.body?.storage?.value || '');

    return {
      page: {
        id: raw.id,
        title: raw.title || '',
        spaceId: raw.spaceId || null,
        status: raw.status || null,
        bodyText
      },
      warning: null
    };
  } catch (error) {
    return {
      page: null,
      warning: `Confluence fetchPageBodyAsText error: ${error.message}`
    };
  }
}

/**
 * Lists or searches pages in a Confluence space by text or Jira issue key.
 * If query is empty/omitted, returns all pages in the space.
 * Never throws: returns { pages, warning }.
 */
export async function searchPagesInSpace(
  query = '',
  spaceNameOrKey = 'Engineering',
  { asApp = false } = {}
) {
  const { space, warning: spaceWarning } = await findSpace(spaceNameOrKey, { asApp });
  if (!space) {
    return { pages: [], warning: spaceWarning };
  }

  const pages = [];
  let cursor = null;
  const maxPages = 10;
  const needle = (query || '').trim().toLowerCase();

  try {
    for (let i = 0; i < maxPages; i += 1) {
      const endpoint = cursor
        ? route`/wiki/api/v2/spaces/${space.id}/pages?body-format=storage&limit=50&cursor=${cursor}`
        : route`/wiki/api/v2/spaces/${space.id}/pages?body-format=storage&limit=50`;

      const response = await getClient(asApp).requestConfluence(endpoint, {
        method: 'GET',
        headers: { 'Accept': 'application/json' }
      });

      if (!response.ok) {
        const errorText = await response.text();
        return {
          pages,
          warning: `Confluence pages lookup failed (${response.status}): ${errorText}`
        };
      }

      const data = await response.json();
      for (const raw of data.results || []) {
        const bodyText = storageToPlainText(raw.body?.storage?.value || '');
        const title = raw.title || '';

        const matches =
          !needle ||
          title.toLowerCase().includes(needle) ||
          bodyText.toLowerCase().includes(needle);

        if (matches) {
          pages.push({
            id: raw.id,
            title,
            spaceId: space.id,
            spaceName: space.name,
            bodyText
          });
        }
      }

      cursor = extractCursor(data._links?.next);
      if (!cursor) {
        break;
      }
    }

    return { pages, warning: null };
  } catch (error) {
    return {
      pages,
      warning: `Confluence searchPagesInSpace error: ${error.message}`
    };
  }
}
