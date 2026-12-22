# EngiLens Privacy Policy

EngiLens is a hackathon project for Atlassian Codegeist 2026.

- It reads Jira issues, Confluence pages, and Bitbucket repository data from the configured site and workspace, only to analyze engineering risks and surface cross-tool context.
- It stores analysis results (risk findings, scan timestamps, and non-personal scan configuration) in Atlassian Forge storage (`@forge/kvs`) within the installed site. It does not store user names, account IDs, or email addresses in Forge storage.
- It does not sell or share data with third parties. Bitbucket data is requested directly from the Bitbucket Cloud REST API (`api.bitbucket.org`) using an encrypted token configured by the installer (`BITBUCKET_TOKEN`).
- Uninstalling the app removes the data held by Forge for that installation.

Contact: [Your Email or GitHub Profile URL]
