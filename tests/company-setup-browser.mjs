import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

test('company setup opens over an empty office, reopens and starts organization authorization', async t => {
  const server = await preview({ root: 'web', preview: { host: '127.0.0.1', port: 0 } });
  t.after(() => server.close());
  const browser = await chromium.launch(process.env.CHROME_PATH
    ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' });
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  await page.route('**/api/state', route => route.fulfill({ status: 428, json: { code: 'github.required' } }));
  await page.route('**/api/company/github', route => route.fulfill({
    json: { configured: true, connected: false, canConnect: true, login: null }
  }));
  let request;
  await page.route('**/api/company/github/start', route => {
    request = route.request().postDataJSON();
    return route.fulfill({ json: { url: 'https://github.com/login/oauth/authorize?state=test' } });
  });
  await page.route('https://github.com/**', route => route.fulfill({ body: 'Test authorization page' }));
  await page.goto(server.resolvedUrls.local[0]);
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('heading', { name: 'Company setup' }).waitFor();
  assert.equal(await page.locator('.office-panel [data-desk], .office-panel [data-page="agents"]').count(), 0);
  await dialog.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: 'Settings' }).click();
  await dialog.getByLabel('GitHub organization (optional)').fill('sample-team');
  await dialog.getByRole('button', { name: 'Connect GitHub' }).click();
  await page.waitForURL('https://github.com/**');
  assert.deepEqual(request, { organization: 'sample-team' });
});

test('after GitHub setup an owner creates, views and reopens a saved profile', async t => {
  const server = await preview({ root: 'web', preview: { host: '127.0.0.1', port: 0 } });
  t.after(() => server.close());
  const browser = await chromium.launch({ channel: 'chrome' });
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
});
