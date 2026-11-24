import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import test from 'node:test';

const server = process.env.AC_TEST_URL;
const reviewerUsername = process.env.AC_TEST_APPEAL_REVIEWER;
const dbPort = process.env.AC_TEST_DB_PORT;
const database = process.env.AC_TEST_DATABASE || 'postgres';
const psql = process.env.AC_TEST_PSQL || 'psql.exe';

function session() {
  let cookie;
  return async (path, data, status = 200) => {
    const response = await fetch(server + '/api/' + path, {
      method: data === undefined ? 'GET' : 'POST',
      headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
      body: JSON.stringify(data),
    });
    cookie = response.headers.getSetCookie()[0]?.split(';')[0] ?? cookie;
    const result = await response.json();
    assert.equal(response.status, status, path + ' ' + (result.error || ''));
    return result;
  };
}

function seed(ownerUsername, statement) {
  assert.match(ownerUsername, /^pilot_owner_[a-f0-9]+$/);
  const guard = `DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM ac_member WHERE username = '${ownerUsername}' AND role = 'owner') THEN
      RAISE EXCEPTION 'The database is not the rehearsal API database';
    END IF;
    END $$;`;
  execFileSync(psql, ['-X', '-q', '--no-password', '-h', '127.0.0.1', '-p', dbPort, '-U', 'ac_local',
    '-d', database, '-v', 'ON_ERROR_STOP=1', '--single-transaction', '-c', guard, '-c', statement],
  { windowsHide: true });
}

test('sample pilot completes assistance, score appeal, private score sharing and a weekly handover', async () => {
  assert.ok(server && reviewerUsername && dbPort, 'Configure the separate pilot rehearsal instance first.');
  assert.match(server, /^http:\/\/127\.0\.0\.1:\d+$/);
  const owner = session(), employee = session(), helper = session(), reviewer = session(), peer = session(), outsider = session();
  const suffix = randomBytes(8).toString('hex');
  const password = randomBytes(18).toString('hex');
  const ownerUsername = 'pilot_owner_' + suffix;
  await owner('register', { company: 'Sample studio', project: 'Welcome guide', name: 'Ada',
    username: ownerUsername, password });
  await outsider('register', { company: 'Separate studio', project: 'Separate office', name: 'Mert',
    username: 'pilot_outside_' + suffix, password });

  async function add(name, username, signIn) {
    const member = await owner('members', { name, username, password });
    await signIn('login', { username, password });
    return member.id;
  }
  const employeeId = await add('Ece', 'pilot_author_' + suffix, employee);
  const helperId = await add('Can', 'pilot_helper_' + suffix, helper);
  await add('Deniz', reviewerUsername, reviewer);
  const peerId = await add('Mina', 'pilot_peer_' + suffix, peer);
  assert.ok(Number.isSafeInteger(peerId));
  // Provision the second project before the first weekly snapshot references this membership.
  seed(ownerUsername, `WITH second_project AS (INSERT INTO ac_project(company_id, name)
    SELECT company_id, 'Another client' FROM ac_member WHERE id = ${peerId} RETURNING id)
    UPDATE ac_member SET project_id = second_project.id FROM second_project WHERE ac_member.id = ${peerId}`);
  const { company, project } = await owner('state');
  assert.ok([company.id, project.id, employeeId, helperId, peerId].every(Number.isSafeInteger));
  await owner('office/layout', { managerDeskCount: 2 });

  const { id } = await owner('tasks', { title: 'Revise the welcome guide', assigneeId: employeeId,
    dueDate: '2027-01-15', initialPoints: 5, scoreReason: 'Update two sections' });
  const task = 'tasks/' + id;
  const offer = `help/${id}/offers/${helperId}`;
  await employee('help', { taskId: id, summary: 'Please check the wording' });
  await helper(`help/${id}/offers`, { note: 'I can proofread both sections' });
  await employee(offer + '/accept', {});
  assert.equal((await employee(task)).initialScore.points, 5);
  await employee(task + '/submit', { evidence: 'Draft ready', version: 0 });
  await owner(task + '/review', { decision: 'return', reason: 'Add the revised introduction', version: 1 });
  await employee(task + '/submit', { evidence: 'Introduction revised', version: 2 });
  await owner(task + '/review', { decision: 'approve', reason: 'Revision verified', version: 3 });

  await owner(`agent-permissions/${employeeId}`, { allowed: true });
  await employee('agent-requests', { name: 'Summary helper', clientKey: randomUUID() });
  await employee('agent-requests', { name: 'Second summary helper', clientKey: randomUUID() });
  const [agent, secondAgent] = (await employee('state')).agents;
  assert.ok([agent.id, secondAgent.id, id].every(Number.isSafeInteger));
  await employee(task + '/agent-draft', { agentId: agent.id });
  // Older builds could save a draft against the approval event for the same submission.
  seed(ownerUsername, `INSERT INTO ac_agent_draft
    (task_id,task_version,company_id,project_id,agent_id,requested_by,evidence_excerpt)
    VALUES (${id},4,${company.id},${project.id},${secondAgent.id},${employeeId},'Introduction revised')`);
  // Model a request for the first submission that finished after the revision's draft.
  seed(ownerUsername, `INSERT INTO ac_agent_draft
    (task_id,task_version,company_id,project_id,agent_id,requested_by,evidence_excerpt)
    VALUES (${id},1,${company.id},${project.id},${agent.id},${employeeId},'Draft ready')`);
  const { agentDraft: draft, agentDrafts } = await employee(task);
  assert.equal(draft.evidenceExcerpt, 'Introduction revised',
    'a late draft for an earlier submission cannot replace the current draft');
  assert.equal(draft.currentSubmission, true);
  assert.deepEqual(agentDrafts.map(entry => [entry.agent, entry.evidenceExcerpt]), [
    ['Second summary helper', 'Introduction revised'], ['Summary helper', 'Introduction revised'],
  ]);
  assert.equal(draft.taskVersion, 4);
  await employee(task + '/agent-draft', { agentId: secondAgent.id });
  assert.deepEqual((await employee(task)).agentDrafts, agentDrafts,
    'retrying a legacy draft preserves the original entry');
  seed(ownerUsername, `DO $$ BEGIN
    IF (SELECT count(*) FROM ac_agent_draft WHERE task_id = ${id} AND agent_id = ${secondAgent.id}) <> 1 THEN
      RAISE EXCEPTION 'Retrying a legacy draft created a duplicate';
    END IF;
    END $$;`);
  assert.deepEqual((await owner(task)).agentDrafts, agentDrafts);
  await peer(task, undefined, 404);
  await peer(task + '/agent-draft', { agentId: agent.id }, 404);

  await owner(offer + '/verify', { points: 3, reason: 'Corrected two errors' });
  await owner(offer + '/verify', { points: 3, reason: 'Corrected two errors' }, 409);

  const score = `score-reviews/${id}/`;
  await employee(score + 'request', { reason: 'The appendix was added' });
  await owner(score + 'decide', { points: 6, reason: 'One additional section' });
  await employee(score + 'appeal', { reason: 'Please include the introduction rewrite' });
  await owner(score + 'resolve', { points: 8, reason: 'First reviewer cannot resolve this appeal' }, 409);
  await reviewer(score + 'resolve', { points: 8, reason: 'Appendix and introduction verified' });
  assert.deepEqual((await employee('state')).scoreReviews[0].history.map(event => event.phase), [0, 1, 2, 3]);
  assert.equal((await employee(task)).history.length, 5);
  const peerState = await peer('state');
  assert.deepEqual(peerState.tasks, []);
  assert.deepEqual(peerState.helpRequests, []);
  assert.deepEqual(peerState.performance.map(row => [row.points, row.category, row.taskTitle, row.reason]), [
    [8, 'approved-task', null, null], [3, 'verified-contribution', null, null],
  ]);
  await outsider(task, undefined, 404);

  seed(ownerUsername, `INSERT INTO ac_weekly_trial_term(member_id,company_id,project_id,seat,starts_at,ends_at,reason) VALUES
    (${employeeId},${company.id},${project.id},2,now()-interval '15 days',now()-interval '8 days','Older term'),
    (${employeeId},${company.id},${project.id},1,now()-interval '8 days',now()-interval '1 day','Previous term'),
    (${employeeId},${company.id},${project.id},1,now()-interval '1 day',now()+interval '1 day','Sample first term'),
    (${helperId},${company.id},${project.id},2,now()-interval '1 day',now()+interval '2 days','Sample second term');
    INSERT INTO ac_weekly_trial_appearance(member_id,starts_at,preset,published_at)
    SELECT member_id,starts_at,CASE reason WHEN 'Previous term' THEN 'evening' ELSE 'classic' END,ends_at
    FROM ac_weekly_trial_term WHERE member_id=${employeeId} AND reason IN ('Older term','Previous term')`);
  assert.equal((await owner('state')).weeklyAppearance.preset, 'evening');
  assert.equal((await employee('state')).weeklyAppearance.ownPreset, null);
  await helper('weekly-appearance', { preset: 'classic' });
  assert.equal((await owner('state')).weeklyAppearance.preset, 'classic');
  await employee('weekly-appearance', { preset: 'garden' });
  assert.equal((await owner('state')).weeklyAppearance.preset, 'garden');
  await helper('weekly-appearance', { preset: 'evening' });
  assert.equal((await owner('state')).weeklyAppearance.preset, 'garden');

  const { id: weeklyTaskId } = await owner('tasks', {
    title: 'Check the onboarding links', assigneeId: helperId, dueDate: '2027-01-15',
  });
  const weeklyTask = 'tasks/' + weeklyTaskId;
  await employee(weeklyTask, undefined, 404);
  await helper(weeklyTask + '/submit', { evidence: 'Links checked', version: 0 });
  assert.equal((await employee(weeklyTask)).status, 'submitted');
  const returnNotes = { decision: 'return', reason: 'Include updated links', version: 1 };
  await helper(weeklyTask + '/review', returnNotes, 403);
  await employee(weeklyTask + '/review', returnNotes);
  assert.equal((await helper(weeklyTask)).status, 'returned');
  await helper(weeklyTask + '/submit', { evidence: 'Updated links added', version: 2 });

  const childRequests = `agents/${agent.id}/child-requests`;
  const firstChild = await employee(childRequests, { name: 'First child', clientKey: randomUUID() });
  const childApproval = { decision: 'approve', reason: 'Confirmed a separate summary task' };
  await employee(`agent-requests/${firstChild.id}/review`, childApproval);
  const secondChild = await employee(childRequests, { name: 'Second child', clientKey: randomUUID() });

  seed(ownerUsername, `UPDATE ac_weekly_trial_term SET ends_at=now() WHERE company_id=${company.id} AND seat=1`);
  await employee(weeklyTask, undefined, 404);
  const approval = { decision: 'approve', reason: 'Updated links verified', version: 3 };
  await employee(weeklyTask + '/review', approval, 403);
  await owner(weeklyTask + '/review', approval);
  assert.equal((await helper(weeklyTask)).status, 'approved');
  await employee('weekly-appearance', { preset: 'classic' }, 403);
  assert.equal((await owner('state')).weeklyAppearance.preset, 'evening');
  const secondChildReview = `agent-requests/${secondChild.id}/review`;
  await employee(secondChildReview, childApproval, 403);
  await helper(secondChildReview, childApproval);
  const agents = (await employee('state')).agents;
  assert.equal(agents.filter(agent => agent.name === 'First child').length, 1);
  assert.equal(agents.filter(agent => agent.name === 'Second child').length, 1);
  assert.equal((await helper('state')).agentControls.reviewRequests, true);
  assert.equal((await employee('state')).agentControls.reviewRequests, false);
});
