import assert from 'node:assert/strict';
import test from 'node:test';
import { agentIdlePosition, agentJobFrame, agentJobPresentation, deskTasks, fileTripFrame, helpVisits, officeDesks, projectColor, sharedTable, visitorPositions } from '../web/office-layout.mjs';

const owner = { id: 'owner', name: 'Ada', role: 'owner' };
const team = 'ABCDEF'.split('').map(id => ({ id, name: id, role: 'employee' }));

test('two files share one round trip from the employee’s desk to the worktable', () => {
  const home = { x: 2, z: 3 };
  const table = { x: 4, z: 5 };
  assert.deepEqual(fileTripFrame(home, table, 0, 2), { ...home, files: 0 });
  assert.deepEqual(fileTripFrame(home, table, .25, 2), { x: 3, z: 4, files: 0 });
  assert.deepEqual(fileTripFrame(home, table, .5, 2), { ...table, files: 2 });
  assert.deepEqual(fileTripFrame(home, table, .75, 2), { x: 3, z: 4, files: 2 });
  assert.deepEqual(fileTripFrame(home, table, 1, 2), { ...home, files: 0 });
});

test('a real agent job enters, works as a station, delivers, then idles near the recipient', () => {
  const door = { x: .1, z: 4 };
  const caller = { x: 4, z: 3.95 };
  const station = { x: 1.5, z: 3.25 };
  const recipient = { x: 7, z: 5 };
  assert.deepEqual(agentJobFrame('entering', 0, { door, caller, station, recipient }, 1), { kind:'robot', ...door, files:0 });
  assert.deepEqual(agentJobFrame('entering', .5, { door, caller, station, recipient }, 1), { kind:'robot', ...caller, files:1 });
  assert.deepEqual(agentJobFrame('entering', 1, { door, caller, station, recipient }, 1), { kind:'robot', ...station, files:1 });
  assert.deepEqual(agentJobFrame('working', .4, { door, caller, station, recipient }, 1), { kind:'station', ...station, files:1 });
  assert.deepEqual(agentJobFrame('delivering', .5, { door, caller, station, recipient }, 1), { kind:'robot', x:4.25, z:4.125, files:1 });
  assert.deepEqual(agentJobFrame('delivering', 1, { door, caller, station, recipient }, 1), { kind:'robot', ...recipient, files:0 });
  assert.deepEqual(agentJobFrame('idle', .5, { door, caller, station, recipient }, 1), { kind:'robot', x:7, z:5.18, files:0 });
  assert.deepEqual(agentJobFrame('exiting', 0, { door, caller, station, recipient }, 1), { kind:'robot', ...recipient, files:0 });
  assert.deepEqual(agentJobFrame('exiting', 1, { door, caller, station, recipient }, 1), { kind:'robot', ...door, files:0 });
});

test('only real working or delegated job events create stations', () => {
  const jobs = [
    { id:'parent', status:'waiting' },
    { id:'child', status:'running', caller:{ kind:'agent', id:'parent' } },
    { id:'done', status:'delivered', recipient:{ kind:'human', id:1 }, routedAt:0 },
  ];
  const phases = jobs.map(job => agentJobPresentation(job, 200, { travelMs:100 }).phase);
  assert.deepEqual(phases, ['working', 'working', 'idle']);
});

test('agent presentation follows real execution and routing even if both arrive in one poll', () => {
  const pace = { travelMs: 100, idleMs: 250 };
  const active = { status:'running', enteredAt:1000 };
  assert.deepEqual(agentJobPresentation({ ...active, status:'queued' }, 1200, pace), { phase:'entering', progress:1 });
  assert.deepEqual(agentJobPresentation(active, 1100, pace), { phase:'working', progress:0 });
  assert.deepEqual(agentJobPresentation({ ...active, status:'succeeded' }, 1500, pace), { phase:'holding', progress:0 });
  const done = { ...active, status:'delivered', routedAt:1005, recipient:{ kind:'human', id:1 } };
  assert.deepEqual(agentJobPresentation(done, 1050, pace), { phase:'entering', progress:.5 });
  assert.deepEqual(agentJobPresentation(done, 1150, pace), { phase:'delivering', progress:.5 });
  assert.deepEqual(agentJobPresentation(done, 1200, pace), { phase:'idle', progress:0 });
  assert.deepEqual(agentJobPresentation(done, 1500, pace), { phase:'exiting', progress:.5 });
  assert.equal(agentJobPresentation(done, 1550, pace), undefined);
  assert.equal(agentJobPresentation({ ...active, status:'failed' }, 1150, pace), undefined);
  assert.equal(agentJobPresentation({ id:1, name:'Roster model' }, 1150, pace), undefined);
  assert.deepEqual(agentJobPresentation({ ...done, routedAt:1140 }, 1165, { ...pace, deliveryMs:50 }),
    { phase:'delivering', progress:.5 });
  assert.deepEqual(agentJobPresentation(done, 3200, { travelMs:100 }), { phase:'idle', progress:0 });
});

test('an idle agent roams near the left workspace and exits from its actual position', () => {
  const recipient = { x:7, z:5 };
  const station = { x:1.5, z:3.25 };
  const door = { x:.1, z:4 };
  assert.deepEqual(agentIdlePosition(recipient, station, 0, 100), recipient);
  const idle = agentIdlePosition(recipient, station, 140, 100);
  assert.ok(idle.x < 2 && idle.z < 4);
  assert.deepEqual(agentJobFrame('idle', .6, { recipient, idle }, 1), { kind:'robot', ...idle, files:0 });
  assert.deepEqual(agentJobFrame('exiting', 0, { door, recipient, idle }, 1), { kind:'robot', ...idle, files:0 });
});

test('the shared table stays centered between the employees and weekly managers', () => {
  const desks = officeDesks([owner, ...team], 2);
  const front = desks.filter(desk => desk.kind === 'employee').slice(0, 3);
  const managers = desks.filter(desk => desk.kind === 'manager');
  assert.equal(sharedTable.x, front[1].x);
  assert.ok(sharedTable.z - sharedTable.radiusZ > front[1].z);
  assert.ok(sharedTable.z + sharedTable.radiusZ < managers[0].z);
  assert.ok(sharedTable.radiusX > sharedTable.radiusZ);
});

test('accepted helpers have distinct avatar positions beside their host', () => {
  const desks = officeDesks([owner, ...team]);
  const [host, first, second] = desks.filter(desk => desk.kind === 'employee');
  const positions = visitorPositions(desks, new Map([[second.member.id, host.member.id], [first.member.id, host.member.id]]));
  assert.deepEqual(positions.get(first.member.id), { x: host.x + .74, z: host.z - .62 });
  assert.deepEqual(positions.get(second.member.id), { x: host.x + .74 + .68, z: host.z - .62 });
  assert.equal(positions.has(host.member.id), false);
  assert.equal(visitorPositions(desks, new Map()).size, 0);
});

test('an owner opens the office with a single fixed private desk', () => {
  const initial = officeDesks([owner]);
  assert.deepEqual(initial.map(desk => desk.member), [owner]);
  const afterHiring = officeDesks([team[0], owner]);
  assert.deepEqual(afterHiring.find(desk => desk.member === owner), initial[0]);
  assert.equal(afterHiring.length, 2);
  assert.ok(initial[0].x > afterHiring.find(desk => desk.member === team[0]).x);
});

test('each active row stays centered as employees join, with three in front first', () => {
  const employees = count => officeDesks([owner, ...team.slice(0, count)])
    .filter(desk => desk.member.role === 'employee');
  const center = employees(1)[0].x;
  const full = employees(6);
  const frontZ = full[0].z;
  const backZ = full[3].z;
  assert.ok(frontZ > backZ);
  for (let count = 1; count <= 6; count++) {
    const desks = employees(count);
    assert.deepEqual(desks.map(desk => desk.member.id), team.slice(0, count).map(m => m.id));
    for (const [z, rowCount] of [[frontZ, Math.min(3, count)], [backZ, Math.max(0, count - 3)]]) {
      const row = desks.filter(desk => desk.z === z);
      assert.equal(row.length, rowCount);
      if (row.length) assert.equal((row[0].x + row.at(-1).x) / 2, center);
      for (let i = 1; i < row.length; i++) assert.ok(row[i].x > row[i - 1].x);
    }
  }
  assert.deepEqual(full.slice(0, 3).map(d => d.x), full.slice(3).map(d => d.x));
  const [a, b, c] = full;
  assert.equal(employees(4)[3].x, b.x);
  assert.deepEqual(employees(5).slice(3).map(d => d.x), [(a.x + b.x) / 2, (b.x + c.x) / 2]);
});

test('zero, one and two vacant manager desks face the blue rows without displacing members', () => {
  const members = [owner, ...team];
  const occupied = officeDesks(members);
  const center = occupied.find(desk => desk.member === team[1]).x;
  for (const count of [0, 1, 2]) {
    const desks = officeDesks(members, count);
    assert.equal(desks.length, 7 + count);
    assert.deepEqual(desks.filter(desk => desk.member), occupied);
    const managers = desks.filter(desk => desk.kind === 'manager');
    assert.equal(managers.length, count);
    if (!count) continue;
    assert.equal((managers[0].x + managers.at(-1).x) / 2, center);
    assert.ok(managers.every(desk => !desk.member && desk.z > occupied[1].z));
    if (count === 2) {
      assert.ok(managers[1].x - managers[0].x >= 1.60, 'the desk surfaces must not overlap');
      assert.equal(managers[0].z, managers[1].z);
    }
  }
});

test('a desk distinguishes an empty list of assignments from another employee’s private work', () => {
  const [alice, bob] = team;
  const tasks = [
    { id: 1, assigneeId: alice.id, title: 'Draft', status: 'assigned' },
    { id: 2, assigneeId: alice.id, title: 'Welcome', status: 'submitted' },
  ];
  assert.deepEqual(deskTasks(alice, owner, tasks), tasks);
  assert.deepEqual(deskTasks(alice, alice, tasks), tasks);
  assert.deepEqual(deskTasks(bob, owner, tasks), []);
  assert.equal(deskTasks(alice, bob, tasks), null);
  assert.deepEqual(deskTasks(alice, bob, tasks, true), [tasks[1]]);
  assert.equal(deskTasks(alice, bob, tasks.slice(0, 1), true), null);
  assert.equal(deskTasks(alice, undefined, tasks), null);
});

test('project accents are safe CSS colors and remain stable across sessions', () => {
  assert.match(projectColor(1), /^#[0-9a-f]{6}$/i);
  assert.equal(projectColor(12345), projectColor('12345'));
  assert.notEqual(projectColor(1), projectColor(2));
});

test('helping employees visit an available requester until the help is closed', () => {
  const [a, b, c] = team;
  const requests = [
    { requesterId:a.id, open:true, offers:[{ helperId:b.id, accepted:true }] },
    { requesterId:b.id, open:true, offers:[{ helperId:c.id, accepted:true }] },
  ];
  const desks = officeDesks([owner, ...team]);
  assert.deepEqual([...helpVisits(desks, requests)], [[b.id, a.id]]);
  requests[0].open = false;
  assert.deepEqual([...helpVisits(desks, requests)], [[c.id, b.id]]);
  requests[1].offers[0].accepted = false;
  assert.equal(helpVisits(desks, requests).size, 0);
});

test('two accepted helpers can visit the same employee', () => {
  const [requester, first, second, waiting] = team;
  const desks = officeDesks([owner, ...team]);
  const requests = [{ requesterId: requester.id, open: true, offers: [
    { helperId: first.id, accepted: true },
    { helperId: second.id, accepted: true },
    { helperId: waiting.id, accepted: false },
  ] }];
  assert.deepEqual([...helpVisits(desks, requests)], [
    [first.id, requester.id], [second.id, requester.id],
  ]);
});

test('agent desks fill five spaces along the wall and recenter the second row as agents arrive', () => {
  const agents = Array.from({ length: 10 }, (_, index) => ({ id:index + 1, name:'Agent ' + (index + 1) }));
  const members = [owner, ...team];
  const initial = officeDesks(members, 2);
  const agentDesks = count => officeDesks(members, 2, agents.slice(0, count)).filter(desk => desk.kind === 'agent');
  const full = agentDesks(10);
  assert.equal(full.length, 10);
  assert.equal(officeDesks(members, 2, agents).length, 19);
  assert.deepEqual(officeDesks(members, 2, agents).slice(0, 9), initial);
  assert.deepEqual(full.map(desk => desk.agent), agents);
  const front = full.slice(0, 5);
  const back = full.slice(5);
  assert.ok(front[0].x < back[0].x);
  assert.equal(agentDesks(6)[5].z, front[2].z);
  assert.deepEqual(agentDesks(7).slice(5).map(desk => desk.z), [
    (front[1].z + front[2].z) / 2, (front[2].z + front[3].z) / 2,
  ]);
  assert.deepEqual(back.map(desk => desk.z), front.map(desk => desk.z));
});

test('each weekly manager keeps a reserved employee desk and returns to it when their term ends', () => {
  const [a, b] = team;
  const roles = [{ memberId:a.id, seat:1 }, { memberId:b.id, seat:2 }];
  const desks = officeDesks([owner, ...team], 2, [], roles);
  assert.deepEqual(desks.filter(desk => desk.kind === 'manager').map(desk => desk.member), [a, b]);
  assert.equal(desks.find(desk => desk.kind === 'employee' && desk.member === a).away, true);
  const ended = officeDesks([owner, ...team], 2, [], roles.slice(1));
  assert.equal(ended.find(desk => desk.kind === 'employee' && desk.member === a).away, undefined);
  assert.equal(ended.find(desk => desk.kind === 'employee' && desk.member === b).away, true);
  assert.deepEqual(ended.find(desk => desk.kind === 'owner'), desks.find(desk => desk.kind === 'owner'));
  assert.deepEqual(ended.filter(desk => desk.kind === 'manager').map(desk => desk.member), [undefined, b]);
});

test('a new weekly ranking moves blue desks while the company owner stays in place', () => {
  const [a, b, c] = team;
  const members = [owner, a, b, c];
  const former = officeDesks(members);
  const moved = officeDesks(members, 0, [], [], [c.id, a.id, b.id]);
  assert.deepEqual(moved.map(desk => desk.member), [owner, c, a, b]);
  assert.deepEqual(moved[0], former[0]);
});
