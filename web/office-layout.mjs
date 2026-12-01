const projectColors = ['#397969', '#a05247', '#775399', '#a46624', '#376b90', '#8d5271'];

export const sharedTable = { x: 4, z: 4.67, height: .78, radiusX: 1.35, radiusZ: .34 };
export const sharedAgentDesk = { x: .68, z: .47, height: .79, width: .99, depth: .55 };

export function fileTripFrame(home, table, progress, files) {
  const elapsed = Math.max(0, Math.min(progress, 1));
  const distance = 1 - Math.abs(1 - 2 * elapsed);
  return {
    x: home.x + (table.x - home.x) * distance,
    z: home.z + (table.z - home.z) * distance,
    files: elapsed >= .5 && elapsed < 1 ? files : 0,
  };
}

function robotTripFrame(door, caller, station, progress, files) {
  const elapsed = Math.max(0, Math.min(progress, 1));
  const firstLeg = Math.min(elapsed * 2, 1);
  const secondLeg = Math.max((elapsed - .5) * 2, 0);
  const from = elapsed < .5 ? door : caller;
  const to = elapsed < .5 ? caller : station;
  const leg = elapsed < .5 ? firstLeg : secondLeg;
  return {
    x: from.x + (to.x - from.x) * leg,
    z: from.z + (to.z - from.z) * leg,
    files: elapsed >= .5 ? files : 0,
  };
}

export function agentJobStation(job, index) {
  return {
    kind: 'station', job,
    x: Number((1.1 + Math.floor(index / 3) * .8).toFixed(2)),
    z: Number((2.45 + (index % 3) * .8).toFixed(2)),
  };
}

export function agentJobPresentation(job, now, { travelMs, deliveryMs = travelMs, idleMs }) {
  if (!['queued', 'running', 'waiting', 'succeeded', 'handed_off', 'delivered'].includes(job.status)) return undefined;
  const arrivedAt = (job.enteredAt ?? -Infinity) + travelMs;
  if (now < arrivedAt || job.status === 'queued') {
    return { phase:'entering', progress:Math.max(0, Math.min(1, (now - (job.enteredAt ?? -Infinity)) / travelMs)) };
  }
  if (job.status === 'running' || job.status === 'waiting') return { phase:'working', progress:0 };
  if (job.status === 'succeeded' || !job.recipient || job.routedAt == null) return { phase:'holding', progress:0 };
  const deliveredAt = Math.max(arrivedAt, job.routedAt) + deliveryMs;
  if (now < deliveredAt) return { phase:'delivering', progress:Math.max(0, 1 - (deliveredAt - now) / deliveryMs) };
  if (idleMs == null) return { phase:'idle', progress:0 };
  const leavingAt = deliveredAt + idleMs;
  if (now < leavingAt) return { phase:'idle', progress:(now - deliveredAt) / idleMs };
  if (now < leavingAt + travelMs) return { phase:'exiting', progress:(now - leavingAt) / travelMs };
}

export function agentIdlePosition(recipient, station, elapsedMs, travelMs) {
  const walking = Math.min(1, elapsedMs / travelMs);
  const roaming = Math.max(0, elapsedMs - travelMs) / travelMs;
  return {
    x: recipient.x + (station.x - recipient.x) * walking + .28 * Math.sin(roaming * Math.PI),
    z: recipient.z + (station.z - recipient.z) * walking + .22 * Math.sin(roaming * Math.PI * 2),
  };
}

export function agentJobFrame(phase, progress, { door, caller, station, recipient, idle }, files) {
  const elapsed = Math.max(0, Math.min(progress, 1));
  if (phase === 'entering') {
    const frame = robotTripFrame(door, caller, station, elapsed, files);
    return { kind:'robot', ...frame };
  }
  if (phase === 'working') return { kind:'station', ...station, files };
  if (phase === 'holding') return { kind:'robot', ...station, files };
  if (phase === 'delivering') return {
    kind:'robot',
    x: station.x + (recipient.x - station.x) * elapsed,
    z: station.z + (recipient.z - station.z) * elapsed,
    files: elapsed < 1 ? files : 0,
  };
  if (phase === 'exiting') {
    const start = idle ?? recipient;
    return {
      kind:'robot',
      x: start.x * (1 - elapsed) + door.x * elapsed,
      z: start.z * (1 - elapsed) + door.z * elapsed,
      files:0,
    };
  }
  return {
    kind:'robot', ...(idle ?? { x:recipient.x, z:recipient.z + Math.sin(elapsed * Math.PI) * .18 }), files:0,
  };
}

export function projectColor(id) {
  const value = Number(id);
  const index = Number.isInteger(value) ? Math.abs(value) % projectColors.length : 0;
  return projectColors[index];
}

export function deskTasks(member, user, tasks, weeklyReviewer = false) {
  if (!user) return null;
  const ownOrOwner = user.role === 'owner' || user.id === member.id;
  if (!ownOrOwner && !weeklyReviewer) return null;
  const visible = tasks.filter(task => task.assigneeId === member.id && (ownOrOwner || task.status === 'submitted'));
  return ownOrOwner || visible.length ? visible : null;
}

export function helpVisits(desks, requests) {
  const employees = new Map(desks.filter(desk => desk.kind === 'employee' && !desk.away).map(desk => [desk.member.id, desk]));
  const visits = new Map();
  const hosts = new Set();
  for (const request of requests) {
    if (!request.open || !employees.has(request.requesterId)
      || visits.has(request.requesterId) || hosts.has(request.requesterId)) continue;
    for (const offer of request.offers) {
      const helperId = offer.helperId;
      if (!offer.accepted || helperId === request.requesterId || !employees.has(helperId)
        || visits.has(helperId) || hosts.has(helperId)) continue;
      visits.set(helperId, request.requesterId);
      hosts.add(request.requesterId);
    }
  }
  return visits;
}

export function visitorPositions(desks, visits) {
  const employees = new Map(desks.filter(desk => desk.kind === 'employee').map(desk => [desk.member.id, desk]));
  const positions = new Map();
  const counts = new Map();
  for (const [id] of employees) {
    const hostId = visits.get(id);
    const host = employees.get(hostId);
    if (!host) continue;
    const index = counts.get(hostId) ?? 0;
    positions.set(id, { x: host.x + .74 + (index % 2) * .68, z: host.z - .62 - Math.floor(index / 2) * .53 });
    counts.set(hostId, index + 1);
  }
  return positions;
}

export function officeDesks(members, managerDeskCount = 0, agents = [], weeklyRoles = [], weeklyRanking = []) {
  const desks = [];
  const owner = members.find(member => member.role === 'owner');
  if (owner) desks.push({ kind: 'owner', member: owner, x: 9.2, z: 5.4 });

  const team = members.filter(member => member.role === 'employee').slice(0, 6);
  const ranked = new Map(weeklyRanking.map((id, index) => [id, index]));
  team.sort((left, right) => (ranked.get(left.id) ?? ranked.size) - (ranked.get(right.id) ?? ranked.size));
  const count = Math.max(0, Math.min(2, Math.trunc(managerDeskCount)));
  const occupants = new Map();
  for (const role of weeklyRoles) {
    if (role.seat < 1 || role.seat > count || occupants.has(role.seat)) continue;
    const member = team.find(employee => employee.id === role.memberId);
    if (member && !Array.from(occupants.values()).includes(member)) occupants.set(role.seat, member);
  }
  for (let start = 0; start < team.length; start += 3) {
    const row = team.slice(start, start + 3);
    row.forEach((member, index) => {
      const x = 4 + (index - (row.length - 1) / 2) * 1.85;
      const employee = { kind: 'employee', member, x, z: start === 0 ? 3.95 : 1.95 };
      if (Array.from(occupants.values()).includes(member)) employee.away = true;
      desks.push(employee);
    });
  }
  for (let i = 0; i < count; i++) {
    const x = 4 + (i - (count - 1) / 2) * 1.85;
    const desk = { kind: 'manager', number: i + 1, x, z: 5.39 };
    if (occupants.has(desk.number)) desk.member = occupants.get(desk.number);
    desks.push(desk);
  }
  const seatedAgents = agents.slice(0, 10);
  for (let start = 0; start < seatedAgents.length; start += 5) {
    const row = seatedAgents.slice(start, start + 5);
    row.forEach((agent, index) => {
      const z = 3.25 + (index - (row.length - 1) / 2) * 1.125;
      desks.push({ kind: 'agent', agent, x: start === 0 ? .32 : .98, z, facesAisle: start === 0 });
    });
  }
  return desks;
}
