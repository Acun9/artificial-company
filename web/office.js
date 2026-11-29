import './office.css';
import { deskTasks, helpVisits, officeDesks, projectColor, sharedAgentDesk, sharedTable, visitorPositions } from './office-layout.mjs';
import { officeFrame, paintOffice, project } from './office-illustration.js';
import { roleName, t } from './language.js';

const statusSymbols = { assigned: '⚑', working: '▸', submitted: '◷', returned: '↶', approved: '✓' };

export function mountOffice(container, members, studio, {
  managerDeskCount = 0, project: currentProject, tasks = [], user, helpRequests = [], agents = [], weeklyRoles = [],
  weeklyRanking = [],
  weeklyAppearance, pinnedDeskId,
} = {}) {
  const desks = officeDesks(members, managerDeskCount, agents, weeklyRoles, weeklyRanking);
  const weeklyReviewer = weeklyRoles.some(role => role.memberId === user?.id);
  const visits = helpVisits(desks, helpRequests);
  const positions = visitorPositions(desks, visits);
  const visitors = new Map();
  for (const desk of desks) {
    const hostId = visits.get(desk.member?.id);
    if (desk.kind !== 'employee' || hostId == null) continue;
    if (!visitors.has(hostId)) visitors.set(hostId, []);
    visitors.get(hostId).push(desk);
  }
  const stage = document.createElement('div');
  stage.className = 'office-miniature';
  const canvas = document.createElement('canvas');
  canvas.setAttribute('role', 'img');
  const employeeCount = desks.filter(desk => desk.kind === 'employee').length;
  const employeeLabel = employeeCount ? ' ' + t.employeeDesks(employeeCount) : '';
  const agentCount = desks.filter(desk => desk.kind === 'agent').length;
  const agentLabel = agentCount ? ' ' + t.agentDeskCount(agentCount) : '';
  canvas.setAttribute('aria-label', t.officeDescription + employeeLabel + agentLabel);
  const caption = document.createElement('div');
  caption.className = 'desk-caption';
  caption.hidden = true;
  caption.setAttribute('aria-hidden', 'true');
  stage.append(canvas,caption);
  const table = user && document.createElement('button');
  if (table) {
    table.type = 'button';
    table.className = 'shared-table';
    table.dataset.board = 'tasks';
    table.setAttribute('aria-label', t.sharedTable);
    stage.append(table);
  }
  const agentDeskControl = user && document.createElement('button');
  if (agentDeskControl) {
    agentDeskControl.type = 'button';
    agentDeskControl.className = 'office-desk-control';
    agentDeskControl.dataset.page = 'agents';
    agentDeskControl.setAttribute('aria-label', t.sharedAgentDesk);
    stage.append(agentDeskControl);
  }
  container.appendChild(stage);
  const context = canvas.getContext('2d');
  const variations = new Map(desks.filter(desk => desk.kind !== 'manager' && desk.member)
    .map((desk,index)=>[desk.member.id,index]));
  const controls = new Map();
  const events = new AbortController();
  const listen = (element, name, callback) => element.addEventListener(name,callback,{signal:events.signal});
  let frame, width, height, inspected, pinned;

  function draw() {
    if (!frame || !context) return;
    context.setTransform(canvas.width / width,0,0,canvas.height / height,0,0);
    context.clearRect(0,0,width,height);
    paintOffice(context, frame, desks, (ctx, desk, foot) => {
      if (visits.has(desk.member.id)) return;
      studio.draw(ctx, desk, foot, variations.get(desk.member.id), desk === inspected);
      visitors.get(desk.member.id)?.forEach(visitor => {
        const { x, z } = positions.get(visitor.member.id);
        const foot = project(x, 0, z);
        studio.draw(ctx, visitor, foot, variations.get(visitor.member.id), visitor === inspected);
      });
    }, weeklyAppearance?.preset);
  }
  function positionCaption() {
    if (!inspected || !frame) return;
    const anchor = controls.get(inspected);
    const margin = caption.offsetWidth / 2 + 5;
    caption.style.left = Math.max(margin,Math.min(width-margin,anchor.offsetLeft + anchor.offsetWidth / 2 + caption.offsetWidth / 2)) + 'px';
    caption.style.top = Math.min(height-3, Math.max(caption.offsetHeight+3,anchor.offsetTop)) + 'px';
  }
  function inspect(desk, refresh = false) {
    if (inspected === desk && !refresh) return;
    inspected = desk;
    caption.hidden = !desk;
    caption.setAttribute('aria-hidden', String(!desk || pinned !== desk));
    if (desk) {
      const button = controls.get(desk);
      caption.textContent = pinned === desk && desk.member ? desk.member.name : button.getAttribute('aria-label');
      if (pinned === desk && user && desk.member && !desk.away) {
        const actions = [];
        if (desk.member.id === user.id) {
          actions.push(['personal-settings', t.personalSettings]);
          if (weeklyAppearance?.canPublish) actions.push(['weekly-appearance', t.weeklyAppearance]);
        }
        if (user.role === 'owner') {
          if (desk.kind === 'owner') {
            actions.unshift(['member', t.addEmployee]);
            if (members.some(member => member.role === 'employee')) actions.push(['team-settings', t.teamSettings]);
          } else if (desk.member.role === 'employee') {
            actions.push(['assign-task', t.assignTask], ['default-reviewer', t.defaultReviewer]);
          }
        }
        for (const [id, label] of actions) {
          const action = document.createElement('button');
          action.type = 'button';
          action.className = 'desk-action';
          action.dataset.action = id;
          if (id === 'assign-task' || id === 'default-reviewer') action.dataset.assigneeId = desk.member.id;
          action.textContent = label;
          caption.append(action);
        }
      }
      if (desk.tasks?.length) {
        const list = document.createElement('ul');
        for (const task of desk.tasks) {
          const item = document.createElement('li');
          item.textContent = task.title + ' · ' + t.statuses[task.status];
          list.append(item);
        }
        caption.append(list);
      }
      positionCaption();
    }
    draw();
  }
  for (const desk of desks) {
    const manager = desk.kind === 'manager';
    const agent = desk.kind === 'agent';
    if (!manager && !agent && !desk.member.name) continue;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'desk-person';
    button.dataset.deskKind = desk.kind;
    button.dataset.desk = manager ? 'manager-' + desk.number : agent ? 'agent-' + desk.agent.id : 'member-' + desk.member.id;
    const labels = manager ? [t.managerDesk(desk.number), desk.member ? desk.member.name : t.vacantDesk]
      : agent ? [desk.agent.name, t.agentDesk] : [desk.member.name, roleName(desk.member)];
    const deskVisitors = visitors.get(desk.member?.id) ?? [];
    const hostId = visits.get(desk.member?.id);
    if (desk.kind === 'employee' && currentProject) {
      desk.projectColor = projectColor(currentProject.id);
      desk.tasks = deskTasks(desk.member, user, tasks, weeklyReviewer);
      labels.push(currentProject.name);
      if (desk.tasks?.length) {
        const counts = new Map();
        for (const task of desk.tasks) counts.set(task.status, (counts.get(task.status) || 0) + 1);
        const signals = document.createElement('span');
        signals.className = 'desk-signals';
        signals.setAttribute('aria-hidden', 'true');
        for (const [status, symbol] of Object.entries(statusSymbols)) {
          if (!counts.has(status)) continue;
          const label = t.statuses[status] + ' ×' + counts.get(status);
          labels.push(label);
          const signal = document.createElement('span');
          signal.className = 'desk-signal status ' + status;
          signal.dataset.status = status;
          signal.textContent = symbol;
          signals.append(signal);
        }
        button.append(signals);
        button.setAttribute('aria-description', desk.tasks.map(task => task.title + ' · ' + t.statuses[task.status]).join('. '));
      } else {
        labels.push(desk.tasks === null ? t.deskTasksPrivate : t.noTasks);
      }
    }
    for (const visitor of deskVisitors) labels.push(t.helpVisitor(visitor.member.name));
    if (hostId != null) labels.push(t.helpVisiting(members.find(member => member.id === hostId).name));
    if (desk.away) labels.push(t.weeklyEmployee);
    button.setAttribute('aria-label', labels.join(' · '));
    if (desk.member && !desk.away) {
      const name = document.createElement('span');
      name.className = 'avatar-name';
      name.setAttribute('aria-hidden', 'true');
      name.textContent = desk.member.name;
      button.append(name);
    }
    if (button.dataset.desk === pinnedDeskId) pinned = desk;
    button.setAttribute('aria-pressed', String(pinned === desk));
    stage.append(button);
    controls.set(desk,button);
    listen(button,'pointerenter',()=>{ if (!pinned) inspect(desk); });
    listen(button,'pointerleave',()=>inspect(pinned));
    listen(button,'focus',()=>{ if (!pinned) inspect(desk); });
    listen(button,'blur',()=>{ if (!pinned) inspect(undefined); });
    listen(button,'click',()=>{
      if (pinned) controls.get(pinned).setAttribute('aria-pressed','false');
      pinned = pinned === desk ? undefined : desk;
      button.setAttribute('aria-pressed',String(Boolean(pinned)));
      caption.classList.toggle('pinned', Boolean(pinned));
      inspect(pinned, true);
    });
  }
  if (pinned) {
    caption.classList.add('pinned');
    inspect(pinned);
  }
  const ownerDesk = user?.role === 'owner' ? desks.find(desk => desk.kind === 'owner') : null;
  const layoutButton = ownerDesk && document.createElement('button');
  if (layoutButton) {
    layoutButton.type = 'button';
    layoutButton.className = 'office-desk-control';
    layoutButton.dataset.action = 'office-layout';
    layoutButton.setAttribute('aria-label', t.ownerDesk);
    stage.append(layoutButton);
  }
  function dismiss() {
    if (pinned) controls.get(pinned).setAttribute('aria-pressed','false');
    pinned = undefined;
    caption.classList.remove('pinned');
    inspect(undefined);
  }
  listen(canvas,'pointerdown',dismiss);
  listen(stage,'keydown',event=>{ if(event.key==='Escape') dismiss(); });
  function resize() {
    width = stage.clientWidth;
    height = stage.clientHeight;
    if (width < 1 || height < 1) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 3);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    frame = officeFrame(width,height);
    if (agentDeskControl) {
      const [x, y] = project(sharedAgentDesk.x, sharedAgentDesk.height, sharedAgentDesk.z);
      agentDeskControl.style.left = frame.ox + x * frame.scale + 'px';
      agentDeskControl.style.top = frame.oy + y * frame.scale + 'px';
      agentDeskControl.style.width = Math.max(24, sharedAgentDesk.width * frame.scale) + 'px';
      agentDeskControl.style.height = Math.max(20, sharedAgentDesk.depth * .50 * frame.scale) + 'px';
    }
    if (layoutButton) {
      const [x, y] = project(ownerDesk.x + .55, .796, ownerDesk.z + .65);
      layoutButton.style.left = frame.ox + x * frame.scale + 'px';
      layoutButton.style.top = frame.oy + y * frame.scale + 'px';
      layoutButton.style.width = Math.max(24, .68 * frame.scale) + 'px';
      layoutButton.style.height = Math.max(20, .31 * frame.scale) + 'px';
    }
    if (table) {
      const [x, y] = project(sharedTable.x, sharedTable.height, sharedTable.z);
      table.style.left = frame.ox + x * frame.scale + 'px';
      table.style.top = frame.oy + y * frame.scale + 'px';
      table.style.width = 2 * sharedTable.radiusX * frame.scale + 'px';
      table.style.height = 2 * sharedTable.radiusZ * frame.scale + 'px';
    }
    for (const [desk,button] of controls) {
      const visitor = positions.get(desk.member?.id);
      const employee = desk.kind === 'employee';
      const [x,y] = visitor ? project(visitor.x, 1.01, visitor.z) : project(desk.x, desk.kind === 'agent' ? .85 : employee ? 1.01 : .71,
        desk.z + (desk.kind === 'manager' ? .55 : desk.kind === 'agent' ? 0 : -.18));
      button.style.left = frame.ox+x*frame.scale+'px';
      button.style.top = frame.oy+y*frame.scale+'px';
      button.style.width = Math.max(24, (desk.kind === 'agent' || visitor ? .52 : employee ? .66 : .98) * frame.scale) + 'px';
      button.style.height = Math.max(25, (desk.kind === 'agent' ? .72 : employee ? .88 : 1.42) * frame.scale) + 'px';
    }
    positionCaption();
    draw();
  }
  const observer = new ResizeObserver(resize);
  observer.observe(stage);
  resize();
  return () => {
    events.abort();
    observer.disconnect();
    stage.remove();
  };
}
