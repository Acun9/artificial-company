import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import test from 'node:test';

const base = process.env.AC_TEST_URL || 'http://127.0.0.1:18081';
const unique = randomBytes(6).toString('hex');
const password = randomBytes(18).toString('hex');

test('email owners can set up without GitHub and share the legacy identifier namespace', async () => {
  const owner = browserSession(), returning = browserSession(), duplicate = browserSession();
  const email = 'OWNER+' + unique + '@example.org';
  const company = { company: 'Email office', project: 'Office', name: 'Ada', password };
  await owner('POST', '/register', { ...company, email: ' ' + email + ' ' });
  assert.equal((await owner('GET', '/state')).company.name, company.company);
  assert.equal((await owner('GET', '/profile')).required, true);
  await returning('POST', '/login', { email: email.toLowerCase(), password });
  const connection = await returning('GET', '/company/github');
  assert.equal(connection.connected, false);
  assert.equal(connection.canConnect, true);
  await returning('POST', '/company/github/finish', { state: 'invalid', code: 'invalid' }, 400);
  assert.equal((await returning('GET', '/state')).company.name, company.company);
  await returning('POST', '/profile', {
    firstName: 'Ada', lastName: 'Test', title: 'Engineer', gender: 'Woman',
    age: 30, nationality: 'TR', country: 'Türkiye', city: 'Istanbul', communication: 'English',
    hairStyle: 'short', hair: '#48413d', skin: '#d7a07c', shirt: '#b16644',
    bottomStyle: 'pants', bottom: '#484d48', shoes: '#5e4b3e'
  });
  assert.equal((await owner('GET', '/profile')).required, false);
  assert.equal((await owner('GET', '/state')).user.name, 'Ada Test');
  await duplicate('POST', '/register', { ...company, email: email.toLowerCase() }, 409);
  await duplicate('POST', '/register', { ...company, username: email }, 409);
  await duplicate('POST', '/register', { ...company, email: 'invalid' }, 400);
  await duplicate('POST', '/login', { email, password: password + 'wrong' }, 401);
  await returning('POST', '/logout', {});
  await returning('GET', '/company/github', undefined, 401);
});

test('the owner can save a default reviewer and a task keeps its own reviewer', async () => {
  const owner = browserSession(), employee = browserSession(), outsider = browserSession();
  const login = { username: 'review_employee_' + unique, password };
  const company = { company: 'Review Studio', project: 'Office', name: 'Ada', password };
  await owner('POST', '/register', { ...company, username: 'review_owner_' + unique });
  await outsider('POST', '/register', { ...company, username: 'review_outsider_' + unique });
  await owner('POST', '/members', { ...login, name: 'Can' });
  await owner('POST', '/members', { username: 'review_peer_' + unique, password, name: 'Ece' });
  await employee('POST', '/login', login);
  const initial = await owner('GET', '/state');
  const assignee = initial.members.find(member => member.name === 'Can');
  const peer = initial.members.find(member => member.name === 'Ece');
  const other = (await outsider('GET', '/state')).user;
  assert.equal(assignee.defaultReviewerId, null);
  const path = `/members/${assignee.id}/default-reviewer`;
  await employee('POST', path, { reviewerId: peer.id }, 403);
  await owner('POST', path, { reviewerId: other.id }, 400);
  await owner('POST', path, { reviewerId: peer.id });
  const task = await owner('POST', '/tasks', {
    title: 'Review assignment', assigneeId: assignee.id, reviewerId: peer.id, dueDate: '2027-01-01',
  });
  const input = { title: 'Self review assignment', assigneeId: assignee.id, dueDate: '2027-01-01' };
  await owner('POST', '/tasks', { ...input, reviewerId: other.id }, 400);
  await owner('POST', path, { reviewerId: assignee.id });
  const selfReview = await owner('POST', '/tasks', { ...input, reviewerId: assignee.id });
  assert.equal((await employee('GET', `/tasks/${selfReview.id}`)).reviewerId, assignee.id);
  await owner('POST', path, { reviewerId: initial.user.id });
  const updated = await owner('GET', '/state');
  assert.equal(updated.members.find(member => member.id === assignee.id).defaultReviewerId, initial.user.id);
  assert.equal((await employee('GET', `/tasks/${task.id}`)).reviewerId, peer.id);
  await owner('POST', path, { reviewerId: null });
  assert.equal((await owner('GET', '/state')).members.find(member => member.id === assignee.id).defaultReviewerId, null);
});

function browserSession(language) {
  let cookie = '';
  return async (method, path, data, expected = 200) => {
    const headers = { Accept: 'application/json' };
    if (language) headers['Accept-Language'] = language;
    if (cookie) headers.Cookie = cookie;
    if (data !== undefined) headers['Content-Type'] = 'application/json';
    const response = await fetch(base + '/api' + path, {
      method, headers, body: data === undefined ? undefined : JSON.stringify(data)
    });
    const setCookie = response.headers.getSetCookie()[0];
    if (setCookie) cookie = setCookie.split(';', 1)[0];
    const result = await response.json();
    const statuses = Array.isArray(expected) ? expected : [expected];
    assert.ok(statuses.includes(response.status), method + ' ' + path + ' → ' + response.status + ' ' + (result.error || ''));
    return result;
  };
}

test('the selected reviewer and owner can each decide a submission, never the author', async () => {
  const owner = browserSession(), author = browserSession(), reviewer = browserSession(), peer = browserSession();
  await owner('POST', '/register', {company:'Studio', project:'Reviews', name:'Ada', password,
    email:'reviewer_'+unique+'@example.org'});
  async function member(name, session) {
    const login = { username:name+'_'+unique, password };
    const {id} = await owner('POST', '/members', {name, ...login});
    await session('POST', '/login', login);
    return id;
  }
  const assigneeId = await member('Can', author);
  const reviewerId = await member('Ece', reviewer);
  await member('Peer', peer);
  const create = async reviewerId => '/tasks/' + (await owner('POST','/tasks', {
    title:'Review me', assigneeId, reviewerId, dueDate:'2027-01-15',
  })).id;
  const path = await create(reviewerId);
  await reviewer('GET', path, undefined, 404);
  await author('POST', path+'/submit', {version:0,evidence:'Draft'});
  assert.equal((await reviewer('GET','/state')).tasks[0].status, 'submitted');
  assert.equal((await reviewer('GET',path)).history.at(-1).note, 'Draft');
  await peer('GET', path, undefined, 404);
  const approve = {version:1,decision:'approve',reason:'Ready'};
  await peer('POST', path+'/review', approve, 403);
  await author('POST', path+'/review', approve, 403);
  await reviewer('POST', path+'/review', {version:1,decision:'return',reason:'Revise'});
  await reviewer('GET', path, undefined, 404);
  await author('POST', path+'/submit', {version:2,evidence:'Second'});
  await owner('POST', path+'/review', {...approve,version:3});
  const history = (await author('GET',path)).history;
  assert.equal(history[2].actor, 'Ece');
  assert.equal(history.at(-1).actor, 'Ada');
  const next = await create(reviewerId);
  await author('POST', next+'/submit', {version:0,evidence:'Review'});
  await reviewer('POST', next+'/review', approve);
  assert.equal((await owner('GET',next)).history.at(-1).actor, 'Ece');
  const own = await create(assigneeId);
  await author('POST',own+'/submit',{version:0,evidence:'Own work'});
  await author('POST',own+'/review',approve,403);
});

test('only the owner can create projects and the project list stays in the company', async () => {
  const owner = browserSession(), employee = browserSession(), outsider = browserSession();
  const login = { username: 'project_worker_' + unique, password };
  const company = { company: 'Project Studio', project: 'First office', name: 'Ada', password };
  await owner('POST', '/register', { ...company, username: 'project_owner_' + unique });
  await outsider('POST', '/register', { ...company, username: 'project_outsider_' + unique });
  await owner('POST', '/members', { ...login, name: 'Can' });
  await employee('POST', '/login', login);
  await employee('POST', '/company/projects', { name: 'Restricted' }, 403);
  await owner('POST', '/company/projects', { name: 'Second office' });
  const projects = await owner('GET', '/company/projects');
  assert.deepEqual(projects.map(project => project.name), ['First office', 'Second office']);
  assert.deepEqual((await outsider('GET', '/company/projects')).map(project => project.name), ['First office']);
  const route = id => `/company/projects/${id}/roster`;
  const first = { roles: [{ role: 'developer', model: 'codex-dev' }, { role: 'manager', model: 'codex-lead' }] };
  const second = { roles: [{ role: 'tester', model: 'codex-test' }] };
  await owner('POST', route(projects[0].id), first);
  assert.deepEqual((await owner('GET', route(projects[1].id))).roles.map(r => r.model), ['codex-dev','codex-lead']);
  const saved = await owner('POST', route(projects[1].id), second);
  assert.deepEqual(saved.roles.map(r => r.model), ['codex-test']);
  await outsider('GET', route(projects[0].id), undefined, 404);
  await employee('POST', route(projects[0].id), second, 403);
  await owner('POST', route(projects[0].id), { roles: [{ role: 'unknown', model: 'codex-test' }] }, 400);
  const seatMembers = (await owner('GET', '/state')).members.map(({id, name}) => ({id, name}));
  assert.deepEqual(seatMembers.map(m => m.name), ['Ada', 'Can']);
  for (const i of [0, 1]) {
    assert.deepEqual(await owner('GET', route(projects[i].id)), {
      roles: saved.roles, seatMembers,
      textReaders: [{ ...seatMembers[1], allowed:false }],
    });
  }
});

test('one owner uses the company team with separate project histories and shared seats', async () => {
  const owner = browserSession(), employee = browserSession(), outsider = browserSession();
  const company = { company:'Studio', project:'Alpha', name:'Ada', password };
  await owner('POST', '/register', { ...company, email:'multi_' + unique + '@example.org' });
  await outsider('POST', '/register', { ...company, email:'other_' + unique + '@example.org' });
  const login = { username:'multi_worker_' + unique, password };
  await owner('POST', '/members', { ...login, name:'Can' });
  await employee('POST', '/login', login);
  const a = (await owner('GET', '/state')).project;
  const b = await owner('POST', '/company/projects', { name:'Beta' });
  const state = project => '/state?agentProjectId=' + project.id;
  const jobs = project => '/company/projects/' + project.id + '/jobs';
  await owner('POST', '/company/projects/' + a.id + '/roster', {
    roles:[{ role:'manager', model:'lead' }, { role:'developer', model:'dev' }],
  });
  assert.deepEqual((await outsider('GET', '/state')).deskAgents, []);
  const results = [];
  for (const project of [b, a]) {
    const selected = await owner('GET', state(project));
    assert.deepEqual(selected.agentProject, project);
    assert.deepEqual(selected.project, a);
    assert.deepEqual(selected.agentJobs, []);
    assert.deepEqual(selected.deskAgents, [
      { role:'manager', position:0, name:'lead' },
      { role:'developer', position:1, name:'dev' },
    ]);
    const path = jobs(project) + '/seats';
    const request = { clientKey:randomUUID(), name:'Deniz' };
    const [first, retry] = await Promise.all([owner('POST', path, request), owner('POST', path, request)]);
    assert.deepEqual(retry, first);
    await owner('POST', path, { ...request, name:'Another' }, 409);
    const result = await owner('GET', jobs(project) + '/' + first.id);
    assert.equal(result.job.name, 'lead');
    assert.equal(result.job.status, 'delivered');
    assert.match(result.deliverable, /Deniz/);
    assert.equal(result.usage.calls, 0);
    assert.equal((await owner('GET', jobs(project) + '/' + first.id + '/detail')).deliverable, result.deliverable);
    results.push(first.id);
  }
  const alpha = await owner('GET', state(a)), beta = await owner('GET', state(b));
  assert.deepEqual(alpha.agentJobs.map(j => j.id), [results[1]]);
  assert.deepEqual(beta.agentJobs.map(j => j.id), [results[0]]);
  await owner('POST', jobs(b) + '/' + results[0] + '/cancel', {}, 409);
  await outsider('POST', jobs(b) + '/' + results[0] + '/cancel', {}, 404);
  await owner('POST', jobs(b) + '/repository-review', {repositoryId:1, paths:['bad.js:9-1']}, 400);
  assert.equal((await owner('GET', jobs(b) + '/' + results[0])).job.status, 'delivered');
  assert.equal(alpha.tableSeats.length, 2);
  assert.deepEqual(alpha.tableSeats, beta.tableSeats);
  assert.deepEqual((await owner('GET', '/state')).agentJobs, alpha.agentJobs);
  await owner('GET', jobs(a) + '/' + results[0], undefined, 404);
  for (const other of [employee, outsider]) {
    await other('GET', state(b), undefined, 404);
    await other('GET', jobs(b) + '/' + results[0] + '/detail', undefined, 404);
    await other('POST', jobs(b) + '/seats', { clientKey:randomUUID(), name:'Wrong' }, 404);
  }
  const homeJob = jobs(a) + '/' + results[1];
  await employee('GET', homeJob + '/detail', undefined, 403);
  await employee('GET', homeJob, undefined, 403);
  const home = await employee('GET', state(a));
  assert.deepEqual(home.deskAgents, [
    {role:'manager', position:0, name:null}, {role:'developer', position:1, name:null},
  ]);
  const employeeJob = home.agentJobs[0];
  assert.equal(employeeJob.status, 'delivered');
  assert.equal(employeeJob.canReadDetail, false);
  const memberId = (await employee('GET', '/state')).user.id;
  const permission = project => '/company/projects/' + project.id + '/text-readers/' + memberId;
  await employee('POST', permission(a), { allowed:true }, 403);
  await outsider('POST', permission(a), { allowed:true }, 404);
  const foreignMember = (await outsider('GET', '/state')).user;
  await owner('POST', '/company/projects/' + b.id + '/text-readers/' + foreignMember.id, { allowed:true }, 404);
  assert.deepEqual((await employee('GET', '/state')).textProjects, []);
  await owner('POST', permission(b), { allowed:true });
  const shared = await employee('GET', state(b));
  assert.deepEqual(shared.project, a);
  assert.deepEqual(shared.agentProject, b);
  assert.deepEqual(shared.textProjects, [b]);
  assert.deepEqual(shared.agentJobs, []);
  assert.deepEqual(shared.deskAgents, home.deskAgents);
  await employee('GET', jobs(b) + '/' + results[0], undefined, 403);
  await employee('GET', jobs(b) + '/' + results[0] + '/detail', undefined, 403);
  await employee('GET', '/company/projects/' + b.id + '/roster', undefined, 403);
  await owner('POST', permission(b), { allowed:false });
  await employee('GET', state(b), undefined, 404);
  await owner('POST', permission(a), {}, 400);
  await owner('POST', permission(a), { allowed:true });
  const readers = async () => (await owner('GET', '/company/projects/' + a.id + '/roster')).textReaders;
  assert.deepEqual(await readers(), [{ id:memberId, name:'Can', allowed:true }]);
  // Seating, usage and other projects stay private even with text access.
  await employee('GET', homeJob + '/detail', undefined, 403);
  await employee('GET', homeJob, undefined, 403);
  await employee('GET', state(b), undefined, 404);
  await owner('POST', permission(a), { allowed:false });
  assert.equal((await readers())[0].allowed, false);
  await employee('POST', jobs(a) + '/seats', { clientKey:randomUUID(), name:'Wrong' }, 403);
  await owner('POST', jobs(a) + '/seats', { clientKey:randomUUID(), name:'Bad', memberId:alpha.user.id }, 400);
  const agent = {role:'developer', position:1};
  await owner('POST', jobs(a) + '/seats', {clientKey:randomUUID(), agent});
  await owner('POST', jobs(b) + '/seats', {clientKey:randomUUID(), agent}, 409);
  assert.deepEqual((await owner('GET', state(b))).deskAgents, [{ role:'manager', position:0, name:'lead' }]);
  for (let i = 0; i < 5; i++) {
    await owner('POST', jobs(a) + '/seats', { clientKey:randomUUID(), name:'Extra ' + i });
  }
  const full = await owner('POST', jobs(b) + '/seats', { clientKey:randomUUID(), name:'Ninth' }, 409);
  assert.equal(full.code, 'table.full');
  assert.equal((await owner('GET', state(b))).agentJobs.length, 1);
});

test('reordering company managers changes who receives briefs and preserves occupied agent seats', async () => {
  const owner = browserSession();
  await owner('POST', '/register', {company:'Roster', project:'Alpha', name:'Ada', password, username:randomUUID()});
  const alpha = (await owner('GET', '/state')).project;
  const beta = await owner('POST', '/company/projects', {name:'Beta'});
  const project = p => '/company/projects/' + p.id;
  const lead = {role:'manager', model:'lead'};
  const other = {role:'manager', model:'second'};
  const dev = {role:'developer', model:'dev'};
  const original = await owner('POST', project(alpha) + '/roster', {roles:[lead,dev,other]});
  const agent = {role:'developer', position:original.roles.find(r => r.role === 'developer').position};
  await owner('POST', project(beta) + '/jobs/seats', {clientKey:randomUUID(), agent});
  await owner('POST', project(beta) + '/roster', {roles:[other,lead,dev]});
  await owner('POST', project(alpha) + '/jobs/seats', {clientKey:randomUUID(), name:'Guest'});
  const home = await owner('GET', '/state');
  const away = await owner('GET', '/state?agentProjectId=' + beta.id);
  assert.deepEqual(home.deskAgents, away.deskAgents);
  assert.deepEqual(home.deskAgents.map(a => a.name), ['lead','second']);
  assert.deepEqual(home.tableSeats.map(seat => seat.name), ['dev','Guest']);
  assert.equal(home.agentJobs[0].name, 'second');
  assert.equal(away.agentJobs[0].name, 'lead');
});

test('invalid model names are rejected without overwriting the roster', async () => {
  const owner = browserSession();
  await owner('POST', '/register', { company:'Models', project:'One', name:'Ada', password, email:unique+'@example.org' });
  const path = '/company/projects/' + (await owner('GET', '/state')).project.id + '/roster';
  await owner('POST', path, {roles:[{role:'manager', model:'valid-model'}]});
  await owner('POST', path, {roles:[{role:'manager', model:'invalid name'}]}, 400);
  assert.equal((await owner('GET', path)).roles[0].model, 'valid-model');
});

test('API errors use English by default and Turkish when requested', async () => {
  for (const [language, expected] of [[undefined, 'Sign in to continue.'], ['tr', 'Devam etmek için giriş yapın.']]) {
    const session = browserSession(language);
    const result = await session('GET', '/state', undefined, 401);
    assert.equal(result.error, expected);
  }
});

test('an employee can start two assigned tasks and cannot start a colleague’s task', async () => {
  const owner = browserSession(), worker = browserSession(), peer = browserSession();
  const workerLogin = { username: 'start_worker_' + unique, password };
  const peerLogin = { username: 'start_peer_' + unique, password };
  await owner('POST', '/register', { company: 'Start Studio', project: 'Office', name: 'Ada', username: 'start_owner_' + unique, password });
  await owner('POST', '/members', { ...workerLogin, name: 'Can' });
  await owner('POST', '/members', { ...peerLogin, name: 'Ece' });
  await worker('POST', '/login', workerLogin);
  await peer('POST', '/login', peerLogin);
  const assigneeId = (await worker('GET', '/state')).user.id;
  const ids = [];
  for (const title of ['First task', 'Second task']) {
    const result = await owner('POST', '/tasks', { title, assigneeId, dueDate: '2027-01-01' });
    ids.push(result.id);
  }
  await peer('POST', `/tasks/${ids[0]}/start`, { version: 0 }, 404);
  await owner('POST', `/tasks/${ids[0]}/start`, { version: 0 }, 403);
  await Promise.all(ids.map(id => worker('POST', `/tasks/${id}/start`, { version: 0 })));
  assert.deepEqual((await peer('GET', '/state')).filePickups, []);
  await peer('POST', '/office/file-pickups', { taskIds: ids }, 400);
  await worker('POST', '/office/file-pickups', { taskIds: ids });
  await worker('POST', '/office/file-pickups', { taskIds: ids });
  const pickups = (await peer('GET', '/state')).filePickups;
  assert.equal(pickups.length, 1);
  assert.equal(pickups[0].memberId, assigneeId);
  assert.equal(pickups[0].files, 2);
  assert.equal('taskIds' in pickups[0], false);
  const files = (await peer('GET', '/state')).workFiles.find(item => item.memberId === assigneeId);
  assert.equal(files.waiting, 0);
  assert.equal(files.working, 2);
  await worker('POST', `/tasks/${ids[0]}/start`, { version: 0 }, 409);
  await worker('POST', `/tasks/${ids[0]}/start`, { version: 1 }, 409);
  for (const id of ids) {
    const task = await owner('GET', `/tasks/${id}`);
    assert.equal(task.status, 'working');
    assert.equal(task.version, 1);
    assert.deepEqual(task.history.map(event => [event.status, event.actor]), [['assigned', 'Ada'], ['working', 'Can']]);
  }
  await worker('POST', `/tasks/${ids[0]}/submit`, { evidence: 'Work completed', version: 1 });
  assert.equal((await owner('GET', `/tasks/${ids[1]}`)).status, 'working');
});

test('manager desks are a shared company layout setting controlled by its owner', async () => {
  const owner = browserSession(), employee = browserSession(), other = browserSession();
  const path = '/office/layout';
  const company = { company:'Elm Studio', project:'Office', name:'Ada', username:'layout_' + unique, password };
  const login = { username:'layout_staff_' + unique, password };
  await owner('POST', '/register', company);
  await owner('POST', '/members', { name:'Can', ...login });
  await employee('POST', '/login', login);
  await other('POST', '/register', { ...company, username:'layout_other_' + unique });

  const initial = await employee('GET', '/state');
  assert.equal(initial.managerDeskCount, 0);
  for (const managerDeskCount of [1, 2, 2]) {
    await owner('POST', path, { managerDeskCount });
    const updated = await employee('GET', '/state');
    assert.equal(updated.managerDeskCount, managerDeskCount);
    assert.deepEqual(updated.members, initial.members);
    assert.deepEqual(updated.user, initial.user);
  }
  assert.equal((await other('GET', '/state')).managerDeskCount, 0);
  await employee('POST', path, { managerDeskCount:0 }, 403);
  await browserSession()('POST', path, { managerDeskCount:0 }, 401);
  for (const managerDeskCount of [null, undefined, -1, 3, 1.5, '1']) {
    await owner('POST', path, { managerDeskCount }, 400);
  }
  assert.equal((await owner('GET', '/state')).managerDeskCount, 2);
  await owner('POST', path, { managerDeskCount:0 });
  assert.equal((await employee('GET', '/state')).managerDeskCount, 0);
});

test('employees request, offer and accept help without changing the task score or access', async () => {
  const owner = browserSession(), employee = browserSession(), helper = browserSession(), other = browserSession();
  const company = { company:'Cedar Help', project:'Pilot', name:'Ada', username:'help_owner_' + unique, password };
  const requester = { name:'Ece', username:'help_requester_' + unique, password };
  const volunteer = { name:'Can', username:'help_volunteer_' + unique, password };
  await owner('POST', '/register', company);
  const { id: assigneeId } = await owner('POST', '/members', requester);
  const { id: helperId } = await owner('POST', '/members', volunteer);
  await employee('POST', '/login', { username:requester.username, password });
  await helper('POST', '/login', { username:volunteer.username, password });
  await other('POST', '/register', { ...company, username:'help_other_' + unique });
  const { id: taskId } = await owner('POST', '/tasks', { title:'Private task', description:'Private details',
    dueDate:'2027-01-15', assigneeId, initialPoints:5, scoreReason:'Private rationale' });
  const taskPath = '/tasks/' + taskId;
  const request = { taskId, summary:'Can someone check the wording?' };
  const offer = { note:'I can check it this afternoon.' };
  const offersPath = '/help/' + taskId + '/offers';
  const acceptPath = offersPath + '/' + helperId + '/accept';
  const verifyPath = offersPath + '/' + helperId + '/verify';
  const contribution = { points:3, reason:'Checked wording and corrected two errors.' };
  const before = await employee('GET', taskPath);
  await helper('POST', '/help', request, 409);
  await employee('POST', '/help', request);
  await employee('POST', '/help', request, 409);
  assert.deepEqual((await other('GET', '/state')).helpRequests, []);
  await other('POST', offersPath, offer, 409);
  const helperState = await helper('GET', '/state');
  assert.deepEqual(helperState.tasks, []);
  assert.deepEqual(helperState.helpRequests, [{
    taskId, requesterId:assigneeId, requester:requester.name, summary:request.summary, open:true, offers:[]
  }]);
  await employee('POST', offersPath, offer, 409);
  await helper('POST', offersPath, offer);
  await helper('POST', offersPath, offer, 409);
  await helper('POST', acceptPath, {}, 409);
  await employee('POST', acceptPath, {});
  await employee('POST', acceptPath, {});
  assert.deepEqual((await owner('GET', '/state')).helpRequests[0].offers,
    [{ helperId, helper:volunteer.name, note:offer.note, accepted:true, contributionPoints:null }]);
  await owner('POST', verifyPath, contribution, 409);
  assert.deepEqual(await employee('GET', taskPath), before);
  await employee('POST', taskPath + '/submit', { evidence:'Ready', version:before.version });
  await owner('POST', taskPath + '/review', { decision:'approve', reason:'Reviewed', version:before.version + 1 });
  assert.equal((await helper('GET', '/state')).helpRequests[0].open, false);
  await employee('POST', acceptPath, {}, 409);
  await helper('POST', verifyPath, contribution, 403);
  await other('POST', verifyPath, contribution, 409);
  const results = await Promise.all([
    owner('POST', verifyPath, contribution, [200,409]),
    owner('POST', verifyPath, contribution, [200,409]),
  ]);
  assert.equal(results.filter(result => !result.error).length, 1);
  assert.equal((await helper('GET', '/state')).helpRequests[0].offers[0].contributionPoints, 3);
  assert.equal((await employee('GET', taskPath)).initialScore.points, 5);
  const redact = ({ taskTitle, reason, ...summary }) => ({ ...summary, taskTitle:null, reason:null });
  const performance = [
    { memberId:assigneeId, member:requester.name, category:'approved-task', points:5,
      taskTitle:'Private task', reason:'Private rationale' },
    { memberId:helperId, member:volunteer.name, category:'verified-contribution', points:3,
      taskTitle:'Private task', reason:contribution.reason },
  ];
  assert.deepEqual((await owner('GET', '/state')).performance, performance);
  assert.deepEqual((await helper('GET', '/state')).performance, performance.map(redact));
  assert.deepEqual((await other('GET', '/state')).performance, []);
});

test('two sessions complete a return, resubmission and approval while other accounts stay isolated', async () => {
  const owner = browserSession(), employee = browserSession(), other = browserSession();
  const ownerName = 'Deniz', employeeName = 'İpek Yılmaz';
  const company = { company:'Cedar Studio', project:'Pilot', name:ownerName, username:'owner_' + unique, password };
  const newMember = { name:employeeName, username:'ipek_' + unique, password };
  const firstDraft = 'The first draft is ready.';
  const returnNote = 'Please add the link to the last section.';
  const approval = 'I checked the message and its link.';
  await owner('POST', '/register', company, [200,201]);
  const empty = await owner('GET', '/state');
  assert.deepEqual(empty.members.map(m => m.role), ['owner']);
  const member = await owner('POST', '/members', newMember, [200,201]);
  const taskFields = { title:'Edit the welcome message', description:'Submit the link',
    assigneeId:member.id, dueDate:'2027-01-15' };
  for (const initialPoints of [0, 1.5, '5', 2147483648]) {
    await owner('POST', '/tasks', { ...taskFields, initialPoints, scoreReason:'Draft plus review' }, 400);
  }
  await owner('POST', '/tasks', { ...taskFields, initialPoints:5, scoreReason:'  ' }, 400);
  const unscored = await owner('POST', '/tasks', taskFields);
  assert.equal((await owner('GET', '/tasks/' + unscored.id)).initialScore, null);
  const job = await owner('POST', '/tasks', { ...taskFields, initialPoints:5, scoreReason:'Draft plus review' }, [200,201]);
  const path = '/tasks/' + job.id;
  await employee('POST', '/login', { username:newMember.username,password });
  const first = await employee('GET', path);
  assert.equal(first.status, 'assigned');
  assert.deepEqual(first.initialScore, { points:5, reason:'Draft plus review' });
  assert.equal(first.dueDate, '2027-01-15');
  assert.equal(first.history[0].actor, ownerName);
  const invalid = {evidence:'   ',version:first.version};
  const englishError = await employee('POST', path + '/submit', invalid, [400,422]);
  assert.equal(englishError.error, 'Submission evidence is required.');
  const turkish = browserSession('tr-TR');
  await turkish('POST', '/login', {username:newMember.username,password});
  const turkishError = await turkish('POST', path + '/submit', invalid, [400,422]);
  assert.equal(turkishError.error, 'Teslim kanıtı boş bırakılamaz.');
  await employee('POST', path + '/submit', {evidence:firstDraft,version:first.version});
  const submitted = await owner('GET', path);
  await employee('POST', path + '/review', {decision:'approve',reason:'My own approval',version:submitted.version}, [403,404]);
  await owner('POST', path + '/review', {decision:'return',reason:'  ',version:submitted.version}, [400,422]);
  await owner('POST', path + '/review', {decision:'return',reason:returnNote,version:submitted.version});
  const returned = await employee('GET', path);
  assert.equal(returned.status, 'returned');
  assert.equal(returned.history.at(-1).note, returnNote);
  const evidence = 'https://example.org/submissions/welcome';
  await employee('POST', path + '/submit', {evidence,version:returned.version});
  const conflict = await owner('POST', path + '/review', {decision:'approve',reason:'Stale review',version:submitted.version}, 409);
  assert.equal(conflict.code, 'task.changed');
  const revised = await owner('GET', path);

  const colleague = browserSession();
  const colleagueLogin = {username:'colleague_' + unique, password};
  await owner('POST', '/members', {name:'Can', ...colleagueLogin}, [200,201]);
  await colleague('POST', '/login', colleagueLogin);
  assert.equal((await colleague('GET', '/state')).tasks.length, 0);
  await colleague('GET', path, undefined, [403,404]);
  await colleague('POST', path + '/submit', {evidence:'Another employee',version:revised.version}, [403,404]);
  await other('POST', '/register', {...company, company:'Second Company', username:'other_' + unique}, [200,201]);
  assert.equal((await other('GET', '/state')).tasks.length, 0);
  await other('GET', path, undefined, [403,404]);
  await other('POST', path + '/review', {decision:'approve',reason:'Other company',version:revised.version}, [403,404]);
  await other('POST', path + '/submit', {evidence:'Other company',version:revised.version}, [403,404]);
  await owner('POST', path + '/review', {decision:'approve',reason:approval,version:revised.version});
  const result = await owner('GET', path);
  assert.deepEqual(result.history.map(h=>h.status), ['assigned','submitted','returned','submitted','approved']);
  assert.deepEqual(result.history.map(h=>h.actor), [ownerName,employeeName,ownerName,employeeName,ownerName]);
  assert.deepEqual(result.history.slice(1).map(h=>h.note), [firstDraft,returnNote,evidence,approval]);
  assert.ok(result.history.every(h => Number.isFinite(Date.parse(h.at))));
  const reloaded = await employee('GET', '/state');
  assert.deepEqual(reloaded.tasks.find(t=>t.id === job.id), result);
  await employee('POST', '/logout', {});
  await employee('GET', '/state', undefined, 401);
  assert.equal((await owner('GET', path)).status, 'approved');
  const fresh = browserSession();
  await fresh('POST', '/login', {username:newMember.username,password});
  assert.deepEqual((await fresh('GET', path)).history, result.history);
});

test('score decisions and appeals preserve private history and apply only one final correction', async () => {
  const owner = browserSession(), employee = browserSession(), reviewer = browserSession(), colleague = browserSession();
  const reviewerUsername = process.env.AC_TEST_APPEAL_REVIEWER;
  const company = { company:'Cedar Reviews', project:'Pilot', name:'Ada', username:'score_owner_' + unique, password };
  const requester = { name:'Ece', username:'score_employee_' + unique, password };
  const peer = { name:'Can', username:'score_peer_' + unique, password };
  const reviewerLogin = { name:'Deniz', username:reviewerUsername || 'score_reviewer_' + unique, password };
  await owner('POST', '/register', company);
  const { id: assigneeId } = await owner('POST', '/members', requester);
  await owner('POST', '/members', reviewerLogin);
  await owner('POST', '/members', peer);
  await employee('POST', '/login', { username:requester.username, password });
  await reviewer('POST', '/login', { username:reviewerLogin.username, password });
  await colleague('POST', '/login', { username:peer.username, password });
  const { id } = await owner('POST', '/tasks', { title:'Private milestone', dueDate:'2027-01-15', assigneeId,
    initialPoints:5, scoreReason:'Initial scope' });
  await employee('POST', '/tasks/' + id + '/submit', { evidence:'Private evidence', version:0 });
  await owner('POST', '/tasks/' + id + '/review', { decision:'approve', reason:'Reviewed', version:1 });
  const path = '/score-reviews/' + id + '/';
  assert.equal((await employee('GET', '/state')).scoreReviews[0].nextAction, 'request');
  await colleague('POST', path + 'request', { reason:'Someone else’s task' }, 409);
  await employee('POST', path + 'request', { reason:'Scope increased' });
  assert.deepEqual((await reviewer('GET', '/state')).scoreReviews, []);
  await owner('POST', path + 'decide', { reason:'Partly accepted', points:6 });
  await employee('POST', path + 'appeal', { reason:'Consider the additional checks' });
  const correction = { reason:'Additional checks verified', points:8 };
  await owner('POST', path + 'resolve', correction, 409);
  await employee('POST', path + 'resolve', correction, 409);
  await colleague('POST', path + 'resolve', correction, 409);
  assert.deepEqual((await colleague('GET', '/state')).scoreReviews, []);
  if (reviewerUsername) {
    assert.equal((await reviewer('GET', '/state')).scoreReviews[0].nextAction, 'resolve');
    assert.deepEqual((await reviewer('GET', '/state')).tasks, []);
    await reviewer('POST', path + 'resolve', correction);
    await reviewer('POST', path + 'resolve', correction, 409);
  } else {
    await reviewer('POST', path + 'resolve', correction, 409);
    assert.deepEqual((await reviewer('GET', '/state')).scoreReviews, []);
  }
  const result = (await employee('GET', '/state')).scoreReviews[0];
  assert.deepEqual(result.initialScore, { points:5, reason:'Initial scope' });
  const events = result.history.map(({ reason, points }) => ({ reason, points }));
  const expected = [
    { reason:'Scope increased', points:null },
    { reason:'Partly accepted', points:6 },
    { reason:'Consider the additional checks', points:null },
  ];
  if (reviewerUsername) expected.push(correction);
  assert.deepEqual(events, expected);
  const [score] = (await colleague('GET', '/state')).performance;
  assert.equal(score.points, reviewerUsername ? 8 : 6);
  assert.equal(score.taskTitle, null);
  assert.equal(score.reason, null);
});

test('a pending agent request is private to its requester and retries create no desks or duplicate requests', async () => {
  const owner = browserSession(), employee = browserSession(), peer = browserSession();
  const company = { company:'Agent Request Trial', project:'Pilot', name:'Owner', username:'agent_owner_' + unique, password };
  const requester = { name:'Ece', username:'agent_employee_' + unique, password };
  const colleague = { name:'Can', username:'agent_peer_' + unique, password };
  await owner('POST', '/register', company);
  const { id: requesterId } = await owner('POST', '/members', requester);
  await owner('POST', '/members', colleague);
  await employee('POST', '/login', { username:requester.username, password });
  await peer('POST', '/login', { username:colleague.username, password });
  await employee('POST', '/agent-requests', { name:'Reviewer' }, 400);
  const request = { name:'Reviewer', clientKey:randomUUID() };
  await peer('POST', '/agent-permissions/' + requesterId, { allowed:true }, 403);
  const results = await Promise.all([
    employee('POST', '/agent-requests', request),
    employee('POST', '/agent-requests', request),
  ]);
  assert.equal(results[0].id, results[1].id);
  await employee('POST', '/agent-requests', { ...request, name:'A different agent' }, 409);
  const staffState = await employee('GET', '/state');
  assert.deepEqual(staffState.agents, []);
  assert.deepEqual(staffState.ownAgentRequests, [{
    id:results[0].id, name:'Reviewer', status:'pending', requester:requester.name, parent:null, reviewer:null, reviewReason:null
  }]);
  assert.deepEqual((await peer('GET', '/state')).ownAgentRequests, []);
  const { agentControls } = await owner('GET', '/state');
  assert.equal(agentControls.reviewRequests, true);
  assert.equal(agentControls.setPermissions, true);
  assert.equal(agentControls.requests[0].id, results[0].id);
});

test('granted permissions allow direct creation but every parent agent needs a separate approval', async () => {
  const owner = browserSession(), employee = browserSession(), other = browserSession();
  const company = { company:'Agent Approval Trial', project:'Pilot', name:'Owner', username:'agent_admin_' + unique, password };
  const requester = { name:'Ece', username:'agent_creator_' + unique, password };
  await owner('POST', '/register', company);
  const { id: employeeId } = await owner('POST', '/members', requester);
  await employee('POST', '/login', { username:requester.username, password });
  await other('POST', '/register', { ...company, username:'agent_other_' + unique });
  const permission = '/agent-permissions/' + employeeId;
  await employee('POST', permission, { allowed:true }, 403);
  await other('POST', permission, { allowed:true }, 403);
  const queued = await employee('POST', '/agent-requests', { name:'Before permission', clientKey:randomUUID() });
  assert.equal((await owner('GET', '/state')).agents.length, 0);
  await owner('POST', permission, { allowed:true });
  const direct = { name:'Parent agent', clientKey:randomUUID() };
  await employee('POST', '/agent-requests', direct);
  await employee('POST', '/agent-requests', direct);
  const [parent] = (await employee('GET', '/state')).agents;
  assert.equal(parent.name, 'Parent agent');
  const { id: taskId } = await owner('POST', '/tasks', {
    title:'Draft freshness', assigneeId:employeeId, dueDate:'2027-01-15',
  });
  const taskPath = '/tasks/' + taskId;
  await employee('POST', taskPath + '/submit', { evidence:'First submission', version:0 });
  await employee('POST', taskPath + '/agent-draft', { agentId:parent.id });
  await owner('POST', taskPath + '/review', { decision:'return', reason:'Please revise', version:1 });
  assert.equal((await employee('GET', taskPath)).agentDraft.currentSubmission, true);
  await employee('POST', taskPath + '/submit', { evidence:'Revised submission', version:2 });
  const revisedTask = await employee('GET', taskPath);
  assert.equal(revisedTask.agentDraft.currentSubmission, false);
  assert.deepEqual(revisedTask.agentDrafts, [], 'drafts from a previous submission are not selectable');
  await employee('POST', taskPath + '/agent-draft', { agentId:parent.id });
  await owner('POST', taskPath + '/review', { decision:'approve', reason:'Revision accepted', version:3 });
  const draft = (await employee('GET', taskPath)).agentDraft;
  assert.equal(draft.evidenceExcerpt, 'Revised submission');
  assert.equal(draft.currentSubmission, true);
  await employee('POST', taskPath + '/agent-draft', { agentId:parent.id });
  assert.deepEqual((await employee('GET', taskPath)).agentDraft, draft,
    'repeating a draft after an approval keeps the original draft for the same submission');
  const childPath = '/agents/' + parent.id + '/child-requests';
  await other('POST', childPath, { name:'Wrong company', clientKey:randomUUID() }, 403);
  const child = await employee('POST', childPath, { name:'Child agent', clientKey:randomUUID() });
  assert.equal((await employee('GET', '/state')).agents.length, 1);
  const review = '/agent-requests/' + child.id + '/review';
  const approval = { decision:'approve', reason:'Local child workflow check' };
  await employee('POST', review, approval, 403);
  await other('POST', review, approval, 403);
  await Promise.all([owner('POST', review, approval), owner('POST', review, approval)]);
  assert.equal((await employee('GET', '/state')).agents.length, 2);
  const childAgent = (await employee('GET', '/state')).agents.find(agent => agent.name === 'Child agent');
  await employee('POST', taskPath + '/agent-draft', { agentId:childAgent.id });
  await employee('POST', taskPath + '/agent-draft', { agentId:parent.id });
  const currentDrafts = (await employee('GET', taskPath)).agentDrafts;
  assert.deepEqual(currentDrafts.map(draft => [draft.agent, draft.evidenceExcerpt]), [
    ['Child agent', 'Revised submission'], ['Parent agent', 'Revised submission'],
  ]);
  assert.equal(new Set(currentDrafts.map(draft => draft.id)).size, 2);
  assert.deepEqual((await owner('GET', '/state')).tasks.find(task => task.id === taskId).agentDrafts, currentDrafts);
  await other('GET', taskPath, undefined, 404);
  await owner('POST', '/agent-requests/' + queued.id + '/review', { decision:'reject', reason:'Duplicate work' });
  await owner('POST', permission, { allowed:false });
  const pending = await employee('POST', '/agent-requests', { name:'After revocation', clientKey:randomUUID() });
  const staff = await employee('GET', '/state');
  assert.equal(staff.agents.length, 2);
  assert.equal(staff.ownAgentRequests.find(item => item.id === pending.id).status, 'pending');
  assert.equal(staff.ownAgentRequests.find(item => item.id === queued.id).status, 'rejected');
  const completed = staff.ownAgentRequests.find(item => item.id === child.id);
  assert.equal(completed.parent, parent.name);
  assert.equal(completed.reviewer, company.name);
  const directOwnerRequests = Array.from({ length:9 }, (_, index) =>
    owner('POST', '/agent-requests', { name:'Capacity agent ' + index, clientKey:randomUUID() }, [200,409]));
  const capacity = await Promise.all(directOwnerRequests);
  assert.equal(capacity.filter(result => !result.error).length, 8);
  assert.equal((await owner('GET', '/state')).agents.length, 10);
});
