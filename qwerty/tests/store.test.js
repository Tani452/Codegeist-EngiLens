import test from 'node:test';
import assert from 'node:assert/strict';

import {
  computeProjectScanState,
  selectNewRisks
} from '../src/storage/store.js';

test('selectNewRisks catches an issue added by an interim Jira event before Run Scan Now', () => {
  const existingInsight = {
    type: 'overdue',
    severity: 'high',
    issueKeys: ['ENG-4'],
    title: 'ENG-4 is overdue',
    evidence: ['Due date: 2026-12-13'],
    suggestedAction: 'Review ENG-4'
  };

  // 1. Baseline scan at T1
  const scan1 = computeProjectScanState(null, [existingInsight], '2026-12-22T04:31:05.000Z');
  assert.deepEqual(scan1.nextState.lastScanActiveIds, ['overdue:ENG-4']);
  assert.deepEqual(selectNewRisks(scan1.nextState), []);

  // 2. Interim Jira updated event adds overdue:ENG-21 at T_event (without updating lastScanActiveIds)
  const eng21Insight = {
    id: 'overdue:ENG-21',
    type: 'overdue',
    severity: 'medium',
    issueKeys: ['ENG-21'],
    title: 'ENG-21 is overdue',
    evidence: ['Due date: 2026-12-20'],
    suggestedAction: 'Review ENG-21',
    status: 'active',
    firstDetectedAt: '2026-12-22T04:36:46.000Z',
    lastSeenAt: '2026-12-22T04:36:46.000Z',
    resolvedAt: null
  };

  const stateAfterEvent = {
    ...scan1.nextState,
    insights: [...scan1.nextState.insights, eng21Insight]
  };

  // Even before clicking Run Scan Now, selectNewRisks sees the interim event risk
  assert.deepEqual(
    selectNewRisks(stateAfterEvent).map((r) => r.id),
    ['overdue:ENG-21']
  );

  // 3. User clicks Run Scan Now at T2
  const scan2 = computeProjectScanState(
    stateAfterEvent,
    [existingInsight, eng21Insight],
    '2026-12-22T04:36:57.000Z'
  );
  assert.equal(scan2.newlyAdded.length, 1);
  assert.equal(scan2.newlyAdded[0].id, 'overdue:ENG-21');
  assert.deepEqual(
    selectNewRisks(scan2.nextState).map((r) => r.id),
    ['overdue:ENG-21']
  );

  // 4. Subsequent scan at T3 with no changes reports 0 new risks
  const scan3 = computeProjectScanState(
    scan2.nextState,
    [existingInsight, eng21Insight],
    '2026-12-22T04:38:00.000Z'
  );
  assert.equal(scan3.newlyAdded.length, 0);
  assert.deepEqual(selectNewRisks(scan3.nextState), []);
});
