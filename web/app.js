import './app.css';
import { mountOffice } from './office.js';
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
};

let state = null;
let page = 'office';
let authMode = 'register';
let activeDialog = null;
let releaseOffice;
let requestNumber = 0;
let working = false;
let toastTimer;
let focusAfterDialog;
let connectionError;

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

function releaseScene() {
  releaseOffice?.();
  releaseOffice = undefined;
}

function startScene(members) {
  const stage = root.querySelector('.office-canvas');
  if (stage) releaseOffice = mountOffice(stage, members);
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
        ${field('username', t.username, 'text', 'autocomplete="username" autocapitalize="none" spellcheck="false"', t.yourUsername)}
        ${field('password', t.password, 'password', register ? 'autocomplete="new-password" minlength="8"' : 'autocomplete="current-password"', register ? t.minPassword : t.yourPassword)}
        <p class="form-message" role="alert" hidden></p>
        ${submit(`${register ? t.registerSubmit : t.loginSubmit} ${icon('arrow')}`, 'primary full')}
      </form></div></section></main>`;
  startScene([{ id: 'preview', name: t.owner, role: 'owner' }]);
}

function memberRow(member) {
  return `<li class="person-row">${avatar(member)}<div class="person-info"><strong>${html(member.name)}</strong><small>${roleName(member)}</small></div>${member.id === state.user.id ? `<span class="you-tag">${t.you}</span>` : ''}</li>`;
}

function panelTitle(symbol, title, count) {
  return `<div class="panel-title"><span class="section-icon">${icon(symbol)}</span><h2>${title}</h2>${count != null ? `<span class="count">${count}</span>` : ''}</div>`;
}

function teamPanel() {
  const members = state.members;
  return `<section class="panel team-panel"><header class="panel-heading">${panelTitle('team', t.projectTeam, members.length)}</header>
    <ul class="team-list">${members.map(memberRow).join('')}</ul></section>`;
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

function taskPanel() {
  const tasks = state.tasks;
  const owner = state.user.role === 'owner';
  const emptyMessage = owner ? (state.members.some(m => m.role === 'employee') ? t.assignFirstTask : t.addFirstEmployee) : t.employeeTasks;
  return `<section class="panel task-panel"><header class="panel-heading">${panelTitle('tasks', t.projectTasks, tasks.length)}
    ${page === 'office' && tasks.length ? `<button type="button" class="text-button" data-page="tasks">${t.allTasks} ${icon('arrow')}</button>` : ''}</header>
    ${tasks.length ? `<div class="task-list">${(page === 'office' ? tasks.slice(0, 4) : tasks).map(taskRow).join('')}</div>` :
      `<div class="empty-state"><span class="empty-icon">${icon('tasks')}</span><div><strong>${t.noTasks}</strong><p>${emptyMessage}</p></div></div>`}</section>`;
}

function officePanel() {
  const employees = state.members.filter(member => member.role === 'employee').length;
  return `<section class="panel office-panel"><header class="panel-heading">${panelTitle('building', t.headquarters)}
    <span class="floor-tag">${t.oneFloor}</span></header>
    <div class="office-stage"><div class="office-canvas"></div></div>
    <footer class="office-footer"><span class="legend owner">${t.owner}</span>${employees ? `<span class="legend employee">${t.employee}</span>` : ''}
    <span class="desk-count">${t.deskCount(1 + Math.min(employees, 6))}</span></footer></section>`;
}

function actions() {
  if (state.user.role !== 'owner') return '';
  const memberBtn = button('member', t.addEmployee, 'member', page === 'team' ? 'primary' : 'secondary');
  const taskBtn = button('task', t.createTask, 'plus', 'primary');
  return `<div class="actions">${page !== 'tasks' ? memberBtn : ''}${page !== 'team' ? taskBtn : ''}</div>`;
}

function renderWorkspace() {
  releaseScene();
  const user = state.user;
  const pages = t.pages;
  const subtitle = {
    office: t.officeIntro,
    tasks: user.role === 'owner' ? t.ownerTasksIntro : t.employeeTasksIntro,
    team: t.teamIntro,
  };
  document.title = `${pages[page]} · ${state.company.name} · Artificial Company`;
  root.innerHTML = `<div class="app-shell">
    <aside class="sidebar">${brand()}
      <div class="company-block"><span class="company-glyph">${icon('building')}</span><div class="company-info"><small>${t.company}</small><strong>${html(state.company.name)}</strong></div></div>
      <nav class="side-nav" aria-label="${t.workspace}">${Object.entries(pages).map(([id, label]) =>
        `<button type="button" data-page="${id}" class="nav-item ${id === page ? 'is-active' : ''}" ${id === page ? 'aria-current="page"' : ''}>${icon(id)}<span>${label}</span></button>`).join('')}</nav>
      <div class="sidebar-user">${avatar(user)}<div class="user-meta"><strong>${html(user.name)}</strong><small>${roleName(user)}</small></div>
        <button type="button" data-action="logout" class="icon-button" title="${t.signOut}" aria-label="${t.signOut}">${icon('logout')}</button></div>
    </aside>
    <main class="workspace"><header class="topbar"><div class="breadcrumb"><span>${t.workspace}</span>${icon('chevron')}<strong>${pages[page]}</strong></div>
      <span class="project-tag">${icon('folder')} ${html(state.project.name)}</span>${languagePicker()}</header>
      <div class="page-body"><header class="page-heading"><div><p class="eyebrow">${html(state.company.name)}</p><h1>${pages[page]}</h1><p class="muted">${subtitle[page]}</p></div>${actions()}</header>
      ${page === 'office' ? `<div class="dashboard-grid">${officePanel()}${teamPanel()}</div>${taskPanel()}` : page === 'team' ? teamPanel() : taskPanel()}
      </div></main></div>`;
  if (page === 'office') startScene(state.members);
}

function dialogHeader(title, subtitle = '') {
  return `<header class="modal-header"><div><h2 id="dialog-title">${html(title)}</h2>${subtitle ? `<p>${html(subtitle)}</p>` : ''}</div>
    ${languagePicker('dialog-language-select')}
    <button type="button" class="icon-button" aria-label="${t.close}" data-action="close">${icon('close')}</button></header>`;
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
    ${field('username', t.username, 'text', 'autocomplete="off" autocapitalize="none" spellcheck="false"')}
    ${field('password', t.password, 'password', 'autocomplete="new-password" minlength="8" maxlength="128"', t.minPassword)}
    ${formMessage()}${formFooter(t.employeeSubmit)}</form>`;
}

function taskDialog() {
  const employees = state.members.filter(member => member.role === 'employee');
  return `${dialogHeader(t.createTask, state.project.name)}
    <form class="modal-body form-stack" data-form="task">
      ${field('title', t.taskTitle, 'text', 'autocomplete="off"')}
      ${longField('description', t.description, t.describeTask, false)}
      <div class="form-grid two"><label class="field"><span>${t.assignee}</span><select name="assigneeId" required>
        ${employees.map(member => `<option value="${html(member.id)}">${html(member.name)}</option>`).join('')}
      </select></label>${field('dueDate', t.dueDate, 'date')}</div>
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

function taskDetail(task) {
  const assignee = state.members.find(member => member.id === task.assigneeId);
  const canSubmit = state.user.role === 'employee' && task.assigneeId === state.user.id && ['assigned', 'returned'].includes(task.status);
  const canReview = state.user.role === 'owner' && task.status === 'submitted';
  let form = '';
  if (canSubmit) {
    form = `<form class="form-stack detail-action" data-form="submit" data-version="${task.version}">
      ${longField('evidence', t.evidence, t.describeEvidence)}
      ${formMessage()}<div class="modal-footer">${submit(t.submitWork)}</div></form>`;
  } else if (canReview) {
    form = `<form class="form-stack detail-action" data-form="review" data-version="${task.version}">
      ${longField('reason', t.reviewNotes, t.describeReview)}
      ${formMessage()}<div class="modal-footer">${submit(t.requestChanges, 'secondary', 'name="decision" value="return"')}${submit(t.approve, 'primary', 'name="decision" value="approve"')}</div></form>`;
  }
  return `${dialogHeader(task.title, state.project.name)}<div class="modal-body task-detail">
    <div class="detail-meta">${statusBadge(task.status)}<span>${icon('team')} ${html(assignee?.name)}</span><span>${icon('clock')} ${html(dueText(task.dueDate))}</span></div>
    ${task.description ? `<section class="detail-section"><h3>${t.description}</h3><p class="task-description">${html(task.description)}</p></section>` : ''}
    ${timeline(task)}${form}</div>`;
}

function renderDetail(task) {
  const textarea = dialog.querySelector('textarea');
  const draft = textarea?.value;
  const hadFocus = document.activeElement === textarea;
  const selectionStart = textarea?.selectionStart;
  const selectionEnd = textarea?.selectionEnd;
  const scroll = dialog.scrollTop;
  dialog.innerHTML = taskDetail(task);
  const updated = dialog.querySelector('textarea');
  if (draft && updated?.name === textarea.name) {
    updated.value = draft;
    const message = dialog.querySelector('.form-message');
    message.hidden = false;
    message.dataset.messageKey = 'taskUpdated';
    message.textContent = t.taskUpdated;
  }
  if (hadFocus && updated) {
    updated.focus({ preventScroll: true });
    updated.setSelectionRange(selectionStart, selectionEnd);
  }
  dialog.scrollTop = scroll;
}

function renderDialog(details) {
  const task = details.kind === 'detail' ? state.tasks.find(item => item.id === details.id) : null;
  dialog.innerHTML = details.kind === 'member' ? memberDialog() : details.kind === 'task' ? taskDialog() : taskDetail(task);
}

function openDialog(details, trigger) {
  focusAfterDialog = trigger;
  activeDialog = details;
  renderDialog(details);
  dialog.showModal();
  if (details.kind !== 'detail') dialog.querySelector('input')?.focus();
}

function matchingButton(container, original) {
  if (!original?.dataset) return null;
  for (const key of ['task', 'action', 'page', 'auth']) {
    if (original.dataset[key] === undefined) continue;
    const buttons = container.querySelectorAll(`button[data-${key}]`);
    return Array.from(buttons).find(button => button.dataset[key] === original.dataset[key]);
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
  if (previous && (previous.user.id !== next.user.id || previous.company.id !== next.company.id)) {
    closeDialog();
    page = 'office';
  }
  const focused = document.activeElement;
  state = next;
  renderWorkspace();
  if (activeDialog?.kind === 'detail') {
    const current = next.tasks.find(item => item.id === activeDialog.id);
    const previousTask = previous?.tasks.find(item => item.id === activeDialog.id);
    if (!current) closeDialog();
    else if (JSON.stringify(current) !== JSON.stringify(previousTask)) renderDetail(current);
  } else if (activeDialog?.kind === 'task') {
    // The form stays mounted so a background refresh keeps unfinished fields.
    const select = dialog.querySelector('select[name="assigneeId"]');
    const selected = select.value;
    select.replaceChildren(...next.members.filter(member => member.role === 'employee').map(member => new Option(member.name, member.id)));
    if (Array.from(select.options).some(option => option.value === selected)) select.value = selected;
  } else if (!dialog.open && !focused?.isConnected) {
    matchingButton(root, focused)?.focus({ preventScroll: true });
  }
}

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
    if (!result?.error) error.key = 'serverError';
    error.status = response.status;
    throw error;
  }
  return result;
}

function showAuth(login = false) {
  if (dialog.open) closeDialog();
  state = null;
  page = 'office';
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
    const next = await api('state');
    if (ticket === requestNumber) applyState(next);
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

function reportError(form, error) {
  const output = form?.querySelector('.form-message');
  if (output?.isConnected) {
    setMessage(output, error.key, error.message);
    output.hidden = false;
  } else {
    notify(error.key, error.message);
  }
}

async function mutate(path, body, completed, form) {
  if (working) return;
  working = true;
  ++requestNumber;
  const controls = [...(form || root).querySelectorAll('button[type="submit"], button[data-action="logout"]')];
  controls.forEach(control => { control.disabled = true; });
  document.querySelectorAll('[data-language]').forEach(control => { control.disabled = true; });
  const output = form?.querySelector('.form-message');
  if (output) output.hidden = true;
  try {
    await api(path, body);
    await completed();
  } catch (error) {
    if (state && error.status === 401) {
      showAuth(true);
      notify('sessionExpired');
    } else {
      if (error.status === 409 && state) await sync();
      reportError(form?.isConnected ? form : dialog.querySelector('form'), error);
    }
  } finally {
    working = false;
    controls.forEach(control => { control.disabled = false; });
    document.querySelectorAll('[data-language]').forEach(control => { control.disabled = false; });
  }
}

function showPage(id, trigger) {
  if (!Object.hasOwn(t.pages, id)) return;
  page = id;
  renderWorkspace();
  matchingButton(root, trigger)?.focus({ preventScroll: true });
  window.scrollTo({ top: 0 });
}

function changeLanguage(control) {
  const container = activeDialog ? dialog : root;
  const previousForm = container.querySelector('form');
  const scroll = dialog.scrollTop;
  selectLanguage(control.value);
  document.documentElement.lang = language;
  if (state) renderWorkspace();
  else if (root.querySelector('.connection-error')) {
    renderConnectionError(connectionError.key ? connectionError : { key: 'serverError' });
  } else renderAuth();
  if (activeDialog) renderDialog(activeDialog);

  const form = container.querySelector('form');
  if (previousForm && form) {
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
  } else if (!previousForm && activeDialog?.kind === 'detail') {
    // A successful submission may still be waiting for a fresh task state.
    form?.remove();
  }
  if (feedback.textContent) {
    setMessage(feedback, feedback.dataset.messageKey);
    if (!feedback.textContent) feedback.className = '';
  }
  container.querySelector('[data-language]')?.focus({ preventScroll: true });
  if (activeDialog) dialog.scrollTop = scroll;
}

document.addEventListener('change', event => {
  if (event.target.matches('[data-language]') && !working) changeLanguage(event.target);
});

// Native validation bubbles otherwise use the browser's own language.
document.addEventListener('invalid', event => {
  const field = event.target;
  if (!field.form?.dataset.form) return;
  const validity = field.validity;
  if (validity.badInput) field.setCustomValidity(t.invalidDate);
  else if (validity.valueMissing) field.setCustomValidity(t.requiredField);
  else if (validity.tooShort) field.setCustomValidity(t.tooShort(field.minLength));
}, true);
document.addEventListener('input', event => {
  if (event.target.form?.dataset.form) event.target.setCustomValidity('');
});

document.addEventListener('click', event => {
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
  if (!state) return;
  if (target.dataset.page) { showPage(target.dataset.page, target); return; }
  if (target.dataset.task != null) {
    const task = state.tasks.find(item => String(item.id) === target.dataset.task);
    if (task) openDialog({ kind: 'detail', id: task.id }, target);
    return;
  }
  switch (target.dataset.action) {
    case 'member':
      openDialog({ kind: 'member' }, target);
      break;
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

document.addEventListener('submit', event => {
  const form = event.target;
  if (!form.dataset.form) return;
  event.preventDefault();
  if (working) return;
  const data = Object.fromEntries(new FormData(form));
  const kind = form.dataset.form;
  if (kind === 'register' || kind === 'login') {
    mutate(kind, data, async () => {
      // Credentials were accepted. A failed workspace read can be retried without recreating the account.
      releaseScene();
      root.replaceChildren();
      await sync();
    }, form);
    return;
  }
  if (!state || !activeDialog) return;
  if (kind === 'member' || kind === 'task') {
    if (kind === 'task') {
      const member = state.members.find(candidate => String(candidate.id) === data.assigneeId && candidate.role === 'employee');
      if (!member) { reportError(form, { key: 'selectAssignee' }); return; }
      data.assigneeId = member.id;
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
  if (activeDialog.kind !== 'detail' || !['submit', 'review'].includes(kind)) return;
  const version = Number(form.dataset.version);
  if (kind === 'review') {
    const decision = event.submitter?.value;
    if (!['return', 'approve'].includes(decision)) return;
    data.decision = decision;
  }
  data.version = version;
  mutate(`tasks/${encodeURIComponent(activeDialog.id)}/${kind}`, data, async () => {
    // Prevent an accepted action from being offered again if the read after it fails.
    form.remove();
    notify(kind === 'submit' ? 'workSubmitted' : 'reviewSaved');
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
sync();
