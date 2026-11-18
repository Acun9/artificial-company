import assert from 'node:assert/strict';
import test from 'node:test';
import { officeDesks } from '../web/office-layout.mjs';

const owner = { id: 'owner', name: 'Ada', role: 'owner' };
const team = 'ABCDEF'.split('').map(id => ({ id, name: id, role: 'employee' }));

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
});
