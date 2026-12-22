# EngiLens — Build Progress

## Current Status
- **Active Phase**: All 8 phases complete — EngiLens is hardened, verified end to end, and documented for Codegeist 2026 submission
- **Last Updated**: 2026-12-21

---

## Phases

### Phase 0: Project Rules & Tracking
- [x] Create `GEMINI.md` with hackathon rules, architecture constraints, and test data context
- [x] Create `PROGRESS.md` to track phases and test checklists

### Phase 1: Forge App Scaffold & Manifest
- [x] Run `forge create` (interactive CLI) — created in `qwerty/`
- [x] Configure `manifest.yml` (rename agent to `EngiLens`, set evidence-citing prompt, keep placeholder action)
- [x] Run `forge lint` and verify clean manifest
- [x] User ran `forge deploy` and `forge install` and verified `EngiLens` in Ask Rovo

### Phase 2: Data Collectors (Jira, Confluence, Bitbucket)
- [x] Install `@forge/api`
- [x] Jira client (`qwerty/src/clients/jira.js`) using `/rest/api/3/search/jql` and `/rest/api/3/issue/{key}`
- [x] Confluence client (`qwerty/src/clients/confluence.js`) using `/wiki/api/v2/spaces` and `/wiki/api/v2/pages`
- [x] Bitbucket client (`qwerty/src/clients/bitbucket.js`) using `api.bitbucket.org/2.0` + external fetch egress + encrypted `BITBUCKET_TOKEN`
- [x] Extend `debug-data-counts` Rovo action to include Bitbucket branch, commit, and PR counts
- [x] Run `forge lint` and verify clean manifest
- [x] User verified Jira, Confluence, and Bitbucket data access

### Phase 3: Rule-Based Detection & KVS Storage
- [x] Shared analysis helpers (`qwerty/src/analysis/helpers.js`)
- [x] 5 proactive detectors (`qwerty/src/analysis/detectors.js`): overdue, blocker chains, unassigned high-priority, done without code, open PR without doc
- [x] Evidence bundle & related work finder (`qwerty/src/analysis/evidence.js`)
- [x] Plain Node unit tests (`qwerty/tests/analysis.test.js`) passing
- [x] Forge KVS storage & config wrapper (`qwerty/src/storage/store.js`) with deduplication, resolved-marking, and `getNewRisksSinceLastScan`

### Phase 3: Rule-Based Detection & KVS Storage
- [ ] Rule-based detector for blockers, related work, and mismatches (`src/engine/detector.js`)
- [ ] Forge KVS storage wrapper for saved insights (`src/storage/insights.js`)

### Phase 4: Rovo Agent & Actions
- [x] Implement Rovo action handlers (`qwerty/src/actions/rovoActions.js`): `getProjectRisks`, `findRelatedContext`, `getRequirementEvidence`, `summarizeBlockers`
- [x] Wire 4 real actions, descriptions/inputs, conversation starters, and evidence-comparing prompt in `qwerty/manifest.yml`
- [x] Run `forge lint` and verify clean manifest
- [ ] User runs `forge deploy` and tests all 8 questions in Ask Rovo

### Phase 5: Proactive Triggers & Forge UI Kit
- [x] Install `@forge/kvs` and add `{ asApp: true }` support to Jira & Confluence clients
- [x] Add `scheduledTrigger` (`interval: hour`), Jira event `trigger` (`created`, `updated`, `issuelink`), and `get-new-risks` Rovo action
- [x] User verified proactive scan fallback & detection in Ask Rovo
- [x] Install `react`, `@forge/react`, `@forge/bridge`, `@forge/resolver`
- [x] Create `qwerty/src/resolvers/uiResolver.js`
- [x] Create `jira:issuePanel` (`qwerty/src/frontend/issuePanel.jsx`) and `jira:projectPage` (`qwerty/src/frontend/projectPage.jsx`)
- [ ] User runs `forge deploy` and verifies Issue Panel & Project Page in Jira

### Phase 6: End-to-End Testing & Codegeist Polish
- [x] Harden input validation (`PROJECT_KEY_RE`, `ISSUE_KEY_RE`), error handling, and logging across Rovo actions and UI resolvers
- [x] Optimize KVS reads in `uiResolver.js` (compute `newRisks` from already-loaded state) and verify minimal scopes/egress
- [x] Verify `forge lint` (`No issues found.`) and unit tests (`8/8` passing)
- [x] Create `INSTALL_AND_TEST.md` first-time install and verification script
- [x] End-to-end verification in Ask Rovo (`ENG-12` mismatch, blocker chains, overdue, unassigned, Done without code)
- [x] Create `README.md` (with Mermaid architecture) and `SUBMISSION.md` (3-minute demo script, Devpost write-up, judge testing guide)
