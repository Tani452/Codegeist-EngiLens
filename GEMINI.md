# EngiLens — Project Rules & Context

## Overview
**EngiLens** is an AI Engineering Intelligence Agent built for **Atlassian Codegeist 2026**.
It connects **Jira** (issues), **Confluence** (docs), and **Bitbucket** (code) to proactively detect blockers, related work, and requirement-vs-implementation mismatches. It exposes insights through a **Rovo agent**, a **Jira issue panel**, and a **Jira project page**.

## Hard Rules
1. **Atlassian Forge Only**: Use official docs at `developer.atlassian.com/platform/forge`. Always verify current docs before writing or editing `manifest.yml` (syntax changes frequently). Always run `forge lint` after manifest edits.
2. **No Forge LLM Module or External AI APIs**: Do NOT use the Forge LLM module or any paid/external AI API. All detection in code is **rule-based**. The **Rovo agent** performs the natural-language reasoning: Forge actions gather evidence (issue text, Confluence text, PR titles/descriptions) and return it to the agent to compare and explain.
3. **Storage**: Use **Forge KVS (`@forge/kvs`)** for saving insights.
4. **Tech Stack**: Node.js, plain JavaScript (no TypeScript, no heavy frameworks). UI must use **Forge UI Kit**.
5. **Code Quality & Security**: Never hardcode secrets or tokens. Keep code small, well-commented, and modular under `src/`.
6. **Interactive CLI Commands**: The user runs interactive Forge CLI commands (`forge login`, `forge create`, `forge deploy`, `forge install`, `forge variables`) themselves. Always give exact commands and what to answer at prompts.
7. **Beginner-Friendly & Verification**: Explain every newly created file in 1–2 lines. Provide a short test checklist after each phase.

## Environment & Test Data Context
- **Jira Space Key**: `ENG`
  - Existing issues: `ENG-1` to `ENG-7` and `ENG-11` to `ENG-25` (`ENG-8`, `ENG-9`, `ENG-10` do not exist).
- **Confluence Space**: `"Engineering"`
  - Pages: `"ShopEasy Requirements"`, `"API Design"`, `"Architecture Decision: Payments"`.
- **Bitbucket**:
  - Workspace: `tanishq-shopeasy`
  - Repository: `shopeasy-backend`
- **Cross-linking**: Jira issue keys appear in Confluence page text, Bitbucket commit messages, branch names, and PR titles.
