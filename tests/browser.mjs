import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after } from 'node:test';
import { chromium } from 'playwright-core';
import { projectColor } from '../web/office-layout.mjs';

const baseURL = process.env.AC_TEST_URL || 'http://127.0.0.1:18081';
const screenshotDir = await mkdtemp(join(await realpath(tmpdir()), 'ac-browser-'));
after(async () => {
  assert.equal(await realpath(screenshotDir), screenshotDir);
  await rm(screenshotDir, { recursive: true, maxRetries: 3 });
});
const ownerName = 'Alex Morgan';
const employeeName = 'İpek Yılmaz';
const projectName = 'Welcome Guide';
const title = 'Prepare the welcome message';
const description = 'Prepare the message and share the link.';
const initialEvidence = 'The first draft is ready.';
const returnReason = 'Please include a link to the revised message.';
const revisedEvidence = 'https://example.org/submissions/welcome';
const approvalReason = 'I checked the revised message and its link.';

async function serveOfficeBuild(page) {
  const staticRoot = new URL('../web/dist/', import.meta.url);
  const index = await readFile(new URL('index.html', staticRoot), 'utf8');
  const assets = [...index.matchAll(/(?:src|href)="\.\/(assets\/[^"]+)"/g)].map(match => match[1]);
  await page.route('https://office.test/', route => route.fulfill({ contentType:'text/html', body:index }));
  const assetTypes = { js:'text/javascript', css:'text/css' };
  for (const path of assets) {
    const body = await readFile(new URL(path, staticRoot));
    await page.route(`https://office.test/${path}`, route =>
      route.fulfill({ contentType:assetTypes[path.split('.').at(-1)], body }));
  }
  await page.route('**/*.woff2', route => route.abort());
}

test('agent and shared table names stay separate and leave the square desk clickable', async t => {
  const browser = await chromium.launch(process.env.CHROME_PATH
    ? { executablePath:process.env.CHROME_PATH } : { channel:'chrome' });
  t.after(() => browser.close());
  const page = await browser.newPage({ baseURL:'https://office.test', reducedMotion:'reduce' });
  await serveOfficeBuild(page);
  const user = {id:1, name:'Ada', role:'owner'};
  const colleague = {id:2, name:'Ece', role:'employee'};
  const team = ['Can','Lina','Mert','Lee','Ali'].map((name,i) => ({id:i+3,name,role:'employee'}));
  const tableSeats = ['Ece','Sam','Deniz','Alex','Maya','Emre','Jo','Riley'].map((name,index) =>
    ({ seat:index+1, name, kind:index % 2 ? 'agent' : 'human', memberId:index === 0 ? 2 : null }));
  const createdAt = new Date(Date.now() - 10000).toISOString();
  const deskAgents = ['Atlas','Nova','Vega','Mira'].map((name,position) => ({name,position,role:'developer'}));
  const agentJobs = deskAgents.map(({name,position,role}) =>
    ({ id:position+1, name, rosterPosition:position, rosterRole:role, status:'running', createdAt, caller:{kind:'human',id:1} }));
  await page.route('**/api/state', route => route.fulfill({json:{
    user, members:[user,colleague,...team], tableSeats, company:{id:1,name:'Office'}, project:{id:2,name:'Office'},
    tasks:[], helpRequests:[], weeklyRoles:[], weeklyAppearance:{preset:'classic'}, agents:[], agentJobs, deskAgents
  }}));
  await page.route('**/api/profile', route => route.fulfill({json:{required:false,card:{}}}));
  await page.goto('/');
  const desk = page.getByRole('button', {name:'Shared agent desk',exact:true});
  await page.locator('[data-agent-phase="working"]').last().waitFor();
  assert.equal(await page.locator('.avatar-name:visible').filter({hasText:/^(Atlas|Nova|Vega|Mira)$/}).count(), 4);
  for (const [width,height] of [[1440,900],[390,844]]) {
    await page.setViewportSize({width,height});
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
    const table = await desk.boundingBox();
    const labels = await page.locator('[data-agent-phase="working"]').evaluateAll(nodes =>
      nodes.map(node => node.getBoundingClientRect().toJSON()));
    assert.equal(labels.length, 4);
    for (const [index,label] of labels.entries()) {
      assert.ok(label.bottom <= table.y + table.height * .7, 'name stays above the station');
      assert.ok(label.left >= 0 && label.right <= width);
      for (const other of labels.slice(index+1)) {
        assert.ok(label.right <= other.left || other.right <= label.left ||
          label.bottom <= other.top || other.bottom <= label.top, 'labels do not overlap');
      }
    }
    await desk.click({ trial:true, timeout:3000 });
    const seated = page.locator('[data-table-seat]');
    assert.equal(await seated.count(), 8);
    assert.equal(await page.locator('.avatar-name').filter({hasText:'Ece'}).count(), 1);
    const sharedNames = page.locator('[data-table-seat], [data-desk="member-6"] .avatar-name, [data-desk="member-7"] .avatar-name');
    assert.ok(await sharedNames.evaluateAll(names => {
      const boxes = names.map(name => name.getBoundingClientRect());
      return boxes.every((a,i) => boxes.slice(i+1).every(b =>
        a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top));
    }), 'the eight seats and nearby employees have separate labels');
  }
});

test('a named roster agent appears without a job and returns to the desk after its robot leaves', async t => {
  const browser = await chromium.launch(process.env.CHROME_PATH
    ? { executablePath:process.env.CHROME_PATH } : { channel:'chrome' });
  t.after(() => browser.close());
  const page = await browser.newPage({ baseURL:'https://office.test', viewport:{width:1100,height:700}, reducedMotion:'reduce' });
  await serveOfficeBuild(page);
  const now = Date.now();
  await page.clock.install({time:now});
  const owner = {id:1, name:'Ada', role:'owner'};
  const employees = Array.from({length:6}, (_, i) => ({id:i+2, name:'Employee ' + (i+1), role:'employee'}));
  const job = {id:9, name:'Nova', rosterRole:'developer', rosterPosition:1000000,
    status:'delivered', createdAt:new Date(now-20000).toISOString(),
    finishedAt:new Date(now-5000).toISOString(), caller:{kind:'human', id:1}, recipient:{kind:'human',id:1}};
  const deskAgents = [{role:'developer',position:1000000,name:'Nova'}];
  await page.route('**/api/state', route => route.fulfill({json:{
    user:owner, members:[owner,...employees], company:{id:1,name:'Office'}, project:{id:2,name:'Office'},
    tasks:[], helpRequests:[], weeklyRoles:[], weeklyAppearance:{preset:'classic'}, agents:[], agentJobs:[job], deskAgents
  }}));
  await page.route('**/api/profile', route => route.fulfill({json:{required:false,card:{}}}));
  await page.goto('/');
  const robot = page.locator('[data-agent-job="9"]');
  await robot.and(page.locator('[data-agent-phase="idle"]')).waitFor();
  const nova = page.locator('.avatar-name:visible').filter({hasText:'Nova'});
  assert.equal(await nova.count(), 1);
  deskAgents.push({role:'developer',position:1000001,name:'Atlas'});
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.locator('.avatar-name').filter({hasText:'Atlas'}).waitFor({timeout:4000});
  assert.equal(await page.locator('[data-desk-kind="employee"]').count(),6);
  await page.getByRole('button',{name:'Shared agent desk',exact:true}).waitFor();
  await page.clock.fastForward(65000);
  await robot.and(page.locator('[data-activity="charging"]')).waitFor();
  await page.screenshot({path:join(screenshotDir,'office-lounge.png')});
  await page.clock.fastForward(30000);
  await robot.and(page.locator('[data-activity="water"]')).waitFor();
  await page.clock.fastForward(210000);
  await robot.waitFor({state:'hidden'});
  assert.equal(await nova.count(), 1);
  assert.equal(await page.locator('[data-agent-job]:visible').count(), 0);
  await page.getByRole('button',{name:'Shared worktable',exact:true}).click();
  await page.getByRole('button',{name:'Company roster',exact:true}).waitFor();
});

test('an employee sees agent status and loses an open text delivery when access is revoked', async t => {
  const browser = await chromium.launch(process.env.CHROME_PATH
    ? { executablePath:process.env.CHROME_PATH } : { channel:'chrome' });
  t.after(() => browser.close());
  const page = await browser.newPage({ baseURL:'https://office.test', reducedMotion:'reduce' });
  await serveOfficeBuild(page);
  const owner = { id:1, name:ownerName, role:'owner' };
  const employee = { id:2, name:employeeName, role:'employee' };
  const job = { id:9, name:'Developer', status:'delivered', canReadDetail:false,
    createdAt:new Date(Date.now()-20000).toISOString(), finishedAt:new Date(Date.now()-5000).toISOString(),
    caller:{kind:'human',id:1}, recipient:{kind:'human',id:1} };
  await page.route('**/api/state', route => route.fulfill({ json:{
    user:employee, members:[owner,employee], company:{id:1,name:'Office'}, project:{id:2,name:'Office'},
    textProjects:job.canReadDetail ? [{id:2,name:'Office'}] : [],
    tasks:[], helpRequests:[], weeklyRoles:[], weeklyAppearance:{preset:'classic'}, agents:[], agentJobs:[job],
  } }));
  await page.route('**/api/profile', route => route.fulfill({json:{required:false,card:{}}}));
  let requests = 0;
  await page.route('**/api/company/projects/2/jobs/9/detail', route => {
    requests++;
    return route.fulfill({json:{instruction:'Prepare the guide', expectedDelivery:'text', deliverable:'Welcome aboard'}});
  });
  await page.goto('/');
  const robot = page.locator('[data-agent-job="9"]');
  const dialog = page.getByRole('dialog');
  await robot.click();
  assert.equal(await dialog.getByRole('button', {name:'Task details'}).count(), 0);
  await dialog.getByText('Delivered', {exact:true}).waitFor();
  assert.equal(requests, 0);
  await dialog.getByRole('button', {name:'Close', exact:true}).click();
  job.canReadDetail = true;
  await page.reload();
  await openBoard(page);
  await page.getByRole('button', {name:'Delivered · Task details'}).click();
  await dialog.getByRole('button', {name:'Task details'}).click();
  await dialog.getByText('Prepare the guide').waitFor();
  await dialog.getByRole('button', {name:'Open delivery'}).click();
  await dialog.getByText('Welcome aboard').waitFor();
  job.canReadDetail = false;
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await dialog.waitFor({state:'hidden'});
  assert.equal(await page.getByText('Welcome aboard').count(), 0);
  assert.equal(await page.getByText('Shared text jobs').count(), 0);
  await page.getByRole('button', {name:'Close board'}).click();
  await robot.click();
  assert.equal(await dialog.getByRole('button', {name:'Task details'}).count(), 0);
});

test('the project worktable sends a brief to the manager and reviews a selected GitHub repository', async t => {
  const browser = await chromium.launch(process.env.CHROME_PATH
    ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' });
  t.after(() => browser.close());
  const page = await browser.newPage({ baseURL:'https://office.test' });
  await serveOfficeBuild(page);
  const owner = { id:1, name:ownerName, role:'owner' };
  let result;
  let delegatedJobs = [];
  let tableSeats = [];
  await page.route('**/api/state', route => route.fulfill({ json:{
    user:owner, members:[owner], company:{ id:5, name:'Office' }, project:{ id:8, name:projectName },
    managerDeskCount:0, tasks:[], helpRequests:[], weeklyRoles:[], weeklyAppearance:{ preset:'classic' },
    agents:[{ id:7, name:'Roster entry' }], agentJobs:result ? [result.job, ...delegatedJobs] : [], tableSeats,
  } }));
  await page.route('**/api/profile', route => route.fulfill({ json:{ required:false, card:{} } }));
  await page.route('**/api/company/projects/8/roster', route => route.fulfill({
    json:{ roles:[{ role:'manager', model:'Manager model' }, { role:'developer', model:'Worker', position:1 }] },
  }));
  await page.route('**/api/company/projects/8/jobs/seats', async route => {
    const {clientKey, ...worker} = route.request().postDataJSON();
    assert.match(clientKey, /^[a-f0-9-]{36}$/);
    assert.deepEqual(worker, {name:'Deniz'});
    tableSeats = [{ seat:1, kind:'human', name:'Deniz' }];
    await route.fulfill({ json:{ id:18 } });
  });
  await page.route('**/api/company/projects/8/jobs', async route => {
    assert.deepEqual(route.request().postDataJSON(), { brief:'Prepare a concise welcome guide.' });
    result = { job:{ id:9, name:'Manager model', rosterRole:'manager', status:'running',
      caller:{ kind:'human', id:1 }, createdAt:new Date().toISOString() } };
    await route.fulfill({ json:{ id:9 } });
  });
  await page.route('**/api/company/projects/8/jobs/9', route => route.fulfill({ json:result }));
  await page.route('**/api/company/projects/8/jobs/18', route => route.fulfill({
    json:{ job:{ id:18, status:'delivered' }, deliverable:'Deniz is seated.' },
  }));
  await page.route('**/api/company/projects/8/jobs/10/detail', route => route.fulfill({
    json:{ instruction:'Check whether the current file appends the final group.', expectedDelivery:'finding_verification',
      deliverable:delegatedJobs[0]?.status === 'delivered' ? 'The current file appends the final group.' : null },
  }));
  await page.route('**/api/company/projects/8/jobs/14/detail', route => route.fulfill({
    json:{ instruction:'Verify the final group independently.', expectedDelivery:'finding_verification',
      deliverable:delegatedJobs.find(job => job.id === 14)?.status === 'delivered' ? 'The current file appends the final group.' : null },
  }));
  await page.route('**/api/company/projects/8/jobs/repositories', route => route.fulfill({
    json:{ repositories:[{ id:34, fullName:'sample/office' }, { id:35, fullName:'sample/tools' }] },
  }));
  await page.route('**/api/company/projects/8/jobs/repository-review', async route => {
    assert.deepEqual(route.request().postDataJSON(), { repositoryId:35, paths:['src/totals.js:2-15','src/grouping.js'] });
    result = { job:{ ...result.job, id:11 }, source:{repository:'sample/tools',revision:'abc1234',paths:['src/totals.js:2-15','src/grouping.js']},
      report:{ kind:'repository_review',
      findings:[{ file:'src/totals.js', summary:'The first item is skipped.' },
        { file:'src/grouping.js', summary:'The last group is omitted. <img src=x>' }] } };
    await route.fulfill({ status:202, json:{ id:11 } });
  });
  await page.route('**/api/company/projects/8/jobs/11', route => route.fulfill({ json:result }));
  await page.route('**/api/company/projects/8/jobs/11/follow-up', async route => {
    assert.deepEqual(route.request().postDataJSON(), { findingIndex:1 });
    result = { job:{ ...result.job, id:13, rosterRole:'tester' }, deliverable:
      'File: src/grouping.js\nFinding: The last group is omitted.\nResult: Not confirmed\nObservation: The current file appends the final group.' };
    await route.fulfill({ status:202, json:{ id:12 } });
  });
  await page.route('**/api/company/projects/8/jobs/12', route => route.fulfill({ json:result }));
  await page.goto('/');
  await page.locator('.office-panel').waitFor();
  assert.equal(await page.locator('[data-desk-kind="agent"], [data-agent-job]').count(), 0);
  assert.equal(await page.locator('.avatar-name:visible').filter({hasText:'Roster entry'}).count(), 1,
    'an approved drafting agent shares the square table without creating a job');
  await page.getByRole('button', { name:'Shared worktable', exact:true }).click();
  await page.getByRole('button', { name:'Project agent jobs' }).click();
  const jobs = page.getByRole('dialog');
  await jobs.getByLabel('Worker for the shared table').selectOption('human');
  await jobs.getByLabel('New human worker', { exact:true }).fill('Deniz');
  await jobs.getByRole('button', { name:'Ask manager to seat worker' }).click();
  await jobs.getByText('Deniz is seated.', { exact:true }).waitFor();
  await jobs.getByRole('button', { name:'Close', exact:true }).click();
  await page.getByRole('button', { name:'Close board' }).click();
  await page.locator('[data-table-seat="1"]').filter({ hasText:'Deniz' }).waitFor();
  await page.getByRole('button', { name:'Shared worktable', exact:true }).click();
  await page.getByRole('button', { name:'Project agent jobs' }).click();
  await jobs.getByText('Manager model', { exact:true }).waitFor();
  await jobs.getByLabel('Project brief').fill('Prepare a concise welcome guide.');
  await jobs.getByRole('button', { name:'Send to manager' }).click();
  await jobs.getByText('Working', { exact:true }).first().waitFor();
  await jobs.getByRole('button', { name:'Close', exact:true }).click();
  await page.getByRole('button', { name:'Close board' }).click();
  delegatedJobs = [{ id:10, name:'Worker model', rosterRole:'developer', status:'running', parentJobId:9,
    caller:{ kind:'agent', id:9 }, sourceFile:'src/grouping.js',
    pluginName:'Graphify', pluginIcon:'G', createdAt:new Date().toISOString() }];
  const worker = page.locator('[data-agent-job="10"]');
  await worker.and(page.locator('[data-agent-phase="entering"]')).waitFor({ timeout:10000 });
  await worker.and(page.locator('[data-agent-phase="working"]')).waitFor({ timeout:10000 });
  assert.equal(await worker.textContent(), 'Worker model · G · Graphify');
  await worker.click();
  const activity = page.getByRole('dialog');
  await activity.getByText('src/grouping.js', { exact:true }).waitFor();
  await activity.getByText('Manager model', { exact:true }).waitFor();
  await activity.getByRole('button', { name:'Task details' }).click();
  await activity.getByText('Check whether the current file appends the final group.', { exact:true }).waitFor();
  await activity.getByText('Verification report with a conclusion and evidence from the file.', { exact:true }).waitFor();
  await page.route('**/api/company/projects/8/jobs/16/detail', route => route.fulfill({
    json:{ instruction:'Check the final group for the developer.', expectedDelivery:'text' },
  }));
  delegatedJobs.push({ id:16, parentJobId:10, name:'Review tester', rosterRole:'tester', status:'running',
    caller:{ kind:'agent', id:10 }, createdAt:new Date().toISOString() });
  await activity.getByRole('button', { name:'Subtask · Review tester · Working' }).click();
  await activity.getByText('Check the final group for the developer.', { exact:true }).waitFor();
  await activity.getByRole('button', { name:'Close', exact:true }).click();
  delegatedJobs[1] = { ...delegatedJobs[1], status:'delivered', finishedAt:new Date().toISOString() };
  await worker.click();
  await activity.getByRole('button', { name:'Task details' }).click();
  await activity.getByRole('button', { name:'Subtask · Review tester · Delivered' }).waitFor();
  delegatedJobs[0] = { ...delegatedJobs[0], status:'handed_off', nextJobId:14, finishedAt:new Date().toISOString() };
  delegatedJobs.push({ id:14, name:'Tester <b>model</b>', rosterRole:'tester', status:'running', previousJobId:10,
    caller:{ kind:'agent', id:10 }, sourceFile:'src/grouping.js', createdAt:new Date().toISOString() });
  await activity.getByText('Handed off', { exact:true }).waitFor({ timeout:10000 });
  await activity.getByText('Check whether the current file appends the final group.', { exact:true }).waitFor();
  await activity.getByRole('button', { name:'Open task: Tester <b>model</b>' }).click();
  await activity.getByRole('heading', { name:'Tester <b>model</b>' }).waitFor();
  await activity.getByText('Verify the final group independently.', { exact:true }).waitFor();
  delegatedJobs[2] = { ...delegatedJobs[2], status:'delivered', finishedAt:new Date().toISOString() };
  await activity.getByText('Delivered', { exact:true }).waitFor({ timeout:10000 });
  await activity.getByRole('button', { name:'Open delivery' }).click();
  await activity.getByText('The current file appends the final group.', { exact:true }).waitFor();
  await activity.getByText('Verify the final group independently.', { exact:true }).waitFor();
  await activity.getByRole('button', { name:'Close', exact:true }).click();
  await page.getByRole('button', { name:'Shared worktable', exact:true }).click();
  await page.getByRole('button', { name:'Project agent jobs' }).click();
  await jobs.getByRole('button', { name:'Working' }).click();
  result = { job:{ ...result.job, status:'delivered', recipient:{ kind:'human', id:1 },
    finishedAt:new Date().toISOString() }, deliverable:'The welcome guide is ready.' };
  await jobs.getByText('The welcome guide is ready.', { exact:true }).waitFor({ timeout:10000 });
  await jobs.getByRole('button', { name:'Find GitHub repositories' }).click();
  await jobs.getByLabel('GitHub repository').selectOption({ label:'sample/tools' });
  await jobs.getByLabel('Files or line ranges').fill('src/totals.js:2-15\nsrc/grouping.js', {timeout:3000});
  await jobs.getByRole('button', { name:'Review repository', exact:true }).click();
  await jobs.getByText(/sample\/tools @ abc1234/).waitFor({timeout:10000});
  await jobs.getByText('src/totals.js', { exact:true }).waitFor({ timeout:10000 });
  await jobs.getByText('src/totals.js', { exact:true }).locator('..')
    .getByText('The first item is skipped.', { exact:true }).waitFor();
  await jobs.getByText('src/grouping.js', { exact:true }).waitFor();
  await jobs.getByText('The last group is omitted. <img src=x>', { exact:true }).waitFor();
  assert.equal(await jobs.locator('[data-job-output] img').count(), 0);
  await jobs.getByText('src/grouping.js', { exact:true }).locator('..')
    .getByRole('button', { name:'Create follow-up' }).click();
  await jobs.locator('[data-job-output]').getByText(/Result: Not confirmed/).waitFor();
  assert.match(await jobs.locator('[data-job-output]').textContent(), /The current file appends the final group/);
});

test('a selected reviewer sees a submitted task and sends it back to its author', async t => {
  const browser = await chromium.launch(process.env.CHROME_PATH
    ? { executablePath:process.env.CHROME_PATH } : { channel:'chrome' });
  t.after(() => browser.close());
  const page = await browser.newPage({baseURL, reducedMotion:'reduce'});
  page.setDefaultTimeout(10000);
  const password = randomUUID();
  const email = name => name + '+' + password + '@example.org';
  async function post(path, data) {
    const response = await page.request.post('/api/' + path, {data});
    assert.ok(response.ok(), path);
    return response.json();
  }
  await post('register', {company:'Demo', project:'Alpha', name:'Owner', email:email('owner'), password});
  const can = await post('members', {name:'Can', email:email('can'), password});
  const ece = await post('members', {name:'Ece', email:email('ece'), password});
  const task = await post('tasks', {title:'Review the draft', assigneeId:can.id, reviewerId:ece.id, dueDate:'2027-01-01'});
  await post('login', {email:email('can'), password});
  await post('tasks/' + task.id + '/submit', {evidence:'Ready for Ece', version:0});
  await post('login', {email:email('ece'), password});
  await page.goto('/');
  await page.getByRole('button', {name:'Shared worktable', exact:true}).click();
  await page.getByRole('button', {name:/Review the draft/}).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByText('Ready for Ece', {exact:true}).waitFor();
  await dialog.getByRole('button', {name:'Approve', exact:true}).waitFor();
  await dialog.getByLabel('Review notes').fill('Please add the date');
  await dialog.getByRole('button', {name:'Request changes'}).click();
  await dialog.waitFor({state:'hidden'});
  await post('login', {email:email('can'), password});
  const updated = await (await page.request.get('/api/tasks/' + task.id)).json();
  assert.equal(updated.status, 'returned');
  assert.equal(updated.history.at(-1).actor, 'Ece');
});

test('a new owner resumes company setup after signing in again', async t => {
  const browser = await chromium.launch(process.env.CHROME_PATH
    ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' });
  t.after(() => browser.close());
  const page = await browser.newPage({ baseURL });
  const email = randomUUID() + '@example.org';
  const password = randomBytes(16).toString('hex');
  await page.goto('/');
  const form = page.locator('form[data-form="register"]');
  await fillFields(form, { 'Company name': 'Setup office', 'Project name': 'First project',
    'Full name': ownerName, Email: email, Password: password });
  await form.locator('[type="submit"]').click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('heading', { name: `Welcome, ${ownerName}. Create your avatar` }).waitFor();
  await dialog.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  const login = page.locator('form[data-form="login"]');
  await login.locator('[autocomplete="username"]').fill(email);
  await login.locator('[type="password"]').fill(password);
  await login.locator('[type="submit"]').click();
  await dialog.getByRole('heading', { name: `Welcome, ${ownerName}. Create your avatar` }).waitFor();
  await dialog.locator('#dialog-language-select').selectOption('tr');
  await dialog.getByRole('heading', { name: `Hoş geldin ${ownerName}. Avatarını oluştur` }).waitFor();
  await page.reload();
  await dialog.getByRole('heading', { name: `Hoş geldin ${ownerName}. Avatarını oluştur` }).waitFor();
  assert.equal(await page.locator('.office-panel [data-desk]').count(), 0);
});

async function fillFields(container, fields) {
  for (const [label, value] of Object.entries(fields)) {
    await container.getByLabel(label, { exact: true }).fill(value);
  }
}

function taskButton(page) {
  return page.getByRole('button', { name: new RegExp(title) });
}

async function showOffice(page) {
  const locale = await page.locator('html').getAttribute('lang');
  const office = page.locator('.office-panel');
  const link = page.locator('.sidebar').getByRole('button', { name: locale === 'tr' ? 'Ofis' : 'Office', exact: true });
  await office.or(link).first().waitFor();
  if (!await office.count()) await link.click();
}

async function openBoard(page, section = 'tasks') {
  const locale = await page.locator('html').getAttribute('lang');
  const label = locale === 'tr' ? 'Ortak çalışma masası' : 'Shared worktable';
  const navigation = page.getByRole('navigation', { name: label });
  if (!await navigation.count()) {
    await showOffice(page);
    await page.getByRole('button', { name: label, exact: true }).click();
  }
  const tab = navigation.locator(`button[data-board="${section}"]`);
  if (await tab.getAttribute('aria-current') !== 'page') await tab.click();
}

function employeeDesk(page, name = employeeName) {
  return page.locator('.office-panel').getByRole('button', { name: new RegExp(name), includeHidden: true });
}

async function openPersonalSettings(page, locale) {
  const avatar = employeeDesk(page);
  if (await avatar.getAttribute('aria-pressed') !== 'true') await avatar.click();
  await page.locator('.desk-caption').getByRole('button', {
    name: locale === 'tr' ? 'Ayarlar' : 'Settings', exact: true,
  }).click();
  return page.getByRole('dialog');
}

async function projectColorPixels(page) {
  const { project } = await (await page.request.get('/api/state')).json();
  const color = projectColor(project.id).slice(1).match(/../g).map(value => parseInt(value, 16));
  return page.locator('.office-panel').getByRole('img').evaluate((canvas, [red, green, blue]) => {
    const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
    let matches = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i] === red && data[i + 1] === green && data[i + 2] === blue) matches++;
    }
    return matches;
  }, color);
}

async function assignTask(owner, taskTitle, assignee, defaultReviewer = '', reviewer = ownerName) {
  const avatar = employeeDesk(owner, assignee);
  if (await avatar.getAttribute('aria-pressed') !== 'true') await avatar.click();
  await owner.locator('.desk-caption').getByRole('button', { name: 'Assign task', exact: true }).click();
  const dialog = owner.getByRole('dialog');
  assert.equal(await dialog.locator('select[name="assigneeId"] option:checked').textContent(), assignee);
  const selection = dialog.getByRole('combobox', { name: 'Reviewer', exact: true });
  assert.equal(await selection.locator('option:checked').textContent(), defaultReviewer);
  assert.equal(await selection.evaluate(select => select.checkValidity()), Boolean(defaultReviewer));
  await selection.selectOption({ label: reviewer });
  await fillFields(dialog, {
    'Task title': taskTitle, Description: description, 'Due date': '2027-01-15',
    'Starting points': '5', 'Scoring rationale': 'Draft plus review',
  });
  await dialog.getByRole('button', { name: 'Create task', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  await avatar.and(owner.locator('button[aria-description*="' + taskTitle + '"]')).waitFor();
  await avatar.focus();
  await owner.keyboard.press('Escape');
}

async function addEmployee(owner, name, email, password) {
  const avatar = owner.locator('.office-miniature [data-desk-kind="owner"]');
  await avatar.click();
  const action = owner.locator('.desk-caption').getByRole('button', { name: 'Add employee', exact: true });
  await action.waitFor();
  await owner.keyboard.press('Escape');
  await action.waitFor({ state: 'hidden' });
  await avatar.click();
  await action.click();
  const dialog = owner.getByRole('dialog');
  await fillFields(dialog, { 'Full name': name, Email: email, Password: password });
  await dialog.getByRole('button', { name: 'Add employee', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  await avatar.focus();
  await owner.keyboard.press('Escape');
}

// Hold the UI request while a second submission wins the same task version.
// Send it through Chrome, independent of the idle Playwright login connection.
async function submitWithConflict(page, endpoint, button, expectConflict) {
  const pending = Promise.withResolvers();
  await page.route(endpoint, pending.resolve, { times: 1 });
  await button.click();
  const route = await pending.promise;
  const original = route.request();
  const status = await page.evaluate(async ({ url, body }) => {
    const response = await fetch(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body,
    });
    return response.status;
  }, { url: original.url(), body: original.postData() });
  assert.equal(status, 200, 'the competing submission succeeds');
  expectConflict(original.url());
  await route.continue();
  assert.equal((await original.response())?.status(), 409, 'the stale submission conflicts');
}

async function expectStatus(page, status) {
  await page.getByRole('dialog').locator('.detail-meta').getByText(status, { exact: true }).waitFor();
}

async function expectHistoryAfterReload(page, language) {
  await page.reload();
  await openBoard(page);
  const labels = language === 'tr'
    ? ['Atandı', 'Çalışılıyor', 'Teslim edildi', 'Geri gönderildi', 'Teslim edildi', 'Onaylandı']
    : ['Assigned', 'In progress', 'Submitted', 'Changes requested', 'Submitted', 'Approved'];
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
    ownerName, employeeName, employeeName, ownerName, employeeName, ownerName,
  ]);
  assert.deepEqual(await events.locator('.event-note').allTextContents(), [
    initialEvidence, returnReason, revisedEvidence, approvalReason,
  ]);
  const times = await events.locator('time').evaluateAll(elements =>
    elements.map(time => ({ instant: Date.parse(time.dateTime), visible: time.textContent.trim() })));
  assert.equal(times.length, labels.length);
  assert.ok(times.every(time => Number.isFinite(time.instant) && time.visible.length > 0));
  assert.ok(times.every((time, index) => index === 0 || time.instant >= times[index - 1].instant));
  assert.equal(await dialog.getByRole('link', { name: revisedEvidence }).getAttribute('href'), revisedEvidence);
}

// Several sessions render the office in software on hosted runners. Keep each action bounded separately.
async function officeSessions(t) {
  const browser = await chromium.launch({
    ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }),
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  t.after(() => browser.close());
  const errors = [];
  let expectedConflict, revokedProject;
  async function newPage(locale) {
    const context = await browser.newContext({ baseURL, viewport: { width: 1440, height: 1000 }, locale });
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    await page.addInitScript(() => {
      window.avatarDrawCalls = 0;
      const getContext = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (...args) {
        const context = getContext.apply(this, args);
        if (args[0] === 'webgl2' && context) window.officeWebGLContext = context;
        return context;
      };
      const drawImage = CanvasRenderingContext2D.prototype.drawImage;
      CanvasRenderingContext2D.prototype.drawImage = function (sprite, ...args) {
        if (window.avatarSprites && this.canvas.closest?.('.office-miniature')
          && sprite.width === 160 && sprite.height === 194) window.avatarSprites.push(sprite);
        return drawImage.call(this, sprite, ...args);
      };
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
      if (revokedProject && message.location().url.endsWith('/api/state?agentProjectId=' + revokedProject)
          && message.text().includes('status of 404')) {
        revokedProject = undefined;
        return;
      }
      if (message.location().url === expectedConflict && message.text().includes('status of 409')) {
        expectedConflict = undefined;
        return;
      }
      errors.push(message.text() + ' (' + message.location().url + ')');
    });
    return page;
  }

  async function newSession(locale) {
    const page = await newPage(locale);
    await page.goto('/');
    assert.equal(await page.locator('html').getAttribute('lang'), 'en');
    assert.equal(await page.getByRole('combobox', { name: 'Language', exact: true }).inputValue(), 'en');
    return page;
  }
  const suffix = randomBytes(8).toString('hex');
  const password = randomBytes(18).toString('hex');
  const employeeUser = 'ipek_' + suffix + '@example.org';

  t.after(() => assert.deepEqual(errors, []));
  return { browser, newPage, newSession, suffix, password, employeeUser,
    expectRevocation(id) { revokedProject = id; }, expectConflict(url) { expectedConflict = url; } };
}

const team = ['Sam', 'Casey', 'Morgan Lee', 'Jo', 'Riley'];

async function staffedOffice(t, { approved = false, colleagues = 0, trackPickup = false } = {}) {
  const sessions = await officeSessions(t);
  const { newPage, password, suffix, employeeUser } = sessions;
  const owner = await newPage('en-US');
  const employee = await newPage('tr-TR');
  async function post(page, path, data) {
    const response = await page.request.post('/api/' + path, { data });
    assert.equal(response.ok(), true, path + ' returned ' + response.status());
    return response.json();
  }
  await post(owner, 'register', {
    company:'Cedar Studio', project:projectName, name:ownerName, username:randomUUID(), password,
  });
  const { id:assigneeId } = await post(owner, 'members', { name:employeeName, email:employeeUser, password });
  await post(employee, 'login', { email:employeeUser, password });
  for (const [index, name] of team.slice(0, colleagues).entries()) {
    await post(owner, 'members', { name, email:'employee' + index + '_' + suffix + '@example.org', password });
  }
  if (approved) {
    const { id } = await post(owner, 'tasks', { title, description, assigneeId, dueDate:'2027-01-15' });
    await post(employee, `tasks/${id}/submit`, { version:0, evidence:revisedEvidence });
    await post(owner, `tasks/${id}/review`, { version:1, decision:'approve', reason:approvalReason });
  }
  await employee.addInitScript(() => localStorage.setItem('artificial-company.language', 'tr'));
  if (trackPickup) await installTripClock(employee);
  await Promise.all([owner.goto('/'), employee.goto('/')]);
  await Promise.all([employeeDesk(owner).waitFor(), employeeDesk(employee).waitFor()]);
  return { ...sessions, owner, employee, office:owner.locator('.office-panel'), employeeOffice:employee.locator('.office-panel'),
    ownerDialog:owner.getByRole('dialog'), employeeDialog:employee.getByRole('dialog') };
}

test('registration and language settings work across sessions', { timeout: 90_000 }, async t => {
  const { newSession, suffix, password, employeeUser } = await officeSessions(t);
  const owner = await newSession('tr-TR');
  const auth = owner.locator('form');
  await owner.getByRole('group').getByRole('button', { name: 'Create a company', exact: true }).waitFor();
  await auth.getByLabel('Company name', { exact: true }).waitFor();
  await owner.screenshot({ path: join(screenshotDir, 'registration.png'), fullPage: true });
  await auth.getByLabel('Email', { exact: true }).waitFor();
  // Exercise the existing office against a legacy fixture without an external GitHub account.
  assert.equal((await owner.request.post('/api/register', { data: {
    company: 'Cedar Studio', project: projectName, name: ownerName, username: 'alex_' + suffix, password,
  } })).ok(), true);
  await owner.reload();
  const office = owner.locator('.office-panel');
  await office.waitFor();
  assert.deepEqual(await office.locator('canvas').evaluate(canvas => {
    const rect = canvas.getBoundingClientRect();
    return [rect.x, rect.y, rect.width, rect.height];
  }), await owner.evaluate(() => [0, 0, innerWidth, innerHeight]));
  assert.equal(await owner.locator('.sidebar, .topbar, .team-panel, .task-list').count(), 0);
  await office.and(owner.locator('[data-seat-count="1"]')).waitFor();
  assert.equal(await office.locator('[data-desk]').count(), 1);
  await office.getByRole('button', { name: 'Shared worktable', exact: true }).click();
  const board = owner.getByRole('navigation', { name: 'Shared worktable' });
  const myTasks = board.getByRole('button', { name: 'My tasks', exact: true });
  await myTasks.waitFor();
  assert.equal(await myTasks.getAttribute('aria-current'), 'page');
  for (const section of ['Help board', 'Performance', 'Team']) {
    const tab = board.getByRole('button', { name: section, exact: true });
    await tab.click();
    assert.equal(await tab.getAttribute('aria-current'), 'page');
    if (section === 'Team') await owner.getByRole('heading', { name: /Project team/ }).waitFor();
    await owner.getByRole('button', { name: 'Close board', exact: true }).click();
    const table = office.getByRole('button', { name: 'Shared worktable', exact: true });
    assert.equal(await table.evaluate(button => button === document.activeElement), true);
    await table.click();
    assert.equal(await myTasks.getAttribute('aria-current'), 'page');
  }
  await owner.getByRole('button', { name: 'Close board', exact: true }).click();
  await office.getByRole('button', { name: ownerName + ' · Company owner', exact: true }).waitFor();
  await owner.screenshot({ path: join(screenshotDir, 'office-owner.png'), fullPage: true });
  const ownerOnlyProjectPixels = await projectColorPixels(owner);

  await addEmployee(owner, employeeName, employeeUser, password);
  await office.and(owner.locator('[data-seat-count="2"]')).waitFor();
  assert.equal(await office.locator('[data-desk]').count(), 2);
  const canvas = office.getByRole('img', { name: /One employee has a seat/ });
  assert.ok(await owner.evaluate(() => window.avatarDrawCalls > 0), 'WebGL must draw the 3D avatar geometry');
  await owner.mouse.move(4, 4);
  const resting = await canvas.evaluate(element => element.toDataURL());
  const ownerViewOfDesk = employeeDesk(owner);
  assert.match(await ownerViewOfDesk.getAttribute('aria-label'), new RegExp(projectName));
  assert.match(await ownerViewOfDesk.getAttribute('aria-label'), /No tasks yet/);
  assert.ok(await projectColorPixels(owner) > ownerOnlyProjectPixels, 'The new employee desk shows the project color');
  await ownerViewOfDesk.hover();
  // Hover changes the 3D avatar pose. A transparent or missing sprite leaves identical pixels.
  const attentive = await canvas.evaluate(element => element.toDataURL());
  assert.ok(resting !== attentive, 'The employee avatar must change pose when its desk is hovered');
  await owner.mouse.move(4, 4);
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
  await fillFields(login, { 'E-posta veya kullanıcı adı': employeeUser, Parola: password + '-incorrect' });
  await login.getByRole('button', { name: 'Oturum aç', exact: true }).click();
  const loginError = login.getByRole('alert', { includeHidden: true });
  await loginError.filter({ hasText: 'Giriş bilgileri hatalı.' }).waitFor();
  await language.selectOption('en');
  assert.equal(await loginError.textContent(), 'Incorrect sign-in details.',
    'an unsuccessful login keeps its warning in the selected language');
  assert.equal(await loginError.isVisible(), true);
  await employee.getByRole('combobox', { name: 'Language', exact: true }).selectOption('tr');
  await login.getByLabel('Parola', { exact: true }).fill(password);
  await login.getByRole('button', { name: 'Oturum aç', exact: true }).click();
  await employeeDesk(employee).waitFor();
  const employeeOffice = employee.locator('.office-panel');
  await employeeOffice.and(employee.locator('[data-seat-count="2"]')).waitFor();
  let settings = await openPersonalSettings(employee, 'tr');
  await settings.getByRole('combobox', { name: 'Dil', exact: true }).selectOption('en');
  await settings.getByRole('combobox', { name: 'Language', exact: true }).selectOption('tr');
  await employee.reload();
  settings = await openPersonalSettings(employee, 'tr');
  assert.equal(await settings.getByRole('combobox', { name: 'Dil', exact: true }).inputValue(), 'tr');
  await settings.getByRole('button', { name: 'Kapat', exact: true }).click();
  await employee.keyboard.press('Escape');
  await employeeOffice.getByRole('img', { name: /1 çalışan için oturma yeri/ }).waitFor();
  assert.match(await employeeDesk(employee).getAttribute('aria-label'), new RegExp(projectName));
  assert.equal(await employee.getByRole('main').getByRole('button', { name: 'Görev oluştur', exact: true }).count(), 0);

  await employee.bringToFront();
  await showOffice(employee);
  settings = await openPersonalSettings(employee, 'tr');
  await settings.getByRole('button', { name: 'Oturumu kapat', exact: true }).click();
  await employee.locator('form').getByRole('button', { name: 'Oturum aç', exact: true }).waitFor();
});

test('an uncached avatar pose falls back to software and recovers after WebGL context loss', { timeout: 45_000 }, async t => {
  // A fresh page keeps the attentive owner pose out of the WebGL sprite cache.
  const { owner, office } = await staffedOffice(t);
  await owner.bringToFront();
  await showOffice(owner);
  const ownerDesk = office.getByRole('button', { name: ownerName + ' · Company owner', exact: true });
  await ownerDesk.waitFor();
  await office.getByRole('button', { name: 'Shared worktable', exact: true }).focus();
  await owner.evaluate(() => {
    window.officeWebGLExtension = window.officeWebGLContext.getExtension('WEBGL_lose_context');
    window.officeWebGLExtension.loseContext();
    window.avatarSprites = [];
  });
  await owner.waitForFunction(() => window.officeWebGLContext.isContextLost());
  await ownerDesk.focus();
  await owner.waitForFunction(() => window.avatarSprites.length > 0);
  assert.equal(await owner.evaluate(() => window.avatarSprites.length > 0 && window.avatarSprites.every(sprite => {
    const { data } = sprite.getContext('2d').getImageData(0, 0, sprite.width, sprite.height);
    return data.some((alpha, index) => index % 4 === 3 && alpha > 0);
  })), true, 'avatars stay visible when an active WebGL context is lost');
  const drawsBeforeRestore = await owner.evaluate(() => window.avatarDrawCalls);
  await owner.evaluate(() => window.officeWebGLExtension.restoreContext());
  await owner.waitForFunction(() => !window.officeWebGLContext.isContextLost());
  await office.getByRole('button', { name: 'Shared worktable', exact: true }).focus();
  await ownerDesk.focus();
  assert.ok(await owner.evaluate(() => window.avatarDrawCalls) > drawsBeforeRestore,
    'the same avatar pose uses WebGL again after the context is restored');
});

async function installTripClock(page) {
  await page.emulateMedia({ reducedMotion:'no-preference' });
  await page.clock.install();
}

async function pauseTripClock(page) {
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
}

// File pickup lasts 2.5 seconds. Sample the return trip explicitly, even when
// software rendering takes longer than the entire animation on a hosted runner.
async function checkPickup(page, name, count, trigger) {
  const pickup = page.waitForResponse(async response =>
    new URL(response.url()).pathname === '/api/state' && response.ok()
    && (await response.json()).filePickups.some(item => item.files === count));
  await trigger();
  await pickup;
  await page.clock.fastForward(1700);
  await employeeDesk(page, name).and(page.locator(`[data-carrying-files="${count}"]`)).waitFor();
  await page.clock.fastForward(1000);
  await employeeDesk(page, name).and(page.locator(`[data-desk-files="${count}"][data-carrying-files="0"]`)).waitFor();
  await page.clock.resume();
}

test('both desks follow a task through a submission conflict, revision and approval', { timeout: 100_000 }, async t => {
  const { owner, employee, office, ownerDialog, employeeDialog, expectConflict } =
    await staffedOffice(t, { trackPickup:true });
  const employeeWebGL = await employee.evaluateHandle(() => window.officeWebGLContext);
  await employeeDesk(employee).focus();
  await assignTask(owner, title, employeeName);
  await employee.bringToFront();
  await employeeDesk(employee).locator('[data-status="assigned"]').waitFor();
  assert.equal(await employeeWebGL.evaluate(context => context === window.officeWebGLContext && !context.isContextLost()), true,
    'a task update keeps the active office WebGL context');
  await employeeWebGL.dispose();
  assert.equal(await employeeDesk(employee).evaluate(avatar => avatar === document.activeElement), true,
    'an incoming task keeps keyboard focus on the employee avatar');
  await openBoard(owner);
  await taskButton(owner).click();
  await expectStatus(owner, 'Assigned');
  await ownerDialog.getByRole('button', { name: 'Close', exact: true }).click();
  await showOffice(owner);
  const ownerTable = office.getByRole('button', { name: 'Company owner desk', exact: true });
  const layout = ownerDialog.getByRole('combobox', { name: 'Weekly manager seats', exact: true });
  await employeeDesk(owner).click();
  assert.equal(await employeeDesk(owner).getAttribute('aria-pressed'), 'true');
  await ownerTable.click();
  await ownerDialog.getByRole('combobox', { name: 'Language', exact: true }).selectOption('tr');
  assert.equal(await employeeDesk(owner).getAttribute('aria-pressed'), 'true',
    'changing the office language keeps the same desk selected');
  await office.locator('.desk-caption.pinned').getByText(title + ' · Atandı', { exact: true }).waitFor();
  await ownerDialog.getByRole('combobox', { name: 'Dil', exact: true }).selectOption('en');
  await office.locator('.desk-caption.pinned').getByText(title + ' · Assigned', { exact: true }).waitFor();
  await layout.focus();
  await employee.bringToFront();
  await openBoard(employee);
  await taskButton(employee).click();
  await expectStatus(employee, 'Atandı');
  await employeeDialog.getByRole('button', { name: 'Göreve başla', exact: true }).click();
  await expectStatus(employee, 'Çalışılıyor');
  await employeeDialog.getByRole('button', { name: 'Kapat', exact: true }).click();
  await pauseTripClock(employee);
  await checkPickup(employee, employeeName, 1, () =>
    employee.getByRole('button', { name:'Panoyu kapat', exact:true }).click());
  await openBoard(employee);
  await taskButton(employee).click();
  await expectStatus(employee, 'Çalışılıyor');
  await employeeDialog.getByRole('heading', { name: 'Başlangıç puanı · 5' }).waitFor();
  await employeeDialog.getByText('Draft plus review', { exact: true }).waitFor();
  await employeeDialog.getByText(description, { exact: true }).waitFor();
  await employeeDialog.getByLabel('Teslim kanıtı', { exact: true }).fill(initialEvidence);
  await employeeDialog.getByRole('combobox', { name: 'Dil', exact: true }).selectOption('en');
  assert.equal(await employeeDialog.getByLabel('Submission evidence', { exact: true }).inputValue(), initialEvidence);
  await submitWithConflict(employee, '**/api/tasks/*/submit',
    employeeDialog.getByRole('button', { name: 'Submit work', exact: true }), expectConflict);
  await expectStatus(employee, 'In review');
  const conflict = employeeDialog.locator('.task-detail > [role="alert"]');
  assert.deepEqual(await conflict.allTextContents(), ['The task has been updated. Refresh it and try again.']);
  assert.equal(await conflict.isVisible(), true);
  await employeeDialog.getByRole('combobox', { name: 'Language', exact: true }).selectOption('tr');
  await expectStatus(employee, 'İncelemede');
  assert.equal(await conflict.textContent(), 'Görev güncellendi. Son durumu açıp yeniden deneyin.');
  assert.equal(await conflict.isVisible(), true);

  await owner.bringToFront();
  await employeeDesk(owner).locator('[data-status="submitted"]').waitFor();
  assert.equal(await layout.evaluate(select => select === document.activeElement), true,
    'background task updates preserve keyboard focus on Manager desks');
  assert.equal(await employeeDesk(owner).getAttribute('aria-pressed'), 'true',
    'a submitted task update keeps the same desk selected');
  await office.locator('.desk-caption.pinned').getByText(title + ' · In review', { exact: true }).waitFor();
  await ownerDialog.getByRole('button', { name: 'Close', exact: true }).click();
  await employeeDesk(owner).press('Escape');
  assert.equal(await employeeDesk(owner).getAttribute('aria-pressed'), 'false');
  await openBoard(owner);
  await taskButton(owner).click();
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
  await ownerDialog.getByRole('button', { name: 'Close', exact: true }).click();
  await employeeDialog.getByRole('button', { name: 'Kapat', exact: true }).click();

  await owner.bringToFront();
  await showOffice(owner);
  await showOffice(employee);
  for (const page of [owner, employee]) {
    await employeeDesk(page).locator('.desk-signal[data-status="approved"]').waitFor();
  }
});

test('adding employees updates the seat count and accessible label after each hire', { timeout: 90_000 }, async t => {
  const { owner, office, suffix, password } = await staffedOffice(t);
  await owner.bringToFront();
  for (const [index, name] of team.entries()) {
    await addEmployee(owner, name, 'employee' + index + '_' + suffix + '@example.org', password);
    const employeeCount = index + 2;
    await office.getByRole('img', { name: new RegExp(employeeCount + ' employees have seats') }).waitFor();
    await office.and(owner.locator(`[data-seat-count="${employeeCount + 1}"]`)).waitFor();
  }
});

test('an owner changes the shared seating layout for a full office', { timeout: 90_000 }, async t => {
  const { owner, employee, office, employeeOffice, ownerDialog } =
    await staffedOffice(t, { colleagues: team.length });
  const ownerTable = office.getByRole('button', { name: 'Company owner desk', exact: true });
  const layout = ownerDialog.getByRole('combobox', { name: 'Weekly manager seats', exact: true });
  await owner.bringToFront();
  await ownerTable.click();
  assert.equal(await layout.inputValue(), '0');
  for (const managerDesks of [0, 1, 2, 1, 0]) {
    const total = 7 + managerDesks;
    await owner.bringToFront();
    await layout.selectOption(String(managerDesks));
    await office.and(owner.locator(`[data-seat-count="${total}"]`)).waitFor();
    assert.equal(await office.locator('[data-desk]').count(), total);
    await employee.bringToFront();
    await employeeOffice.and(employee.locator(`[data-seat-count="${total}"]`)).waitFor();
    assert.equal(await employeeOffice.locator('[data-desk]').count(), total);
    assert.equal(await employeeOffice.getByRole('button', { name: /Haftalık yönetici koltuğu.*Boş/ }).count(), managerDesks);
    assert.equal(await employeeOffice.getByRole('combobox', { name: 'Haftalık yönetici koltukları', exact: true }).count(), 0);
    if (managerDesks === 2) {
      await employee.reload();
      await employeeOffice.and(employee.locator('[data-seat-count="9"]')).waitFor();
      assert.equal(await employee.getByRole('button', { name: 'Görev oluştur', exact: true }).count(), 0);
      await owner.bringToFront();
      await owner.reload();
      await ownerTable.click();
      assert.equal(await layout.inputValue(), '2');
      await ownerDialog.getByRole('button', { name: 'Close', exact: true }).click();
      await owner.screenshot({ path: join(screenshotDir, 'office-full.png'), fullPage: true });
      await ownerTable.click();
    }
  }
  await ownerDialog.getByRole('button', { name: 'Close', exact: true }).click();
});

test('help offers, contribution points and appeals respect reviewer and coworker access', { timeout: 120_000 }, async t => {
  const { owner, employee, office, employeeOffice, ownerDialog, employeeDialog, browser, newSession,
    suffix, password, expectConflict } = await staffedOffice(t, { approved:true, colleagues:team.length });
  // Establish focus in the active window before testing its survival across updates.
  await employee.bringToFront();
  const ownDesk = employeeDesk(employee);
  await ownDesk.focus();
  await ownDesk.and(employee.locator(':focus')).waitFor();
  await owner.bringToFront();
  await employeeDesk(owner).click();
  await office.locator('.desk-caption').getByRole('button', { name: 'Default reviewer' }).click();
  await ownerDialog.getByRole('combobox', { name: 'Default reviewer' }).selectOption({ label: team[0] });
  await ownerDialog.getByRole('button', { name: 'Save', exact: true }).click();
  await ownerDialog.waitFor({ state: 'hidden' });
  await office.locator('[data-desk-kind="owner"]').click();
  await office.locator('.desk-caption').getByRole('button', { name: 'Team settings' }).click();
  await ownerDialog.getByRole('combobox', { name: 'Employee', exact: true }).selectOption({ label: employeeName });
  assert.equal(await ownerDialog.locator('select[name="reviewerId"] option:checked').textContent(), team[0]);
  await ownerDialog.getByRole('button', { name: 'Close', exact: true }).click();
  await assignTask(owner, 'Publish the guide', employeeName, team[0]);
  await assignTask(owner, 'Check the diagrams', team[0]);
  await employeeDesk(owner, team[0]).locator('[data-status="assigned"]').waitFor();
  await employee.bringToFront();
  await employeeDesk(employee).locator('[data-status="assigned"]').waitFor();
  assert.equal(await ownDesk.evaluate(desk => desk === document.activeElement), true);
  const signals = ownDesk.locator('.desk-signal');
  assert.deepEqual((await signals.evaluateAll(items => items.map(item => item.dataset.status))).sort(), ['approved', 'assigned']);
  const accessibleStatuses = await ownDesk.getAttribute('aria-label');
  assert.match(accessibleStatuses, /Onaylandı/);
  assert.match(accessibleStatuses, /Atandı/);
  const colleagueDesk = employeeDesk(employee, team[0]);
  assert.equal(await colleagueDesk.locator('.desk-signal').count(), 0);
  assert.match(await colleagueDesk.getAttribute('aria-label'), /Görev durumu gizli/);
  assert.doesNotMatch(await colleagueDesk.getAttribute('aria-label'), /Atandı|Check the diagrams/);
  await openBoard(employee);
  assert.equal(await employee.getByRole('button', { name: /Check the diagrams/ }).count(), 0);

  await employee.getByRole('button', { name: /Publish the guide/ }).click();
  await employeeDialog.getByLabel('Hangi konuda yardıma ihtiyacınız var?').fill('Son metni gözden geçirebilir misiniz?');
  await employeeDialog.getByRole('button', { name: 'Yardım iste', exact: true }).click();
  await employee.getByRole('heading', { name: 'Yardımlaşma', exact: true }).waitFor();
  await employee.getByText('Son metni gözden geçirebilir misiniz?', { exact: true }).waitFor();

  const helper = await newSession('en-US');
  await helper.getByRole('group').getByRole('button', { name: 'Sign in', exact: true }).click();
  const helperLogin = helper.locator('form');
  await fillFields(helperLogin, { 'Email or username': 'employee0_' + suffix + '@example.org', Password: password });
  await helperLogin.getByRole('button', { name: 'Sign in', exact: true }).click();
  await openBoard(helper, 'help');
  await helper.getByRole('button', { name: 'Offer help', exact: true }).click();
  const helperDialog = helper.getByRole('dialog');
  await helperDialog.getByLabel('How can you help?').fill('I can proofread the guide.');
  const helpState = await (await helper.request.get('/api/state')).json();
  const requestForGuide = helpState.helpRequests.find(request => request.requester === employeeName);
  const offersUrl = `${baseURL}/api/help/${requestForGuide.taskId}/offers`;
  await helper.route(offersUrl, async route => {
    assert.equal((await helper.request.post(offersUrl, { data: route.request().postDataJSON() })).ok(), true);
    expectConflict(offersUrl);
    await route.continue();
  }, { times: 1 });
  await helperDialog.getByRole('button', { name: 'Offer help', exact: true }).click();
  const offerError = helperDialog.getByRole('alert', { includeHidden: true });
  await offerError.filter({ hasText: 'This help action is unavailable.' }).waitFor();
  await helperDialog.getByRole('combobox', { name: 'Language', exact: true }).selectOption('tr');
  assert.equal(await offerError.textContent(), 'Bu yardım işlemi şu anda kullanılamıyor.',
    'a conflicting offer keeps its warning in the selected language');
  assert.equal(await offerError.isVisible(), true);
  await helperDialog.getByRole('combobox', { name: 'Dil', exact: true }).selectOption('en');
  await helperDialog.getByRole('button', { name: 'Close', exact: true }).click();
  await helper.getByText('I can proofread the guide.', { exact: true }).waitFor();

  const secondHelper = await browser.newContext({ baseURL });
  assert.equal((await secondHelper.request.post('/api/login', {
    data: { email: 'employee1_' + suffix + '@example.org', password },
  })).ok(), true);
  const secondOffer = 'I can check the links.';
  assert.equal((await secondHelper.request.post(`/api/help/${requestForGuide.taskId}/offers`, {
    data: { note: secondOffer },
  })).ok(), true);
  await secondHelper.close();

  await employee.bringToFront();
  const secondAccept = employee.getByRole('listitem').filter({ hasText: secondOffer })
    .getByRole('button', { name: 'Teklifi kabul et', exact: true });
  await secondAccept.focus();
  const originalAccept = await secondAccept.elementHandle();
  assert.equal((await owner.request.post('/api/office/layout', { data: { managerDeskCount: 1 } })).ok(), true);
  await employee.evaluate(() => window.dispatchEvent(new Event('focus')));
  await employee.waitForFunction(button => !button.isConnected, originalAccept);
  assert.equal(await secondAccept.evaluate(button => button === document.activeElement), true,
    'background refresh keeps keyboard focus on the same help offer');
  await employee.getByRole('listitem').filter({ hasText: 'I can proofread the guide.' })
    .getByRole('button', { name: 'Teklifi kabul et', exact: true }).click();
  await employee.getByText('Kabul edildi', { exact: true }).waitFor();
  await secondAccept.click();
  assert.equal((await owner.request.post('/api/office/layout', { data: { managerDeskCount: 0 } })).ok(), true);
  await helper.bringToFront();
  await helper.getByRole('listitem').filter({ hasText: 'I can proofread the guide.' })
    .getByText('Accepted', { exact: true }).waitFor();

  await employee.bringToFront();
  await showOffice(employee);
  const requesterDesk = employeeOffice.getByRole('button', { name: /İpek Yılmaz.*Sam ile çalışıyor.*Casey ile çalışıyor/ });
  await requesterDesk.waitFor();
  assert.equal(await requesterDesk.evaluate(button => {
    window.avatarSprites = [];
    button.focus();
    const paintedAvatars = window.avatarSprites.length;
    window.avatarSprites = undefined;
    return paintedAvatars;
  }), 7, 'the office still paints all six employees and the owner while two helpers visit');
  const sam = employeeDesk(employee, 'Sam.*İpek Yılmaz');
  const casey = employeeDesk(employee, 'Casey.*İpek Yılmaz');
  for (const [visitor, name] of [[sam, 'Sam'], [casey, 'Casey']]) {
    await visitor.getByText(name, { exact: true }).waitFor();
    await visitor.click();
    await employeeOffice.locator('.desk-caption.pinned').getByText(name, { exact: true }).waitFor();
    await employee.keyboard.press('Escape');
    await employeeOffice.locator('.desk-caption.pinned').waitFor({ state: 'hidden' });
  }
  await openBoard(employee);
  await employee.getByRole('button', { name: /Publish the guide/ }).click();
  await employeeDialog.getByRole('button', { name: 'Göreve başla', exact: true }).click();
  await expectStatus(employee, 'Çalışılıyor');
  await employeeDialog.getByLabel('Teslim kanıtı', { exact: true }).fill('The guide is ready.');
  await employeeDialog.getByRole('button', { name: 'Teslim et', exact: true }).click();
  await employeeDialog.getByText('İncelemede', { exact: true }).first().waitFor();
  await owner.bringToFront();
  await openBoard(owner);
  await owner.getByRole('button', { name: /Publish the guide/ }).click();
  await ownerDialog.getByLabel('Review notes', { exact: true }).fill('Publication ready.');
  await ownerDialog.getByRole('button', { name: 'Approve', exact: true }).click();
  await ownerDialog.getByText('Approved', { exact: true }).first().waitFor();
  await ownerDialog.getByRole('button', { name: 'Close', exact: true }).click();
  await showOffice(owner);
  const ownerWebGL = await owner.evaluateHandle(() => window.officeWebGLContext);
  await openBoard(owner, 'help');
  await owner.waitForFunction(context => context.isContextLost(), ownerWebGL);
  await ownerWebGL.dispose();
  await owner.getByRole('listitem').filter({ hasText: 'I can proofread the guide.' })
    .getByRole('button', { name: 'Verify contribution', exact: true }).click();
  await fillFields(ownerDialog, { 'Contribution points': '3', 'Contribution rationale': 'Found two typos.' });
  await ownerDialog.getByRole('button', { name: 'Verify contribution', exact: true }).click();
  await owner.getByText('Verified contribution · 3 points', { exact: true }).waitFor();
  await openBoard(owner, 'performance');
  await owner.getByText('Found two typos.', { exact: true }).waitFor();
  await helper.bringToFront();
  await openBoard(helper, 'performance');
  await helper.getByText('Verified contribution · 3 points', { exact: true }).waitFor();
  assert.equal(await helper.getByText('Found two typos.', { exact: true }).count(), 0);
  assert.equal(await helper.getByText('Publish the guide', { exact: true }).count(), 0);
  await employee.bringToFront();
  await employeeDialog.getByRole('button', { name: 'Kapat', exact: true }).click();
  await openBoard(employee, 'performance');
  const scoreReview = employee.getByRole('article').filter({
    has: employee.getByRole('heading', { name: 'Publish the guide', exact: true }),
  });
  await scoreReview.getByRole('button', { name: 'Puan incelemesi iste', exact: true }).click();
  await employeeDialog.getByLabel('Puan gerekçesi', { exact: true }).fill('Ek düzenleme gerekti.');
  await employeeDialog.getByRole('button', { name: 'Puan incelemesi iste', exact: true }).click();
  await scoreReview.getByText('Ek düzenleme gerekti.', { exact: true }).waitFor();
  await owner.bringToFront();
  const ownerReview = owner.getByRole('article').filter({
    has: owner.getByRole('heading', { name: 'Publish the guide', exact: true }),
  });
  await ownerReview.getByRole('button', { name: 'Decide score review', exact: true }).click();
  await fillFields(ownerDialog, { 'Corrected points': '6', 'Scoring rationale': 'Additional editing confirmed.' });
  await ownerDialog.getByRole('button', { name: 'Decide score review', exact: true }).click();
  await ownerReview.getByText('Additional editing confirmed.', { exact: true }).waitFor();
  await employee.bringToFront();
  await scoreReview.getByRole('button', { name: 'Karara itiraz et', exact: true }).click();
  await employeeDialog.getByLabel('Puan gerekçesi', { exact: true }).fill('Son kontroller de hesaba katılsın.');
  await employee.route('**/api/score-reviews/*/appeal', async route => {
    const request = route.request();
    const competingAppeal = await employee.request.post(request.url(), { data: request.postDataJSON() });
    assert.equal(competingAppeal.ok(), true);
    expectConflict(request.url());
    await route.continue();
  }, { times: 1 });
  await employeeDialog.getByRole('button', { name: 'Karara itiraz et', exact: true }).click();
  const appealError = employeeDialog.getByRole('alert', { includeHidden: true });
  await appealError.filter({ hasText: 'Bu puan işlemi şu anda kullanılamıyor.' }).waitFor();
  await employeeDialog.getByRole('combobox', { name: 'Dil', exact: true }).selectOption('en');
  assert.equal(await appealError.textContent(), 'This scoring action is unavailable.',
    'a conflicting score appeal keeps its warning in the selected language');
  assert.equal(await appealError.isVisible(), true);
  await employeeDialog.getByRole('combobox', { name: 'Language', exact: true }).selectOption('tr');
  await employeeDialog.getByRole('button', { name: 'Kapat', exact: true }).click();
  await scoreReview.getByText('Son kontroller de hesaba katılsın.', { exact: true }).waitFor();
});

test('agent permissions, saved drafts and submission conflicts survive refreshes', { timeout: 100_000 }, async t => {
  const { owner, employee, office, employeeOffice, ownerDialog, employeeDialog, expectConflict } =
    await staffedOffice(t, { approved:true, colleagues:team.length });
  const conflict = employeeDialog.locator('.task-detail > [role="alert"]');
  await showOffice(employee);
  const employeeAgentDesk = employeeOffice.getByRole('button', { name: 'Ortak ajan masası', exact: true });
  assert.equal(await employeeOffice.locator('[data-desk-kind="agent"]').count(), 0);
  await employeeAgentDesk.click();
  await employee.getByRole('button', { name: 'Ajan talep et', exact: true }).click();
  await employeeDialog.getByLabel('Ajan adı', { exact: true }).fill('Özet yardımcısı');
  await employeeDialog.getByRole('button', { name: 'Ajan talep et', exact: true }).click();
  await employee.getByText('Özet yardımcısı', { exact: true }).waitFor();
  await employee.getByRole('listitem').filter({ hasText:'Özet yardımcısı' }).getByText(/Bekliyor/).waitFor();
  await showOffice(employee);
  await employeeOffice.and(employee.locator('[data-seat-count="7"]')).waitFor();
  await employeeAgentDesk.waitFor();
  assert.equal(await employeeOffice.getByRole('button', { name: /Özet yardımcısı/ }).count(), 0);
  await openBoard(employee);
  await taskButton(employee).click();
  const draftAgent = employeeDialog.getByRole('combobox', { name: 'Taslağı hazırlayacak ajan' });
  assert.equal(await draftAgent.count(), 0);
  await owner.bringToFront();
  await showOffice(owner);
  await office.getByRole('button', { name: 'Shared agent desk', exact: true }).click();
  const permission = owner.getByRole('listitem').filter({ hasText:employeeName })
    .getByRole('button', { name:'Can create agents', exact:true });
  await permission.click();
  await owner.locator('button[data-agent-permission][aria-pressed="true"]').waitFor();
  const request = owner.getByRole('listitem').filter({ hasText:'Özet yardımcısı' });
  await request.getByRole('button', { name:'Review request', exact:true }).click();
  await ownerDialog.getByLabel('Review notes', { exact:true }).fill('Approve the local agent trial.');
  await ownerDialog.getByRole('button', { name:'Approve', exact:true }).click();
  await request.getByText('Approve the local agent trial.', { exact:false }).waitFor();
  await employee.bringToFront();
  await draftAgent.waitFor();
  assert.equal(await draftAgent.getByRole('option').count(), 1,
    'an approved agent appears in the task dialog that was already open');
  assert.equal(await draftAgent.getByRole('option').first().textContent(), 'Özet yardımcısı');
  await draftAgent.focus();
  const secondAgent = await employee.request.post(`${baseURL}/api/agent-requests`, {
    data: { name: 'İkinci özet yardımcısı', clientKey: randomUUID() },
  });
  assert.equal(secondAgent.ok(), true);
  await draftAgent.getByRole('option', { name: 'İkinci özet yardımcısı', exact: true })
    .waitFor({ state: 'attached' });
  assert.equal(await draftAgent.evaluate(select => select === document.activeElement), true,
    'the drafting agent selector keeps keyboard focus as a new agent appears');
  const createDraft = employeeDialog.getByRole('button', { name: 'Teslim özeti taslağı oluştur', exact: true });
  await createDraft.focus();
  const thirdAgent = await employee.request.post(`${baseURL}/api/agent-requests`, {
    data: { name: 'Üçüncü özet yardımcısı', clientKey: randomUUID() },
  });
  assert.equal(thirdAgent.ok(), true);
  await draftAgent.getByRole('option', { name: 'Üçüncü özet yardımcısı', exact: true })
    .waitFor({ state: 'attached' });
  assert.equal(await createDraft.evaluate(button => button === document.activeElement), true,
    'the create draft button keeps keyboard focus as a new agent appears');
  const selectedAgent = await draftAgent.selectOption({ label: 'İkinci özet yardımcısı' });
  await createDraft.click();
  await employeeDialog.getByText('İkinci özet yardımcısı · Teslimden alıntı', { exact: true }).waitFor();
  assert.equal(await draftAgent.inputValue(), selectedAgent[0],
    'the selected agent stays selected after the draft is shown');
  await draftAgent.selectOption({ label: 'Özet yardımcısı' });
  await createDraft.click();
  await employeeDialog.getByText('Özet yardımcısı · Teslimden alıntı', { exact: true }).waitFor();
  const savedDrafts = employeeDialog.getByRole('combobox', { name: 'Kayıtlı taslaklar', exact: true });
  let releaseDraftRequest;
  const heldDraftRequest = new Promise(resolve => { releaseDraftRequest = resolve; });
  await employee.route('**/api/tasks/*/agent-draft', async route => {
    await heldDraftRequest;
    await route.continue();
  }, { times: 1 });
  await createDraft.click();
  try {
    await employeeDialog.locator('form[data-form="agent-draft"] button[type="submit"]:disabled').waitFor();
    await savedDrafts.selectOption({ label: 'İkinci özet yardımcısı' });
    assert.equal(await employeeDialog.getByText('İkinci özet yardımcısı · Teslimden alıntı', { exact: true }).count(), 1,
      'saved drafts can be read while another draft request is pending');
  } finally {
    releaseDraftRequest();
  }
  await employeeDialog.getByText('İkinci özet yardımcısı · Teslimden alıntı', { exact: true }).waitFor();
  await employeeDialog.getByRole('combobox', { name: 'Dil', exact: true }).selectOption('en');
  await employeeDialog.getByText('İkinci özet yardımcısı · Submission excerpt', { exact: true }).waitFor();
  await employeeDialog.getByRole('combobox', { name: 'Language', exact: true }).selectOption('tr');
  await savedDrafts.selectOption({ label: 'Özet yardımcısı' });
  await employeeDialog.getByText('Özet yardımcısı · Teslimden alıntı', { exact: true }).waitFor();
  const sameNameAgent = await employee.request.post(`${baseURL}/api/agent-requests`, {
    data: { name: 'Özet yardımcısı', clientKey: randomUUID() },
  });
  assert.equal(sameNameAgent.ok(), true);
  const matchingAgents = draftAgent.getByRole('option', { name: /^Özet yardımcısı/ });
  await matchingAgents.nth(1).waitFor({ state: 'attached' });
  const agentLabels = await matchingAgents.allTextContents();
  assert.equal(new Set(agentLabels).size, 2, 'same-name agents have distinct labels');
  await draftAgent.selectOption({ label: agentLabels[1] });
  await createDraft.click();
  const matchingDrafts = savedDrafts.getByRole('option', { name: /^Özet yardımcısı/ });
  await matchingDrafts.nth(1).waitFor({ state: 'attached' });
  const draftLabels = await matchingDrafts.allTextContents();
  assert.equal(new Set(draftLabels).size, 2, 'same-name drafts have distinct labels');
  const draftSummary = employeeDialog.getByRole('status').filter({ has: employee.locator('[data-draft-excerpt]') });
  assert.equal(await draftSummary.count(), 1, 'the selected draft is exposed as one live status');
  await savedDrafts.focus();
  for (const label of draftLabels) {
    await savedDrafts.selectOption({ label });
    assert.equal(await draftSummary.locator('[data-draft-caption]').innerText(), label + ' · Teslimden alıntı');
    assert.equal(await savedDrafts.evaluate(select => document.activeElement === select), true);
  }
  const collidingName = agentLabels[0];
  const collisionAgent = await employee.request.post(`${baseURL}/api/agent-requests`, {
    data: { name: collidingName, clientKey: randomUUID() },
  });
  assert.equal(collisionAgent.ok(), true);
  await matchingAgents.nth(2).waitFor({ state: 'attached' });
  assert.equal(new Set(await matchingAgents.allTextContents()).size, 3,
    'an agent name may contain the same suffix as a generated label');
  await employeeDialog.getByRole('button', { name: 'Kapat', exact: true }).click();

  const stateResponse = await employee.request.get(`${baseURL}/api/state`);
  const { user } = await stateResponse.json();
  const revisionTitle = 'Edit the office announcement';
  const assignment = await owner.request.post(`${baseURL}/api/tasks`, {
    data: { title: revisionTitle, assigneeId: user.id, dueDate: '2027-01-15' },
  });
  assert.equal(assignment.ok(), true);
  const { id: revisionTaskId } = await assignment.json();
  const revisionPath = `${baseURL}/api/tasks/${revisionTaskId}`;
  assert.equal((await employee.request.post(revisionPath + '/submit', {
    data: { version: 0, evidence: 'Initial announcement' },
  })).ok(), true);
  assert.equal((await owner.request.post(revisionPath + '/review', {
    data: { version: 1, decision: 'return', reason: 'Add a link' },
  })).ok(), true);
  await employee.getByRole('button', { name: new RegExp(revisionTitle) }).click();
  await employeeDialog.locator('.detail-meta').getByText('Geri gönderildi', { exact: true }).waitFor();
  const revisionEvidence = employeeDialog.getByLabel('Teslim kanıtı', { exact: true });
  const revisedEvidenceText = Array.from({ length: 18 }, (_, index) => `Announcement revision ${index + 1}`).join('\n');
  await revisionEvidence.fill(revisedEvidenceText);
  const evidenceScroll = await revisionEvidence.evaluate(area => {
    area.setSelectionRange(0, 12, 'backward');
    area.scrollTop = 90;
    return area.scrollTop;
  });
  assert.ok(evidenceScroll > 0);
  const dialogLanguage = employeeDialog.getByRole('combobox', { name: 'Dil', exact: true });
  await dialogLanguage.focus();
  const newAgentName = 'Duyuru yardımcısı';
  assert.equal((await employee.request.post(`${baseURL}/api/agent-requests`, {
    data: { name: newAgentName, clientKey: randomUUID() },
  })).ok(), true);
  await draftAgent.getByRole('option', { name: newAgentName, exact: true }).waitFor({ state: 'attached' });
  assert.equal(await dialogLanguage.evaluate(select => select === document.activeElement), true,
    'refreshing the task card keeps keyboard focus on its language selector');
  assert.equal(await revisionEvidence.inputValue(), revisedEvidenceText);
  assert.equal(await revisionEvidence.evaluate(area => area.scrollTop), evidenceScroll,
    'background refresh preserves the viewport inside the submission field');
  assert.deepEqual(await revisionEvidence.evaluate(area =>
    [area.selectionStart, area.selectionEnd, area.selectionDirection]), [0, 12, 'backward'],
    'background refresh keeps the selection in the unfinished submission');
  assert.equal(await employeeDialog.locator('form[data-form="submit"] [role="alert"]').isVisible(), false,
    'a changed agent list alone does not warn that the task changed');

  await submitWithConflict(employee, revisionPath + '/submit',
    employeeDialog.getByRole('button', { name: 'Teslim et', exact: true }), expectConflict);
  await conflict.waitFor();
  const closeTask = employeeDialog.getByRole('button', { name: 'Kapat', exact: true });
  await closeTask.focus();
  const latestAgentName = 'Teslim yardımcısı';
  assert.equal((await employee.request.post(`${baseURL}/api/agent-requests`, {
    data: { name: latestAgentName, clientKey: randomUUID() },
  })).ok(), true);
  await draftAgent.getByRole('option', { name: latestAgentName, exact: true }).waitFor({ state: 'attached' });
  assert.equal(await conflict.isVisible(), true, 'an agent list refresh keeps the submission conflict visible');
  assert.equal(await closeTask.evaluate(button => button === document.activeElement), true,
    'refreshing the task card keeps keyboard focus on its close button');
  await closeTask.press('Enter');
  await employeeDialog.waitFor({ state: 'hidden' });
});

test('weekly reviewers can publish office changes only during their own term', { timeout: 60_000 }, async t => {
  const { employee, employeeOffice, employeeDialog } = await staffedOffice(t, { approved:true, colleagues:1 });
  const draftAgent = employeeDialog.getByRole('combobox', { name: 'Taslağı hazırlayacak ajan' });
  let activeTerm = true;
  let startsAt = '2026-11-23T00:00:00+03:00';
  let sharedPreset = 'classic';
  const taskForWeeklyReview = 'Weekly review of a colleague’s submission';
  await employee.route('**/api/state', async route => {
    const response = await route.fetch();
    const snapshot = await response.json();
    snapshot.weeklyRoles = activeTerm ? [{ memberId: snapshot.user.id, seat: 1, startsAt,
      endsAt: '2026-12-07T00:00:00+03:00', reason: 'Browser trial', earnedPoints: 5, drawnByLot: false }] : [];
    snapshot.weeklyAppearance = { preset: sharedPreset, ownPreset: null, canPublish: activeTerm };
    if (activeTerm) {
      const approvedTask = snapshot.tasks.find(task => task.title === title);
      const colleague = snapshot.members.find(member => member.name === team[0]);
      snapshot.tasks.push({ ...approvedTask, id: -1, title: taskForWeeklyReview, assigneeId: colleague.id,
        status: 'submitted', version: 3, agentDraft: null, agentDrafts: [], history: approvedTask.history.slice(0, -1) });
    }
    await route.fulfill({ response, json: snapshot });
  });
  await employee.reload();
  await openBoard(employee);
  await employee.getByRole('button', { name: new RegExp(taskForWeeklyReview) }).click();
  await employeeDialog.getByRole('button', { name: 'Onayla', exact: true }).waitFor();
  assert.equal(await draftAgent.count(), 0, 'a weekly reviewer cannot draft a summary for a colleague’s task');
  await employeeDialog.getByRole('button', { name: 'Kapat', exact: true }).click();
  await showOffice(employee);
  await employeeDesk(employee).click();
  const appearanceAction = employeeOffice.locator('.desk-caption').getByRole('button', { name: 'Ortak ofis görünümü', exact: true });
  await appearanceAction.click();
  const preset = employeeDialog.getByRole('combobox', { name: 'Ortak ofis görünümü' });
  await preset.selectOption('garden');
  await preset.focus();
  sharedPreset = 'evening';
  await employee.evaluate(() => window.dispatchEvent(new Event('focus')));
  await employeeOffice.locator('[data-office-preset="evening"]').waitFor();
  assert.equal(await preset.inputValue(), 'garden');
  assert.equal(await preset.evaluate(select => select === document.activeElement), true);

  const publish = employeeDialog.locator('.appearance-form button[type="submit"]');
  await publish.focus();
  sharedPreset = 'garden';
  await employee.evaluate(() => window.dispatchEvent(new Event('focus')));
  await employeeOffice.locator('[data-office-preset="garden"]').waitFor();
  assert.equal(await publish.evaluate(button => button === document.activeElement), true,
    'the publish button keeps focus during the same weekly term');
  let publishedPreset;
  await employee.route('**/api/weekly-appearance', async route => {
    publishedPreset = route.request().postDataJSON().preset;
    sharedPreset = publishedPreset;
    await route.fulfill({ json: {} });
  }, { times: 1 });
  await preset.selectOption('evening');
  await publish.click();
  await employeeOffice.locator('[data-office-preset="evening"]').waitFor();
  assert.equal(publishedPreset, 'evening');

  startsAt = '2026-11-30T00:00:00+03:00';
  sharedPreset = 'classic';
  await employee.evaluate(() => window.dispatchEvent(new Event('focus')));
  await employeeOffice.locator('[data-office-preset="classic"]').waitFor();
  assert.equal(await preset.inputValue(), 'classic');

  activeTerm = false;
  await employee.evaluate(() => window.dispatchEvent(new Event('focus')));
  await preset.waitFor({ state: 'detached' });
  await appearanceAction.waitFor({ state: 'detached' });
});

test('the square desk keeps the company team after a save, reload and switch to an empty project', { timeout: 60_000 }, async t => {
  const { owner, ownerDialog } = await staffedOffice(t);
  await owner.route('**/api/company/codex-cli/status', route => route.fulfill({ json:{ status:'ready' } }));
  const desk = owner.getByRole('button', {name:'Shared agent desk', exact:true});
  const names = owner.locator('.office-miniature .avatar-name:visible').filter({hasText:/^codex-/});
  const deskImage = async () => {
    const box = await desk.boundingBox();
    return owner.locator('.office-miniature canvas').evaluate(async (canvas, {x,y,width,height}) => {
      const scale = canvas.width / canvas.clientWidth;
      const pixels = canvas.getContext('2d').getImageData(x*scale, y*scale, width*scale, height*scale).data;
      return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', pixels)));
    }, box);
  };
  const empty = await deskImage();
  async function openRoster() {
    await openBoard(owner);
    await owner.getByRole('button', {name:'Company roster', exact:true}).click();
  }
  async function closeRoster() {
    await ownerDialog.getByRole('button', {name:'Close', exact:true}).click();
    await owner.getByRole('button', {name:'Close board'}).click();
    await desk.waitFor();
  }
  await openRoster();
  await ownerDialog.getByLabel('Manager', {exact:true}).fill('codex-lead');
  await ownerDialog.getByLabel('Developers (one model per line)').fill('codex-dev\ncodex-dev');
  await ownerDialog.getByRole('button', {name:'Save', exact:true}).click();
  await closeRoster();
  const expected = ['codex-lead', 'codex-dev', 'codex-dev'];
  assert.deepEqual(await names.allTextContents(), expected);
  assert.notDeepEqual(await deskImage(), empty, 'avatars are drawn on the canvas as well as labelled');
  assert.equal(await owner.locator('[data-agent-job]').count(), 0);
  await owner.reload();
  await desk.waitFor();
  assert.deepEqual(await names.allTextContents(), expected);
  await openRoster();
  await ownerDialog.getByLabel('New project name').fill('Empty office');
  await ownerDialog.getByRole('button', {name:'Create project', exact:true}).click();
  await ownerDialog.getByRole('option', {name:'Empty office'}).waitFor({state:'attached'});
  await closeRoster();
  assert.deepEqual(await names.allTextContents(), expected);
  await openRoster();
  assert.equal(await ownerDialog.getByRole('textbox', {name:'Manager', exact:true}).inputValue(), 'codex-lead');
  await ownerDialog.getByLabel('Tester', {exact:true}).fill('codex-test');
  await ownerDialog.getByRole('button', {name:'Save', exact:true}).click();
  await ownerDialog.locator('select[name="rosterProject"]').selectOption({label:projectName});
  await closeRoster();
  assert.deepEqual(await names.allTextContents(), [...expected, 'codex-test']);
});

test('the owner grants and revokes access to text jobs in the selected project', { timeout: 45_000 }, async t => {
  const { owner, ownerDialog, employee, expectRevocation } = await staffedOffice(t);
  await owner.route('**/api/company/codex-cli/status', route => route.fulfill({ json:{ status:'ready' } }));
  await openBoard(owner);
  await owner.getByRole('button', { name:'Company roster', exact:true }).click();
  const grant = ownerDialog.getByRole('button', { name:'Grant access', exact:true });
  const revoke = ownerDialog.getByRole('button', { name:'Revoke access', exact:true });
  await grant.click();
  await revoke.waitFor();
  await ownerDialog.getByLabel('New project name').fill('Other office');
  await ownerDialog.getByRole('button', {name:'Create project', exact:true}).click();
  await grant.waitFor();
  assert.equal(await revoke.count(), 0);
  await grant.click();
  await revoke.waitFor();
  await ownerDialog.locator('select[name="rosterProject"]').selectOption({label:projectName});
  await revoke.click();
  await grant.waitFor();
  await ownerDialog.getByRole('button', {name:'Close', exact:true}).click();
  await owner.getByRole('button', {name:'Company roster', exact:true}).click();
  await grant.waitFor();
  await employee.bringToFront();
  await openBoard(employee);
  const shared = employee.getByRole('button', { name:'Other office', exact:true });
  await shared.click();
  await employee.getByText('Henüz paylaşılan metin işi yok.').waitFor();
  expectRevocation(await shared.getAttribute('data-text-project'));
  await ownerDialog.locator('select[name="rosterProject"]').selectOption({label:'Other office'});
  await revoke.click();
  await grant.waitFor();
  await employee.evaluate(() => window.dispatchEvent(new Event('focus')));
  await shared.waitFor({state:'detached'});
});

test('a worktable pickup carries two files together and leaves a colleague’s file waiting', { timeout: 60_000 }, async t => {
  const browser = await chromium.launch({
    ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }),
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  t.after(() => browser.close());
  const owner = await browser.newPage({ baseURL });
  const worker = await browser.newPage({ baseURL });
  const suffix = randomBytes(6).toString('hex');
  const password = randomBytes(16).toString('hex');
  const workerLogin = { username: 'pickup_worker_' + suffix, password };
  async function post(page, path, data) {
    const response = await page.request.post('/api/' + path, { data });
    assert.equal(response.ok(), true, path);
  }
  await post(owner, 'register', { company: 'Pickup office', project: 'Files', name: 'Ada', username: 'pickup_owner_' + suffix, password });
  await post(owner, 'members', { ...workerLogin, name: 'Can' });
  await post(owner, 'members', { username: 'pickup_peer_' + suffix, password, name: 'Ece' });
  const snapshot = await (await owner.request.get('/api/state')).json();
  async function assign(title, member) {
    await post(owner, 'tasks', { title, assigneeId: snapshot.members.find(person => person.name === member).id,
      dueDate: '2027-01-15', reviewerId: snapshot.user.id });
  }
  await installTripClock(owner);
  await pauseTripClock(owner);
  await owner.goto('/');
  const stack = owner.locator('.office-miniature');
  await stack.waitFor();
  await assign('First pickup', 'Can');
  await owner.evaluate(() => window.dispatchEvent(new Event('focus')));
  await owner.locator('[data-desk-kind="owner"][data-carrying-files="1"]').waitFor();
  await owner.clock.fastForward(2600);
  await assign('Second pickup', 'Can');
  await assign('Waiting for Ece', 'Ece');
  await post(worker, 'login', workerLogin);
  await installTripClock(worker);
  await pauseTripClock(worker);
  await worker.goto('/');
  await openBoard(worker);
  const dialog = worker.getByRole('dialog');
  async function start(title) {
    await worker.getByRole('button', { name: new RegExp(title) }).click();
    await dialog.getByRole('button', { name: 'Start task', exact: true }).click();
    await expectStatus(worker, 'In progress');
    await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  }
  await start('First pickup');
  await start('Second pickup');
  const before = await (await worker.request.get('/api/state')).json();
  assert.equal(before.tasks.filter(task => task.status === 'working').length, 2);
  assert.deepEqual(before.filePickups, []);
  assert.equal(before.workFiles.reduce((total, files) => total + files.waiting, 0), 3);
  const avatar = employeeDesk(worker, 'Can');
  await checkPickup(worker, 'Can', 2, () =>
    worker.getByRole('button', { name:'Close board', exact:true }).click());
  await checkPickup(owner, 'Can', 2, async () => {
    await owner.bringToFront();
    await owner.evaluate(() => window.dispatchEvent(new Event('focus')));
  });
  await stack.and(owner.locator('[data-waiting-files="1"]')).waitFor();
  await assign('Resume after closing', 'Can');
  await worker.bringToFront();
  await openBoard(worker);
  await start('Resume after closing');
  await worker.reload();
  await avatar.and(worker.locator('[data-desk-files="3"][data-carrying-files="0"]')).waitFor();
  await openBoard(worker);
  await worker.getByRole('button', { name: /Resume after closing.*In progress/ }).waitFor();
});

test('the office preview renders avatars after WebGL setup fails', async t => {
  const browser = await chromium.launch({
    ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }),
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  t.after(() => browser.close());
  const preview = await browser.newPage({ baseURL });
  await preview.addInitScript(() => {
    window.setupFailures = 0;
    window.gpuDraws = 0;
    window.previewAvatar = undefined;
    const gpuCanvases = new WeakSet();
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (...args) {
      const context = getContext.apply(this, args);
      if (args[0] === 'webgl2' && context) gpuCanvases.add(this);
      return context;
    };
    const width = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, 'width');
    Object.defineProperty(HTMLCanvasElement.prototype, 'width', {
      ...width,
      set(value) {
        if (value === 160 && gpuCanvases.has(this)) {
          window.setupFailures++;
          throw new DOMException('Cannot resize the WebGL canvas', 'InvalidStateError');
        }
        width.set.call(this, value);
      },
    });
    const drawElements = WebGL2RenderingContext.prototype.drawElements;
    WebGL2RenderingContext.prototype.drawElements = function (...args) {
      window.gpuDraws++;
      return drawElements.apply(this, args);
    };
    const drawImage = CanvasRenderingContext2D.prototype.drawImage;
    CanvasRenderingContext2D.prototype.drawImage = function (source, ...args) {
      if (this.canvas.closest?.('.auth-scene') && source.width === 160 && source.height === 194) {
        window.previewAvatar = source;
      }
      return drawImage.call(this, source, ...args);
    };
  });
  await preview.goto('/');
  await preview.getByRole('button', { name: 'Create company', exact: true }).waitFor();
  assert.equal(await preview.evaluate(() => window.setupFailures), 1);
  assert.equal(await preview.evaluate(() => window.gpuDraws), 0,
    'a partially initialized renderer never draws');
  assert.equal(await preview.evaluate(() => {
    const canvas = window.previewAvatar;
    const data = canvas?.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    return data?.some((alpha, index) => index % 4 === 3 && alpha > 0);
  }), true, 'the preview still paints a visible avatar');
});
