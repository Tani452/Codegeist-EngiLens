# EngiLens — First-Time Install & Test Script

This guide walks a first-time installer through deploying, configuring, installing, and verifying **EngiLens** on a fresh Atlassian Cloud site (Jira + Confluence + Bitbucket).

---

## Prerequisites
- **Node.js** 22+ (tested on Node 26)
- **Atlassian Forge CLI** installed (`npm install -g @forge/cli`) and logged in (`forge login`)
- A Jira project (default: `ENG`), a Confluence space (default: `Engineering`), and a Bitbucket Cloud repository (default: `tanishq-shopeasy/shopeasy-backend`)

---

## Step 1: Install Dependencies & Lint
Run from inside the `qwerty/` app directory:
```powershell
cd qwerty
npm install
forge lint
```
Expected: `No issues found.`

Run the unit tests:
```powershell
node --test tests/analysis.test.js
```
Expected: `8` tests pass, `0` fail.

---

## Step 2: Set the Encrypted Bitbucket Token
1. In Bitbucket, open your repository → **Repository settings** → **Access tokens** → **Create Repository Access Token** with **Repositories: Read** and **Pull requests: Read**.
2. Store the token securely in Forge (never commit it to code):
   ```powershell
   forge variables set --encrypt BITBUCKET_TOKEN
   ```
   Paste the token when prompted. *(If using a Bitbucket App Password instead, enter `username:app_password`.)*

---

## Step 3: Deploy the App
```powershell
forge deploy
```
*(If deploying for the first time with new scopes/egress on a fresh environment, Forge may prompt or ask for `--approve MAJOR_VERSION_RULE`.)*

---

## Step 4: Install on Both Jira and Confluence
In Forge, Jira and Confluence are separate product installations on the same site. Run `forge install` twice:

1. **Install on Jira**:
   ```powershell
   forge install
   ```
   - Product: **Jira**
   - Site URL: `your-site.atlassian.net`
   - Confirm scopes & external egress (`api.bitbucket.org`): `y`

2. **Install on Confluence**:
   ```powershell
   forge install
   ```
   - Product: **Confluence**
   - Site URL: `your-site.atlassian.net`
   - Confirm scopes: `y`

Verify both installations:
```powershell
forge install list
```

---

## Step 5: End-to-End Verification Checklist

### A. Ask Rovo (`EngiLens`)
1. Open Jira → click **Ask Rovo** → select **EngiLens** → start a **New chat**.
2. Test each prompt:
   - *"What could delay the project?"* → Expect overdue issues, blocker chains, unassigned high-priority items, and Done-without-code items with exact `ENG-*` keys.
   - *"Summarize blockers in ENG"* → Expect blocker chains with transitive downstream counts.
   - *"Does ENG-12 match its requirement?"* → Expect side-by-side comparison of Confluence requirement lines, Jira description, and Bitbucket PRs, explaining any mismatch.
   - *"What is related to ENG-11?"* → Expect linked Jira issues, Confluence pages, and Bitbucket PRs/branches/commits.
   - *"Does ENG-9 match its requirement?"* → Expect EngiLens to state clearly that `ENG-9` is missing instead of guessing.

### B. Jira Issue Panel (`jira:issuePanel`)
1. Open an issue (e.g., `ENG-12`).
2. Click the **4-squares Apps icon** below the issue title → select **EngiLens** (scroll down under *Linked work items* if already open).
3. Verify risk badges, related Confluence pages, related Bitbucket PRs, and the **Re-analyze** button.

### C. Jira Project Page (`jira:projectPage`)
1. Open the `ENG` project in the left sidebar (**Spaces → Recent → Engineering Demo**).
2. Open **EngiLens Dashboard** from the project navigation.
3. Click **Run Scan Now** and verify risk counts, the **New Since Last Scan** list, and the **Top Project Risks** table with clickable `ENG-*` links.

### D. Proactive Triggers & Logs
1. Edit any `ENG` issue (e.g., update description on `ENG-12`).
2. Run `forge logs -n 20` inside `qwerty/` and verify `[EngiLens Event]` appears (and `[EngiLens Scan]` appears ~5 minutes after deploy).
