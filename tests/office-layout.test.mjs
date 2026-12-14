import assert from 'node:assert/strict';
import test from 'node:test';
import { agentDoor, chairPosition, deskPoint, sharedAgentDesk, sharedTableSeats, workstation } from '../web/office-layout.mjs';
import { agentIdlePosition, agentJobFrame, agentJobPresentation, agentWorkplaces, loungeVisit, chargingDock, waterDispenser, deskTasks, fileTripFrame, helpVisits, officeDesks, projectColor, sharedTable, visitorPositions } from '../web/office-layout.mjs';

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

test('only real working or delegated job events show work in progress', () => {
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

test('four fixed desks form two lower rows below the shared worktable', () => {
  const desks = officeDesks([owner, ...team]);
  const fixed = desks.filter(desk => desk.kind === 'employee' && !desk.shared);
  assert.equal(fixed.length, 4);
  const rows = Map.groupBy(fixed, desk => desk.z);
  assert.deepEqual([...rows.values()].map(row => row.length), [2, 2]);
  const [upper, lower] = [...rows.keys()].sort((a,b) => a-b);
  assert.ok(upper - 1.05 > Math.max(...sharedTableSeats.map(seat => seat.z)) + .45);
  assert.ok(lower - upper > 2.1, 'the rugs leave a passage between rows');
  for (const [left, right] of rows.values()) {
    assert.ok(left.x < sharedTable.x && right.x > sharedTable.x);
    assert.ok(right.x - left.x > 3, 'room for two screens and a planter');
    assert.equal(left.yaw, Math.PI / 2);
    assert.equal(right.yaw, -Math.PI / 2);
  }
  assert.equal(desks.filter(desk => desk.kind === 'employee' && desk.shared).length, 2);
});

test('chairs are outside the two desk rows and face inward toward the equipment', () => {
  const desks = officeDesks([owner, ...team.slice(0, 4)]);
  for (const desk of desks) {
    const chair = chairPosition(desk);
    const keyboard = deskPoint(desk,0,workstation.keyboard);
    const screen = deskPoint(desk,0,workstation.monitor);
    if (desk.kind === 'owner') {
      assert.ok(chair.z < keyboard.z && keyboard.z < screen.z);
    } else if (desk.x < sharedTable.x) {
      assert.ok(chair.x < keyboard.x && keyboard.x < screen.x);
    } else {
      assert.ok(chair.x > keyboard.x && keyboard.x > screen.x);
    }
  }
});

test('the first four working agents face their partner across the square table', () => {
  const jobs = Array.from({ length:4 }, (_, id) => ({ id, enteredAt:10, status:'running' }));
  const places = [...agentWorkplaces(jobs, 3600, 300000).jobPlaces.values()];
  assert.equal(sharedAgentDesk.width, sharedAgentDesk.depth);
  for (const [left, right] of [places.slice(0, 2), places.slice(2)]) {
    assert.equal(left.z, right.z);
    assert.ok(left.x < sharedAgentDesk.x && right.x > sharedAgentDesk.x);
    assert.ok(right.x - left.x > .65);
    assert.equal(left.yaw, Math.PI / 2);
    assert.equal(right.yaw, -Math.PI / 2);
  }
  assert.ok(places[2].z - places[0].z > .65);
  assert.ok(places[2].z < agentDoor.z - .8, 'no station in the doorway');
});

test('jobs use the company agent’s own place without displacing another agent using the same model', () => {
  const team = ['Lead','Dev','Dev','Atlas'].map((name, position) =>
    ({ role:position ? 'developer' : 'manager', position, name }));
  const jobs = [{id:41, rosterRole:'developer', rosterPosition:2, status:'running', enteredAt:1}];
  const { deskPlaces, jobPlaces } = agentWorkplaces(jobs, 3600, 300000, team);
  const point = place => [place.x,place.z];
  assert.deepEqual(deskPlaces.map(point), agentWorkplaces([], 3600, 300000, team).deskPlaces.map(point));
  assert.deepEqual(point(jobPlaces.get(41)), point(deskPlaces[2]));
  assert.notDeepEqual(point(deskPlaces[1]), point(deskPlaces[2]));
  assert.equal(jobPlaces.size, 1);
  const history = [{id:42, rosterRole:'developer', rosterPosition:19, status:'delivered',
    enteredAt:10, routedAt:500, recipient:{kind:'human', id:1}}];
  const otherProject = agentWorkplaces(history, 3600, 300000, team, 500000);
  assert.deepEqual(otherProject.deskPlaces.map(point), deskPlaces.map(point),
    'past work for a former member cannot rearrange the company desk');
});

test('shared table assignments leave separate chairs for overflow staff and weekly roles', () => {
  assert.equal(sharedTableSeats.length, 8);
  const seats = [{ seat:3, kind:'human', name:'Guest' }, { seat:6, kind:'agent', name:'Reviewer' }];
  const desks = officeDesks([owner, ...team], 2, [], [], [], seats);
  const positions = [...seats.map(s => sharedTableSeats[s.seat - 1]), ...desks.filter(d => d.shared)];
  assert.equal(positions.length, 6);
  for (const {x,z} of positions) {
    assert.ok(sharedTableSeats.some(s => s.x === x && s.z === z), 'on a chair');
    assert.equal(positions.filter(p => Math.hypot(p.x-x,p.z-z) < .6).length, 1);
  }
});

test('one minute of inactivity starts a lounge visit before the five-minute exit', () => {
  const job = {status:'delivered', enteredAt:0, routedAt:100, recipient:{kind:'human',id:1}};
  const phase = time => agentJobPresentation(job, time + 200, {travelMs:100, idleMs:300000})?.phase;
  assert.deepEqual([59999,60000,299999,300000,300100].map(phase),
    ['idle','resting','resting','exiting',undefined]);
});

test('accepted helpers have distinct avatar positions beside their host', () => {
  const desks = officeDesks([owner, ...team]);
  const [host, first, second] = desks.filter(desk => desk.kind === 'employee');
  const positions = visitorPositions(desks, new Map([[second.member.id, host.member.id], [first.member.id, host.member.id]]));
  assert.notDeepEqual(positions.get(first.member.id), positions.get(second.member.id));
  const crowd = visitorPositions(desks, new Map(team.slice(1).map(member => [member.id, host.member.id])));
  assert.equal(crowd.size, 5);
  for (const point of crowd.values()) {
    assert.ok(point.z >= 1, 'helpers remain on the open floor');
    for (const desk of desks.filter(d => d.kind === 'employee' && !d.shared)) {
      assert.ok(Math.abs(point.x - desk.x) > .72 || Math.abs(point.z - desk.z) > 1.05);
    }
  }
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

test('zero, one and two vacant manager desks face the blue rows without displacing members', () => {
  const members = [owner, ...team];
  const occupied = officeDesks(members);
  const center = sharedTable.x;
  for (const count of [0, 1, 2]) {
    const desks = officeDesks(members, count);
    assert.equal(desks.length, 7 + count);
    assert.deepEqual(desks.filter(desk => desk.member), occupied);
    const managers = desks.filter(desk => desk.kind === 'manager');
    assert.equal(managers.length, count);
    if (!count) continue;
    assert.equal((managers[0].x + managers.at(-1).x) / 2, center);
    assert.ok(managers.every(desk => !desk.member && desk.shared));
    if (count === 2) {
      assert.ok(managers[1].x - managers[0].x >= .70, 'the desk surfaces must not overlap');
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
  const selected = tasks.map(task => ({ ...task, reviewerId:bob.id }));
  assert.deepEqual(deskTasks(alice, bob, selected), [selected[1]]);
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

test('a registered agent never adds a permanent desk to the left workspace', () => {
  const agents = Array.from({ length: 10 }, (_, id) => ({ id }));
  assert.deepEqual(officeDesks([owner, ...team], 2, agents), officeDesks([owner, ...team], 2));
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

test('stations reuse vacant ground after old jobs and stay clear of the middle lane', () => {
  const jobs = Array.from({length:50}, (_, id) => ({id, enteredAt:id * 400000, routedAt:id * 400000 + 1000, status:'delivered'}));
  for (let i = 0; i < 24; i++) jobs.push({ id:50+i, enteredAt:2e7, status:'running' });
  const places = agentWorkplaces(jobs, 3600, 300000).jobPlaces;
  assert.deepEqual([places.get(0).x, places.get(0).z], [places.get(50).x, places.get(50).z]);
  const working = [...places.values()].slice(50);
  assert.equal(new Set(working.map(place => [place.x,place.z].join(','))).size, working.length);
  for (const place of working) {
    const half = .3 * place.scale;
    assert.ok(Math.abs(place.x - sharedAgentDesk.x) + half <= sharedAgentDesk.width / 2);
    assert.ok(Math.abs(place.z - sharedAgentDesk.z) + half <= sharedAgentDesk.depth / 2);
    assert.ok(place.z + half < agentDoor.z - .8);
  }
});

test('a resting robot reaches both facilities and leaves the lounge through the door', () => {
  const origin = {x:2,z:3}, door = {x:.1,z:3.4};
  const first = loungeVisit(origin, 4000, 3600, 1);
  const second = loungeVisit(origin, 34000, 3600, 1);
  assert.deepEqual(first, {...chargingDock, activity:'charging'});
  assert.deepEqual(second, {...waterDispenser, activity:'water'});
  assert.ok(first.x > second.x && second.x > sharedTable.x + sharedTable.radiusX);
  assert.deepEqual(agentJobFrame('exiting', 1, {door,idle:second}, 0), {kind:'robot', ...door, files:0});
});

test('another call ends the idle appearance of the same roster member only', () => {
  const job = {id:1, enteredAt:0, routedAt:1000, rosterRole:'developer', rosterPosition:2, status:'delivered'};
  const jobs = [job, {...job, id:2, rosterPosition:3, enteredAt:2000}, {...job, id:3, enteredAt:6000}];
  const places = agentWorkplaces(jobs,100,300000).jobPlaces;
  assert.equal(places.get(1).recalledAt,6000);
  assert.equal(places.get(2).recalledAt,undefined);
});
