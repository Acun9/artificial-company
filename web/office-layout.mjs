export function officeDesks(members) {
  const desks = [];
  const owner = members.find(member => member.role === 'owner');
  if (owner) desks.push({ member: owner, x: 9.2, z: 5.4 });

  const team = members.filter(member => member.role === 'employee').slice(0, 6);
  for (let start = 0; start < team.length; start += 3) {
    const row = team.slice(start, start + 3);
    row.forEach((member, index) => {
      const x = 4 + (index - (row.length - 1) / 2) * 1.85;
      desks.push({ member, x, z: start === 0 ? 5.45 : 3.15 });
    });
  }
  return desks;
}
