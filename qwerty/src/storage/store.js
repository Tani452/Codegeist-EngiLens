import { kvs } from '@forge/kvs';

const CONFIG_KEY = 'config:engilens';

export const DEFAULT_CONFIG = {
  projectKey: 'ENG',
  confluenceSpace: 'Engineering',
  overdueHighDays: 7,
  chunkSize: 25,
  maxStoredInsights: 100
};

function insightsKey(projectKey = 'ENG') {
  return `insights:${projectKey.trim().toUpperCase()}`;
}

/**
 * Generates a deterministic ID for an insight so duplicates are never created.
 */
export function buildInsightId(insight) {
  const sortedKeys = [...(insight.issueKeys || [])].sort().join(',');
  return `${insight.type}:${sortedKeys}`;
}

/**
 * Reads EngiLens configuration from Forge KVS, falling back to defaults.
 */
export async function getConfig() {
  try {
    const saved = await kvs.get(CONFIG_KEY);
    return { ...DEFAULT_CONFIG, ...(saved || {}) };
  } catch (error) {
    console.warn(`Failed to read KVS config, using defaults: ${error.message}`);
    return { ...DEFAULT_CONFIG };
  }
}

/**
 * Saves partial configuration updates to Forge KVS.
 */
export async function saveConfig(partial = {}) {
  const current = await getConfig();
  const updated = { ...current, ...partial };
  await kvs.set(CONFIG_KEY, updated);
  return updated;
}

/**
 * Reads stored insight state for a project from Forge KVS.
 */
export async function getStoredInsights(projectKey = 'ENG') {
  try {
    const data = await kvs.get(insightsKey(projectKey));
    return data || {
      lastScanAt: null,
      previousScanAt: null,
      lastScanActiveIds: [],
      newRiskIds: [],
      insights: []
    };
  } catch (error) {
    console.warn(`Failed to read KVS insights: ${error.message}`);
    return {
      lastScanAt: null,
      previousScanAt: null,
      lastScanActiveIds: [],
      newRiskIds: [],
      insights: []
    };
  }
}

/**
 * Pure state-transition helper for a full project scan.
 * Compares against the previous full scan's active IDs (lastScanActiveIds) so
 * issues added by an interim Jira event trigger are still reported as new.
 */
export function computeProjectScanState(
  prevState,
  detectedInsights = [],
  scanTimestamp = new Date().toISOString(),
  maxStoredInsights = DEFAULT_CONFIG.maxStoredInsights
) {
  const existingById = new Map((prevState?.insights || []).map((i) => [i.id, i]));
  const hasPreviousScan = Boolean(prevState?.lastScanAt);
  // Fallback to existing active IDs only if upgrading from an older KVS record without lastScanActiveIds
  const prevScanActiveIds = new Set(
    Array.isArray(prevState?.lastScanActiveIds)
      ? prevState.lastScanActiveIds
      : (prevState?.insights || []).filter((i) => i.status === 'active').map((i) => i.id)
  );

  const activeIds = new Set();
  const nextInsights = [];
  const newlyAdded = [];
  const resolved = [];

  for (const item of detectedInsights) {
    const id = buildInsightId(item);
    activeIds.add(id);
    const prev = existingById.get(id);

    const record =
      prev && prev.status === 'active'
        ? {
            ...item,
            id,
            status: 'active',
            firstDetectedAt: prev.firstDetectedAt,
            lastSeenAt: scanTimestamp,
            resolvedAt: null
          }
        : {
            ...item,
            id,
            status: 'active',
            firstDetectedAt: scanTimestamp,
            lastSeenAt: scanTimestamp,
            resolvedAt: null
          };

    nextInsights.push(record);

    if (hasPreviousScan && !prevScanActiveIds.has(id)) {
      newlyAdded.push(record);
    }
  }

  // Mark previously active insights that are no longer detected as resolved
  const resolvedHistory = [];
  for (const prev of prevState?.insights || []) {
    if (activeIds.has(prev.id)) continue;

    if (prev.status === 'active') {
      const marked = { ...prev, status: 'resolved', resolvedAt: scanTimestamp };
      resolvedHistory.push(marked);
      resolved.push(marked);
    } else if (prev.status === 'resolved') {
      resolvedHistory.push(prev);
    }
  }

  // Keep storage small: all active insights + most recent 20 resolved insights
  const trimmed = [
    ...nextInsights,
    ...resolvedHistory.slice(0, 20)
  ].slice(0, maxStoredInsights);

  const nextState = {
    lastScanAt: scanTimestamp,
    previousScanAt: prevState?.lastScanAt || null,
    lastScanActiveIds: [...activeIds],
    newRiskIds: newlyAdded.map((i) => i.id),
    insights: trimmed
  };

  return { nextState, newlyAdded, resolved };
}

/**
 * Upserts a full project scan into KVS:
 * - Avoids duplicates via deterministic IDs
 * - Preserves firstDetectedAt for existing active insights
 * - Marks disappeared insights as resolved
 * - Tracks newRiskIds against the previous full scan
 */
export async function upsertProjectInsights(
  projectKey = 'ENG',
  detectedInsights = [],
  scanTimestamp = new Date().toISOString()
) {
  const state = await getStoredInsights(projectKey);
  const config = await getConfig();
  const { nextState, newlyAdded, resolved } = computeProjectScanState(
    state,
    detectedInsights,
    scanTimestamp,
    config.maxStoredInsights
  );

  await kvs.set(insightsKey(projectKey), nextState);
  return { storedState: nextState, newlyAdded, resolved };
}

/**
 * Updates stored insights for a single Jira issue (used by event triggers)
 * without disturbing insights for other issues.
 */
export async function upsertSingleIssueInsights(
  projectKey = 'ENG',
  issueKey,
  detectedForIssue = [],
  scanTimestamp = new Date().toISOString()
) {
  const state = await getStoredInsights(projectKey);
  const perIssueTypes = new Set([
    'overdue',
    'unassigned_high_priority',
    'done_without_code',
    'open_pr_without_doc'
  ]);

  const detectedMap = new Map(
    detectedForIssue.map((item) => [buildInsightId(item), item])
  );

  const updatedList = [];
  const handledIds = new Set();

  for (const existing of state.insights || []) {
    const isTargetIssue =
      perIssueTypes.has(existing.type) &&
      (existing.issueKeys || []).includes(issueKey);

    if (!isTargetIssue) {
      updatedList.push(existing);
      continue;
    }

    handledIds.add(existing.id);
    const fresh = detectedMap.get(existing.id);
    if (fresh) {
      updatedList.push({
        ...fresh,
        id: existing.id,
        status: 'active',
        firstDetectedAt:
          existing.status === 'active' ? existing.firstDetectedAt : scanTimestamp,
        lastSeenAt: scanTimestamp,
        resolvedAt: null
      });
    } else if (existing.status === 'active') {
      updatedList.push({
        ...existing,
        status: 'resolved',
        resolvedAt: scanTimestamp
      });
    } else {
      updatedList.push(existing);
    }
  }

  for (const [id, fresh] of detectedMap.entries()) {
    if (!handledIds.has(id)) {
      updatedList.push({
        ...fresh,
        id,
        status: 'active',
        firstDetectedAt: scanTimestamp,
        lastSeenAt: scanTimestamp,
        resolvedAt: null
      });
    }
  }

  const nextState = {
    ...state,
    insights: updatedList
  };

  await kvs.set(insightsKey(projectKey), nextState);
  return nextState;
}

/**
 * Pure selector returning active insights that are new since the previous scan.
 * Includes insights in newRiskIds from the latest scan plus any interim event-trigger
 * insights detected after lastScanAt.
 */
export function selectNewRisks(state) {
  if (!state?.lastScanAt) return [];
  const newIdSet = new Set(state.newRiskIds || []);
  return (state.insights || []).filter(
    (item) =>
      item.status === 'active' &&
      (newIdSet.has(item.id) || item.firstDetectedAt > state.lastScanAt)
  );
}

/**
 * Returns active insights that were newly detected since the previous scan.
 */
export async function getNewRisksSinceLastScan(projectKey = 'ENG') {
  const state = await getStoredInsights(projectKey);
  if (!state.lastScanAt) {
    return {
      lastScanAt: null,
      previousScanAt: null,
      newRisks: [],
      message: 'No scheduled scan has run yet.'
    };
  }

  return {
    lastScanAt: state.lastScanAt,
    previousScanAt: state.previousScanAt,
    newRisks: selectNewRisks(state),
    message: null
  };
}
