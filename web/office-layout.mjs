const projectColors = ['#397969', '#a05247', '#775399', '#a46624', '#376b90', '#8d5271'];

export const room = { width: 15.6, depth: 10.2, height: 2.87, margin: .1875 };
export const sharedTable = { x: 7.65, z: 2.43, height: .788, radiusX: 2.155, radiusZ: .785 };
export const sharedAgentDesk = { x: 2.38, z: room.depth * .27, height: .797, width: 2.39, depth: 2.39 };
export const ownerDesk = { x: room.width - 1.989, z: room.depth - 1.847, yaw: 0 };
export const workstation = {
  width: 1.6, ownerWidth: 2.04, depth: .83, height: .765,
  chair: -.709, keyboard: -.255, monitor: .226,
};
export const lounge = { x: room.width - 2.477, z: 1.334 };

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

export const agentDoor = { x: .1, z: room.depth / 2 };
export const sharedAgentSeat = { x: sharedTable.x + sharedTable.radiusX + .22, z: sharedTable.z, yaw: -Math.PI / 2 };
export const rosterSeat = { x: sharedTable.x - sharedTable.radiusX - .22, z: sharedTable.z, yaw: Math.PI / 2 };
export const sharedTableSeats = [
  rosterSeat,
  sharedAgentSeat,
  ...[-1, 1].flatMap(side => [-1.18, 0, 1.18].map(offset => ({
    x: sharedTable.x + offset,
    z: sharedTable.z + side * (offset ? .876 : 1.02),
    yaw: side > 0 ? Math.PI : 0,
  }))),
];
export const employeeDesks = [5.71, 8.866].flatMap(z => [
  { x: 5.82, z, yaw: Math.PI / 2 }, { x: 9.48, z, yaw: -Math.PI / 2 },
]);

// Local +z points from the chair to the screen, for all three desk orientations.
export function deskPoint({ x, z, yaw }, across, forward) {
  return {
    x: x + across * Math.cos(yaw) + forward * Math.sin(yaw),
    z: z - across * Math.sin(yaw) + forward * Math.cos(yaw),
  };
}

export function chairPosition(desk) {
  if (desk.tableSeat) return desk.tableSeat;
  const { x, z, yaw } = desk;
  return desk.shared ? { x, z, yaw } : { ...deskPoint(desk, 0, workstation.chair), yaw };
}

// Company agents keep their places across projects. Jobs without a current
// agent (including older offices) share reusable slots after the team.
export function agentWorkplaces(jobs, travelMs, idleMs, deskAgents = [], now = Date.now()) {
  const team = new Map(deskAgents.map(({role, position}, index) => [role + ':' + position, index]));
  const freeAt = [];
  const slots = jobs.map(job => {
    const home = team.get(job.rosterRole + ':' + job.rosterPosition);
    if (home != null) return home;
    const start = job.enteredAt;
    const routed = ['delivered', 'handed_off'].includes(job.status) && job.routedAt != null;
    const end = routed && idleMs != null ? Math.max(start + travelMs, job.routedAt) + 2 * travelMs + idleMs : Infinity;
    if (job.status === 'failed' || end <= now) return null;
    let slot = freeAt.findIndex(end => end <= start);
    if (slot < 0) slot = freeAt.length;
    freeAt[slot] = end;
    return deskAgents.length + slot;
  });
  const count = deskAgents.length + freeAt.length;
  const columns = Math.max(2, 2 * Math.ceil(Math.sqrt(count) / 2));
  const rows = Math.max(2, Math.ceil(count / columns));
  const scale = 2 / Math.max(columns, rows);
  function station(slot) {
    const column = slot % columns, row = Math.floor(slot / columns);
    const x = sharedAgentDesk.x + (column / (columns-1) - .5) * (sharedAgentDesk.width - .902 * scale);
    const z = sharedAgentDesk.z + (row / (rows-1) - .5) * (sharedAgentDesk.depth - .824 * scale);
    const yaw = slot % 2 ? -Math.PI/2 : Math.PI/2;
    return { kind:'station', x, z, yaw, scale };
  }
  const deskPlaces = deskAgents.map((agent, index) => ({ ...station(index), agent }));
  const jobPlaces = new Map();
  const lastJob = new Map();
  for (const [index, job] of jobs.entries()) {
    const slot = slots[index];
    // A past job can still anchor a handoff without reserving a place.
    const place = { ...station(slot ?? 0), job, home:deskPlaces[slot] };
    jobPlaces.set(job.id, place);
    if (job.rosterPosition == null) continue;
    const key = job.rosterRole + ':' + job.rosterPosition;
    const previous = lastJob.get(key);
    if (previous) previous.recalledAt = job.enteredAt;
    lastJob.set(key, place);
  }
  return { jobPlaces, deskPlaces };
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
  if (now >= deliveredAt + 60_000 && now < leavingAt) return { phase:'resting', progress:(now - deliveredAt - 60_000) / (idleMs - 60_000) };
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

export const chargingDock = { x: lounge.x + 2.088, z: lounge.z + .121 };
export const waterDispenser = { x: lounge.x - 2.093, z: lounge.z + .32 };

export function seatPosition(from, seat, elapsed, travelMs) {
  const t = Math.min(1, elapsed / travelMs);
  return { x:from.x + (seat.x - from.x) * t, z:from.z + (seat.z - from.z) * t };
}

export function loungeVisit(origin, elapsed, travelMs, id) {
  const stops = Number(id) % 2 ? [chargingDock, waterDispenser] : [waterDispenser, chargingDock];
  const leg = Math.floor(elapsed / 30_000);
  const from = leg ? stops[(leg - 1) % 2] : origin;
  const to = stops[leg % 2];
  const walk = Math.min(1, (elapsed % 30_000) / travelMs);
  return { x: from.x + (to.x - from.x) * walk, z: from.z + (to.z - from.z) * walk,
    activity: walk < 1 ? 'walking' : to === chargingDock ? 'charging' : 'water' };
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
  const visible = tasks.filter(task => task.assigneeId === member.id && (ownOrOwner
    || (task.status === 'submitted' && (weeklyReviewer || task.reviewerId === user.id))));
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
  if (!visits.size) return positions;
  const seats = [...desks.map(chairPosition), ...sharedTableSeats];
  const available = [];
  for (let z = 1.7; z < room.depth; z += .72) {
    for (let x = 4.05; x < 11.6; x += .74) {
      const byDesk = employeeDesks.some(desk => Math.abs(x - desk.x) <= .72 && Math.abs(z - desk.z) <= 1.05);
      const byPlanter = Math.abs(x - sharedTable.x) < .72 && employeeDesks.some(desk => Math.abs(z - desk.z) < 1.2);
      const byTable = Math.abs(x - sharedTable.x) < sharedTable.radiusX + .45 && Math.abs(z - sharedTable.z) < sharedTable.radiusZ + .5;
      if (!byDesk && !byPlanter && !byTable && seats.every(seat => Math.hypot(x - seat.x, z - seat.z) > .7)) available.push({x,z});
    }
  }
  for (const [id] of employees) {
    const host = employees.get(visits.get(id));
    if (!host) continue;
    const chair = chairPosition(host);
    const distance = point => Math.hypot(point.x - chair.x, point.z - chair.z);
    available.sort((a,b) => distance(a) - distance(b));
    if (available.length) positions.set(id, available.shift());
  }
  return positions;
}

export function officeDesks(members, managerDeskCount = 0, agents = [], weeklyRoles = [], weeklyRanking = [], tableSeats = []) {
  const desks = [];
  const owner = members.find(member => member.role === 'owner');
  if (owner) desks.push({ kind: 'owner', member: owner, ...ownerDesk });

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
  const reserved = new Set(tableSeats.map(worker => worker.seat));
  const assigned = new Map(tableSeats.filter(worker => worker.memberId != null)
    .map(worker => [worker.memberId, sharedTableSeats[worker.seat - 1]]));
  function findChair(preferred, member) {
    if (assigned.has(member?.id)) return assigned.get(member.id);
    const seat = [preferred, 3, 5, 4, 6, 8, 7, 1, 2].find(number => !reserved.has(number));
    if (seat) {
      reserved.add(seat);
      return sharedTableSeats[seat - 1];
    }
    // A full company roster keeps its eight seats. Visitors stand beside the table.
    const place = sharedTableSeats[preferred - 1];
    return { ...place, z: place.z + (place.yaw ? .85 : -.85), standing:true };
  }
  team.forEach((member, index) => {
    const seat = employeeDesks[index] ?? { ...findChair(index === 4 ? 3 : 5, member), shared:true };
    const employee = { kind:'employee', member, ...seat };
    if (Array.from(occupants.values()).includes(member)) employee.away = true;
    desks.push(employee);
  });
  for (let i = 0; i < count; i++) {
    const chair = findChair(count === 1 ? 7 : 6 + 2*i, occupants.get(i+1));
    const desk = { kind:'manager', number:i + 1, ...chair, shared:true };
    if (occupants.has(desk.number)) desk.member = occupants.get(desk.number);
    desks.push(desk);
  }
  for (const desk of desks) {
    if (!desk.away && assigned.has(desk.member?.id)) desk.tableSeat = assigned.get(desk.member.id);
  }
  return desks;
}
