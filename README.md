# EngiLens — AI Engineering Intelligence Agent

**Built for Atlassian Codegeist 2026** on **Atlassian Forge** (Node.js + plain JavaScript + Forge UI Kit + Rovo).

EngiLens connects **Jira**, **Confluence**, and **Bitbucket** to proactively detect delivery blockers, cross-tool relationships, and requirement-vs-implementation mismatches—without using any external LLM APIs.

---

## The Problem
Engineering context is fragmented across three tools:
- **Jira** holds tasks, due dates, priorities, assignees, and blocker links.
- **Confluence** holds architecture decisions and functional requirements.
- **Bitbucket** holds branches, commits, and pull requests.

When a requirement changes in Confluence or a PR diverges from the spec, teams often discover the mismatch, hidden blocker chain, or missing documentation too late—after code is already written or sprints slip.

---

## The Solution
EngiLens combines **deterministic, rule-based JavaScript detectors** with **Atlassian Rovo** natural-language reasoning:
1. **Proactive Risk Detection**: Scans Jira, Confluence, and Bitbucket on an hourly schedule (`scheduledTrigger`) and on live Jira issue events (`trigger`), saving deduplicated insights and resolution history in **Forge KVS** (`@forge/kvs`).
2. **Evidence-Based Rovo Agent**: Forge actions collect factual evidence (issue descriptions, Confluence requirement lines, PR titles/descriptions) and return it to **EngiLens** in Ask Rovo, which compares requirements against implementation, cites exact `ENG-*` keys, and states clearly when evidence is missing instead of guessing.
3. **In-Context Forge UI Kit Views**:
   - **Jira Issue Panel** (`jira:issuePanel`): Shows issue-specific risk badges, evidence, related Confluence pages, Bitbucket PRs, and a **Re-analyze** button.
   - **Jira Project Page** (`jira:projectPage` — *EngiLens Dashboard*): Shows project-wide risk counts, **New Since Last Scan**, a severity-sorted risk table with clickable issue links, and a **Run Scan Now** button.

---

## Architecture

```mermaid
flowchart LR
    subgraph Sources["Data sources"]
        J["Jira<br/>issues, links, due dates"]
        C["Confluence<br/>requirements, design pages"]
        B["Bitbucket<br/>branches, commits, PRs"]
    end

    subgraph Forge["EngiLens (Atlassian Forge app)"]
        T["Scheduled trigger<br/>+ Jira issue events"]
        D["Rule-based detectors<br/>overdue, blocker chains,<br/>unassigned, Done without code,<br/>documentation gaps"]
        K[("Forge storage<br/>saved insights")]
        A["Forge actions<br/>risks, related context,<br/>requirement evidence"]
    end

    subgraph UI["Where users see it"]
        R["Rovo agent<br/>EngiLens chat"]
        P["Jira issue panel"]
        H["Project dashboard"]
    end

    J --> D
    C --> D
    B -->|"REST API + encrypted token"| D
    T --> D
    D --> K
    K --> H
    K --> P
    D --> A
    A --> R
```

---

## Forge Modules Used (`qwerty/manifest.yml`)
| Module | Key | Purpose |
| --- | --- | --- |
| `rovo:agent` | `engilens-agent` | **EngiLens** assistant in Ask Rovo with evidence-citing & no-guessing prompt |
| `action` | `get-project-risks`, `find-related-context`, `get-requirement-evidence`, `summarize-blockers`, `get-new-risks` | Rovo-callable actions backed by rule-based detectors and KVS |
| `jira:issuePanel` | `engilens-issue-panel` | Native UI Kit panel inside Jira issues (`src/frontend/issuePanel.jsx`) |
| `jira:projectPage` | `engilens-project-page` | Native UI Kit **EngiLens Dashboard** in Jira projects (`src/frontend/projectPage.jsx`) |
| `scheduledTrigger` | `engilens-hourly-scan` | Hourly background scan (`interval: hour`) storing insights in KVS |
| `trigger` | `engilens-jira-events` | Re-analyzes single issues on `avi:jira:created:issue`, `avi:jira:updated:issue`, and `avi:jira:created:issuelink` |
| `function` & `resources` | `uiResolverFn`, `risksFn`, etc. | Backend Node.js 26 handlers and UI Kit JSX bundles |

---

## How Jira, Confluence, Bitbucket, and Rovo Connect
- **Jira**: Queried via `@forge/api` (`POST /rest/api/3/search/jql` with `nextPageToken` pagination and `GET /rest/api/3/issue/{key}`) using scope `read:jira-work`. Uses `asUser()` in Rovo/UI and `asApp()` in background triggers.
- **Confluence**: Queried via `@forge/api` REST API v2 (`/wiki/api/v2/spaces` and `/wiki/api/v2/spaces/{id}/pages?body-format=storage`) using `read:space:confluence` and `read:page:confluence`. Storage XHTML is converted to plain text.
- **Bitbucket**: Because the Bitbucket workspace (`tanishq-shopeasy`) is in a separate Atlassian account, `src/clients/bitbucket.js` calls `https://api.bitbucket.org/2.0` via `fetch` using Forge external egress (`permissions.external.fetch.backend`) and an encrypted `BITBUCKET_TOKEN` environment variable (`forge variables set --encrypt BITBUCKET_TOKEN`).
- **Rovo**: Actions return concise, structured factual evidence. Rovo compares Confluence/Jira requirements against Bitbucket PRs/commits and explains mismatches in plain language.

---

## Setup & Installation
See [INSTALL_AND_TEST.md](./INSTALL_AND_TEST.md) for the complete step-by-step guide:
1. `cd qwerty && npm install && forge lint`
2. Set your Bitbucket token: `forge variables set --encrypt BITBUCKET_TOKEN`
3. Deploy: `forge deploy`
4. Install on **both** Jira and Confluence on your site: `forge install`
5. Run unit tests locally: `node --test tests/analysis.test.js` (`8` tests passing)

---

## Demo Scenarios Verified
- **Blocker Chain (`ENG-11 → ENG-12 → ENG-13`)**: Detects unresolved blocker `ENG-11` transitively blocking `2` downstream issues.
- **Overdue Work (`ENG-4`, `ENG-11`, `ENG-12`, `ENG-18`)**: Flags non-Done issues with past due dates.
- **Unassigned High-Priority (`ENG-5`, `ENG-14`)**: Flags unassigned High/Highest-priority open issues.
- **Done Without Code (`ENG-6`, `ENG-17`)**: Flags Done issues with no matching Bitbucket branch, commit, or PR.
- **Requirement vs. Implementation Mismatch (`ENG-12`)**: EngiLens compares `REQ-PAY-1` / *Architecture Decision: Payments* (`10s` timeout, `1` retry, idempotency keys) against Bitbucket PR #2 / commit `52bf5c5` (`30s` timeout) and flags the `10s vs 30s` mismatch plus unverified fields.

---

## Limitations & Future Work
### Current Limitations
- Cross-tool linking relies on Jira issue keys (e.g., `ENG-12`) appearing in Confluence page text and Bitbucket branch names, commit messages, or PR titles.
- Bitbucket integration reads a single configured workspace/repo (`tanishq-shopeasy/shopeasy-backend`) via `BITBUCKET_TOKEN`.
- Forge `scheduledTrigger` runs on an hourly cadence distributed by the platform rather than at exact wall-clock minutes.

### Future Work
- Support configuring multiple Jira projects, Confluence spaces, and Bitbucket repositories in the **EngiLens Dashboard** UI (backed by the existing `saveConfig` KVS helper).
- Add Confluence/Bitbucket webhook support for instant documentation-change scans.
- Export risk summaries to Slack or Jira comments on user confirmation.
