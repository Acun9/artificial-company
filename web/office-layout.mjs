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
