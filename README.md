# Artificial Company

**0.5.1 · Early Preview** · Windows · English / Türkçe · [Source-available](LICENSE.md)

Give a Codex manager a brief, watch a developer pass the file to a tester, and open the delivery at your desk. Artificial Company brings people and Codex agents into one local office.

![Four agents face each other at a square table, with two pairs of employee desks below the shared worktable](docs/office.png)

[Download the 42-second demo (WebM, 1 MB)](https://raw.githubusercontent.com/muratacundev/artificial-company/main/docs/brief-to-delivery.webm) · [Start on Windows](#run-on-windows) · [Try a human task](#try-it-with-two-accounts) · [Send an agent brief](#get-your-first-agent-delivery)

The demo shows the actual interface with sample accounts and simulated agent responses. The manager receives a request for a three-step welcome guide, delegates the draft and returns it for review.

## What you can try

| Goal | Where to start |
| --- | --- |
| Assign work to a teammate, ask for changes and approve a revision | [Team and My tasks](#try-it-with-two-accounts) |
| Follow an agent handoff and inspect model calls, elapsed time and reported tokens | [Project agent jobs](#get-your-first-agent-delivery) |
| Share text jobs with selected employees | [Company roster and My tasks](#share-text-jobs) |
| Check a finding against a current file or line range | [Read-only GitHub reviews](#github-repository-reviews) |
| Recover your office in a separate local instance | [Backup and restore](#back-up-and-restore-the-local-office) |

## Privacy and preview limits

The Windows launcher serves the office on your computer. Keep it on loopback and use sample data first. Human tasks work without GitHub or Codex. Agent briefs and selected repository content can be sent to a model through the local Codex CLI and count toward your account usage.

The automated suite simulates external integrations. A separate live Codex CLI check completed a manager-to-developer-to-tester handoff in a sample project. Live GitHub reviews still need end-to-end validation. Project switching currently applies to agent jobs. Human tasks stay on the original project. See [security guidance](SECURITY.md) before connecting a repository.

## Run on Windows

Install JDK 17 or later, Maven, Node.js 22.12 or later, and the PostgreSQL server tools. Make sure `java`, `mvn`, `node` and `npm` are on your `PATH`. The launcher finds PostgreSQL in its standard Windows installation directory or on `PATH`.

1. [Download and extract the project](https://github.com/muratacundev/artificial-company/archive/refs/heads/main.zip) or clone the repository. Double-click **Start.cmd** in the project folder. The first launch downloads dependencies and builds the app, so it needs an internet connection.
2. When the console shows `Started ArtificialCompanyApplication`, open the [local office](http://127.0.0.1:8080).
3. Keep the console open while you use the app. Press **Ctrl+C** there to stop it. The next time you run the launcher, choose **Sign in** to use your existing account.

The web interface opens in English. Choose **Türkçe** from **Language** on the sign-in screen or under **Settings** in your avatar menu. Your browser remembers the setting. **Settings** also has **Sign out**. Task descriptions, submissions and review notes stay in the language they were written in.

To build the JAR from a fresh copy, run `npm.cmd ci`, then `npm.cmd run build`, then `mvn.cmd package` in the project folder. Maven includes the generated `web/dist` directory in the JAR. The launcher handles these steps automatically. The app generates its avatars in the browser.

## Get your first agent delivery

1. Create a company with your email address, save your profile and sign in to the Codex CLI on the computer running the office. GitHub is optional.
2. Select the shared worktable and open **Company roster**. Enter model identifiers available in your CLI account for the manager and at least one developer or tester. Save the roster and choose a project.
3. Open **Project agent jobs**. Check the project name and manager, then send a brief such as “Draft a three-step onboarding checklist and ask the tester to check it for missing steps.” Ordinary briefs produce text in isolated workspaces. They do not edit your project files.
4. Open the result to see the delivery, model calls and elapsed model time across the job and its subtasks. Reported input tokens include the cached portion. A dash means a count is unavailable. **Cancel job** stops pending work and keeps completed deliveries. A normal brief allows up to eight calls. Each call has a two-minute timeout.

All projects share one company team. Choose a project in **Company roster** to see its agent jobs and history in the current tab. Human tasks stay on the account’s original project. The eight seats at the shared table belong to the company. Selecting a worker in the seating form uses no model calls.

### Share text jobs

In **Company roster**, select a project and find **Text job access**. Choose **Grant access** beside an employee. Each change takes effect immediately for that project. New projects start with no readers. Employees can follow activity and status in their home office without this permission.

The employee can open **My tasks → Shared text jobs**, select a project and open a job, even after the robot leaves. Access covers the instructions and deliveries of all text briefs created in that project from version 0.5.1 onward, including earlier briefs from this version, subtasks and handoffs. Keep sensitive content out of shared briefs. Human task assignments stay in the original project.

Only the owner can read older unclassified jobs, GitHub reviews, follow-up findings, source paths and model usage. **Revoke access** blocks further reads. The employee’s open job closes on the next refresh. Copies already read or saved remain with the reader.

## Optional GitHub setup

New company owners enter the office after saving their profile. To connect GitHub at any time, open **Company setup** from **Settings**. Configure a GitHub OAuth app on the server before the first owner connects. For the default local installation, use `http://127.0.0.1:8080` for the homepage and `http://127.0.0.1:8080/api/company/github/callback` for the callback. Use the same hostname and port in the browser. [Create a GitHub OAuth app](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/creating-an-oauth-app)

Set `AC_GITHUB_CLIENT_ID`, `AC_GITHUB_CLIENT_SECRET` and `AC_GITHUB_CALLBACK_URL` in the server environment, then start or restart **Start.cmd**. Keep the client secret on the server. The owner can connect a personal GitHub account or enter an organization name and authorize as an active administrator of that organization. The app saves the verified account ID and login.

In **Company setup**, **Check Codex CLI** checks the local login under the operating-system account running the server. The `codex` executable must be available to that process. Open **Company roster** at the shared worktable to configure the team. Enter one model per line for each role. If you list several managers, the first one receives new briefs. Saving changes the team for all existing and future projects.

## Try it with two accounts

Open a regular browser window for the owner and a private window or another browser for the employee. Two regular tabs share a session.

| Step | Account | What to do |
| --- | --- | --- |
| 1 | Owner | Enter your company and project names, full name, email and a password of at least eight characters. Select **Create company** and save your profile to enter the office. Existing prototype accounts can still sign in with their username. |
| 2 | Owner | Open the shared worktable, choose **Team**, select **Add employee** and create a login for Alex. Close the board, select Alex’s avatar at the blue desk and choose **Assign task**. Enter “Edit the welcome message,” choose a due date, and enter starting points and a short scoring rationale, such as 5 points for drafting and reviewing the message. |
| 3 | Employee | Open the same [local address](http://127.0.0.1:8080) in the private window. Select **Sign in** and use Alex’s login. Open the shared worktable, select the task, then select **Start task**. Enter “The first draft is ready” under **Submission evidence**, then select **Submit work**. |
| 4 | Owner | Open the task. Enter “Please include a link to the final draft” under **Review notes**, then select **Request changes**. |
| 5 | Employee | Read the review note, add a link as your submission evidence and select **Submit work** again. |
| 6 | Owner | Enter a review note and select **Approve**. Refresh both windows and reopen the task. Both accounts see **Approved** and the history from assignment through approval. |

After signing in, the office fills the browser window. Select the oval shared worktable to open **My tasks**. Switch to **Help board**, **Performance**, or **Team** from the same board. When you close and reopen the board, it starts on **My tasks**. Look for Alex’s name above the chair and the project color on the notebook. As the task moves from **Assigned** to **In review**, **Changes requested** and **Approved**, the desk and the task card update together. Hover over, focus or select the avatar to read its task status. When Alex has several tasks, the avatar shows a count for each status. The owner can inspect everyone’s work on the project. Employees can inspect their own work.

The owner sits at the lower-right desk. Four individual desks face each other in pairs below the shared worktable. Additional employees and agents can sit at the shared worktable.

Choose a **Reviewer** when creating a task. While the submission is in review, the selected reviewer and the owner can each inspect it, approve it or request changes. Employees cannot review their own work. Changing a default reviewer in **Team settings** leaves existing assignments intact.

An employee can request help from their task card. Colleagues can offer help on the **Help board**, and the requester can accept offers there. The project team sees the summary and offers. When several available helpers are accepted on one request, their avatars gather at the requester’s desk. After approving the task, the owner can verify an accepted contribution and record points and a rationale. Each helper earns those points once per task. The requester keeps the task’s starting score.

The **Performance** page shows points from approved tasks and verified contributions. Coworkers can see the points and a short category label. The task title and rationale follow the task’s existing access permissions. An employee can request a score review there, see the owner’s decision, and appeal it. Each decision and its rationale stays in the review history.

For a local appeal trial, set `AC_TRIAL_APPEAL_REVIEWER` to a separate employee account’s username before running `Start.cmd`. The trial reviewer can resolve appealed reviews in their own company and project. Use a dedicated account with sample data for this trial.

## Agents

Sign in to the local Codex CLI, then open the shared worktable as the company owner. In **Company roster**, configure the team and select the project for your brief. Open **Project agent jobs**, enter a text brief, and select **Send to manager**. The manager chooses the first worker from the company roster. Workers can delegate to a child job or hand work to a successor from the same roster. Open the job from the same panel to follow progress and read its text deliverable or failure. The manager can also add a named Codex developer through a brief. The new developer appears in **Company roster** and can receive work from any project in the company.

Agents appear on the square desk as soon as they join the company. Agents assigned to the shared worktable appear at their reserved seats. When a job starts, a robot enters through the door in the middle of the left wall, collects a file at its caller’s desk and takes an open spot on the square agent table. After completion it carries the file to the recipient, which can be another agent. After one minute without work, the robot visits the upper-right lounge to recharge or refill water. After five idle minutes it leaves through the same door and its avatar reappears at the desk. When plugin metadata is available for a job, the owner sees it with the robot or station.

When upgrading an existing office, the app combines matching role, model and name entries across projects. Multiple copies in a single project remain separate. If the old projects used different managers, check the order in **Company roster** before sending a brief. Job history, deliveries and text access remain specific to each project.

In legacy prototype offices, select the sub-agent table in the left workspace to open **Agents**. Employees can request an agent there. The company owner and active weekly managers can grant or revoke creation permission and approve or reject pending requests from the same desk. Employees with creation permission can create their own agents directly. Requests from a parent agent always require their own approval. A pending or rejected request occupies no personal desk.

An assigned agent can draft a submission summary from the task card. The local draft uses an excerpt from the latest submission and records its task version. When several agents have drafted summaries for the same submission, use **Saved drafts** on the task card to switch between them. Drafting runs without an external service.

### GitHub repository reviews

Connect the company's GitHub account in **Settings → Company setup**. Register a GitHub App with **Contents** set to **Read-only** and install it on the same GitHub account or organization. Select the repositories that the office may review. Public and private repositories can be included. [GitHub App permissions](https://docs.github.com/en/apps/creating-github-apps/registering-a-github-app/choosing-permissions-for-a-github-app)

For the local server, set `AC_GITHUB_APP_ID` to the app's numeric ID and `AC_GITHUB_APP_PRIVATE_KEY_FILE` to the path of its private key file. Keep that file outside the repository. Restart `Start.cmd` to load the app settings. Open **Project agent jobs** at the shared worktable, select **Find GitHub repositories**, choose a repository, and select **Review repository**. Reopen the delivered job to see the findings by file.

The GitHub App reads the default branch. In **Files or line ranges**, enter one relative path per line, for example `web/app.js:1-80` or `src/main/resources/schema.sql:1-40`. Ranges include both endpoints. Choose each file once. Leave the field empty for all supported files in a small repository.

The snapshot sent to Codex is limited to 20 supported UTF-8 files and 18,000 bytes including paths. A selection that exceeds the limit fails before the model runs. The repository tree and each blob response also have a 1 MB limit. Open the source details to see the commit and scope. A follow-up checks the same path and range on the current default branch, which may have changed since the original review.

## Weekly roles (local trial)

The `AC_TRIAL_WEEKLY_ROLES` switch is off by default. The local trial uses the previous Monday–Sunday week in Istanbul. For example, points earned from Monday, November 16 through Sunday, November 22, 2026 determine the roles for November 23–29. Approved work and verified contributions earn points in that period. The two highest eligible scores earn weekly roles, with a lottery for ties. Employees can opt out on the **Team** page.

An active weekly manager can review submitted tasks in their project and publish one of the shared seating presets from their avatar menu, even when the office has no reserved weekly manager seats. When both publish during their active terms, the first manager’s choice applies to the office. If only the second manager publishes, their choice applies. Until an active manager publishes, the office uses the active first manager’s most recently published preset from an earlier term in that project. If there is no such preset, the office uses the classic appearance.

## Local data

The launcher reuses `%LOCALAPPDATA%\ArtificialCompany\prototype-01`, including existing 0.1 accounts and tasks. Existing offices start with no reserved weekly manager seats on upgrade. The database listens on port `55432` and the web server on `8080`, both on `127.0.0.1`. Account passwords are stored as salted hashes.

If you set `-DataRoot`, choose a directory outside the project. It contains the database records and the password that the launcher generates for PostgreSQL.

Use the same `-DataRoot` and `-DbPort` for the launcher and data commands when you work with a custom local instance. If the command reports that PostgreSQL does not match `DataRoot`, check the directory and port together before retrying.

## Back up and restore the local office

With the office running, save an archive to a new file in an existing directory outside the repository and the PostgreSQL data directory. The archive contains office data and password hashes. Keep it with your private backups.

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\office-data.ps1 -Action Backup -Archive "C:\OfficeBackups\office.dump"
```

To check recovery, stop the source office and start a separate local instance with a fresh data directory. While that instance is running, restore the archive to a new database name.

If the backup file or restore database already exists, the command stops and leaves it in place. Choose an unused filename or database name before retrying.

If the restore fails after creating the destination database, PostgreSQL rolls back the imported changes and leaves the new database in place. Retry with a readable archive and another unused database name.

```powershell
.\Start.cmd -Port 18082 -DbPort 55434 -DataRoot "$env:LOCALAPPDATA\ArtificialCompany\recovery-test"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\office-data.ps1 -Action Restore -Archive "C:\OfficeBackups\office.dump" -DbPort 55434 -DataRoot "$env:LOCALAPPDATA\ArtificialCompany\recovery-test" -Database restored_office
```

Run the restore command in a second PowerShell window. Then stop the recovery instance and restart it with the restored database. Sign in with an existing office account and check a task’s history.

```powershell
.\Start.cmd -Port 18082 -DbPort 55434 -DataRoot "$env:LOCALAPPDATA\ArtificialCompany\recovery-test" -Database restored_office
```

## Pilot rehearsal

Use a separate office with a company owner, an employee and a helper. Use a separate employee account for the appeal reviewer when exercising the appeal trial.

1. Assign a representative task with a starting score and rationale. Have the employee ask for help and accept an offer.
2. Return the first submission with a reason, then approve the revision. Verify the helper’s contribution and check that another coworker sees the points and category label according to their project permissions.
3. Submit a score appeal and check the corrected score alongside the original decision. If weekly roles are enabled for the rehearsal, observe one weekly change and confirm that the current office appearance and permissions follow the active terms.
4. Restore the backup in a separate instance and compare the task history with the source office.

The sample rehearsal can also run from the command line. Start a fresh instance with weekly roles enabled and a new reviewer username.

```powershell
$env:AC_TRIAL_WEEKLY_ROLES = 'true'
$env:AC_TRIAL_APPEAL_REVIEWER = 'pilot_review_sample'
$env:AC_ALLOW_LEGACY_REGISTRATION = 'true'
.\Start.cmd -Port 18083 -DbPort 55435 -DataRoot "$env:LOCALAPPDATA\ArtificialCompany\pilot-rehearsal"
```

In a second PowerShell window, run the following against that same instance. Set `AC_TEST_PSQL` to the path to `psql.exe` if it is missing from `PATH`.

```powershell
$env:AC_TEST_URL = 'http://127.0.0.1:18083'
$env:AC_TEST_DB_PORT = '55435'
$env:AC_TEST_APPEAL_REVIEWER = 'pilot_review_sample'
$previousPassword = $env:PGPASSWORD
$env:PGPASSWORD = (Get-Content -Raw "$env:LOCALAPPDATA\ArtificialCompany\pilot-rehearsal\db-password").Trim()
try { npm.cmd run test:pilot } finally { $env:PGPASSWORD = $previousPassword }
```

The rehearsal creates sample accounts and simulates the end of a weekly term in the test database. Use a fresh reviewer username on each run.

## Protect local commits and pushes

On Windows x64, run `npm.cmd run secrets:install` from the project root after cloning and again after hook updates. The installer downloads [Gitleaks 8.30.1](https://github.com/gitleaks/gitleaks/releases/tag/v8.30.1) when needed and checks both SHA-256 digests. It installs copies under the repository's Git hooks directory. It leaves custom hooks and configured hook paths alone. To protect another local checkout, pass its root as the last argument, for example `npm.cmd run secrets:install -- ../another-checkout`.

The checks run offline on staged changes, commit messages and pushes. Push checks cover every outgoing commit, including earlier versions subsequently deleted, and annotated tag messages. When a branch has no known remote base, the check covers its reachable history. Run `npm.cmd run secrets:check` for a manual staged check. Run `npm.cmd run test:secrets` for integration tests with temporary local repositories.

If blocked, remove the value from all affected commits before retrying. Keep credentials outside Git and use placeholders in examples. Local hooks can miss sensitive content, particularly in images and binary files. Review the staged changes and outgoing commits yourself. Each clone needs its own installation.

## Clean up old builds

Stop the office before cleaning. Run `npm.cmd run clean` to preview the files and total size. Run `npm.cmd run clean -- --apply` to remove older numbered Artificial Company JARs and their `.jar.original` files from `target/`, plus recognized files in the old `.local/npm-cache/`. The launcher now uses npm's configured cache. The command preserves the current build, installed dependencies, office databases and unrelated files.

Maven refreshes `target/classes/static/assets/` before copying the web build. Keep your own files outside that generated directory. Avoid deleting all of `target/` on older checkouts until you have moved any local test data you want to keep.

## Run the tests

For full verification on Windows, install the dependencies with `npm.cmd ci` and run `npm.cmd run verify` with Chrome installed. The script builds the app, compares the JAR's web assets with `web/dist/assets/`, runs Java and PostgreSQL tests, checks the office and browser flows, and runs the pilot with separate data. The browser screenshots and database cluster use temporary directories outside the checkout and are removed after testing. No live GitHub account or model call is required.

For focused checks use these commands.

- `mvn test` runs the Java tests. PostgreSQL job tests require `AC_JOB_TEST_DB_URL`, `AC_JOB_TEST_DB_USER` and `AC_JOB_TEST_DB_PASSWORD`. Without the URL they are skipped. The full verification script sets these variables.
- `npm run build` followed by `npm test` runs layout, Windows launcher and setup tests.
- `npm run test:office` checks office layouts, file movement and agent job phases.
- `npm run build` followed by `node --test --test-name-pattern "the project worktable sends" tests/browser.mjs` checks the brief, job progress and result in Chrome with simulated agent job responses.
- `npm run build` followed by `node --test tests/company-setup-browser.mjs` checks the setup guide in Chrome using a simulated OAuth redirect.
- `node --test tests/start-local.test.mjs` checks the Windows launcher’s data-directory protection.

Each browser test creates its own sessions. To rerun just the project access check against a separate test office, use `node --test --test-name-pattern "the owner grants and revokes" tests/browser.mjs`.

The API and browser tests create company, employee and task records. Start a separate instance for them from the project folder.

```powershell
$env:AC_ALLOW_LEGACY_REGISTRATION = 'true'
.\Start.cmd -Port 18081 -DbPort 55433 -DataRoot "$env:LOCALAPPDATA\ArtificialCompany\acceptance-tests"
```

Once the server has started, open another PowerShell window in the project folder and run both suites.

To exercise a resolved appeal in the API suite, start the test instance with `AC_TRIAL_APPEAL_REVIEWER` set to a fresh test username. Set `AC_TEST_APPEAL_REVIEWER` to the same username in the shell running the API suite. The suite creates that account.


```powershell
npm.cmd run test:api
npm.cmd run test:browser
```

The browser test uses Chrome. If Chrome is installed in a different location, set `CHROME_PATH` to the full path to its executable. When you’re done, press **Ctrl+C** in the server console.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for the development setup, checks and pull request guidelines. Report vulnerabilities [privately](SECURITY.md).

## License

Artificial Company is source-available under the [Sustainable Use License 1.0](LICENSE.md). You can use and modify it for personal, non-commercial or internal business purposes. For example, an agency can use the office internally to prepare paid work for clients.

You may share the software or a modified version with others only free of charge and for non-commercial purposes. Include the license, preserve the notices and clearly identify any modifications. Selling copies or charging customers for access to a hosted office requires separate permission from the rights holders.

Third-party components retain their own licenses. The web build and JAR include the license texts for Three.js and DM Sans. See [visual assets and branding](ASSETS.md) for details.
