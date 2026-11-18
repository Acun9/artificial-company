import './office.css';
import { officeDesks } from './office-layout.mjs';
import { officeFrame, paintOffice, project } from './office-illustration.js';
import { makeAvatarStudio } from './office-avatars.js';
import { roleName, t } from './language.js';

export function mountOffice(container, members) {
  const desks = officeDesks(members);
  const stage = document.createElement('div');
  stage.className = 'office-miniature';
  const canvas = document.createElement('canvas');
  canvas.setAttribute('role', 'img');
  const employeeCount = desks.filter(desk => desk.member.role === 'employee').length;
  const employeeLabel = employeeCount ? ' ' + t.employeeDesks(employeeCount) : '';
  canvas.setAttribute('aria-label', t.officeDescription + employeeLabel);
  const caption = document.createElement('span');
  caption.className = 'desk-caption';
  caption.hidden = true;
  caption.setAttribute('aria-hidden', 'true');
  stage.append(canvas,caption);
  container.appendChild(stage);
  const studio = makeAvatarStudio();
  const context = canvas.getContext('2d');
  const variations = new Map(desks.map((desk,index)=>[desk,index]));
  const controls = new Map();
  const events = new AbortController();
  const listen = (element, name, callback) => element.addEventListener(name,callback,{signal:events.signal});
  let frame, width, height, inspected, pinned;

  function draw() {
    if (!frame || !context) return;
    context.setTransform(canvas.width / width,0,0,canvas.height / height,0,0);
    context.clearRect(0,0,width,height);
    paintOffice(context,frame,desks,(ctx,desk,foot) => studio.draw(ctx,desk,foot,variations.get(desk),desk === inspected));
  }
  function positionCaption() {
    if (!inspected || !frame) return;
    const [x,y] = project(inspected.x,1.63,inspected.z-.41);
    const margin = caption.offsetWidth / 2 + 5;
    caption.style.left = Math.max(margin,Math.min(width-margin,frame.ox+x*frame.scale)) + 'px';
    caption.style.top = Math.max(caption.offsetHeight+4,frame.oy+y*frame.scale-3) + 'px';
  }
  function inspect(desk) {
    if (inspected === desk) return;
    inspected = desk;
    caption.hidden = !desk;
    if (desk) {
      caption.textContent = controls.get(desk).getAttribute('aria-label');
      positionCaption();
    }
    draw();
  }
  for (const desk of desks) {
    if (!desk.member.name) continue; // The anonymous sign-in preview has no member to inspect.
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'desk-person';
    button.setAttribute('aria-label', desk.member.name + ' · ' + roleName(desk.member));
    button.setAttribute('aria-pressed','false');
    stage.append(button);
    controls.set(desk,button);
    listen(button,'pointerenter',()=>inspect(desk));
    listen(button,'pointerleave',()=>inspect(pinned));
    listen(button,'focus',()=>inspect(desk));
    listen(button,'blur',()=>inspect(pinned));
    listen(button,'click',()=>{
      if (pinned) controls.get(pinned).setAttribute('aria-pressed','false');
      pinned = pinned === desk ? undefined : desk;
      button.setAttribute('aria-pressed',String(Boolean(pinned)));
      inspect(pinned);
    });
  }
  function dismiss() {
    if (pinned) controls.get(pinned).setAttribute('aria-pressed','false');
    pinned = undefined;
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
    for (const [desk,button] of controls) {
      const [x,y] = project(desk.x,.71,desk.z-.18);
      button.style.left = frame.ox+x*frame.scale+'px';
      button.style.top = frame.oy+y*frame.scale+'px';
      button.style.width = Math.max(24,.98*frame.scale)+'px';
      button.style.height = Math.max(25,1.42*frame.scale)+'px';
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
    studio.dispose();
    stage.remove();
  };
}
