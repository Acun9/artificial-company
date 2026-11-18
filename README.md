# Artificial Company 0.1

Artificial Company is a shared office for managing project tasks. A company owner adds an employee and assigns a task. The employee submits work as text or a link. The owner can approve it or request changes. Both people can see what happened, who took each action and when.

## Run on Windows

Install JDK 17 or later, Maven, Node.js 22.12 or later, and the PostgreSQL server tools. Make sure `java`, `mvn`, `node` and `npm` are on your `PATH`. The launcher finds PostgreSQL in its standard Windows installation directory or on `PATH`.

1. Double-click **Start.cmd** in the project folder. The first launch downloads dependencies and builds the app, so it needs an internet connection.
2. When the console shows `Started ArtificialCompanyApplication`, open the [local office](http://127.0.0.1:8080).
3. Keep the console open while you use the app. Press **Ctrl+C** there to stop it. The next time you run the launcher, choose **Sign in** to use your existing account.

The web interface opens in English. To use Turkish, choose **Türkçe** from the **Language** menu on the sign-in screen or in the office. Your browser remembers the setting. Task descriptions, submissions and review notes stay in the language they were written in.

To build the JAR from a fresh copy, run `npm.cmd ci`, then `npm.cmd run build`, then `mvn.cmd package` in the project folder. Maven includes the generated `web/dist` directory in the JAR. The launcher handles these steps automatically. The app generates its avatars in the browser.

## Try it with two accounts

Open a regular browser window for the owner and a private window or another browser for the employee. Two regular tabs share a session.

| Step | Account | What to do |
| --- | --- | --- |
| 1 | Owner | Enter your company and project names, full name, username and a password of at least eight characters. Select **Create company**. Your desk appears in the lower-right office. |
| 2 | Owner | Select **Add employee** and create a login for Alex. A blue desk appears. Select **Create task**, assign “Edit the welcome message” to Alex and choose a due date. |
| 3 | Employee | Open the same [local address](http://127.0.0.1:8080) in the private window. Select **Sign in** and use Alex’s login. Open the task, enter “The first draft is ready” under **Submission evidence**, then select **Submit work**. |
| 4 | Owner | Open the task. Enter “Please include a link to the final draft” under **Review notes**, then select **Request changes**. |
| 5 | Employee | Read the review note, add a link as your submission evidence and select **Submit work** again. |
| 6 | Owner | Enter a review note and select **Approve**. Refresh both windows and reopen the task. Both accounts see **Approved** and the five events, from assignment through approval. |

Open windows pick up changes within a few seconds or when you switch back to them.

## Local data

The launcher creates a PostgreSQL data directory at `%LOCALAPPDATA%\ArtificialCompany\prototype-01` and reuses it on later runs. The database listens on port `55432` and the web server on `8080`, both on `127.0.0.1`. Account passwords are stored as salted hashes.

If you set `-DataRoot`, choose a directory outside the project. It contains the database records and the password that the launcher generates for PostgreSQL.

## Run the tests

- `mvn test` runs the Java unit tests.
- `npm run test:office` checks office desk layouts.
- `node --test tests/start-local.test.mjs` checks the Windows launcher’s data-directory protection.

The API and browser tests create company, employee and task records. Start a separate instance for them from the project folder.

```powershell
.\Start.cmd -Port 18081 -DbPort 55433 -DataRoot "$env:LOCALAPPDATA\ArtificialCompany\acceptance-tests"
```

Once the server has started, open another PowerShell window in the project folder and run both suites.

```powershell
npm.cmd run test:api
npm.cmd run test:browser
```

The browser test uses Chrome. If Chrome is installed in a different location, set `CHROME_PATH` to the full path to its executable. When you’re done, press **Ctrl+C** in the server console.
