import './app.css';
import { mountOffice } from './office.js';
import { makeAvatarStudio } from './office-avatars.js';
import { officeDesks, projectColor } from './office-layout.mjs';
import { language, roleName, selectLanguage, t } from './language.js';

const root = document.querySelector('#app');
const dialog = document.querySelector('#dialog');
const feedback = document.querySelector('#feedback');
document.documentElement.lang = language;
root.querySelector('[role="status"]').textContent = t.loading;
const paths = {
  office: '<path d="m3 8 9-5 9 5v10l-9 4-9-4zM3 8l9 5 9-5M12 13v9"/>',
  tasks: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V2h6v2M8 10l1.5 1.5L12 9m2 2h2m-8 5 1.5 1.5L12 15m2 2h2"/>',
  team: '<circle cx="9" cy="8" r="3"/><path d="M3 20v-2a6 6 0 0 1 12 0v2M16 5a3 3 0 0 1 0 6m1 3a5 5 0 0 1 4 5"/>',
  member: '<circle cx="8" cy="8" r="3"/><path d="M2 20v-1a6 6 0 0 1 12 0v1m4-14v8m-4-4h8"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  logout: '<path d="M10 4H5v16h5m-1-8h12m-5-5 5 5-5 5"/>',
  folder: '<path d="M3 7V5h6l2 2h10v12H3z"/>',
  building: '<path d="M4 21h16M6 21V6l8-3v18m0-12h4v12M9 8h1M9 12h1m-1 4h1"/>',
  arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
  chevron: '<path d="m9 5 7 7-7 7"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  layers: '<path d="m2 8 10-5 10 5-10 5zM3 12l9 5 9-5m-18 4 9 5 9-5"/>',
  help: '<path d="M20 11a8 8 0 0 1-8 8H4l2-4a8 8 0 1 1 14-4Z"/><path d="M9 11h6m-3-3v6"/>',
  performance: '<path d="M4 19h16M7 16v-4m5 4V8m5 8V4"/>',
  agents: '<rect x="4" y="7" width="16" height="13" rx="3"/><path d="M12 7V4m-4 9h1m6 0h1m-6 3h4"/>',
};

let state = null;
let page = 'office';
let boardOpen = false;
const pendingFilePickups = new Set();
const officeFileTrips = new Map();
let authMode = 'register';
let activeDialog = null;
let releaseOffice;
let avatarStudio;
let requestNumber = 0;
let working = false;
let toastTimer;
let focusAfterDialog;
let connectionError;
let codexCliStatus;
let profile;
let arrivingAt;
let agentJobsView = [];

function html(value) {
  return String(value ?? '').replace(/[&<>"']/g, char =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
}

function icon(name) {
  return `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name]}</svg>`;
}

function brand() {
  return `<div class="brand"><svg class="brand-mark" viewBox="0 0 36 36" fill="none" aria-hidden="true">
    <path d="m3 13 15-8 15 8-15 8z" fill="currentColor"/><path d="m3 18 15 8 15-8m-30 6 15 8 15-8" stroke="currentColor" stroke-width="3" stroke-linejoin="round"/>
    </svg><span>Artificial Company</span></div>`;
}

function languagePicker(id = 'language-select') {
  return `<label class="language-picker" for="${id}">${t.language}
    <select id="${id}" data-language ${working ? 'disabled' : ''}>
      <option value="en" lang="en" ${language === 'en' ? 'selected' : ''}>English</option>
      <option value="tr" lang="tr" ${language === 'tr' ? 'selected' : ''}>Türkçe</option>
    </select></label>`;
}

function button(action, label, symbol, style = '') {
  return `<button type="button" data-action="${action}" class="btn ${style}">${symbol ? icon(symbol) : ''}${label}</button>`;
}

function field(name, label, type = 'text', attributes = '', placeholder = '') {
  return `<label class="field"><span>${label}</span><input type="${type}" name="${name}" ${attributes} ${placeholder ? `placeholder="${html(placeholder)}"` : ''} required></label>`;
}

function longField(name, label, placeholder, required = true) {
  return `<label class="field"><span>${label}</span><textarea name="${name}" rows="3" placeholder="${placeholder}" ${required ? 'required' : ''}></textarea></label>`;
}

function initials(name) {
  return (name.trim().split(/\s+/u).map(part => Array.from(part)[0]).filter(Boolean).slice(0, 2).join('') || '·').toLocaleUpperCase(language);
}

function avatar(member) {
  return `<span class="avatar ${member.role === 'owner' ? 'owner' : 'employee'}" aria-hidden="true">${html(initials(member.name))}</span>`;
}

function submit(label, style = 'primary', extra = '') {
  return `<button type="submit" class="btn ${style}" ${extra}>${label}</button>`;
}

function releaseScene(preserveAvatars = false) {
  releaseOffice?.();
  releaseOffice = undefined;
  if (!preserveAvatars) {
    avatarStudio?.dispose();
    avatarStudio = undefined;
  }
}

function startScene(members, office) {
  const stage = root.querySelector('.office-canvas');
  if (stage) {
    avatarStudio ??= makeAvatarStudio();
    releaseOffice = mountOffice(stage, members, avatarStudio, office);
  }
}

function renderAuth() {
  releaseScene();
  const register = authMode === 'register';
  document.title = `${register ? t.registerTab : t.loginTab} · Artificial Company`;
  root.innerHTML = `<main class="auth-shell">
    <section class="auth-visual" aria-label="${t.preview}">
      ${brand()}
      <div class="auth-intro"><p class="eyebrow">${t.workspaceIntro}</p><h1>${t.introTitle}</h1>
        <p>${t.introText}</p></div>
      <div class="auth-scene"><div class="office-canvas"></div></div>
      <footer class="auth-caption"><span>${icon('layers')} ${t.headquarters}</span><span>${t.initialLayout}</span></footer>
    </section>
    <section class="auth-panel" aria-labelledby="auth-title"><div class="auth-card">
      ${languagePicker()}
      <div class="auth-tabs" role="group" aria-label="${t.accountActions}">
        <button type="button" data-auth="register" aria-pressed="${register}" class="${register ? 'is-active' : ''}">${t.registerTab}</button>
        <button type="button" data-auth="login" aria-pressed="${!register}" class="${register ? '' : 'is-active'}">${t.loginTab}</button>
      </div>
      <header class="form-heading"><h2 id="auth-title">${register ? t.registerTitle : t.loginTitle}</h2>
        <p>${register ? t.registerIntro : t.loginIntro}</p></header>
      <form class="form-stack" data-form="${authMode}">
        ${register ? `<div class="form-grid two">${field('company', t.companyName, 'text', 'autocomplete="organization"', t.companyName)}${field('project', t.projectName, 'text', '', t.firstProject)}</div>
        ${field('name', t.fullName, 'text', 'autocomplete="name"', t.yourName)}` : ''}
        ${register
          ? field('email', t.email, 'email', 'autocomplete="email" maxlength="254"')
          : field('username', t.loginIdentifier, 'text', 'autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="254"')}
        ${field('password', t.password, 'password', register ? 'autocomplete="new-password" minlength="8"' : 'autocomplete="current-password"', register ? t.minPassword : t.yourPassword)}
        <p class="form-message" role="alert" hidden></p>
        ${submit(`${register ? t.registerSubmit : t.loginSubmit} ${icon('arrow')}`, 'primary full')}
      </form></div></section></main>`;
  startScene([{ id: 'preview', name: t.owner, role: 'owner' }]);
}

function memberRow(member) {
  const weeklyRole = state.weeklyRoles.find(role => role.memberId === member.id);
  const reason = weeklyRole?.earnedPoints == null ? weeklyRole?.reason
    : t.weeklySelectionReason(weeklyRole.earnedPoints, weeklyRole.drawnByLot);
  return `<li class="person-row">${avatar(member)}<div class="person-info"><strong>${html(member.name)}</strong>
    <small>${weeklyRole ? t.weeklyEmployee : roleName(member)}</small>
    ${reason ? `<small>${html(reason)}</small>` : ''}</div>
    ${member.id === state.user.id ? `<span class="you-tag">${t.you}</span>` : ''}</li>`;
}

function panelTitle(symbol, title, count) {
  return `<div class="panel-title"><span class="section-icon">${icon(symbol)}</span><h2>${title}</h2>${count != null ? `<span class="count">${count}</span>` : ''}</div>`;
}

function teamPanel() {
  const members = state.members;
  const candidacy = state.weeklyCandidacy;
  const participation = page === 'team' && candidacy.available ? `<footer class="team-participation">
    <button class="btn secondary" type="button" data-action="weekly-candidacy"
      aria-pressed="${candidacy.optedIn}">${t.weeklyCandidacy}</button></footer>` : '';
  return `<section class="panel team-panel"><header class="panel-heading">${panelTitle('team', t.projectTeam, members.length)}</header>
    <ul class="team-list">${members.map(memberRow).join('')}</ul>${participation}</section>`;
}

function statusBadge(status) {
  return `<span class="status ${Object.hasOwn(t.statuses, status) ? status : ''}">${html(t.statuses[status])}</span>`;
}

function dueText(value) {
  if (!value) return t.noDueDate;
  const date = new Date(`${value}T12:00:00`);
  return Number.isNaN(+date) ? value : date.toLocaleDateString(language, { day: 'numeric', month: 'short', year: 'numeric' });
}

function taskRow(task) {
  const assignee = state.members.find(member => member.id === task.assigneeId);
  return `<button class="task-row" type="button" data-task="${html(task.id)}"><span class="task-icon">${icon('tasks')}</span>
    <span class="task-main"><strong>${html(task.title)}</strong><small>${html(assignee?.name)} · ${html(dueText(task.dueDate))}</small></span>
    ${statusBadge(task.status)}<span class="chevron">${icon('chevron')}</span></button>`;
}

function sharedTextPanel() {
  if (state.user.role === 'owner' || !state.textProjects?.length) return '';
  const projects = state.textProjects.slice();
  const home = state.project;
  const selected = agentProject().id;
  const shared = projects.some(project => project.id === selected);
  if (!projects.some(project => project.id === home.id)) projects.unshift(home);
  const jobs = (state.agentJobs ?? []).filter(canReadAgentTask).reverse();
  return `<section class="panel shared-text">
    <header class="panel-heading">${panelTitle('agents', t.sharedText, jobs.length)}</header>
    <div class="form-stack">
      <div class="text-projects">${projects.map(project => `<button type="button" class="btn secondary" data-text-project="${project.id}"
        aria-pressed="${project.id === selected}">${html(distinguishName(project, projects, item => item.name))}</button>`).join(' ')}</div>
      ${jobs.length ? `<ul class="team-list">${jobs.map(job => `<li class="person-row">
        <strong>${html(job.name)} · #${job.id}</strong>
        <button type="button" class="btn secondary" data-action="agent-job-activity" data-agent-job="${job.id}">
          ${html(t.jobStatuses[job.status])} · ${t.agentJobDetails}</button></li>`).join('')}</ul>`
        : `<p class="muted">${shared ? t.emptyText : t.selectSharedProject}</p>`}
    </div>
  </section>`;
}

function taskPanel() {
  const tasks = state.tasks;
  const owner = state.user.role === 'owner';
  const emptyMessage = owner ? (state.members.some(m => m.role === 'employee') ? t.assignFirstTask : t.addFirstEmployee) : t.employeeTasks;
  return `<section class="panel task-panel"><header class="panel-heading">${panelTitle('tasks', t.projectTasks, tasks.length)}
    ${page === 'office' && tasks.length ? `<button type="button" class="text-button" data-page="tasks">${t.allTasks} ${icon('arrow')}</button>` : ''}</header>
    ${tasks.length ? `<div class="task-list">${(page === 'office' ? tasks.slice(0, 4) : tasks).map(taskRow).join('')}</div>` :
      `<div class="empty-state"><span class="empty-icon">${icon('tasks')}</span><div><strong>${t.noTasks}</strong><p>${emptyMessage}</p></div></div>`}</section>${sharedTextPanel()}`;
}

function officePanel() {
  const { members, managerDeskCount, agents = [] } = state;
  const seatCount = officeDesks(members, managerDeskCount, profile?.card || agentJobsView.length ? [] : agents).length;
  const appearance = state.weeklyAppearance;
  return `<main class="office-panel" aria-label="${t.pages.office}" data-seat-count="${seatCount}">
    <div class="office-stage" data-office-preset="${html(appearance.preset)}"><div class="office-canvas"></div></div>
  </main>`;
}

function actions() {
  if (page === 'agents') return state.user.role === 'employee' || state.agentControls.reviewRequests
    ? `<div class="actions">${button('request-agent', t.requestAgent, 'plus', 'primary')}</div>` : '';
  if (state.user.role !== 'owner' || ['help', 'performance'].includes(page)) return '';
  const memberBtn = button('member', t.addEmployee, 'member', page === 'team' ? 'primary' : 'secondary');
  const taskBtn = button('task', t.createTask, 'plus', 'primary');
  return `<div class="actions">${page !== 'tasks' ? memberBtn : ''}${page !== 'team' ? taskBtn : ''}</div>`;
}

function helpPanel() {
  const { helpRequests, user } = state;
  const cards = helpRequests.map(request => {
    const canAccept = request.open && request.requesterId === user.id;
    const canOffer = request.open && user.role === 'employee' && request.requesterId !== user.id
      && !request.offers.some(offer => offer.helperId === user.id);
    const offers = request.offers.map(offer => `<li>
      <strong>${html(offer.helper)}</strong><p class="task-description">${html(offer.note)}</p>
      ${offer.contributionPoints != null ? `<span class="muted">${t.verifiedPoints(offer.contributionPoints)}</span>`
        : offer.accepted ? `<span class="muted">${t.helpAccepted}</span>` : ''}
      ${!offer.accepted && canAccept ? `<button class="btn secondary" type="button" data-action="accept-help"
          data-request-id="${request.taskId}" data-helper-id="${offer.helperId}">${t.acceptHelp}</button>` : ''}
      ${offer.accepted && !request.open && offer.contributionPoints == null && user.role === 'owner'
        ? `<button class="btn secondary" type="button" data-action="verify-help"
           data-request-id="${request.taskId}" data-helper-id="${offer.helperId}">${t.verifyHelp}</button>` : ''}
    </li>`).join('');
    return `<article class="panel help-card"><header><h2>${html(request.requester)}</h2>
      <span class="muted">${request.open ? t.helpOpen : t.helpClosed}</span></header>
      <p class="task-description">${html(request.summary)}</p>
      ${offers ? `<ul class="help-offers">${offers}</ul>` : ''}
      ${canOffer ? `<button class="btn secondary" type="button" data-help="${request.taskId}">${t.offerHelp}</button>` : ''}
      </article>`;
  });
  return cards.length ? `<div class="help-list">${cards.join('')}</div>` : `<p class="muted">${t.noHelp}</p>`;
}

function performancePanel() {
  const members = new Map();
  for (const entry of state.performance) {
    if (!members.has(entry.memberId)) members.set(entry.memberId, { name: entry.member, points: 0, entries: [] });
    const member = members.get(entry.memberId);
    member.points += entry.points;
    member.entries.push(entry);
  }
  const cards = Array.from(members.values(), member => {
    const entries = member.entries.map(entry => `<li>
      <strong>${html(t.performanceCategories[entry.category])} · ${t.pointsLabel(entry.points)}</strong>
      ${entry.taskTitle ? `<span>${html(entry.taskTitle)}</span>` : ''}
      ${entry.reason ? `<p class="task-description">${html(entry.reason)}</p>` : ''}
      </li>`).join('');
    return `<article class="panel help-card"><header><h2>${html(member.name)}</h2>
      <strong>${t.pointsLabel(member.points)}</strong></header><ul class="help-offers">${entries}</ul></article>`;
  });
  const scores = cards.length ? `<div class="help-list">${cards.join('')}</div>` : `<p class="muted">${t.noPerformance}</p>`;
  const reviews = state.scoreReviews.filter(review => review.nextAction || review.history.length);
  if (!reviews.length) return scores;
  return `${scores}<section class="score-reviews"><h2>${t.scoreReviews}</h2><div class="help-list">
    ${reviews.map(review => {
      const events = review.history.map(event => `<li>
        <strong>${t.scorePhases[event.phase]} · ${html(event.actor)}${event.points == null ? '' : ' · ' + t.pointsLabel(event.points)}</strong>
        <p class="task-description">${html(event.reason)}</p>
        </li>`).join('');
      return `<article class="panel help-card"><header><h3>${html(review.taskTitle)}</h3>
        <span>${t.initialPoints} · ${t.pointsLabel(review.initialScore.points)}</span></header>
        <p class="task-description">${html(review.initialScore.reason)}</p>
        ${events ? `<ol class="help-offers">${events}</ol>` : ''}
        ${review.nextAction ? `<button class="btn secondary" type="button" data-score="${review.taskId}">
          ${t.scoreActions[review.nextAction]}</button>` : ''}
        </article>`;
    }).join('')}</div></section>`;
}

function agentsPanel() {
  const { agents, ownAgentRequests, agentControls } = state;
  const allRequests = agentControls.reviewRequests ? agentControls.requests : ownAgentRequests;
  const requests = allRequests.map(request => `<li class="person-row agent-row"><div class="person-info">
    <strong>${html(request.name)}</strong><small>${html(request.parent || request.requester)} ·
    ${t.agentRequestStatus[request.status]}</small>
    ${request.reviewer ? `<small>${html(request.reviewer)} · ${html(request.reviewReason)}</small>` : ''}</div>
    ${agentControls.reviewRequests && request.status === 'pending' ? `<button type="button" class="btn secondary"
      data-agent-review="${request.id}">${t.reviewAgentRequest}</button>` : ''}</li>`).join('');
  const canRequest = state.user.role === 'employee' || agentControls.reviewRequests;
  const desks = agents.map(agent => `<li class="person-row agent-row"><strong>${html(agent.name)}</strong>
    ${canRequest && agent.assignedToYou ? `<button class="btn secondary" type="button" data-agent-parent="${agent.id}"
        aria-label="${t.requestChild} · ${html(agent.name)}">${t.requestChild}</button>` : ''}</li>`).join('');
  const permissions = agentControls.setPermissions ? state.members
    .filter(member => member.role === 'employee' && member.id !== state.user.id).map(member => {
    const allowed = agentControls.allowedEmployees.includes(member.id);
    return `<li class="person-row agent-row"><strong>${html(member.name)}</strong><button type="button" class="btn secondary"
      data-agent-permission="${member.id}" data-allowed="${String(!allowed)}" aria-pressed="${allowed}">
      ${t.agentPermission}</button></li>`;
  }).join('') : '';
  const sections = [
    desks ? `<section class="panel"><header class="panel-heading">${panelTitle('agents', t.pages.agents, agents.length)}</header>
      <ul class="team-list">${desks}</ul></section>` : '',
    requests ? `<section class="panel"><header class="panel-heading">${panelTitle('agents',
      agentControls.reviewRequests ? t.allAgentRequests : t.agentRequests, allRequests.length)}</header>
      <ul class="team-list">${requests}</ul></section>` : '',
    permissions ? `<section class="panel"><header class="panel-heading">${panelTitle('team', t.agentPermissions)}</header>
      <ul class="team-list">${permissions}</ul></section>` : '',
  ].join('');
  return sections ? `<div class="help-list">${sections}</div>` : `<p class="muted">${t.noAgents}</p>`;
}

function renderWorkspace(preserveOfficeState = false) {
  const pinnedDeskId = preserveOfficeState
    ? root.querySelector('.office-miniature button[data-desk][aria-pressed="true"]')?.dataset.desk
    : undefined;
  releaseScene(preserveOfficeState && page === 'office');
  const user = state.user;
  const pages = t.pages;
  const pageTitle = boardOpen && page === 'tasks' ? t.myTasks : pages[page];
  const subtitle = {
    office: t.officeIntro,
    tasks: user.role === 'owner' ? t.ownerTasksIntro : t.employeeTasksIntro,
    team: t.teamIntro,
    help: t.helpIntro,
    performance: t.performanceIntro,
    agents: t.agentsIntro,
  };
  document.title = `${pageTitle} · ${state.company.name} · Artificial Company`;
  if (page === 'office') {
    root.innerHTML = officePanel();
    startScene(state.members.map(member => member.id === user.id ? { ...member, card: profile?.card } : member),
      { ...state, pinnedDeskId, fileTrips: officeFileTrips, agentJobsView,
        modernOffice: Boolean(profile?.card || agentJobsView.length), arrivingAt });
    return;
  }
  root.innerHTML = `<div class="app-shell">
    <aside class="sidebar">${brand()}
      <div class="company-block"><span class="company-glyph">${icon('building')}</span><div class="company-info"><small>${t.company}</small><strong>${html(state.company.name)}</strong></div></div>
      <nav class="side-nav" aria-label="${t.workspace}">${Object.entries(pages).filter(([id]) => id !== 'agents').map(([id, label]) =>
        `<button type="button" data-page="${id}" class="nav-item ${id === page ? 'is-active' : ''}" ${id === page ? 'aria-current="page"' : ''}>${icon(id)}<span>${label}</span></button>`).join('')}</nav>
      <div class="sidebar-user">${avatar(user)}<div class="user-meta"><strong>${html(user.name)}</strong><small>${roleName(user)}</small></div>
        <button type="button" data-action="logout" class="icon-button" title="${t.signOut}" aria-label="${t.signOut}">${icon('logout')}</button></div>
    </aside>
    <main class="workspace"><header class="topbar"><div class="breadcrumb"><span>${t.workspace}</span>${icon('chevron')}<strong>${pages[page]}</strong></div>
      <span class="project-tag" style="--project-color:${projectColor(state.project.id)}">${icon('folder')} ${html(state.project.name)}</span>${languagePicker()}</header>
      <div class="page-body">${boardOpen ? sharedBoardNavigation() : ''}<header class="page-heading"><div><p class="eyebrow">${html(state.company.name)}</p><h1>${pageTitle}</h1><p class="muted">${subtitle[page]}</p></div>${actions()}</header>
      ${page === 'team' ? teamPanel() : page === 'help' ? helpPanel()
        : page === 'performance' ? performancePanel() : page === 'agents' ? agentsPanel() : taskPanel()}
      </div></main></div>`;
}

function sharedBoardNavigation() {
  return `<div class="shared-board-navigation"><nav aria-label="${t.sharedTable}">
    ${[['tasks', t.myTasks], ['help', t.sharedHelp], ['performance', t.pages.performance], ['team', t.pages.team]].map(([id, label]) =>
      `<button type="button" class="btn secondary" data-board="${id}" ${page === id ? 'aria-current="page"' : ''}>${label}</button>`).join('')}
  ${state.user.role === 'owner' ? button('project-roster', t.projectRoster, 'team', 'secondary')
    + button('project-jobs', t.projectJobs, 'agents', 'secondary')
    + `<small class="board-summary muted"><span>${t.agentProject} · <strong>${html(agentProject().name)}</strong></span>
        <span>${t.sharedSeatCount(state.tableSeats?.length ?? 0)}</span>
        <span>${t.reviewCount(state.tasks.filter(task => task.status === 'submitted').length)}</span></small>` : ''}
  </nav><button type="button" class="icon-button" data-board="office" aria-label="${t.closeBoard}">${icon('close')}</button></div>`;
}

function projectJobOutput(result) {
  return result?.deliverable || (result?.failure && (t.jobFailures[result.failure] ?? t.jobFailures.failed)) || '';
}

function renderProjectJobOutput(result) {
  const source = result?.source;
  const scope = source ? `<details><summary>${html(source.repository)} @ ${html(source.revision)}</summary>
    <pre class="task-description">${html(source.paths.join('\n'))}</pre></details>` : '';
  if (!result?.report) return scope + `<p class="task-description">${html(projectJobOutput(result))}</p>`;
  if (!result.report.findings.length) return scope + `<p>${html(t.jobNoFindings)}</p>`;
  return scope + `<ul>${result.report.findings.map((finding, index) => `<li><code>${html(finding.file)}</code>
    <p class="task-description">${html(finding.summary)}</p>
    <form data-form="review-follow-up">
      <input type="hidden" name="reviewId" value="${html(result.job.id)}">
      <input type="hidden" name="findingIndex" value="${index}">
      ${formMessage()}${submit(t.jobFollowUp)}
    </form></li>`).join('')}</ul>`;
}

function agentProject(snapshot = state) {
  return snapshot?.agentProject ?? snapshot?.project;
}

function agentStatePath(projectId) {
  return projectId && projectId !== state?.project.id ? 'state?agentProjectId=' + projectId : 'state';
}

async function selectAgentProject(projectId) {
  if (agentProject().id === projectId) return;
  const ticket = ++requestNumber;
  const next = await api(agentStatePath(projectId));
  if (ticket !== requestNumber || agentProject(next).id !== projectId) return;
  applyState(next);
}

function usageText(usage) {
  if (!usage) return '';
  const count = value => value == null ? '—' : value.toLocaleString(language);
  return t.jobUsage(usage.calls, (usage.elapsedMs / 1000).toLocaleString(language, { maximumFractionDigits:1 }),
    count(usage.inputTokens), count(usage.cachedTokens), count(usage.outputTokens));
}

function projectJobsDialog(details) {
  const manager = details.manager;
  const hasWorker = details.roles.some(role => role.role !== 'manager');
  return `${dialogHeader(t.projectJobs, agentProject().name)}
    <div class="modal-body form-stack">
      ${manager ? `<p class="muted">${t.rosterManager} · <strong>${html(manager.model)}</strong></p>
        ${hasWorker ? '' : `<p class="muted">${t.jobWorkerMissing}</p>`}
        <form class="form-stack" data-form="project-brief"><label class="field"><span>${t.jobBrief}</span>
          <textarea name="brief" rows="4" maxlength="8000" required></textarea></label>
          ${formMessage()}<div class="modal-footer">${submit(t.jobSend)}</div></form>`
        : `<p class="muted">${t.jobManagerMissing}</p>`}
      ${manager ? `<form class="form-stack" data-form="seat-worker">
        <label class="field"><span>${t.tableWorker}</span><select name="worker" required>
          <option value=""></option>
          ${(details.seatMembers ?? state.members).map(m => `<option value="member-${Number(m.id)}">${html(m.name)}</option>`).join('')}
          <option value="human">${t.newTableHuman}</option>
          ${(details.roles ?? []).filter(r => r.role !== 'manager').map((r, i) =>
            `<option value="agent-${i}">${html(r.name || r.model)} · ${html(r.role)}</option>`).join('')}
        </select></label>
        <label class="field" hidden><span>${t.newTableHuman}</span><input name="workerName" maxlength="100"></label>
        ${formMessage()}${submit(t.seatWorker, 'secondary')}</form>
        <section data-review-repositories>${repositoryReviewForm(details.repositories)}</section>` : ''}
      <ul class="team-list" data-project-job-list>${projectJobList(details)}</ul>
      <section data-project-job-result aria-live="polite" ${details.jobId == null ? 'hidden' : ''}>
        <h3>${t.jobResult}</h3>
        <p data-job-status>${html(t.jobStatuses[details.result?.job.status])}</p>
        <small class="muted" data-job-usage>${html(usageText(details.result?.usage))}</small>
        <form data-form="cancel-job" ${!details.result || ['delivered','failed'].includes(details.result.job.status) ? 'hidden' : ''}>
          ${formMessage()}${submit(t.cancelJob,'secondary')}</form>
        <div data-job-output>${renderProjectJobOutput(details.result)}</div>
      </section>
    </div>`;
}

function repositoryReviewForm(repositories) {
  if (!repositories) return button('find-review-repositories', t.findReviewRepositories, 'folder', 'secondary');
  if (!repositories.length) return `<p class="muted">${t.noReviewRepositories}</p>`;
  return `<form class="form-stack" data-form="repository-review">
    <label class="field"><span>${t.reviewRepositoryLabel}</span>
      <select name="repositoryId" required><option value="">${t.chooseReviewRepository}</option>
        ${namedOptions(repositories, repository => repository.fullName)}</select></label>
    <label class="field"><span>${t.reviewPaths}</span>
      <textarea name="paths" rows="3" maxlength="11000" placeholder="web/app.js:1-80"></textarea></label>
    <small class="muted">${t.reviewScope}</small>
    ${formMessage()}<div class="modal-footer">${submit(t.reviewRepositorySubmit, 'secondary')}</div></form>`;
}

function projectJobList(details) {
  const jobs = state.agentJobs ?? [];
  const jobsById = new Map(jobs.map(job => [job.id, job]));
  const roots = jobs.filter(job => job.rosterRole === 'manager' && !job.parentJobId && !job.previousJobId);
  function statusFor(job) {
    let current = job;
    while (jobsById.has(current.nextJobId)) current = jobsById.get(current.nextJobId);
    return t.jobStatuses[current.status] ?? '';
  }
  return roots.reverse().map(job => `<li class="person-row"><strong>${html(job.name)} · #${job.id}</strong>
    <button type="button" class="btn secondary" data-job-id="${job.id}"
      aria-pressed="${job.id === details.jobId}">${statusFor(job)}</button></li>`).join('');
}

async function refreshProjectJob(details) {
  if (details?.kind !== 'project-jobs' || details.jobId == null) return;
  const jobId = details.jobId;
  const result = await api(`company/projects/${details.projectId}/jobs/${jobId}`);
  if (activeDialog !== details || details.jobId !== jobId) return;
  details.result = result;
  const section = dialog.querySelector('[data-project-job-result]');
  section.hidden = false;
  const status = section.querySelector('[data-job-status]');
  const output = section.querySelector('[data-job-output]');
  section.querySelector('[data-job-usage]').textContent = usageText(result.usage);
  section.querySelector('[data-form="cancel-job"]').hidden = ['delivered','failed'].includes(result.job.status);
  const message = renderProjectJobOutput(result);
  const statusText = t.jobStatuses[result.job.status] ?? '';
  if (status.textContent !== statusText) status.textContent = statusText;
  if (output.innerHTML !== message) output.innerHTML = message;
}

function textAccessControls(readers = []) {
  return `<section class="form-stack" data-text-access><h3>${t.textAccess}</h3>
    ${readers.length ? `<p class="muted">${t.textAccessHelp}</p>
      ${readers.map(reader => `<form data-form="text-access" data-reader="${reader.id}">
        <div class="person-row text-reader"><strong>${html(reader.name)} · #${reader.id}</strong>
        ${submit(reader.allowed ? t.revokeText : t.grantText, 'secondary')}</div>
        ${formMessage()}</form>`).join('')}` : `<p class="muted">${t.textAccessEmpty}</p>`}
    </section>`;
}

function projectRosterDialog(details) {
  const roles = details.roles;
  const models = role => html(roles.filter(item => item.role === role && !item.name).map(item => item.model).join('\n'));
  return `${dialogHeader(t.projectRoster)}<div class="modal-body form-stack">
    <form class="form-stack" data-form="project-roster">
      <p>${t.rosterCodex} · ${t.codexStatus[details.cliStatus]}</p>
      <p class="muted">${t.rosterHelp}</p>
      <label class="field"><span>${t.rosterManager}</span><textarea name="manager" rows="1">${models('manager')}</textarea></label>
      <label class="field"><span>${t.rosterDevelopers}</span><textarea name="developers" rows="2">${models('developer')}</textarea></label>
      <label class="field"><span>${t.rosterTester}</span><textarea name="tester" rows="1">${models('tester')}</textarea></label>
      ${roles.some(item => item.name) ? `<ul>${roles.filter(item => item.name).map(item =>
        `<li>${html(item.name)} · ${html(item.model)}</li>`).join('')}</ul>` : ''}
      ${formMessage()}${submit(t.saveReviewer, 'primary', details.cliStatus === 'ready' ? '' : 'disabled')}
    </form>
    <label class="field"><span id="roster-project-label">${t.rosterProject}</span><select name="rosterProject" aria-labelledby="roster-project-label">${namedOptions(details.projects, project => project.name, details.projectId)}</select></label>
    <p class="muted">${t.rosterProjectHelp}</p>
    ${textAccessControls(details.textReaders)}
    <form class="form-stack" data-form="roster-project-create">${field('name', t.rosterNewProject, 'text', 'maxlength="100"')}
      ${formMessage()}${submit(t.rosterCreateProject, 'secondary')}</form></div>`;
}

function dialogHeader(title, subtitle = '') {
  return `<header class="modal-header"><div><h2 id="dialog-title">${html(title)}</h2>${subtitle ? `<p>${html(subtitle)}</p>` : ''}</div>
    ${languagePicker('dialog-language-select')}
    <button type="button" class="icon-button" aria-label="${t.close}" data-action="close">${icon('close')}</button></header>`;
}

function setupGuide(status) {
  const connection = status.connected
    ? `<p class="setup-linked">${html(t.setupConnected)} · <strong>${html(status.login)}</strong></p>`
    : !status.canConnect ? `<p>${t.setupOwnerOnly}</p>`
    : !status.configured ? `<p class="setup-config">${t.setupMissingConfig}</p>`
    : `<form class="form-stack" data-form="github-connect">
        <label class="field"><span>${t.setupOrg}</span>
          <input name="organization" maxlength="39" spellcheck="false" autocapitalize="none" aria-describedby="github-org-help">
        </label><small id="github-org-help">${t.setupOrgHint}</small>
        <p class="form-message" role="alert" hidden></p>${submit(t.setupConnect)}</form>`;
  const codex = status.canConnect ? `<form class="form-stack" data-form="codex-cli-status">
    <p role="status">${t.codexStatus[codexCliStatus] ?? t.codexStatus.initial}</p>
    ${formMessage()}${submit(t.checkCodexCli, 'secondary')}</form>` : '';
  return `${dialogHeader(t.companySetup)}
    <div class="modal-body setup-guide"><section><h3>${t.setupGitHub}</h3>${connection}</section>
    <section><h3>${t.setupOptional}</h3><small>${t.setupLater}</small>
    <ul><li>${t.setupAgents}</li><li>${t.setupServices}</li></ul>${codex}</section></div>`;
}

function profileDialog(edit) {
  const card = profile?.card;
  const copy = t.profile;
  if (!edit && card) {
    const flag = String.fromCodePoint(...Array.from(card.nationality, letter => 127397 + letter.charCodeAt(0)));
    return `${dialogHeader(card.firstName + ' ' + card.lastName)}
      <div class="modal-body form-stack"><strong>${flag} ${html(card.title)}</strong>
      <span>📍 ${html(card.city)}, ${html(card.country)}</span><span>${copy.communication} · ${html(card.communication)}</span>
      <span>${html(card.gender)} · ${card.age}</span>${button('edit-profile', copy.edit, '', 'secondary')}
      ${button('personal-settings', t.personalSettings, '', 'secondary')}</div>`;
  }
  const input = (name, attributes = '', value = '') => field(name, copy[name], 'text',
    `${attributes} value="${html(card?.[name] ?? value)}"`);
  const select = (name, options) => `<label class="field">${copy[name]}<select name="${name}">
    ${options.map(option => `<option value="${option}" ${card?.[name] === option ? 'selected' : ''}>${copy[option]}</option>`).join('')}</select></label>`;
  const nationality = new Intl.DisplayNames([language], { type: 'region', fallback: 'none' });
  const countries = [];
  for (const a of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') for (const b of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') {
    const code = a + b;
    const name = nationality.of(code);
    if (name) countries.push({ code, name });
  }
  countries.sort((a, b) => a.name.localeCompare(b.name, language));
  return `${dialogHeader(card ? copy.edit : copy.welcome(state.user.name), profile?.required ? t.setupIntro : '')}
    <form class="modal-body form-stack" data-form="profile">
    <div class="form-grid two">
    ${input('firstName', 'maxlength="49" autocomplete="given-name"')}
    ${input('lastName', 'maxlength="49" autocomplete="family-name"')}
    ${input('title', 'maxlength="100"')}${input('gender', 'maxlength="50"')}
    ${field('age', copy.age, 'number', `min="1" max="125" value="${card?.age ?? ''}"`)}
    <label class="field">${copy.nationality}<select name="nationality" required>
    <option value=""></option>${countries.map(({ code, name }) => `<option value="${code}" ${card?.nationality === code ? 'selected' : ''}>${html(name)}</option>`).join('')}</select></label>
    ${input('country', 'maxlength="100"')}${input('city', 'maxlength="100"')}
    ${input('communication', 'maxlength="80"')}${select('hairStyle', ['short', 'long', 'bald'])}
    ${select('bottomStyle', ['pants', 'skirt'])}
    ${Object.entries({ hair: '#48413d', skin: '#d7a07c', shirt: '#b16644', bottom: '#484d48', shoes: '#5e4b3e' })
      .map(([name, color]) => field(name, copy[name], 'color', `value="${card?.[name] ?? color}"`)).join('')}
    </div>${formMessage()}${formFooter(copy.save)}</form>`;
}

function renderEmptyOffice() {
  releaseScene();
  document.title = t.companySetup + ' · Artificial Company';
  root.innerHTML = `<main class="office-panel" aria-label="${t.pages.office}" data-seat-count="0">
    <div class="office-stage"><div class="office-canvas"></div></div>
    <nav class="setup-controls" aria-label="${t.personalSettings}">${profile?.required ? button('edit-profile', t.profile.edit, '', 'secondary') : ''}
    ${button('company-setup', t.personalSettings, '', 'secondary')}
    ${button('logout', t.signOut, 'logout', 'secondary')}</nav></main>`;
  startScene([], { setupOffice: true });
}

function officeLayoutDialog() {
  return `${dialogHeader(t.ownerDesk)}<div class="modal-body"><label class="field">${t.managerDesks}
    <select data-manager-desks ${working ? 'disabled' : ''}>
      ${[0, 1, 2].map(count => `<option value="${count}" ${count === state.managerDeskCount ? 'selected' : ''}>${count}</option>`).join('')}
    </select></label></div>`;
}

function appearanceDialog() {
  const appearance = state.weeklyAppearance;
  return `${dialogHeader(t.weeklyAppearance)}<form class="modal-body form-stack appearance-form" data-form="weekly-appearance">
    <label class="field">${t.weeklyAppearance}
      <select name="preset" required>${Object.entries(t.appearancePresets).map(([preset, label]) =>
        `<option value="${preset}" ${preset === (appearance.ownPreset || appearance.preset) ? 'selected' : ''}>${label}</option>`).join('')}
      </select>
    </label>${formMessage()}${formFooter(t.publishAppearance)}</form>`;
}

function formMessage() {
  return '<p class="form-message" role="alert" hidden></p>';
}

function formFooter(label) {
  return `<div class="modal-footer">${button('close', t.cancel, '', 'secondary')}${submit(label)}</div>`;
}

function memberDialog() {
  const message = activeDialog.thenTask ? t.employeeNeeded : t.employeeLogin;
  return `${dialogHeader(t.addEmployee, message)}
    <form class="modal-body form-stack" data-form="member">
    ${field('name', t.fullName, 'text', 'autocomplete="off"')}
    ${field('email', t.email, 'email', 'autocomplete="off" maxlength="254"')}
    ${field('password', t.password, 'password', 'autocomplete="new-password" minlength="8" maxlength="128"', t.minPassword)}
    ${formMessage()}${formFooter(t.employeeSubmit)}</form>`;
}

function reviewerField(label, selected, required = false) {
  return `<label class="field"><span>${label}</span><select name="reviewerId" ${required ? 'required' : ''}>
    <option value=""></option>${state.members.map(member =>
      `<option value="${html(member.id)}" ${member.id === selected ? 'selected' : ''}>${html(member.name)}</option>`).join('')}
  </select></label>`;
}

function defaultReviewerDialog(employeeId) {
  const employees = state.members.filter(member => member.role === 'employee');
  const employee = employees.find(member => member.id === employeeId) ?? employees[0];
  const employeeField = employeeId == null
    ? `<label class="field"><span>${t.employee}</span><select name="employeeId" required>${employees.map(member =>
      `<option value="${html(member.id)}">${html(member.name)}</option>`).join('')}</select></label>`
    : `<input type="hidden" name="employeeId" value="${html(employeeId)}">`;
  return `${dialogHeader(employeeId == null ? t.teamSettings : t.defaultReviewer, employeeId == null ? '' : employee?.name)}
    <form class="modal-body form-stack" data-form="default-reviewer">${employeeField}
    ${reviewerField(t.defaultReviewer, employee?.defaultReviewerId)}${formMessage()}${formFooter(t.saveReviewer)}</form>`;
}

function taskDialog(assigneeId) {
  const employees = state.members.filter(member => member.role === 'employee');
  const assignee = employees.find(member => member.id === assigneeId) ?? employees[0];
  return `${dialogHeader(t.createTask, state.project.name)}
    <form class="modal-body form-stack" data-form="task">
      ${field('title', t.taskTitle, 'text', 'autocomplete="off"')}
      ${longField('description', t.description, t.describeTask, false)}
      ${field('initialPoints', t.initialPoints, 'number', 'min="1" max="2147483647" step="1"')}
      ${longField('scoreReason', t.scoreReason, '')}
      <div class="form-grid two"><label class="field"><span>${t.assignee}</span><select name="assigneeId" required>
        ${employees.map(member => `<option value="${html(member.id)}" ${member.id === assigneeId ? 'selected' : ''}>${html(member.name)}</option>`).join('')}
      </select></label>${field('dueDate', t.dueDate, 'date')}</div>
      ${reviewerField(t.reviewer, assignee?.defaultReviewerId, true)}
      ${formMessage()}${formFooter(t.taskSubmit)}</form>`;
}

function evidenceNote(value) {
  const text = String(value ?? '');
  if (/^https?:\/\/\S+$/iu.test(text)) {
    try {
      const url = new URL(text);
      return `<a href="${html(url.href)}" target="_blank" rel="noopener noreferrer">${html(text)}</a>`;
    } catch { /* Malformed URLs remain readable as evidence text. */ }
  }
  return html(text);
}

function timeline(task) {
  return `<section class="detail-section"><h3>${t.taskHistory}</h3><ol class="timeline">${task.history.map(event => {
    const timestamp = new Date(event.at);
    return `<li><span class="timeline-dot ${html(event.status)}"></span><div>
      <strong>${html(event.status === 'submitted' ? t.submittedEvent : t.statuses[event.status])}</strong><div class="event-meta">${html(event.actor)} · <time datetime="${html(event.at)}">${html(Number.isNaN(+timestamp) ? event.at : timestamp.toLocaleString(language, { dateStyle: 'medium', timeStyle: 'short' }))}</time></div>
      ${event.note ? `<p class="event-note">${event.status === 'submitted' ? evidenceNote(event.note) : html(event.note)}</p>` : ''}</div></li>`;
  }).join('')}</ol></section>`;
}

function draftingAgents(snapshot) {
  return snapshot.agents.filter(agent => agent.assignedToYou);
}

function distinguishName(item, items, nameOf) {
  const name = nameOf(item);
  if (!items.some(other => other.id !== item.id && nameOf(other) === name)) return name;
  const suffix = ` (#${item.id})`;
  let label = name + suffix;
  while (items.some(other => nameOf(other) === label)) label += suffix;
  return label;
}

function namedOptions(items, nameOf, selectedId) {
  return items.map(item =>
    `<option value="${item.id}"${item.id === selectedId ? ' selected' : ''}>${html(distinguishName(item, items, nameOf))}</option>`
  ).join('');
}

function draftCaption(draft, savedDrafts) {
  const name = distinguishName(draft, savedDrafts, item => item.agent);
  return `${name} · ${draft.currentSubmission ? t.evidenceExcerpt : t.olderEvidenceExcerpt}`;
}

function taskDetail(task) {
  const assignee = state.members.find(member => member.id === task.assigneeId);
  const ownTask = state.user.role === 'employee' && task.assigneeId === state.user.id;
  const canStart = ownTask && task.status === 'assigned' && boardOpen && page === 'tasks';
  const canSubmit = ownTask && ['working', 'returned'].includes(task.status);
  const weeklyReviewer = state.weeklyRoles.some(role => role.memberId === state.user.id);
  const canReview = task.status === 'submitted' && (state.user.role === 'owner'
    || ((weeklyReviewer || task.reviewerId === state.user.id) && task.assigneeId !== state.user.id));
  let form = '';
  if (canStart) {
    form = `<form class="form-stack detail-action" data-form="start" data-version="${task.version}">
      ${formMessage()}<div class="modal-footer">${submit(t.startTask)}</div></form>`;
  } else if (canSubmit) {
    form = `<form class="form-stack detail-action" data-form="submit" data-version="${task.version}">
      ${longField('evidence', t.evidence, t.describeEvidence)}
      ${formMessage()}<div class="modal-footer">${submit(t.submitWork)}</div></form>`;
  } else if (canReview) {
    form = `<form class="form-stack detail-action" data-form="review" data-version="${task.version}">
      ${longField('reason', t.reviewNotes, t.describeReview)}
      ${formMessage()}<div class="modal-footer">${submit(t.requestChanges, 'secondary', 'name="decision" value="return"')}${submit(t.approve, 'primary', 'name="decision" value="approve"')}</div></form>`;
  }
  const canAsk = state.user.role === 'employee' && task.assigneeId === state.user.id && task.status !== 'approved'
    && !state.helpRequests.some(request => request.taskId === task.id);
  const helpForm = canAsk ? `<form class="form-stack detail-action" data-form="open-help">
    ${longField('summary', t.helpSummary, t.helpShared)}${formMessage()}
    <div class="modal-footer">${submit(t.askHelp)}</div></form>` : '';
  const ownAgents = draftingAgents(state);
  const canDraft = (state.user.role === 'owner' || task.assigneeId === state.user.id)
    && ownAgents.length && task.history.some(event => event.status === 'submitted');
  const draftForm = canDraft ? `<form class="form-stack detail-action" data-form="agent-draft">
    <label class="field"><span>${t.draftAgent}</span><select name="agentId" required>
      ${namedOptions(ownAgents, agent => agent.name)}
    </select></label>
    ${formMessage()}<div class="modal-footer">${submit(t.createAgentDraft)}</div></form>` : '';
  const savedDrafts = task.agentDrafts ?? [];
  const draft = savedDrafts.find(item => item.id === activeDialog?.draftId) ?? task.agentDraft;
  const draftPicker = savedDrafts.length > 1 ? `<label class="field"><span>${t.savedDrafts}</span>
    <select data-saved-draft>${namedOptions(savedDrafts, item => item.agent, draft?.id)}</select></label>` : '';
  return `${dialogHeader(task.title, state.project.name)}<div class="modal-body task-detail">
    <div class="detail-meta">${statusBadge(task.status)}<span>${icon('team')} ${html(assignee?.name)}</span><span>${icon('clock')} ${html(dueText(task.dueDate))}</span></div>
    ${formMessage()}
    ${task.description ? `<section class="detail-section"><h3>${t.description}</h3><p class="task-description">${html(task.description)}</p></section>` : ''}
    ${task.initialScore ? `<section class="detail-section"><h3>${t.initialPoints} · ${html(task.initialScore.points)}</h3>
      <p class="task-description">${html(task.initialScore.reason)}</p></section>` : ''}
    ${draft ? `<section class="detail-section"><h3>${t.agentDraft}</h3>${draftPicker}
      <div role="status" aria-atomic="true">
        <p data-draft-caption>${html(draftCaption(draft, savedDrafts))}</p>
        <p class="task-description" data-draft-excerpt>${html(draft.evidenceExcerpt)}</p>
      </div></section>` : ''}
    ${timeline(task)}${form}${helpForm}${draftForm}</div>`;
}

function helpDialog() {
  if (activeDialog.kind === 'verify-help') {
    return `${dialogHeader(t.verifyHelp)}<form class="modal-body form-stack" data-form="verify-help">
      ${field('points', t.contributionPoints, 'number', 'min="1" max="2147483647" step="1"')}
      ${longField('reason', t.contributionReason, '')}${formMessage()}${formFooter(t.verifyHelp)}</form>`;
  }
  return `${dialogHeader(t.offerHelp)}<form class="modal-body form-stack" data-form="offer-help">
    ${longField('note', t.helpOffer, t.helpShared)}${formMessage()}${formFooter(t.offerHelp)}</form>`;
}

function scoreDialog(details) {
  const changesPoints = ['decide', 'resolve'].includes(details.action);
  const label = t.scoreActions[details.action];
  return `${dialogHeader(label, details.title)}<form class="modal-body form-stack" data-form="score-action">
    ${changesPoints ? `<label class="field"><span>${t.correctedPoints}</span>
      <input type="number" name="points" min="1" max="2147483647" step="1" placeholder="${t.keepScore}"></label>` : ''}
    ${longField('reason', t.scoreReason, '')}${formMessage()}${formFooter(label)}</form>`;
}

function agentRequestDialog(details) {
  const label = details.parentId ? t.requestChild : t.requestAgent;
  return `${dialogHeader(label)}<form class="modal-body form-stack" data-form="request-agent">
    ${field('name', t.agentName, 'text', 'maxlength="100"')}${formMessage()}${formFooter(label)}</form>`;
}

function agentReviewDialog(details) {
  return `${dialogHeader(t.reviewAgentRequest, details.name)}
    <form class="modal-body form-stack" data-form="review-agent">
      ${longField('reason', t.reviewNotes, '')}${formMessage()}
      <div class="modal-footer">${submit(t.rejectAgent, 'secondary', 'value="reject"')}
        ${submit(t.approve, 'primary', 'value="approve"')}</div>
    </form>`;
}

function renderDetail(task, versionChanged) {
  const drafts = new Map(Array.from(dialog.querySelectorAll('textarea'), area =>
    [area.name, { area, scrollTop: area.scrollTop, scrollLeft: area.scrollLeft }]));
  const previousAlert = dialog.querySelector('.task-detail > .form-message:not([hidden])');
  const previousAgent = dialog.querySelector('select[name="agentId"]');
  const focused = document.activeElement;
  const focusableSelector = dialog.contains(focused) && [
    '[data-language]', '[data-saved-draft]', 'button[data-action="close"]', 'select[name="agentId"]',
    'form[data-form="agent-draft"] button[type="submit"]',
  ].find(selector => focused.matches(selector));
  const scroll = dialog.scrollTop;
  dialog.innerHTML = taskDetail(task);
  if (previousAlert && !versionChanged) {
    const alert = dialog.querySelector('.task-detail > .form-message');
    setMessage(alert, previousAlert.dataset.messageKey, previousAlert.textContent);
    alert.hidden = false;
  }
  for (const updated of dialog.querySelectorAll('textarea')) {
    const draft = drafts.get(updated.name);
    if (!draft) continue;
    const { area: previous, scrollTop, scrollLeft } = draft;
    if (previous.value) {
      updated.value = previous.value;
      const previousWarning = previous.form.querySelector('.form-message[data-message-key="taskUpdated"]:not([hidden])');
      if (versionChanged || previousWarning) {
        const message = updated.form.querySelector('.form-message');
        message.hidden = false;
        message.dataset.messageKey = 'taskUpdated';
        message.textContent = t.taskUpdated;
      }
    }
    if (previous === focused) {
      updated.focus({ preventScroll: true });
    }
    updated.setSelectionRange(previous.selectionStart, previous.selectionEnd, previous.selectionDirection);
    updated.scrollTop = scrollTop;
    updated.scrollLeft = scrollLeft;
  }
  const updatedAgent = dialog.querySelector('select[name="agentId"]');
  if (previousAgent && updatedAgent
    && Array.from(updatedAgent.options).some(option => option.value === previousAgent.value)) {
    updatedAgent.value = previousAgent.value;
  }
  if (focusableSelector) dialog.querySelector(focusableSelector)?.focus({ preventScroll: true });
  dialog.scrollTop = scroll;
}

function agentJobSuccessor(job) {
  return job.status === 'handed_off' && state.agentJobs?.find(item => item.id === job.nextJobId);
}

function canReadAgentTask(job) {
  return job && (state.user.role === 'owner' || job.canReadDetail === true);
}

function relatedAgentTasks(job) {
  const successor = agentJobSuccessor(job);
  const handoff = canReadAgentTask(successor) ? button('open-agent-job-successor', `${t.agentJobOpenTask}: ${html(successor.name)}`, 'file', 'secondary') : '';
  const children = state.agentJobs.filter(child => child.parentJobId === job.id && canReadAgentTask(child));
  return handoff + children.map(child => `<button type="button" class="btn secondary" data-action="open-agent-child"
    data-child-id="${Number(child.id)}">${t.agentJobSubtask} · ${html(child.name)} · ${html(t.jobStatuses[child.status])}</button>`).join('');
}

function agentJobActivity({ job, detail, deliveryOpen }) {
  if (!canReadAgentTask(job)) {
    return `${dialogHeader(job.name, agentProject().name)}
      <div class="modal-body"><p data-agent-task-status aria-live="polite">${html(t.jobStatuses[job.status])}</p>
        <p class="muted">${t.privateAgentJob}</p></div>`;
  }
  const caller = job.caller;
  const assignedBy = caller?.kind === 'agent' ? state.agentJobs?.find(item => item.id === caller.id)?.name
    : caller?.kind === 'human' ? state.members.find(member => member.id === caller.id)?.name
    : caller?.kind === 'roster' ? t.rosterManager : null;
  return `${dialogHeader(job.name, agentProject().name)}
    <div class="modal-body"><dl>
      ${state.user.role === 'owner' ? `<dt>${html(t.agentJobSourceFile)}</dt><dd>${html(job.sourceFile || t.agentJobNoSourceFile)}</dd>` : ''}
      <dt>${html(t.agentJobAssignedBy)}</dt><dd>${html(assignedBy || t.agentJobUnknownCaller)}</dd>
    </dl>
    ${detail ? `<p data-agent-task-status aria-live="polite">${html(t.jobStatuses[job.status])}</p><dl>
      <dt>${html(t.agentJobInstruction)}</dt><dd class="task-description">${html(detail.instruction)}</dd>
      <dt>${html(t.agentJobExpectedDelivery)}</dt><dd>${html(t.agentJobDeliveries[detail.expectedDelivery])}</dd>
    </dl>
    <div data-agent-task-links>${relatedAgentTasks(job)}</div>
    <div data-agent-task-delivery ${job.status === 'delivered' ? '' : 'hidden'}>
      ${deliveryOpen ? `<h3>${html(t.jobResult)}</h3><p class="task-description">${html(detail.deliverable)}</p>`
        : button('open-agent-job-delivery', t.agentJobOpenDelivery, 'file', 'secondary')}
    </div>` : button('open-agent-job-detail', t.agentJobDetails, 'file', 'secondary')}
    </div>`;
}

function renderDialog(details) {
  const task = details.kind === 'detail' ? state.tasks.find(item => item.id === details.id) : null;
  dialog.innerHTML = details.kind === 'member' ? memberDialog() : details.kind === 'task' ? taskDialog(details.assigneeId)
    : details.kind === 'office-layout' ? officeLayoutDialog()
    : details.kind === 'default-reviewer' ? defaultReviewerDialog(details.employeeId)
    : details.kind === 'weekly-appearance' ? appearanceDialog()
    : details.kind === 'company-setup' ? setupGuide(details.status)
    : details.kind === 'project-roster' ? projectRosterDialog(details)
    : details.kind === 'project-jobs' ? projectJobsDialog(details)
    : details.kind === 'agent-job-activity' ? agentJobActivity(details)
    : details.kind === 'profile' ? profileDialog(details.edit)
    : details.kind === 'personal-settings' ? `${dialogHeader(t.personalSettings)}<div class="modal-body">${button('company-setup', t.companySetup, 'building', 'secondary')} ${button('logout', t.signOut, 'logout', 'secondary')}</div>`
    : ['offer-help', 'verify-help'].includes(details.kind) ? helpDialog()
    : details.kind === 'score-action' ? scoreDialog(details)
    : details.kind === 'request-agent' ? agentRequestDialog(details)
    : details.kind === 'review-agent' ? agentReviewDialog(details) : taskDetail(task);
}

function openDialog(details, trigger) {
  focusAfterDialog = trigger;
  activeDialog = details;
  renderDialog(details);
  dialog.showModal();
  const initialField = { 'personal-settings': '[data-language]', 'office-layout': '[data-manager-desks]',
    'project-roster': 'textarea[name="manager"]',
    'weekly-appearance': 'select[name="preset"]', 'project-jobs': 'textarea[name="brief"]' }[details.kind];
  if (details.kind !== 'detail') dialog.querySelector(initialField || 'input')?.focus();
}

function matchingButton(container, original) {
  if (!original?.dataset) return null;
  for (const key of ['task', 'textProject', 'agentJob', 'action', 'page', 'board', 'auth', 'desk', 'help', 'score', 'agentParent', 'agentReview', 'agentPermission']) {
    if (original.dataset[key] === undefined) continue;
    const attribute = key.replace(/[A-Z]/g, char => '-' + char.toLowerCase());
    const buttons = container.querySelectorAll(`button[data-${attribute}]`);
    return Array.from(buttons).find(button => button.dataset[key] === original.dataset[key]
      && button.dataset.requestId === original.dataset.requestId
      && button.dataset.helperId === original.dataset.helperId);
  }
  return null;
}

function closeDialog() {
  if (!dialog.open) return;
  dialog.close();
  dialog.replaceChildren();
  activeDialog = null;
  matchingButton(root, focusAfterDialog)?.focus({ preventScroll: true });
  focusAfterDialog = null;
}

function setMessage(element, key, fallback = '') {
  element.dataset.messageKey = key || '';
  element.textContent = key ? t[key] : fallback;
}

function notify(key, fallback) {
  clearTimeout(toastTimer);
  feedback.className = 'notice';
  setMessage(feedback, key, fallback);
  toastTimer = setTimeout(() => {
    feedback.textContent = '';
    feedback.className = '';
  }, 6000);
}

function applyState(next) {
  const previous = state;
  if (previous && JSON.stringify(next) === JSON.stringify(previous)) return;
  const sameWorkspace = previous?.user.id === next.user.id && previous.company.id === next.company.id
    && previous.project.id === next.project.id;
  if (previous && (previous.user.id !== next.user.id || previous.company.id !== next.company.id)) {
    closeDialog();
    page = 'office';
    boardOpen = false;
    pendingFilePickups.clear();
    officeFileTrips.clear();
  }
  if (sameWorkspace) {
    const earlier = new Map((previous.workFiles ?? []).map(files => [files.memberId, files.newestTaskId]));
    if ((next.workFiles ?? []).some(files => files.waiting && files.newestTaskId > (earlier.get(files.memberId) ?? 0))) {
      const owner = next.members.find(member => member.role === 'owner');
      if (owner) officeFileTrips.set(owner.id, { files: 1, started: performance.now(), delivery: true });
    }
    const seen = new Set((previous.filePickups ?? []).map(pickup => pickup.id));
    for (const pickup of next.filePickups ?? []) {
      if (!seen.has(pickup.id)) officeFileTrips.set(pickup.memberId, { ...pickup, started: performance.now() });
    }
  }
  const sameAgents = sameWorkspace && agentProject(previous).id === agentProject(next).id;
  const earlierJobs = new Map((sameAgents ? agentJobsView : []).map(job => [job.id, job]));
  const witnessedAt = Date.now();
  agentJobsView = (next.agentJobs ?? []).map(job => {
    const earlier = earlierJobs.get(job.id);
    return {
      ...job,
      enteredAt: earlier?.enteredAt ?? (sameAgents ? witnessedAt : Date.parse(job.createdAt)),
      routedAt: job.finishedAt ? (earlier?.routedAt ?? (sameAgents ? witnessedAt : Date.parse(job.finishedAt))) : undefined,
    };
  });
  const focused = document.activeElement;
  state = next;
  renderWorkspace(sameWorkspace);
  if (activeDialog?.kind === 'weekly-appearance') {
    if (!sameWorkspace || !next.weeklyAppearance.canPublish) closeDialog();
    else {
      const currentTerm = previous.weeklyRoles.find(role => role.memberId === next.user.id);
      const nextTerm = next.weeklyRoles.find(role => role.memberId === next.user.id);
      const select = dialog.querySelector('select[name="preset"]');
      const saved = next.weeklyAppearance.ownPreset || next.weeklyAppearance.preset;
      const edited = !select.selectedOptions[0]?.defaultSelected;
      const value = !working && edited && currentTerm?.startsAt === nextTerm?.startsAt ? select.value : saved;
      for (const option of select.options) option.defaultSelected = option.value === saved;
      select.value = value;
    }
  }
  if (activeDialog?.kind === 'detail') {
    const current = next.tasks.find(item => item.id === activeDialog.id);
    const previousTask = previous?.tasks.find(item => item.id === activeDialog.id);
    if (!current) closeDialog();
    else if (JSON.stringify(current) !== JSON.stringify(previousTask)
      || next.helpRequests.some(request => request.taskId === current.id)
        !== previous?.helpRequests.some(request => request.taskId === current.id)
      || (current.history.some(event => event.status === 'submitted')
        && JSON.stringify(draftingAgents(next)) !== JSON.stringify(draftingAgents(previous)))) {
      renderDetail(current, current.version !== previousTask?.version);
    }
  } else if (activeDialog?.kind === 'task') {
    // The form stays mounted so a background refresh keeps unfinished fields.
    const select = dialog.querySelector('select[name="assigneeId"]');
    const selected = select.value;
    select.replaceChildren(...next.members.filter(member => member.role === 'employee').map(member => new Option(member.name, member.id)));
    if (Array.from(select.options).some(option => option.value === selected)) select.value = selected;
  } else if (activeDialog?.kind === 'office-layout') {
    dialog.querySelector('[data-manager-desks]').value = String(next.managerDeskCount);
  } else if (activeDialog?.kind === 'agent-job-activity') {
    const current = sameAgents && next.agentJobs?.find(job => job.id === activeDialog.job.id);
    if (!current || canReadAgentTask(current) !== canReadAgentTask(activeDialog.job)) closeDialog();
    else {
      const links = dialog.querySelector('[data-agent-task-links]');
      activeDialog.job = current;
      const status = dialog.querySelector('[data-agent-task-status]');
      const delivery = dialog.querySelector('[data-agent-task-delivery]');
      if (status) status.textContent = t.jobStatuses[current.status] ?? '';
      if (delivery) delivery.hidden = current.status !== 'delivered';
      if (links) {
        const markup = relatedAgentTasks(current);
        if (links.dataset.markup !== markup) {
          links.innerHTML = markup;
          links.dataset.markup = markup;
        }
      }
    }
  } else if (activeDialog?.kind === 'project-jobs') {
    if (!sameAgents) closeDialog();
    else {
      const list = dialog.querySelector('[data-project-job-list]');
      const markup = projectJobList(activeDialog);
      if (activeDialog.renderedJobs !== markup) {
        list.innerHTML = markup;
        activeDialog.renderedJobs = markup;
      }
    }
  } else if (!dialog.open && !focused?.isConnected) {
    const focusableSelector = ['[data-manager-desks]', '[data-language]'].find(selector => focused?.matches(selector));
    const replacement = focusableSelector
      ? root.querySelector(focusableSelector)
      : matchingButton(root, focused);
    replacement?.focus({ preventScroll: true });
  }
}

const localizedApiErrors = new Map([
  ['account.badLogin', 'badLogin'],
  ['help.unavailable', 'helpUnavailable'],
  ['score.unavailable', 'scoreUnavailable'],
  ['task.changed', 'taskChanged'],
]);

async function api(path, body) {
  let response;
  const headers = { Accept: 'application/json', 'Accept-Language': language };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  try {
    response = await fetch('/api/' + path, {
      method: body === undefined ? 'GET' : 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw Object.assign(new Error(t.noConnection), { key: 'noConnection' });
  }
  const result = await response.json().catch(() => null);
  if (!response.ok || result == null) {
    const error = new Error(result?.error || t.serverError);
    error.key = localizedApiErrors.get(result?.code) ?? (result?.error ? undefined : 'serverError');
    error.status = response.status;
    throw error;
  }
  return result;
}

function showAuth(login = false) {
  codexCliStatus = undefined;
  if (dialog.open) closeDialog();
  state = null;
  profile = undefined;
  arrivingAt = undefined;
  page = 'office';
  boardOpen = false;
  pendingFilePickups.clear();
  officeFileTrips.clear();
  authMode = login ? 'login' : 'register';
  renderAuth();
}

function renderConnectionError(error) {
  connectionError = error;
  document.title = `${t.officeUnavailable} · Artificial Company`;
  root.innerHTML = `<main class="connection-error">${languagePicker()}<h1>${t.officeUnavailable}</h1><p>${html(error.key ? t[error.key] : error.message)}</p>${button('retry', t.retry, '', 'primary')}</main>`;
}

async function sync() {
  const ticket = ++requestNumber;
  const requestLanguage = language;
  try {
    let next;
    try {
      next = await api(agentStatePath(agentProject()?.id));
    } catch (error) {
      // A grant may have been revoked while a shared project was selected.
      if (ticket !== requestNumber || error.status !== 404 || state?.user.role !== 'employee'
          || agentProject().id === state.project.id) throw error;
      if (activeDialog?.kind === 'agent-job-activity') closeDialog();
      next = await api('state');
    }
    if (!state && ticket === requestNumber && next.workFiles?.some(files => files.memberId === next.user.id && files.pending)) {
      const { restored } = await api('office/desk-files/restore', {});
      if (restored) next = await api('state');
    }
    if (ticket === requestNumber) {
      if (!profile) {
        const currentProfile = await api('profile');
        if (ticket !== requestNumber) return false;
        profile = currentProfile;
      }
      if (profile.required) {
        if (!state) {
          state = next;
          renderEmptyOffice();
          openDialog({ kind: 'profile', edit: true }, root.querySelector('[data-action="edit-profile"]'));
        }
      } else {
        applyState(next);
        const details = activeDialog;
        if (details?.kind === 'project-jobs' && !['delivered', 'failed'].includes(details.result?.job.status)) {
          await refreshProjectJob(details);
        }
      }
    }
    return true;
  } catch (error) {
    if (ticket !== requestNumber) return false;
    if (language !== requestLanguage) return sync();
    if (error.status === 401) {
      const expired = Boolean(state);
      if (expired || !root.querySelector('.auth-shell')) showAuth(expired);
      if (expired) notify('sessionExpired');
    } else if (state || root.querySelector('.auth-shell')) {
      notify(error.key, error.message);
    } else {
      renderConnectionError(error);
    }
    return false;
  }
}

function reportError(form, error, fallback) {
  const output = form?.querySelector('.form-message') ?? fallback;
  if (output?.isConnected) {
    setMessage(output, error.key, error.message);
    output.hidden = false;
  } else {
    notify(error.key, error.message);
  }
}

async function mutate(path, body, completed, form) {
  if (working) return;
  const originatingDialog = form && dialog.contains(form) ? activeDialog : null;
  const detailMessage = () => originatingDialog?.kind === 'detail' && activeDialog === originatingDialog
    ? dialog.querySelector('.task-detail > .form-message') : null;
  working = true;
  ++requestNumber;
  // A project change event during a save would be ignored.
  const controls = originatingDialog?.kind === 'project-roster'
    ? dialog.querySelectorAll('button:enabled, select[name="rosterProject"]:enabled')
    : (form || root).querySelectorAll('button[type="submit"], button[data-action="logout"]');
  controls.forEach(control => { control.disabled = true; });
  document.querySelectorAll('[data-language], [data-manager-desks]').forEach(control => { control.disabled = true; });
  const output = form?.querySelector('.form-message');
  if (output) output.hidden = true;
  const previousMessage = detailMessage();
  if (previousMessage) previousMessage.hidden = true;
  try {
    const result = await api(path, body);
    await completed(result);
  } catch (error) {
    if (state && error.status === 401) {
      showAuth(true);
      notify('sessionExpired');
    } else {
      if (error.status === 409 && state) await sync();
      const currentForm = form?.isConnected ? form : originatingDialog && activeDialog === originatingDialog
        ? dialog.querySelector(`form[data-form="${CSS.escape(form.dataset.form)}"]`) : null;
      reportError(currentForm, error, detailMessage());
    }
  } finally {
    working = false;
    controls.forEach(control => { control.disabled = false; });
    document.querySelectorAll('[data-language], [data-manager-desks]').forEach(control => { control.disabled = false; });
  }
}

function showPage(id, trigger, fromBoard = !trigger && boardOpen) {
  if (!Object.hasOwn(t.pages, id)) return;
  page = id;
  boardOpen = fromBoard && id !== 'office';
  renderWorkspace();
  const focus = id === 'office' && trigger?.dataset.board === 'office'
    ? root.querySelector('.shared-table') : matchingButton(root, trigger);
  focus?.focus({ preventScroll: true });
  window.scrollTo({ top: 0 });
  if (id === 'office' && pendingFilePickups.size) {
    const taskIds = state.tasks.filter(task => task.status === 'working' && pendingFilePickups.has(task.id)).map(task => task.id);
    pendingFilePickups.clear();
    if (taskIds.length) mutate('office/file-pickups', { taskIds }, sync);
  }
}

function changeLanguage(control) {
  const container = activeDialog ? dialog : root;
  const detailMessage = container.querySelector('.task-detail > .form-message:not([hidden])');
  const previousForms = new Map(Array.from(container.querySelectorAll('form[data-form]'),
    form => [form.dataset.form, form]));
  const scroll = dialog.scrollTop;
  selectLanguage(control.value);
  document.documentElement.lang = language;
  if (profile?.required) renderEmptyOffice();
  else if (state) renderWorkspace(true);
  else if (root.querySelector('.connection-error')) {
    renderConnectionError(connectionError.key ? connectionError : { key: 'serverError' });
  } else renderAuth();
  if (activeDialog) renderDialog(activeDialog);
  if (detailMessage?.dataset.messageKey) {
    const output = container.querySelector('.task-detail > .form-message');
    if (output) {
      setMessage(output, detailMessage.dataset.messageKey);
      output.hidden = false;
    }
  }

  for (const form of container.querySelectorAll('form[data-form]')) {
    const previousForm = previousForms.get(form.dataset.form);
    if (!previousForm) {
      // An accepted action can still be waiting for refreshed task state.
      if (activeDialog?.kind === 'detail') form.remove();
      continue;
    }
    // Keep the actual controls, including values, selection ranges and the browser's editing state.
    for (const replacement of form.querySelectorAll('input, textarea, select')) {
      const original = previousForm.elements.namedItem(replacement.name);
      if (!original) continue;
      if (replacement.hasAttribute('placeholder')) original.placeholder = replacement.placeholder;
      original.setCustomValidity('');
      replacement.replaceWith(original);
    }
    const message = previousForm.querySelector('.form-message');
    if (message && !message.hidden && message.dataset.messageKey) {
      const output = form.querySelector('.form-message');
      setMessage(output, message.dataset.messageKey);
      output.hidden = false;
    }
  }
  if (feedback.textContent) {
    setMessage(feedback, feedback.dataset.messageKey);
    if (!feedback.textContent) feedback.className = '';
  }
  container.querySelector('[data-language]')?.focus({ preventScroll: true });
  if (activeDialog) dialog.scrollTop = scroll;
}

document.addEventListener('change', async event => {
  const control = event.target;
  if (control.matches('[data-form="seat-worker"] select[name="worker"]')) {
    const name = control.form.elements.workerName;
    name.required = control.value === 'human';
    name.closest('label').hidden = !name.required;
  }
  if (control.matches('select[name="rosterProject"]') && activeDialog?.kind === 'project-roster' && !working) {
    const details = activeDialog;
    const projectId = Number(control.value);
    const buttons = dialog.querySelectorAll('button:enabled');
    working = true;
    control.disabled = true;
    buttons.forEach(button => { button.disabled = true; });
    try {
      const { textReaders } = await api(`company/projects/${projectId}/roster`);
      await selectAgentProject(projectId);
      if (activeDialog === details) {
        Object.assign(details, { textReaders, projectId });
        dialog.querySelector('[data-text-access]').outerHTML = textAccessControls(textReaders);
      }
    } catch (error) {
      control.value = String(details.projectId);
      reportError(null, error);
    } finally {
      working = false;
      control.disabled = false;
      buttons.forEach(button => { button.disabled = false; });
      control.focus();
    }
    return;
  }
  if (control.matches('select[name="assigneeId"], select[name="employeeId"]')) {
    const employee = state?.members.find(member => String(member.id) === control.value);
    const reviewer = control.form.elements.namedItem('reviewerId');
    if (reviewer) reviewer.value = employee?.defaultReviewerId ?? '';
  }
  if (control.matches('[data-saved-draft]') && activeDialog?.kind === 'detail') {
    const task = state.tasks.find(item => item.id === activeDialog.id);
    const draft = task?.agentDrafts?.find(item => String(item.id) === control.value);
    if (draft) {
      activeDialog.draftId = draft.id;
      dialog.querySelector('[data-draft-caption]').textContent = draftCaption(draft, task.agentDrafts);
      dialog.querySelector('[data-draft-excerpt]').textContent = draft.evidenceExcerpt;
    }
    return;
  }
  if (working) return;
  if (control.matches('[data-language]')) changeLanguage(control);
  if (control.matches('[data-manager-desks]') && state?.user.role === 'owner') {
    const hadFocus = control === document.activeElement;
    await mutate('office/layout', { managerDeskCount: Number(control.value) }, sync);
    const current = dialog.querySelector('[data-manager-desks]');
    if (current) {
      current.value = String(state.managerDeskCount);
      if (hadFocus && document.activeElement === document.body) current.focus({ preventScroll: true });
    }
  }
});

// Native validation bubbles otherwise use the browser's own language.
document.addEventListener('invalid', event => {
  const field = event.target;
  if (!field.form?.dataset.form) return;
  const validity = field.validity;
  if (validity.badInput) field.setCustomValidity(t.invalidDate);
  else if (validity.valueMissing) field.setCustomValidity(t.requiredField);
  else if (validity.typeMismatch && field.type === 'email') field.setCustomValidity(t.invalidEmail);
  else if (validity.tooShort) field.setCustomValidity(t.tooShort(field.minLength));
}, true);
document.addEventListener('input', event => {
  if (event.target.form?.dataset.form) event.target.setCustomValidity('');
});

document.addEventListener('click', async event => {
  const target = event.target.closest('button');
  if (!target || working) return;
  if (target.dataset.auth) {
    if (authMode !== target.dataset.auth) {
      authMode = target.dataset.auth;
      renderAuth();
      matchingButton(root, target)?.focus();
    }
    return;
  }
  if (target.dataset.action === 'retry') { sync(); return; }
  if (target.dataset.textProject && state?.user.role === 'employee') {
    working = true;
    try {
      await selectAgentProject(Number(target.dataset.textProject));
    } catch (error) {
      if (error.status === 404 || error.status === 401) await sync();
      else notify(error.key, error.message);
    } finally {
      working = false;
    }
    return;
  }
  if (target.dataset.action === 'agent-job-activity') {
    const job = state?.agentJobs?.find(item => item.id === Number(target.dataset.agentJob));
    if (job) openDialog({ kind:'agent-job-activity', job }, target);
    return;
  }
  if (['open-agent-job-detail', 'open-agent-job-delivery', 'open-agent-job-successor', 'open-agent-child'].includes(target.dataset.action)
      && activeDialog?.kind === 'agent-job-activity') {
    const details = activeDialog;
    const openDelivery = target.dataset.action === 'open-agent-job-delivery';
    let selected = details.job;
    if (target.dataset.action === 'open-agent-job-successor') selected = agentJobSuccessor(details.job);
    if (target.dataset.action === 'open-agent-child') {
      selected = state.agentJobs.find(job => job.parentJobId === details.job.id && job.id === Number(target.dataset.childId));
    }
    if (!canReadAgentTask(selected)) return;
    const previousId = details.job.id;
    const projectId = agentProject().id;
    target.disabled = true;
    try {
      const detail = await api(`company/projects/${projectId}/jobs/${selected.id}/detail`);
      const current = state?.agentJobs?.find(job => job.id === selected.id);
      if (activeDialog === details && details.job.id === previousId && agentProject()?.id === projectId
          && canReadAgentTask(current)) {
        details.job = current;
        details.detail = detail;
        details.deliveryOpen = openDelivery && detail.deliverable != null;
        renderDialog(details);
        dialog.querySelector('[data-action="close"]')?.focus();
      }
    } catch (error) {
      if (error.status === 401) showAuth(true);
      else if (activeDialog === details) {
        if (error.status === 403 || error.status === 404) {
          closeDialog();
          await sync();
        } else notify(error.key, error.message);
      }
    } finally {
      target.disabled = false;
    }
    return;
  }
  if (target.dataset.action === 'company-setup') {
    const workspace = state?.company.id;
    try {
      const status = await api('company/github');
      if (state?.company.id !== workspace || !target.isConnected) return;
      if (dialog.open) closeDialog();
      openDialog({ kind: 'company-setup', status }, target);
    } catch (error) {
      if (error.status === 401) showAuth(true);
      else notify(error.key, error.message);
    }
    return;
  }
  if (target.dataset.action === 'project-roster' && state?.user.role === 'owner') {
    working = true;
    try {
      const projects = await api('company/projects');
      const projectId = agentProject().id;
      const { roles, textReaders } = await api(`company/projects/${projectId}/roster`);
      const { status: cliStatus } = await api('company/codex-cli/status', {});
      openDialog({ kind: 'project-roster', projects, projectId, roles, textReaders, cliStatus }, target);
    } catch (error) {
      if (error.status === 401) showAuth(true);
      else notify(error.key, error.message);
    } finally {
      working = false;
    }
    return;
  }
  if (target.dataset.action === 'project-jobs' && state?.user.role === 'owner') {
    const projectId = agentProject().id;
    try {
      const { roles, seatMembers } = await api(`company/projects/${projectId}/roster`);
      if (agentProject()?.id === projectId && !dialog.open) {
        openDialog({ kind:'project-jobs', projectId, roles, seatMembers, manager:roles.find(role => role.role === 'manager') }, target);
      }
    } catch (error) {
      if (error.status === 401) showAuth(true);
      else notify(error.key, error.message);
    }
    return;
  }
  if (target.dataset.action === 'find-review-repositories' && activeDialog?.kind === 'project-jobs'
      && state?.user.role === 'owner') {
    const details = activeDialog;
    target.disabled = true;
    try {
      const { repositories } = await api(`company/projects/${details.projectId}/jobs/repositories`);
      if (activeDialog === details) {
        details.repositories = repositories;
        const section = dialog.querySelector('[data-review-repositories]');
        section.innerHTML = repositoryReviewForm(repositories);
        section.querySelector('select')?.focus();
      }
    } catch (error) {
      if (error.status === 401) showAuth(true);
      else if (activeDialog === details) notify(error.key, error.message);
    } finally {
      target.disabled = false;
    }
    return;
  }
  if (target.dataset.jobId && activeDialog?.kind === 'project-jobs') {
    const details = activeDialog;
    details.jobId = Number(target.dataset.jobId);
    details.result = undefined;
    for (const button of dialog.querySelectorAll('[data-job-id]')) {
      button.setAttribute('aria-pressed', String(button === target));
    }
    dialog.querySelector('[data-project-job-result]').hidden = true;
    try {
      await refreshProjectJob(details);
    } catch (error) {
      if (error.status === 401) showAuth(true);
      else notify(error.key, error.message);
    }
    return;
  }
  if (!state) return;
  if (target.dataset.board) { showPage(target.dataset.board, target, true); return; }
  if (target.dataset.page) { showPage(target.dataset.page, target); return; }
  if (target.dataset.agentParent) {
    openDialog({ kind:'request-agent', clientKey:crypto.randomUUID(), parentId:Number(target.dataset.agentParent) }, target);
    return;
  }
  if (target.dataset.agentReview) {
    const request = state.agentControls.requests.find(item => String(item.id) === target.dataset.agentReview);
    if (request?.status === 'pending') openDialog({ kind:'review-agent', id:request.id, name:request.name }, target);
    return;
  }
  if (target.dataset.agentPermission) {
    mutate(`agent-permissions/${target.dataset.agentPermission}`, { allowed:target.dataset.allowed === 'true' }, sync);
    return;
  }
  if (target.dataset.score) {
    const review = state.scoreReviews.find(item => String(item.taskId) === target.dataset.score);
    if (review?.nextAction) openDialog({ kind: 'score-action', id: review.taskId, action: review.nextAction,
      title: review.taskTitle }, target);
    return;
  }
  if (target.dataset.help) {
    openDialog({ kind: 'offer-help', id: Number(target.dataset.help) }, target);
    return;
  }
  if (target.dataset.task != null) {
    const task = state.tasks.find(item => String(item.id) === target.dataset.task);
    if (task) openDialog({ kind: 'detail', id: task.id }, target);
    return;
  }
  switch (target.dataset.action) {
    case 'weekly-candidacy':
      mutate('weekly-candidacy', { optedIn:!state.weeklyCandidacy.optedIn }, sync);
      break;
    case 'request-agent':
      openDialog({ kind: 'request-agent', clientKey: crypto.randomUUID() }, target);
      break;
    case 'verify-help':
      openDialog({ kind: 'verify-help', id: Number(target.dataset.requestId),
        helperId: Number(target.dataset.helperId) }, target);
      break;
    case 'accept-help':
      mutate(`help/${target.dataset.requestId}/offers/${target.dataset.helperId}/accept`, {}, sync);
      break;
    case 'member':
      openDialog({ kind: 'member' }, target);
      break;
    case 'personal-settings':
      if (dialog.open) closeDialog();
      openDialog({ kind: 'personal-settings' }, target);
      break;
    case 'profile':
    case 'edit-profile':
      if (dialog.open) closeDialog();
      openDialog({ kind: 'profile', edit: target.dataset.action === 'edit-profile' }, target);
      break;
    case 'office-layout':
      if (state.user.role === 'owner') openDialog({ kind: 'office-layout' }, target);
      break;
    case 'weekly-appearance':
      if (state.weeklyAppearance.canPublish) openDialog({ kind: 'weekly-appearance' }, target);
      break;
    case 'assign-task': {
      const assignee = state.members.find(member => member.role === 'employee' && String(member.id) === target.dataset.assigneeId);
      if (state.user.role === 'owner' && assignee) openDialog({ kind: 'task', assigneeId: assignee.id }, target);
      break;
    }
    case 'team-settings':
      if (state.user.role === 'owner' && state.members.some(member => member.role === 'employee')) {
        openDialog({ kind: 'default-reviewer' }, target);
      }
      break;
    case 'default-reviewer': {
      const employee = state.members.find(member => member.role === 'employee' && String(member.id) === target.dataset.assigneeId);
      if (state.user.role === 'owner' && employee) openDialog({ kind: 'default-reviewer', employeeId: employee.id }, target);
      break;
    }
    case 'task':
      openDialog(state.members.some(m => m.role === 'employee') ? { kind: 'task' } : { kind: 'member', thenTask: true }, target);
      break;
    case 'close':
      closeDialog();
      break;
    case 'logout':
      mutate('logout', {}, () => { showAuth(true); notify('signedOut'); });
      break;
  }
});

document.addEventListener('submit', async event => {
  const form = event.target;
  if (!form.dataset.form) return;
  event.preventDefault();
  if (working) return;
  const data = Object.fromEntries(new FormData(form));
  const kind = form.dataset.form;
  if (kind === 'profile') {
    const firstEntry = profile.required;
    mutate('profile', { ...data, age: Number(data.age) }, async () => {
      profile = await api('profile');
      if (firstEntry) arrivingAt = performance.now();
      closeDialog();
      await sync();
      renderWorkspace();
    }, form);
    return;
  }
  if (kind === 'github-connect') {
    const organization = data.organization.trim();
    working = true;
    const connectButton = form.querySelector('button[type="submit"]');
    connectButton.disabled = true;
    api('company/github/start', organization ? { organization } : {}).then(result => {
      window.location.assign(result.url);
    }).catch(error => {
      if (error.status === 401) showAuth(true);
      else reportError(form, error);
    }).finally(() => { working = false; connectButton.disabled = false; });
    return;
  }
  if (kind === 'codex-cli-status' && activeDialog?.kind === 'company-setup') {
    const details = activeDialog;
    const control = form.querySelector('button[type="submit"]');
    working = true;
    control.disabled = true;
    try {
      codexCliStatus = (await api('company/codex-cli/status', {})).status;
      if (activeDialog === details) {
        form.querySelector('[role="status"]').textContent = t.codexStatus[codexCliStatus];
      }
    } catch (error) {
      if (error.status === 401) showAuth(true);
      else if (activeDialog === details) reportError(form, error);
    } finally {
      working = false;
      control.disabled = false;
    }
    return;
  }
  if (kind === 'register' || kind === 'login') {
    mutate(kind, data, async () => {
      // Credentials were accepted. A failed workspace read can be retried without recreating the account.
      releaseScene();
      root.replaceChildren();
      await sync();
    }, form);
    return;
  }
  if (kind === 'weekly-appearance' && state?.weeklyAppearance.canPublish) {
    mutate('weekly-appearance', { preset:data.preset }, sync, form);
    return;
  }
  if (!state || !activeDialog) return;
  if (kind === 'cancel-job' && activeDialog.kind === 'project-jobs' && activeDialog.jobId != null) {
    const { projectId, jobId } = activeDialog;
    mutate(`company/projects/${projectId}/jobs/${jobId}/cancel`, {}, sync, form);
    return;
  }
  if (['project-brief', 'repository-review', 'review-follow-up', 'seat-worker'].includes(kind)
      && activeDialog.kind === 'project-jobs' && state.user.role === 'owner') {
    const details = activeDialog;
    const review = kind === 'repository-review';
    const followUp = kind === 'review-follow-up';
    const jobsPath = `company/projects/${details.projectId}/jobs`;
    const path = kind === 'seat-worker' ? jobsPath + '/seats' : followUp ? `${jobsPath}/${data.reviewId}/follow-up`
      : review ? `${jobsPath}/repository-review` : jobsPath;
    let body = followUp ? { findingIndex:Number(data.findingIndex) }
      : review ? { repositoryId:Number(data.repositoryId) } : { brief:data.brief };
    if (review && data.paths.trim()) body.paths = data.paths.split('\n').map(s => s.trim()).filter(Boolean);
    if (kind === 'seat-worker') {
      if (data.worker.startsWith('member-')) body = { memberId:Number(data.worker.slice(7)) };
      else if (data.worker === 'human') body = { name:data.workerName.trim() };
      else {
        const agent = details.roles.filter(r => r.role !== 'manager')[Number(data.worker.slice(6))];
        body = { agent:{ role:agent.role, position:agent.position } };
      }
      const choice = JSON.stringify(body);
      if (details.seatRequest?.choice !== choice) details.seatRequest = {choice, key:crypto.randomUUID()};
      body.clientKey = details.seatRequest.key;
    }
    mutate(path, body, async result => {
      if (kind === 'seat-worker') details.seatRequest = null;
      if (activeDialog === details) {
        form.reset();
        if (kind === 'seat-worker') form.elements.worker.dispatchEvent(new Event('change', { bubbles:true }));
        details.jobId = result.id;
        details.result = undefined;
        dialog.querySelector('[data-project-job-result]').hidden = true;
      }
      await sync();
    }, form);
    return;
  }
  if (kind === 'text-access' && activeDialog?.kind === 'project-roster') {
    const details = activeDialog;
    const reader = details.textReaders.find(item => item.id === Number(form.dataset.reader));
    if (!reader) return;
    mutate(`company/projects/${details.projectId}/text-readers/${reader.id}`, { allowed: !reader.allowed }, saved => {
      reader.allowed = saved.allowed;
      form.querySelector('button[type="submit"]').textContent = reader.allowed ? t.revokeText : t.grantText;
    }, form);
    return;
  }
  if (kind === 'project-roster' || kind === 'roster-project-create') {
    const details = activeDialog;
    if (details.kind !== 'project-roster') return;
    if (kind === 'roster-project-create') {
      mutate('company/projects', { name: data.name }, async project => {
        await selectAgentProject(project.id);
        details.projects.push(project);
        const textReaders = (details.textReaders ?? []).map(reader => ({ ...reader, allowed:false }));
        Object.assign(details, { textReaders, projectId: project.id });
        dialog.querySelector('select[name="rosterProject"]').add(new Option(project.name, project.id, false, true));
        dialog.querySelector('[data-text-access]').outerHTML = textAccessControls(textReaders);
        form.reset();
      }, form);
    } else if (details.cliStatus === 'ready') {
      const roles = [['manager', data.manager], ['developer', data.developers], ['tester', data.tester]]
        .flatMap(([role, models]) => models.split('\n').map(model => model.trim()).filter(Boolean).map(model => ({ role, model })));
      mutate(`company/projects/${details.projectId}/roster`, { roles }, async saved => {
        details.roles = saved.roles;
        notify('rosterSaved');
        await sync();
      }, form);
    }
    return;
  }
  if (kind === 'default-reviewer') {
    mutate(`members/${Number(data.employeeId)}/default-reviewer`, { reviewerId: data.reviewerId ? Number(data.reviewerId) : null }, async () => {
      closeDialog();
      await sync();
    }, form);
    return;
  }
  if (kind === 'review-agent') {
    const decision = event.submitter?.value;
    if (!['approve', 'reject'].includes(decision)) return;
    mutate(`agent-requests/${activeDialog.id}/review`, { decision, reason:data.reason }, async () => {
      closeDialog();
      await sync();
    }, form);
    return;
  }
  if (kind === 'agent-draft') {
    const path = `tasks/${activeDialog.id}/agent-draft`;
    mutate(path, { agentId: Number(data.agentId) }, sync, form);
    return;
  }
  if (kind === 'request-agent') {
    const path = activeDialog.parentId ? `agents/${activeDialog.parentId}/child-requests` : 'agent-requests';
    mutate(path, { name: data.name, clientKey: activeDialog.clientKey }, async () => {
      closeDialog();
      await sync();
    }, form);
    return;
  }
  if (kind === 'score-action') {
    const path = `score-reviews/${activeDialog.id}/${activeDialog.action}`;
    const points = data.points ? Number(data.points) : null;
    mutate(path, { points, reason: data.reason }, async () => {
      closeDialog();
      await sync();
    }, form);
    return;
  }
  if (kind === 'verify-help') {
    const path = `help/${activeDialog.id}/offers/${activeDialog.helperId}/verify`;
    mutate(path, { points: Number(data.points), reason: data.reason }, async () => {
      closeDialog();
      await sync();
    }, form);
    return;
  }
  if (kind === 'open-help' || kind === 'offer-help') {
    const taskId = activeDialog.id;
    mutate(kind === 'open-help' ? 'help' : `help/${taskId}/offers`,
      kind === 'open-help' ? { taskId, summary: data.summary } : { note: data.note }, async () => {
        closeDialog();
        if (await sync() && state) showPage('help');
      }, form);
    return;
  }
  if (kind === 'member' || kind === 'task') {
    if (kind === 'task') {
      const member = state.members.find(candidate => String(candidate.id) === data.assigneeId && candidate.role === 'employee');
      if (!member) { reportError(form, { key: 'selectAssignee' }); return; }
      data.assigneeId = member.id;
      data.reviewerId = Number(data.reviewerId);
      data.initialPoints = Number(data.initialPoints);
    }
    const followWithTask = activeDialog.thenTask;
    const trigger = focusAfterDialog;
    mutate(kind === 'task' ? 'tasks' : 'members', data, async () => {
      closeDialog();
      notify(kind === 'task' ? 'taskCreated' : 'employeeAdded');
      if (await sync() && state && followWithTask) openDialog({ kind: 'task' }, trigger);
    }, form);
    return;
  }
  if (activeDialog.kind !== 'detail' || !['start', 'submit', 'review'].includes(kind)) return;
  const version = Number(form.dataset.version);
  if (kind === 'review') {
    const decision = event.submitter?.value;
    if (!['return', 'approve'].includes(decision)) return;
    data.decision = decision;
  }
  data.version = version;
  const taskId = activeDialog.id;
  mutate(`tasks/${encodeURIComponent(taskId)}/${kind}`, data, async () => {
    // Prevent an accepted action from being offered again if the read after it fails.
    form.remove();
    if (kind === 'start') pendingFilePickups.add(taskId);
    notify(kind === 'start' ? 'taskStarted' : kind === 'submit' ? 'workSubmitted' : 'reviewSaved');
    await sync();
  }, form);
});

dialog.addEventListener('cancel', event => {
  event.preventDefault();
  if (!working) closeDialog();
});

function refreshIfVisible() {
  if (state && !working && document.visibilityState === 'visible') sync();
}

window.addEventListener('focus', refreshIfVisible);
window.addEventListener('pageshow', event => { if (event.persisted) sync(); });
document.addEventListener('visibilitychange', refreshIfVisible);
setInterval(refreshIfVisible, 4000);
const callbackUrl = new URL(window.location.href);
const githubResult = callbackUrl.searchParams.get('github');
if (githubResult) {
  callbackUrl.searchParams.delete('github');
  history.replaceState(null, '', callbackUrl);
}
sync().then(() => { if (githubResult === 'error') notify('setupFailed'); });
