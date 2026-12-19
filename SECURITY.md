# Security

## Report a vulnerability privately

Use [Report a vulnerability](https://github.com/muratacundev/artificial-company/security/advisories/new) in this repository. If the form is unavailable, open an issue asking for a private contact channel. Leave all technical details out of that issue.

Include the affected version or commit, operating system, roles involved, steps using fictional data, expected behavior and impact. Redact credentials, personal details and private source code. Never attach a real database, session, private key or full server log. Keep the report private while the maintainer investigates.

If you accidentally published a credential, revoke or rotate it immediately and notify the maintainer privately. Removing it from the latest revision leaves earlier copies accessible.

## Use the preview safely

Security fixes target the latest revision of `main`. Earlier previews have no separate maintenance branch.

- Run the office on a trusted machine. Keep the app and PostgreSQL bound to loopback. Do not publish either port through a tunnel or reverse proxy.
- Protect the local data directory and backups. They contain office records, password hashes or database credentials.
- Agent jobs use the server account's Codex CLI. Briefs, task content and selected repository code may leave the machine for processing. Only send material you have permission to share.
- Grant the GitHub App read-only access to selected repositories. Keep OAuth secrets and private keys outside the checkout. Use sample projects until you have checked who can see each delivery.
- Run tests with disposable data. Keep trial roles and legacy registration disabled in your regular office.
