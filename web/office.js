import './office.css';
import {
  agentIdlePosition, agentJobFrame, agentJobPresentation, agentWorkplaces, agentDoor, rosterSeat,
  sharedAgentSeat, seatPosition, loungeVisit, deskTasks, fileTripFrame, helpVisits, officeDesks, projectColor,
  sharedAgentDesk, sharedTable, sharedTableSeats, visitorPositions, chairPosition, deskPoint, workstation,
} from './office-layout.mjs';
import { cameraBasis, officeFrame, paintOffice, project } from './office-illustration.js';
import { roleName, t } from './language.js';

const statusSymbols = { assigned: '⚑', working: '▸', submitted: '◷', returned: '↶', approved: '✓' };
const agentTravelMs = 3600;

// Keep names over their seats. Work up from the nearest row so the names in
// the back move only as far as necessary, including when fonts change width.
function separateNames(labels) {
  for (const label of labels) label.style.translate = '';
  const boxes = Array.from(labels, label => ({label, rect:label.getBoundingClientRect()}))
    .sort((a,b) => b.rect.bottom - a.rect.bottom);
  const placed = [];
  for (const {label,rect} of boxes) {
    let bottom = rect.bottom;
    for (const neighbor of placed) {
      if (rect.left >= neighbor.right+1 || rect.right <= neighbor.left-1) continue;
      if (bottom > neighbor.top-1 && bottom-rect.height < neighbor.bottom+1) bottom = neighbor.top-1;
    }
    if (bottom !== rect.bottom) label.style.translate = '0 ' + (bottom-rect.bottom) + 'px';
    placed.push({left:rect.left,right:rect.right,top:bottom-rect.height,bottom});
    placed.sort((a,b)=>b.bottom-a.bottom);
  }
}

export function mountOffice(container, members, studio, {
  managerDeskCount = 0, project: currentProject, tasks = [], user, helpRequests = [], agents = [], weeklyRoles = [],
  weeklyRanking = [], tableSeats = [], deskAgents = [],
  weeklyAppearance, pinnedDeskId, fileTrips = new Map(), agentJobsView = [], agentIdleMs = 5 * 60_000, workFiles = [], setupOffice = false,
  modernOffice = false, arrivingAt,
} = {}) {
  const desks = officeDesks(members, managerDeskCount, modernOffice ? [] : agents, weeklyRoles, weeklyRanking, tableSeats);
  const team = [...deskAgents, ...agents.map(({id, name}) => ({ role:'draft', position:id, name }))];
  const { jobPlaces:agentPlaces, deskPlaces } = agentWorkplaces(agentJobsView, agentTravelMs, agentIdleMs, team);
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
  canvas.setAttribute('aria-label', setupOffice ? t.emptyOffice : t.officeDescription + employeeLabel);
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
    if (modernOffice && user.role === 'owner') agentDeskControl.dataset.action = 'project-jobs';
    else agentDeskControl.dataset.page = 'agents';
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
  let animation, phaseTimer;
  let stationLabels = '';
  const moving = new Map();
  let agentFrames = [];
  const filesByMember = new Map(workFiles.map(files => [files.memberId, files]));
  const waiting = workFiles.reduce((total, files) => total + files.waiting, 0);
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

  function draw() {
    if (!frame || !context) return;
    context.setTransform(canvas.width / width,0,0,canvas.height / height,0,0);
    context.clearRect(0,0,width,height);
    let waitingFiles = waiting;
    for (const desk of desks) {
      const trip = moving.get(desk.member?.id);
      desk.workingFiles = desk.away ? 0 : Math.max(0, (filesByMember.get(desk.member?.id)?.working ?? 0)
        - (trip && !trip.delivery ? trip.count : 0));
      const control = controls.get(desk);
      if (control) {
        control.dataset.deskFiles = String(desk.workingFiles);
        control.dataset.carryingFiles = String(trip?.desk === desk ? trip.files : 0);
      }
      if (trip?.desk !== desk) continue;
      if (trip.delivery && trip.files) waitingFiles -= trip.count;
      if (!trip.delivery && !trip.files) waitingFiles += trip.count;
    }
    stage.dataset.waitingFiles = String(Math.max(0, waitingFiles));
    const stations = agentFrames.filter(({ agentFrame }) => agentFrame.kind === 'station');
    paintOffice(context, frame, studio, [...desks, ...stations], (ctx, desk, foot) => {
      if (visits.has(desk.member.id)) return;
      if (!moving.has(desk.member.id)) studio.draw(ctx, desk, foot, variations.get(desk.member.id), desk === inspected, desk.standing);
      visitors.get(desk.member.id)?.forEach(visitor => {
        if (moving.has(visitor.member.id)) return;
        const { x, z } = positions.get(visitor.member.id);
        const foot = project(x, 0, z);
        studio.draw(ctx, visitor, foot, variations.get(visitor.member.id), visitor === inspected, 'standing');
      });
    }, weeklyAppearance?.preset, Math.max(0, waitingFiles), setupOffice, reducedMotion ? 0 : Date.now(), tableSeats);
    context.save();
    context.translate(frame.ox, frame.oy);
    context.scale(frame.scale, frame.scale);
    for (const [memberId, { desk, x, z, files, walking }] of moving) {
      studio.draw(context, desk, project(x, 0, z), variations.get(memberId), true, walking || 'standing');
      if (!files) continue;
      const [fx, fy] = project(x, .84, z);
      for (let layer = 0; layer < Math.min(files, 3); layer++) {
        context.fillStyle = '#a46d3f';
        context.fillRect(fx + .13, fy - layer * .035, .24, .12);
        context.fillStyle = '#f0d7a0';
        context.fillRect(fx + .14, fy - layer * .035, .22, .09);
      }
    }
    for (const { agentFrame: { x, z, files, kind, activity } } of agentFrames) {
      if (kind !== 'robot') continue;
      const [rx, ry] = project(x, activity === 'charging' ? .66 : .48, z);
      context.fillStyle = '#607b76';
      context.fillRect(rx - .18, ry - .34, .36, .34);
      context.fillStyle = '#243f43';
      context.fillRect(rx - .13, ry - .29, .26, .17);
      context.fillStyle = '#aee6cc';
      context.fillRect(rx - .075, ry - .23, .035, .035);
      context.fillRect(rx + .04, ry - .23, .035, .035);
      context.strokeStyle = '#607b76';
      context.lineWidth = .07;
      context.beginPath();
      context.moveTo(rx - .12, ry); context.lineTo(rx - .2, ry + .18);
      context.moveTo(rx + .12, ry); context.lineTo(rx + .2, ry + .18);
      context.stroke();
      if (activity === 'charging' || activity === 'water') {
        context.fillStyle = activity === 'charging' ? '#eabb4c' : '#79cee1';
        if (activity === 'charging') {
          context.fillRect(rx-.11,ry-.03,.22,.065);
          context.fillRect(rx+.11,ry-.015,.025,.035);
        } else {
          context.fillRect(rx+.15,ry-.07,.11,.13);
          context.fillRect(rx+.17,ry-.11,.065,.04);
        }
      }
      if (files) {
        context.fillStyle = '#f0d7a0';
        context.fillRect(rx + .12, ry - .18, .24, .12);
      }
    }
    context.restore();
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
          if (desk.member.card) actions.push(['profile', t.profile.card]);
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
    if (!manager && !desk.member.name) continue;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'desk-person';
    button.dataset.deskKind = desk.kind;
    button.dataset.desk = manager ? 'manager-' + desk.number : 'member-' + desk.member.id;
    const labels = manager ? [t.managerDesk(desk.number), desk.member ? desk.member.name : t.vacantDesk]
      : [desk.member.name, roleName(desk.member)];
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
      if (desk.shared) name.classList.add('shared-name');
      if (desk.tableSeat) name.dataset.tableSeat = tableSeats.find(worker => worker.memberId === desk.member.id).seat;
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
    if (desk.member?.card && desk.member.id === user?.id) button.dataset.action = 'profile';
    listen(button,'click',()=>{
      if (button.dataset.action === 'profile') return;
      if (pinned) controls.get(pinned).setAttribute('aria-pressed','false');
      pinned = pinned === desk ? undefined : desk;
      button.setAttribute('aria-pressed',String(Boolean(pinned)));
      caption.classList.toggle('pinned', Boolean(pinned));
      inspect(pinned, true);
    });
  }
  const roleLabels = { manager:t.rosterManager, developer:t.rosterDeveloper, tester:t.rosterTester };
  for (const [index, place] of deskPlaces.entries()) {
    const { agent } = place;
    const label = document.createElement('span');
    label.className = 'avatar-name agent-desk-name';
    label.textContent = agent.name || roleLabels[agent.role] + ' ' + (index + 1);
    label.title = label.textContent;
    label.hidden = true;
    stage.append(label);
    place.label = label;
    place.agentFrame = { kind:'station', x:place.x, z:place.z };
  }
  for (const place of agentPlaces.values()) {
    const { job } = place;
    const label = document.createElement('button');
    label.type = 'button';
    label.dataset.action = 'agent-job-activity';
    label.className = 'avatar-name agent-job-name';
    label.dataset.agentJob = job.id;
    label.textContent = [job.name, job.pluginIcon, job.pluginName].filter(Boolean).join(' · ');
    label.title = label.textContent;
    label.hidden = true;
    stage.append(label);
    place.label = label;
  }
  const seatedWorkers = tableSeats.filter(worker =>
    !desks.some(desk => desk.tableSeat && desk.member.id === worker.memberId)
  ).map(worker => {
    const label = document.createElement('span');
    label.className = 'avatar-name';
    label.style.bottom = 'auto';
    label.dataset.tableSeat = worker.seat;
    label.textContent = worker.name;
    stage.append(label);
    return { label, position:sharedTableSeats[worker.seat - 1], agent:worker.kind==='agent' };
  });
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
  function placeSurface(button, surface, w, d) {
    if (!button) return;
    const [x,y] = project(surface.x, surface.height, surface.z);
    const {cos,sin,rise} = cameraBasis;
    button.style.left = frame.ox + x * frame.scale + 'px';
    button.style.top = frame.oy + y * frame.scale + 'px';
    button.style.width = Math.max(24, w * frame.scale) + 'px';
    button.style.height = Math.max(20/rise, d * frame.scale) + 'px';
    button.style.transform = `translate(-50%, -50%) matrix(${cos},${sin*rise},${-sin},${cos*rise},0,0)`;
  }
  function resize() {
    width = stage.clientWidth;
    height = stage.clientHeight;
    if (width < 1 || height < 1) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 3);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    frame = officeFrame(width,height);
    for (const { label, position, agent } of seatedWorkers) {
      const [x, y] = project(position.x, agent ? 1.27 : 1.68, position.z);
      label.style.left = frame.ox + x * frame.scale + 'px';
      label.style.top = frame.oy + y * frame.scale + 'px';
    }
    placeSurface(agentDeskControl,sharedAgentDesk,sharedAgentDesk.width,sharedAgentDesk.depth);
    if (layoutButton) placeSurface(layoutButton,{x:ownerDesk.x+.56,z:ownerDesk.z,height:workstation.height},.88,workstation.depth);
    placeSurface(table,sharedTable,2*sharedTable.radiusX,2*sharedTable.radiusZ);
    stationLabels = '';
    positionAvatars();
    separateNames(stage.querySelectorAll('[data-table-seat], .shared-name'));
    draw();
  }
  function positionAvatars() {
    if (!frame) return;
    for (const [desk,button] of controls) {
      const visitor = positions.get(desk.member?.id);
      const trip = moving.get(desk.member?.id);
      const employee = desk.kind === 'employee';
      const seat = trip?.desk === desk ? trip : visitor ?? chairPosition(desk);
      const [x,y] = project(seat.x, 1, seat.z);
      button.style.left = frame.ox+x*frame.scale+'px';
      button.style.top = frame.oy+y*frame.scale+'px';
      button.style.width = Math.max(24, (visitor ? .52 : employee ? .66 : .76) * frame.scale) + 'px';
      button.style.height = Math.max(25, 1.13 * frame.scale) + 'px';
    }
    const nextLabels = agentFrames.filter(place => place.agentFrame.kind === 'station')
      .map(place => place.job?.id ?? place.agent.role + ':' + place.agent.position).join(',');
    for (const { label, agentFrame, scale } of agentFrames) {
      if (!label) continue;
      const station = agentFrame.kind === 'station';
      if (station && stationLabels === nextLabels) continue;
      const elevation = station ? sharedAgentDesk.height+.9*scale :
        agentFrame.activity === 'charging' ? 1.16 : .97;
      const [x, y] = project(agentFrame.x, elevation, agentFrame.z);
      if (!station) label.style.translate = '';
      label.style.left = frame.ox + x * frame.scale + 'px';
      label.style.top = frame.oy + y * frame.scale + 'px';
    }
    if (stationLabels !== nextLabels) {
      stationLabels = nextLabels;
      separateNames(agentFrames.filter(place=>place.agentFrame.kind==='station').map(place=>place.label));
    }
    positionCaption();
  }
  function animate(now) {
    moving.clear();
    const arrival = (now - arrivingAt) / 3600;
    const entering = desks.find(desk => desk.kind === 'owner' && desk.member.id === user?.id);
    if (entering && arrival < 1) {
      const seat = chairPosition(entering);
      const route = [[agentDoor.x, agentDoor.z], [3.9, 4.27], [8, 4.27], [11.55, 4.27], [11.55, 8.6], [seat.x, seat.z]];
      const time = Math.max(0, arrival) * (route.length - 1);
      const leg = Math.floor(time);
      const [x, z] = route[leg].map((coordinate, axis) => coordinate + (route[leg + 1][axis] - coordinate) * (time - leg));
      moving.set(user.id, { desk: entering, x, z, walking: Math.floor(now / 125) % 2 ? 'left' : 'right' });
    }
    for (const [id, trip] of fileTrips) {
      const progress = (now - trip.started) / 2500;
      if (progress >= 1) { fileTrips.delete(id); continue; }
      const desk = desks.find(candidate => candidate.member?.id === id && !candidate.away);
      if (!desk) continue;
      const home = chairPosition(desk);
      const sceneFrame = fileTripFrame(home, { x: sharedTable.x, z: sharedTable.z + 1.45 }, progress, trip.files);
      if (trip.delivery) sceneFrame.files = progress < .5 ? trip.files : 0;
      moving.set(id, { desk, ...sceneFrame, count: trip.files, delivery: trip.delivery });
    }
    const agentMotion = animateAgents(Date.now());
    positionAvatars();
    draw();
    if (moving.size || agentMotion) animation = requestAnimationFrame(animate);
  }
  function animateAgents(now) {
    agentFrames = [];
    const onDuty = new Set();
    let agentMotion = false;
    const pace = { travelMs:reducedMotion ? 1 : agentTravelMs, idleMs:agentIdleMs };
    const managerPoint = rosterSeat;
    let showManager = false;
    const starts = new Map();
    function entryStart(job) {
      if (!starts.has(job.id)) {
        const previous = agentPlaces.get(job.previousJobId)?.job;
        starts.set(job.id, previous ? Math.max(job.enteredAt, previous.routedAt ?? 0, entryStart(previous) + pace.travelMs)
          : job.enteredAt);
      }
      return starts.get(job.id);
    }
    function anchor(reference) {
      if (reference?.kind === 'human') {
        const desk = desks.find(candidate => candidate.member?.id === reference.id && !candidate.away);
        return desk && (desk.shared || desk.tableSeat ? chairPosition(desk) : deskPoint(desk,.87,-.45));
      }
      if (reference?.kind === 'agent') {
        const target = agentPlaces.get(reference.id);
        return target && { x:target.x, z:target.z + .38 };
      }
      if (reference?.kind === 'roster') return managerPoint;
    }
    let sharedSeatOccupied = false;
    for (const place of agentPlaces.values()) {
      const { job, label, x, z } = place;
      const successor = job.status === 'handed_off' && agentPlaces.get(job.nextJobId)?.job;
      const caller = anchor(job.caller);
      const recipient = successor
        ? anchor({ kind:'agent', id:job.id }) : anchor(job.recipient);
      const presentation = agentJobPresentation({
        ...job,
        enteredAt:entryStart(job),
        routedAt:successor ? entryStart(successor) : job.routedAt,
      }, now, successor ? { ...pace, deliveryMs:pace.travelMs / 2 } : pace);
      const phase = presentation?.phase;
      const offDuty = phase === 'idle' || phase === 'resting' || phase === 'exiting';
      const visible = Boolean(phase && !(offDuty && place.recalledAt <= now) && (phase !== 'entering' || caller)
        && (!['delivering', 'idle', 'resting', 'exiting'].includes(phase) || recipient));
      label.hidden = !visible;
      if (!visible) continue;
      if (place.home) onDuty.add(place.home);
      const { progress } = presentation;
      showManager ||= phase === 'entering' && progress <= .5 && job.caller?.kind === 'roster'
        || phase === 'delivering' && job.recipient?.kind === 'roster';
      const station = { x, z };
      let idle = recipient;
      if (phase === 'idle') {
        idle = sharedSeatOccupied
          ? agentIdlePosition(recipient, station, progress * agentIdleMs, pace.travelMs)
          : seatPosition(recipient, sharedAgentSeat, progress * agentIdleMs, pace.travelMs);
        place.wasAtSharedSeat = !sharedSeatOccupied;
        sharedSeatOccupied = true;
      } else if (phase === 'resting' || phase === 'exiting') {
        const restDuration = Math.max(0, agentIdleMs - 60_000);
        const origin = place.wasAtSharedSeat ? sharedAgentSeat : agentIdlePosition(recipient, station, Math.min(60_000, agentIdleMs), pace.travelMs);
        idle = restDuration ? loungeVisit(origin, (phase === 'resting' ? progress : 1) * restDuration, pace.travelMs, job.id) : origin;
      }
      const agentFrame = agentJobFrame(phase, progress, { door:agentDoor, caller, station, recipient, idle }, 1);
      label.dataset.agentPhase = phase;
      label.dataset.activity = agentFrame.activity ?? phase;
      label.dataset.carryingFiles = String(agentFrame.files);
      agentFrames.push({ ...place, agentFrame });
      agentMotion ||= !reducedMotion && (phase === 'working' && job.status === 'running'
        || phase === 'entering' && progress < 1 || phase === 'delivering'
        || phase === 'exiting' || phase === 'resting' || phase === 'idle' && agentIdleMs != null);
    }
    for (const place of deskPlaces) {
      place.label.hidden = onDuty.has(place) || (showManager && place.agent.role === 'manager');
      if (!place.label.hidden) agentFrames.push(place);
    }
    if (showManager) agentFrames.push({ agentFrame:{ kind:'robot', ...managerPoint, files:0 } });
    return agentMotion;
  }
  const observer = new ResizeObserver(resize);
  observer.observe(stage);
  resize();
  if (deskPlaces.length || agentPlaces.size || !reducedMotion && (fileTrips.size || performance.now() - arrivingAt < 3600)) {
    if (reducedMotion) {
      const update = () => {
        animateAgents(Date.now() + 2);
        positionAvatars();
        draw();
        if (agentFrames.some(({ agentFrame }) => agentFrame.kind === 'robot')) phaseTimer = setTimeout(update, 1000);
      };
      update();
    }
    else animate(performance.now());
  }
  return () => {
    events.abort();
    observer.disconnect();
    cancelAnimationFrame(animation);
    clearTimeout(phaseTimer);
    stage.remove();
  };
}
