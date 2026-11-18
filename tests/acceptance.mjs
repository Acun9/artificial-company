import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test from 'node:test';

const base = process.env.AC_TEST_URL || 'http://127.0.0.1:18081';
const unique = randomBytes(6).toString('hex');
const password = randomBytes(18).toString('hex');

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

test('API errors use English by default and Turkish when requested', async () => {
  for (const [language, expected] of [[undefined, 'Sign in to continue.'], ['tr', 'Devam etmek için giriş yapın.']]) {
    const session = browserSession(language);
    const result = await session('GET', '/state', undefined, 401);
    assert.equal(result.error, expected);
  }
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
  const job = await owner('POST', '/tasks', {
    title:'Edit the welcome message', description:'Submit the link', assigneeId:member.id, dueDate:'2027-01-15'
  }, [200,201]);
  const path = '/tasks/' + job.id;
  await employee('POST', '/login', { username:newMember.username,password });
  const first = await employee('GET', path);
  assert.equal(first.status, 'assigned');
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
  await owner('POST', path + '/review', {decision:'approve',reason:'Stale review',version:submitted.version}, 409);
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
