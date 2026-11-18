import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { chromium } from 'playwright-core';

const baseURL = process.env.AC_TEST_URL || 'http://127.0.0.1:18081';
const screenshotDir = fileURLToPath(new URL('../.local/visual/', import.meta.url));
const ownerName = 'Alex Morgan';
const employeeName = 'İpek Yılmaz';
const title = 'Prepare the welcome message';
const description = 'Prepare the message and share the link.';
const initialEvidence = 'The first draft is ready.';
const returnReason = 'Please include a link to the revised message.';
const revisedEvidence = 'https://example.org/submissions/welcome';
const approvalReason = 'I checked the revised message and its link.';

async function fillFields(container, fields) {
  for (const [label, value] of Object.entries(fields)) {
    await container.getByLabel(label, { exact: true }).fill(value);
  }
}

function taskButton(page) {
  return page.getByRole('button', { name: new RegExp(title) });
}

async function expectStatus(page, status) {
  await page.getByRole('dialog').locator('.detail-meta').getByText(status, { exact: true }).waitFor();
}

async function expectHistoryAfterReload(page, language) {
  await page.reload();
  const labels = language === 'tr'
    ? ['Atandı', 'Teslim edildi', 'Geri gönderildi', 'Teslim edildi', 'Onaylandı']
    : ['Assigned', 'Submitted', 'Changes requested', 'Submitted', 'Approved'];
  const approved = labels.at(-1);
  const row = taskButton(page);
  await row.getByText(approved, { exact: true }).waitFor();
  assert.equal(await page.locator('html').getAttribute('lang'), language);
  await row.click();
  await expectStatus(page, approved);
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: language === 'tr' ? 'Kapat' : 'Close', exact: true }).waitFor();
  const metadata = await dialog.locator('.detail-meta').innerText();
  assert.match(metadata, language === 'tr' ? /Oca/ : /Jan/);
  const events = dialog.getByRole('listitem');
  assert.deepEqual(await events.locator('strong').allTextContents(), labels);
  const actors = await events.locator('.event-meta').allTextContents();
  assert.deepEqual(actors.map(value => value.split(' · ')[0]), [
    ownerName, employeeName, ownerName, employeeName, ownerName,
  ]);
  assert.deepEqual(await events.locator('.event-note').allTextContents(), [
    initialEvidence, returnReason, revisedEvidence, approvalReason,
  ]);
  const times = await events.locator('time').evaluateAll(elements =>
    elements.map(time => ({ instant: Date.parse(time.dateTime), visible: time.textContent.trim() })));
  assert.equal(times.length, 5);
  assert.ok(times.every(time => Number.isFinite(time.instant) && time.visible.length > 0));
  assert.ok(times.every((time, index) => index === 0 || time.instant >= times[index - 1].instant));
  assert.equal(await dialog.getByRole('link', { name: revisedEvidence }).getAttribute('href'), revisedEvidence);
}

test('the owner and employee complete and revisit a task in independent browser sessions', { timeout: 120_000 }, async t => {
  await mkdir(screenshotDir, { recursive: true });
  const browser = await chromium.launch({
    ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }),
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  t.after(() => browser.close());
  const errors = [];
  async function newSession(locale) {
    const context = await browser.newContext({ baseURL, viewport: { width: 1440, height: 1000 }, locale });
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    await page.addInitScript(() => {
      window.avatarDrawCalls = 0;
      const prototype = WebGL2RenderingContext.prototype;
      const drawElements = prototype.drawElements;
      prototype.drawElements = function (...args) {
        window.avatarDrawCalls++;
        return drawElements.apply(this, args);
      };
    });
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => {
      if (message.type() !== 'error') return;
      // A new browser session asks for state before showing the registration form.
      if (message.location().url.endsWith('/api/state') && message.text().includes('401')) return;
      // The employee first signs in with an incorrect password to check the localized error.
      if (message.location().url.endsWith('/api/login') && message.text().includes('401')) return;
      errors.push(message.text() + ' (' + message.location().url + ')');
    });
    await page.goto('/');
    assert.equal(await page.locator('html').getAttribute('lang'), 'en');
    assert.equal(await page.getByRole('combobox', { name: 'Language', exact: true }).inputValue(), 'en');
    return page;
  }
  const suffix = randomBytes(8).toString('hex');
  const password = randomBytes(18).toString('hex');
  const employeeUser = 'ipek_' + suffix;

  const owner = await newSession('tr-TR');
  const auth = owner.locator('form');
  await owner.getByRole('group').getByRole('button', { name: 'Create a company', exact: true }).waitFor();
  await auth.getByLabel('Company name', { exact: true }).waitFor();
  await owner.screenshot({ path: join(screenshotDir, 'registration.png'), fullPage: true });
  await fillFields(auth, {
    'Company name': 'Cedar Studio', 'Project name': 'Welcome Guide', 'Full name': ownerName,
    Username: 'alex_' + suffix, Password: password,
  });
  await auth.getByRole('button', { name: 'Create company', exact: true }).click();
  const office = owner.locator('.office-panel');
  await office.getByText('1 desk', { exact: true }).waitFor();
  assert.equal(await office.getByRole('button').count(), 1);
  await office.getByRole('button', { name: ownerName + ' · Company owner', exact: true }).waitFor();
  await owner.screenshot({ path: join(screenshotDir, 'office-owner.png'), fullPage: true });

  await owner.getByRole('main').getByRole('button', { name: 'Add employee', exact: true }).click();
  const ownerDialog = owner.getByRole('dialog');
  await fillFields(ownerDialog, { 'Full name': employeeName, Username: employeeUser, Password: password });
  await ownerDialog.getByRole('button', { name: 'Add employee', exact: true }).click();
  await office.getByText('2 desks', { exact: true }).waitFor();
  assert.equal(await office.getByRole('button').count(), 2);
  const canvas = office.getByRole('img', { name: /1 blue employee desk/ });
  assert.ok(await owner.evaluate(() => window.avatarDrawCalls > 0), 'WebGL must draw the 3D avatar geometry');
  await owner.getByRole('heading', { level: 1 }).hover();
  const resting = await canvas.evaluate(element => element.toDataURL());
  await office.getByRole('button', { name: employeeName + ' · Employee', exact: true }).hover();
  // Hover changes the 3D avatar pose. A transparent or missing sprite leaves identical pixels.
  const attentive = await canvas.evaluate(element => element.toDataURL());
  assert.ok(resting !== attentive, 'The employee avatar must change pose when its desk is hovered');
  await owner.getByRole('heading', { level: 1 }).hover();
  await owner.screenshot({ path: join(screenshotDir, 'office-team.png'), fullPage: true });

  const employee = await newSession('en-US');
  await employee.getByRole('group').getByRole('button', { name: 'Sign in', exact: true }).click();
  await employee.locator('form').getByRole('button', { name: 'Sign in', exact: true }).waitFor();
  await employee.getByRole('combobox', { name: 'Language', exact: true }).selectOption('tr');
  await employee.reload();
  const language = employee.getByRole('combobox', { name: 'Dil', exact: true });
  assert.equal(await language.inputValue(), 'tr');
  await employee.getByRole('group').getByRole('button', { name: 'Giriş yap', exact: true }).click();
  const login = employee.locator('form');
  await fillFields(login, { 'Kullanıcı adı': employeeUser, Parola: password + '-incorrect' });
  await login.getByRole('button', { name: 'Oturum aç', exact: true }).click();
  await login.getByRole('alert').filter({ hasText: 'Kullanıcı adı veya parola hatalı.' }).waitFor();
  await login.getByLabel('Parola', { exact: true }).fill(password);
  await login.getByRole('button', { name: 'Oturum aç', exact: true }).click();
  await employee.locator('.sidebar-user').getByText(employeeName).waitFor();
  const employeeOffice = employee.locator('.office-panel');
  await employeeOffice.getByText('2 masa', { exact: true }).waitFor();
  await employeeOffice.getByRole('img', { name: /1 mavi çalışan masası/ }).waitFor();
  await employeeOffice.getByRole('button', { name: employeeName + ' · Çalışan', exact: true }).waitFor();
  assert.equal(await employee.getByRole('main').getByRole('button', { name: 'Görev oluştur', exact: true }).count(), 0);

  await owner.getByRole('main').getByRole('button', { name: 'Create task', exact: true }).click();
  await fillFields(ownerDialog, { 'Task title': title, Description: description, 'Due date': '2027-01-15' });
  await ownerDialog.getByRole('combobox', { name: 'Assignee', exact: true }).selectOption({ label: employeeName });
  await ownerDialog.getByRole('button', { name: 'Create task', exact: true }).click();
  await taskButton(owner).click();
  await expectStatus(owner, 'Assigned');
  await employee.bringToFront();
  await taskButton(employee).click();
  await expectStatus(employee, 'Atandı');
  const employeeDialog = employee.getByRole('dialog');
  await employeeDialog.getByText(description, { exact: true }).waitFor();
  await employeeDialog.getByLabel('Teslim kanıtı', { exact: true }).fill(initialEvidence);
  await employeeDialog.getByRole('combobox', { name: 'Dil', exact: true }).selectOption('en');
  assert.equal(await employeeDialog.getByLabel('Submission evidence', { exact: true }).inputValue(), initialEvidence);
  await employeeDialog.getByRole('button', { name: 'Submit work', exact: true }).click();
  await expectStatus(employee, 'In review');
  await employeeDialog.getByRole('combobox', { name: 'Language', exact: true }).selectOption('tr');
  await expectStatus(employee, 'İncelemede');

  await owner.bringToFront();
  await expectStatus(owner, 'In review');
  await ownerDialog.getByText(initialEvidence, { exact: true }).waitFor();
  await ownerDialog.getByLabel('Review notes', { exact: true }).fill(returnReason);
  await ownerDialog.getByRole('button', { name: 'Request changes', exact: true }).click();
  await expectStatus(owner, 'Changes requested');

  await employee.bringToFront();
  await expectStatus(employee, 'Geri gönderildi');
  await employeeDialog.getByText(returnReason, { exact: true }).waitFor();
  await employeeDialog.getByLabel('Teslim kanıtı', { exact: true }).fill(revisedEvidence);
  await employeeDialog.getByRole('button', { name: 'Teslim et', exact: true }).click();
  await expectStatus(employee, 'İncelemede');

  await owner.bringToFront();
  await ownerDialog.getByRole('link', { name: revisedEvidence }).waitFor();
  await ownerDialog.getByLabel('Review notes', { exact: true }).fill(approvalReason);
  await ownerDialog.getByRole('button', { name: 'Approve', exact: true }).click();
  await expectStatus(owner, 'Approved');
  for (const [page, locale] of [[employee, 'tr'], [owner, 'en']]) {
    await page.bringToFront();
    await expectHistoryAfterReload(page, locale);
  }
  await owner.screenshot({ path: join(screenshotDir, 'task-history.png'), fullPage: true });
  assert.deepEqual(errors, []);
});
