import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

test('optional GitHub setup is available from the empty office and can be retried after cancellation', async t => {
  const server = await preview({ root: 'web', preview: { host: '127.0.0.1', port: 0 } });
  t.after(() => server.close());
  const browser = await chromium.launch(process.env.CHROME_PATH
    ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' });
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  const user = { id: 1, name: 'Ada Test', role: 'owner' };
  await page.route('**/api/state', route => route.fulfill({ json: {
    user, company: { id: 1, name: 'Studio' }, project: { id: 1, name: 'Office' },
    members: [user], tasks: [], weeklyRoles: [], weeklyAppearance: { preset: 'classic' }
  }}));
  await page.route('**/api/profile', route => route.fulfill({ json: { required: true } }));
  let linked = false;
  await page.route('**/api/company/github', route => route.fulfill({
    json: { configured: true, connected: linked, canConnect: true, login: linked ? 'sample-team' : null }
  }));
  let request;
  await page.route('**/api/company/github/start', route => {
    request = route.request().postDataJSON();
    return route.fulfill({ json: { url: 'https://github.com/login/oauth/authorize?state=test' } });
  });
  await page.route('https://github.com/**', route => route.fulfill({ body: 'Test authorization page' }));
  await page.goto(server.resolvedUrls.local[0]);
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Save profile' }).waitFor();
  assert.equal(await page.locator('.office-panel [data-desk], .office-panel [data-page="agents"]').count(), 0);
  await dialog.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: 'Settings' }).click();
  await dialog.getByRole('heading', { name: 'GitHub (optional)' }).waitFor();
  await dialog.getByLabel('GitHub organization (optional)').fill('sample-team');
  await dialog.getByRole('button', { name: 'Connect GitHub' }).click();
  await page.waitForURL('https://github.com/**');
  assert.deepEqual(request, { organization: 'sample-team' });
  await page.goto(new URL('?github=error', server.resolvedUrls.local[0]).href);
  await dialog.getByRole('button', { name: 'Save profile' }).waitFor();
  await dialog.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: 'Settings' }).click();
  await dialog.getByRole('button', { name: 'Connect GitHub' }).waitFor();
  await dialog.getByRole('button', { name: 'Connect GitHub' }).click();
  await page.waitForURL('https://github.com/**');
  assert.deepEqual(request, {});
  linked = true;
  await page.goto(new URL('?github=connected', server.resolvedUrls.local[0]).href);
  await dialog.getByRole('button', { name: 'Save profile' }).waitFor();
  await dialog.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: 'Settings' }).click();
  await dialog.getByText('sample-team', { exact: true }).waitFor();
});

test('without GitHub an owner saves a profile, checks Codex and configures a project roster', async t => {
  const server = await preview({ root: 'web', preview: { host: '127.0.0.1', port: 0 } });
  t.after(() => server.close());
  const browser = await chromium.launch(process.env.CHROME_PATH
    ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' });
  t.after(() => browser.close());
  const page = await browser.newPage({ reducedMotion: 'reduce' });
  page.setDefaultTimeout(5000);
  const user = { id: 1, name: 'Ada Test', role: 'owner' };
  let card;
  await page.route('**/api/state', route => route.fulfill({ json: {
    user, company: { id: 1, name: 'Studio' }, project: { id: 1, name: 'Office' },
    members: [user], tasks: [], weeklyRoles: [], weeklyAppearance: { preset: 'classic' }
  }}));
  await page.route('**/api/profile', route => {
    if (route.request().method() === 'POST') {
      card = route.request().postDataJSON();
      return route.fulfill({ json: {} });
    }
    return route.fulfill({ json: { required: !card, card } });
  });
  await page.goto(server.resolvedUrls.local[0]);
  const modal = page.getByRole('dialog');
  for (const [name, value] of Object.entries({
    firstName: 'Ada', lastName: 'Test', title: 'Senior Software Developer', gender: 'Woman',
    age: '30', country: 'United States', city: 'Los Angeles', communication: 'English'
  })) await modal.locator(`input[name="${name}"]`).fill(value);
  await modal.locator('select[name="nationality"]').selectOption('TR');
  await modal.getByRole('button', { name: 'Save profile' }).click();
  await page.locator('[data-desk-kind="owner"]').click();
  await modal.getByText('Los Angeles, United States', { exact: false }).waitFor();
  assert.equal(card.nationality, 'TR');
  assert.equal(card.communication, 'English');
  await page.reload();
  await page.locator('[data-desk-kind="owner"]').click();
  await modal.getByText('Senior Software Developer', { exact: false }).waitFor();
  await page.route('**/api/company/github', route => route.fulfill({ json: {
    configured: false, connected: false, canConnect: true, login: null
  }}));
  const statuses = ['not-ready', 'ready'];
  await page.route('**/api/company/codex-cli/status', route => {
    assert.equal(route.request().method(), 'POST');
    return route.fulfill({ json: { status: statuses.shift() ?? 'ready' } });
  });
  await modal.getByRole('button', { name: 'Settings', exact: true }).click();
  await modal.getByRole('button', { name: 'Company setup', exact: true }).click();
  const check = modal.getByRole('button', { name: 'Check Codex CLI', exact: true });
  await check.click();
  await modal.getByText('Codex CLI login could not be confirmed.', { exact: true }).waitFor();
  await check.click();
  await modal.getByText('Codex CLI is signed in.', { exact: true }).waitFor();

  const projects = [{ id: 1, name: 'Office' }];
  await page.route('**/api/state?agentProjectId=2', route => route.fulfill({ json:{
    user, company:{id:1,name:'Studio'}, project:projects[0], agentProject:projects[1],
    members:[user], tasks:[], helpRequests:[], agents:[], agentJobs:[], weeklyRoles:[], weeklyAppearance:{preset:'classic'}
  }}));
  const rosters = new Map();
  await page.route('**/api/company/projects', route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: projects });
    const project = { id: 2, name: route.request().postDataJSON().name };
    projects.push(project);
    return route.fulfill({ json: project });
  });
  const secondSave = Promise.withResolvers();
  await page.route('**/api/company/projects/*/roster', async route => {
    const id = Number(new URL(route.request().url()).pathname.split('/').at(-2));
    if (route.request().method() === 'POST') {
      if (id === 2) await secondSave.promise;
      rosters.set(id, route.request().postDataJSON().roles);
    }
    return route.fulfill({ json: { roles: rosters.get(id) ?? [] } });
  });
  await modal.getByRole('button', { name: 'Close', exact: true }).click();
  await page.getByRole('button', { name: 'Shared worktable', exact: true }).click();
  assert.match(await page.locator('.empty-state').innerText(), /Project roster/);
  await page.getByRole('button', { name: 'Project roster', exact: true }).click();
  await modal.getByLabel('Manager', { exact: true }).fill('codex-lead');
  await modal.getByLabel('Developers (one model per line)', { exact: true }).fill('codex-dev-a\ncodex-dev-b');
  await modal.getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByText('Project roster saved.', { exact: true }).waitFor();
  await modal.getByLabel('New project name', { exact: true }).fill('Second office');
  await modal.getByRole('button', { name: 'Create project', exact: true }).click();
  await modal.getByRole('option', { name: 'Second office' }).waitFor({ state: 'attached' });
  await modal.getByLabel('Tester', { exact: true }).fill('codex-test');
  await modal.getByRole('button', { name: 'Save', exact: true }).click();
  try {
    assert.ok(await modal.getByLabel('Project', { exact: true }).isDisabled(), 'cannot switch projects during a save');
    assert.ok(await modal.getByRole('button', { name: 'Close', exact: true }).isDisabled());
  } finally {
    secondSave.resolve();
  }
  await modal.getByLabel('Project', { exact: true }).selectOption({ label: 'Office' });
  await page.waitForFunction(() => document.querySelector('input[name="manager"]')?.value === 'codex-lead');
  assert.equal(await modal.getByLabel('Tester', { exact: true }).inputValue(), '');
  assert.deepEqual(rosters.get(2), [{ role: 'tester', model: 'codex-test' }]);
  await modal.getByLabel('Project', { exact:true }).selectOption({label:'Second office'});
  await page.waitForFunction(() => document.querySelector('input[name="tester"]')?.value === 'codex-test');
  await modal.getByLabel('Manager', {exact:true}).fill('lead-beta');
  await modal.getByRole('button', {name:'Save',exact:true}).click();
  await modal.getByRole('button', {name:'Close',exact:true}).click();
  assert.match(await page.locator('.shared-board-navigation').innerText(), /Agent project · Second office/);
  assert.match(await page.locator('.board-summary').innerText(), /Shared seats 0\/8/);
  assert.match(await page.locator('.topbar').innerText(), /Office/);
  await page.getByRole('button', { name:'Project agent jobs', exact:true }).click();
  await modal.getByText('lead-beta',{exact:true}).waitFor({timeout:4000});
  assert.match(await modal.innerText(), /Second office/);
});
