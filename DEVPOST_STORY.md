# EngiLens — Project Story (Codegeist 2026)

## Inspiration
Every engineering team has lived through the same quiet failure mode:
- **Confluence** holds the architecture decision (*"payment requests must time out after 10 seconds and retry once"*),
- **Jira** holds the ticket (`ENG-12`), its due date, and its blocker links (`ENG-11 → ENG-12 → ENG-13`), and
- **Bitbucket** holds the pull request (`PR #2`, commit `52bf5c5`) that actually ships a `30`-second timeout.

None of those three tools warns you when they drift apart. By the time someone notices a blocker chain, an unassigned high-priority ticket, or a requirement-vs-code mismatch, the sprint has already slipped.

We built **EngiLens** to act as a proactive, cross-tool engineering intelligence lens inside Jira—connecting **Jira**, **Confluence**, and **Bitbucket** without relying on any external LLM APIs.

---

## What It Does
- **Proactive Risk Detection**: Scans Jira, Confluence, and Bitbucket on an hourly `scheduledTrigger` and live Jira issue/link events (`trigger`), persisting deduplicated insights and resolution timestamps in **Forge KVS** (`@forge/kvs`).
- **Evidence-Based Ask Rovo Agent (`EngiLens`)**: Five custom Rovo actions (`get-project-risks`, `find-related-context`, `get-requirement-evidence`, `summarize-blockers`, `get-new-risks`) gather factual evidence and return it to Rovo, which compares requirements against code, cites exact `ENG-*` keys, and states clearly when evidence is missing instead of guessing.
- **Native Forge UI Kit Views**:
  - **Jira Issue Panel (`jira:issuePanel`)**: Displays issue-level risk badges, evidence bullets, related Confluence pages, Bitbucket PRs, and a **Re-analyze** button.
  - **EngiLens Dashboard (`jira:projectPage`)**: Displays project risk counts, **New Since Last Scan**, a severity-sorted `DynamicTable` with clickable `ENG-*` links, and a **Run Scan Now** button.

---

## How We Built It

EngiLens is built 100% on **Atlassian Forge** using **Node.js 26**, **plain JavaScript**, **`@forge/react` (UI Kit)**, **`@forge/api`**, **`@forge/kvs`**, and **`@forge/resolver`**.

### 1. Cross-Tool Data Layer (`src/clients/`)
- **Jira** (`jira.js`): Queries issues and links via `POST /rest/api/3/search/jql` (using `nextPageToken` pagination) and `GET /rest/api/3/issue/{key}`, converting Atlassian Document Format (ADF) descriptions into plain text.
- **Confluence** (`confluence.js`): Uses Confluence REST API v2 (`/wiki/api/v2/spaces` and `/wiki/api/v2/spaces/{id}/pages?body-format=storage`) and strips storage XHTML into clean text.
- **Bitbucket** (`bitbucket.js`): Calls `https://api.bitbucket.org/2.0` via `fetch` with Forge external egress (`permissions.external.fetch.backend`) and an encrypted `BITBUCKET_TOKEN` environment variable (`forge variables set --encrypt BITBUCKET_TOKEN`).

### 2. Deterministic Rule-Based Analysis (`src/analysis/`)
All detection is deterministic and runs in plain JavaScript with zero external AI API calls:

- **Overdue Detection**: For every non-Done issue with a due date $d_{\text{due}}$, we compute days overdue against reference date $d_{\text{now}}$:
  $$\Delta t = \left\lfloor \frac{d_{\text{now}} - d_{\text{due}}}{86{,}400{,}000\text{ ms}} \right\rfloor$$
  Issues with $\Delta t > 0$ are flagged (`high` severity when $\Delta t \ge 7$ or priority is High/Highest; `medium` otherwise).
- **Transitive Blocker Chains**: We construct a directed graph $G = (V, E)$ where $(u, v) \in E$ means issue $u$ blocks issue $v$. For each unresolved blocker $u$, breadth-first search (with a visited set to guard against cycles) computes the downstream reachable set $R(u) \subseteq V \setminus \{u\}$, reporting $|R(u)|$ transitively blocked issues (for example, `ENG-11` transitively blocking `ENG-12` and `ENG-13`, so $|R(\text{ENG-11})| = 2$).
- **Unassigned High-Priority, Done-Without-Code & Doc Gaps**: Whole-token regex matching (`\bENG-12\b`) prevents `ENG-1` from falsely matching `ENG-12` across branch names, commit messages, PR titles, and Confluence pages.
- **Related Work & Evidence Bundles**: Combines direct `issueLinks`, shared keys in text, and meaningful summary token overlap $|T_a \cap T_b| \ge 2$ (after stop-word removal), while packaging raw Confluence lines, Jira descriptions, and PR descriptions for Rovo to compare.

### 3. Bounded Storage & Chunked Scans (`src/storage/` & `src/triggers/`)
To stay well within Forge's function timeout and `@forge/kvs` value size limit ($128\text{ KiB}$):
- Per-issue detectors process issues in chunks of $C = 25$.
- Each insight uses a deterministic key $\text{id} = \text{type} : \text{sortedKeys}$ to prevent duplicates, tracks `firstDetectedAt` / `lastSeenAt` / `resolvedAt`, and caps stored history ($N_{\max} = 100$ total, at most $20$ resolved entries).

---

## Challenges We Faced
1. **Jira Search API Deprecation**: Our initial JQL plan targeted `/rest/api/3/search`, which Atlassian deprecated (`CHANGE-2046`). Checking current docs early led us to migrate to `POST /rest/api/3/search/jql` with `nextPageToken` pagination.
2. **Cross-Account Bitbucket Access**: Because our Bitbucket workspace (`tanishq-shopeasy`) lives in a separate Atlassian account from our Jira/Confluence site, native `requestBitbucket` wasn't available. We solved this cleanly with Bitbucket Cloud REST API v2.0, manifest external fetch egress, and an encrypted `BITBUCKET_TOKEN` Forge variable.
3. **Separate Jira & Confluence Installations**: Confluence calls initially returned `403` even with `read:page:confluence` and `read:space:confluence` in `manifest.yml`—because Forge requires installing the app separately on both **Jira** and **Confluence** on the same site.
4. **No User Context in Background Triggers**: `scheduledTrigger` and Jira `trigger` functions run autonomously without a user session. Adding an `{ asApp = false }` option to our Jira and Confluence clients allowed Rovo/UI calls to use `api.asUser()` while background scans run safely via `api.asApp()`.
5. **Manifest Validation Constraints**: `forge lint` caught strict Forge schema rules—such as the 23-character limit on function keys, 255-character limit on action descriptions, `address:` syntax for `fetch.backend`, and the required `icon` property on `jira:issuePanel`.

---

## What We Learned
- **Rule-based detection + Rovo reasoning is a sweet spot**: Keeping detection deterministic in code makes results fast, testable (`8/8` local `node:test` unit tests), and predictable—while Rovo excels at comparing raw evidence and explaining mismatches (like `10s` vs `30s` on `ENG-12`) in plain English.
- **Always design for missing evidence**: Teaching the agent to explicitly report what is *unverified* or *missing* (e.g., `ENG-9` not existing, or PR #2 omitting retry/idempotency details) builds far more trust than letting an LLM guess.
- **Graceful degradation matters**: Returning empty arrays plus clear source warnings ensures a token or permission issue in one tool never crashes the rest of the intelligence pipeline.

---

## What's Next
- Exposing multi-project, Confluence space, and Bitbucket repository settings directly inside the **EngiLens Dashboard** UI (backed by the existing `saveConfig` KVS helper).
- Adding webhook-driven Confluence and Bitbucket triggers for instant re-analysis when docs or PRs change.
