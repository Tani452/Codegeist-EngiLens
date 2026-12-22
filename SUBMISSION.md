# EngiLens — Codegeist 2026 Submission Pack

## 1. 3-Minute Demo Script (with Timestamps)

- **0:00 – 0:25 | The Problem & Intro**
  - *"Engineering teams lose hours every week because requirements live in Confluence, tasks live in Jira, and code lives in Bitbucket—and nothing connects them proactively. Meet **EngiLens**, an AI Engineering Intelligence Agent built on Atlassian Forge."*
- **0:25 – 1:05 | Proactive Project Dashboard (`jira:projectPage`)**
  - Open **Engineering Demo → EngiLens Dashboard** in Jira.
  - Show the **Total Active / HIGH / MEDIUM / LOW** risk counts, the **Top Project Risks** table with clickable `ENG-*` links (`ENG-11 -> ENG-12 -> ENG-13` blocker chain, overdue `ENG-4`/`ENG-12`/`ENG-18`, unassigned `ENG-5`/`ENG-14`, Done-without-code `ENG-6`), and **New Since Last Scan**.
  - Click **Run Scan Now** to show live rule-based scanning saving into Forge KVS.
- **1:05 – 1:45 | In-Context Jira Issue Panel (`jira:issuePanel`)**
  - Click `ENG-12` to open the issue view and scroll to the **EngiLens** panel.
  - Show the `HIGH` severity badges, related Confluence pages (*ShopEasy Requirements*, *Architecture Decision: Payments*), and Bitbucket PR #2 (`OPEN`).
  - Click **Re-analyze** to show live cross-tool refresh.
- **1:45 – 2:40 | Ask Rovo: Requirement vs. Code Mismatch (`ENG-12`)**
  - Open **Ask Rovo → EngiLens** and ask: **"Does ENG-12 match its requirement?"**
  - Highlight how EngiLens compares `REQ-PAY-1` (`10s` timeout, `1` retry, idempotency) against Bitbucket PR #2 / commit `52bf5c5` (`30s` timeout), flags the **10s vs 30s mismatch**, marks unverified items instead of guessing, and cites `ENG-11` as the blocker.
  - Ask **"Does ENG-9 match its requirement?"** to show EngiLens honestly reporting missing evidence instead of hallucinating.
- **2:40 – 3:00 | Wrap-Up**
  - Recap: 100% Atlassian Forge (Node.js, UI Kit, `@forge/kvs`, `scheduledTrigger`, Jira `trigger`, and Rovo actions) with zero external LLM APIs.

---

## 2. Devpost Description

### Inspiration
As developers, we've all seen a pull request get written against an outdated Jira ticket while the real decision was buried in a Confluence page—or watched a sprint slip because nobody noticed one unassigned task was transitively blocking three downstream tickets. We built **EngiLens** for Codegeist 2026 to give engineering teams a proactive, cross-tool lens across Jira, Confluence, and Bitbucket.

### What It Does
- **Proactive Risk Detection**: Rule-based detectors scan Jira, Confluence, and Bitbucket hourly (`scheduledTrigger`) and on Jira issue/link events (`trigger`) to catch overdue work, transitive blocker chains, unassigned high-priority issues, Done issues without code, and open PRs lacking Confluence docs.
- **Requirement vs. Implementation Comparison (Ask Rovo)**: Rovo actions gather Jira descriptions, Confluence requirement lines, and Bitbucket PR titles/descriptions so **EngiLens** can explain mismatches in plain language, cite exact `ENG-*` keys, and admit when evidence is missing.
- **Native Jira UI Kit Views**: An **EngiLens** issue panel (`jira:issuePanel`) on every ticket and an **EngiLens Dashboard** (`jira:projectPage`) backed by Forge KVS (`@forge/kvs`).

### How I Built It
- **Platform**: Atlassian Forge (Node.js 26, plain JavaScript, `@forge/react` UI Kit, `@forge/api`, `@forge/kvs`, `@forge/resolver`).
- **Architecture**: Modular data clients (`src/clients/`), pure rule-based detectors (`src/analysis/`), KVS persistence with deduplication and resolved-insight tracking (`src/storage/`), Rovo action handlers (`src/actions/`), and UI Kit views (`src/frontend/`).
- **Zero External LLM APIs**: All detection is deterministic JavaScript; Rovo handles natural-language comparison over the collected evidence.

### Challenges I Ran Into
- **Cross-account Bitbucket access**: Because our Bitbucket workspace (`tanishq-shopeasy`) lives in a separate Atlassian account from the Jira/Confluence site, we connected via the Bitbucket Cloud REST API v2.0 using Forge external fetch egress (`api.bitbucket.org`) and an encrypted `BITBUCKET_TOKEN` Forge variable.
- **Jira Search API migration**: Updated from the deprecated `/rest/api/3/search` endpoint to `/rest/api/3/search/jql` with `nextPageToken` pagination.
- **No user context in background triggers**: Built `{ asApp: true }` support into the Jira and Confluence clients so `scheduledTrigger` and `trigger` run autonomously while Rovo and UI Kit calls use `asUser()`.

### What's Next
- Multi-project and multi-repo configuration UI inside **EngiLens Dashboard**.
- Webhook-driven Confluence and Bitbucket triggers for instant re-analysis on doc or PR updates.

---

## 3. Testing Instructions for Judges

1. **Unit Tests (Local, No Site Required)**:
   ```powershell
   cd qwerty
   node --test tests/analysis.test.js
   ```
   Verifies all 5 proactive detectors, the requirement evidence bundle, and the related-work finder (`8/8` passing).
2. **Ask Rovo (`EngiLens`)**:
   - *"What could delay the project?"* → Returns overdue issues, blocker chains, unassigned high-priority issues, and Done-without-code items.
   - *"Summarize blockers in ENG"* → Shows `ENG-11 → ENG-12 → ENG-13` with transitive downstream count.
   - *"Does ENG-12 match its requirement?"* → Compares Confluence/Jira (`10s` timeout) vs. Bitbucket PR #2 (`30s` timeout) and flags the mismatch.
   - *"What is related to ENG-11?"* → Lists linked Jira issues, Confluence pages, and Bitbucket artifacts.
   - *"Does ENG-9 match its requirement?"* → Confirms `ENG-9` does not exist instead of guessing.
3. **Jira Issue Panel**: Open `ENG-12`, click the **Apps** icon below the title → **EngiLens**, and click **Re-analyze**.
4. **Jira Project Page**: Open **Engineering Demo → EngiLens Dashboard** and click **Run Scan Now**.
