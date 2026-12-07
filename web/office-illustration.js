import { agentDoor, employeeDesks, sharedTableSeats, chargingDock, waterDispenser, sharedAgentDesk, sharedTable } from './office-layout.mjs';

// Coordinates are in room units. Both renderers share this orthographic camera.
const angle = Math.PI * 0.16;
export const cameraBasis = {
  sin: Math.sin(angle), cos: Math.cos(angle),
  rise: 0.43, vertical: Math.sqrt(1 - 0.43 ** 2)
};
export function project(x, y, z) {
  const { sin, cos, rise, vertical } = cameraBasis;
  return [x * cos - z * sin, (x * sin + z * cos) * rise - y * vertical];
}

const W = 11, D = 6.8, H = 2.48;
const trim = ['#50645a', '#354f49', '#2d423c'];
const oak = ['#cd9e72', '#af7956', '#906047'];
const darkWood = ['#aa7954', '#875b41', '#704b39'];
const brass = ['#e4bd72', '#b2874b', '#946a3d'];
const porcelain = ['#f3e9cf', '#d8c8a8', '#b5a98f'];
const steel = ['#647573', '#475b5a', '#374a49'];
const depth = (x, z) => x * cameraBasis.sin + z * cameraBasis.cos;
const noise = i => { const n = Math.sin(i * 127.1 + 311.7) * 43758.5453; return n - Math.floor(n); };

export function officeFrame(width, height) {
  const minX = -3.8, maxX = 10.23, minY = -2.60, maxY = 5.42;
  const scale = Math.min(width / (maxX - minX), height / (maxY - minY));
  return { scale, ox: (width - (maxX + minX) * scale) / 2, oy: (height - (maxY + minY) * scale) / 2 };
}

const seatingThemes = {
  classic: { sofa:['#bd7453','#a65f46','#90523d'], cushion:['#dc9a72','#c8825d','#b46e4f'],
    seam:'#e9aa7c', rug:['#b4ae88','#ddd1ac'] },
  garden: { sofa:['#577b5d','#466950','#385843'], cushion:['#a2b888','#849e74','#69865c'],
    seam:'#bccd9d', rug:['#c9c7a4','#e5d8b4'] },
  evening: { sofa:['#665874','#534963','#443a52'], cushion:['#a590ad','#88778f','#716180'],
    seam:'#bea9c3', rug:['#918aa4','#beb3c3'] },
};

export function paintOffice(ctx, frame, desks, avatar, preset, waitingFiles = 0, setupOffice = false, animationTime = 0, tableSeats = []) {
  const seating = seatingThemes[preset] || seatingThemes.classic;
  ctx.save();
  ctx.translate(frame.ox, frame.oy);
  ctx.scale(frame.scale, frame.scale);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  function path(points) {
    ctx.beginPath();
    points.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
  }
  function shape(points, color, outline) {
    path(points);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    if (outline) {
      ctx.strokeStyle = outline;
      ctx.lineWidth = 0.013;
      ctx.stroke();
    }
  }
  function edge(a, b, color, thick = .018) {
    path([project(...a), project(...b)]);
    ctx.strokeStyle = color;
    ctx.lineWidth = thick;
    ctx.stroke();
  }
  function ground(x, z, w, d, color, y = 0) {
    shape([[x,y,z],[x+w,y,z],[x+w,y,z+d],[x,y,z+d]].map(p => project(...p)), color);
  }
  function box(x, y, z, w, h, d, palette) {
    const x2 = x+w, y2 = y+h, z2 = z+d;
    shape([[x2,y,z],[x2,y,z2],[x2,y2,z2],[x2,y2,z]].map(p=>project(...p)), palette[2]);
    shape([[x,y,z2],[x2,y,z2],[x2,y2,z2],[x,y2,z2]].map(p=>project(...p)), palette[1]);
    ground(x,z,w,d,palette[0],y2);
  }
  // Use a local, upright drawing surface for glass, prints, and wall finishes.
  function wallPane(x, y, z, width, height, alongX, draw) {
    const [px, py] = project(x,y,z);
    const step = alongX ? project(1,0,0) : project(0,0,1);
    ctx.save();
    ctx.transform(step[0],step[1],0,cameraBasis.vertical,px,py);
    draw(width,height);
    ctx.restore();
  }
  function rect(x,y,w,h,color) { ctx.fillStyle=color; ctx.fillRect(x,y,w,h); }
  function oval(x,y,rx,ry,color) {
    ctx.beginPath();
    ctx.ellipse(x,y,rx,ry,0,0,2*Math.PI);
    ctx.fillStyle=color;
    ctx.fill();
  }
  function spot(x, y, z, rx, ry, color) {
    const p=project(x,y,z);
    oval(...p,rx,ry,color);
  }
  function cylinder(x,y,z,r,h,top,side,base=r) {
    const [cx,cy]=project(x,y+h,z);
    const bottom=project(x,y,z)[1];
    ctx.fillStyle=side;
    ctx.beginPath();
    ctx.moveTo(cx-r,cy);
    ctx.lineTo(cx-base,bottom);
    ctx.ellipse(cx,bottom,base,base*cameraBasis.rise,0,Math.PI,0,true);
    ctx.lineTo(cx+r,cy);
    ctx.closePath();
    ctx.fill();
    oval(cx,cy,r,r*cameraBasis.rise,top);
  }
  function shadow(x,z,w,d,alpha=.12) {
    spot(x,.004,z,w,d,'rgba(65,48,31,'+alpha+')');
  }
  function windowUnit(x,w,seed) {
    const top=2.27, h=1.62;
    wallPane(x,top,.065,w,h,true,(ww,hh)=>{
      rect(0,0,ww,hh,'#3f5753');
      const inset=.078;
      ctx.save(); ctx.beginPath(); ctx.rect(inset,inset,ww-2*inset,hh-2*inset); ctx.clip();
      const sky=ctx.createLinearGradient(0,0,0,hh);
      sky.addColorStop(0,'#adcac6'); sky.addColorStop(.54,'#e3ddbf'); sky.addColorStop(1,'#ecbb8e');
      rect(0,0,ww,hh,sky);
      for(let row=0;row<2;row++) {
        let xx=-.08;
        for(let i=0;xx<ww;i++){
          const n=noise(i+seed+row*19), bw=.13+n*.37;
          const roof=hh*(row===0?.39:.63)+noise(i+seed+13)*.32;
          rect(xx,roof,bw,hh-roof,row===0?'#acbaba':'#b8aaa0');
          if(row===1) for(let j=roof+.09;j<hh;j+=.15) for(let k=xx+.055;k<xx+bw-.03;k+=.13) rect(k,j,.05,.064,'#dad2b6');
          xx+=bw+.035;
        }
      }
      shape([[.12,0],[.36,0],[.97,hh],[.59,hh]],'rgba(255,255,242,.20)');
      shape([[ww*.7,0],[ww*.77,0],[ww,hh*.6],[ww,hh*.85]],'rgba(255,255,246,.19)');
      ctx.restore();
      rect(ww/2-.023,0,.046,hh,'#526961');
      rect(0,hh*.44,ww,.045,'#64766a');
      rect(inset,inset,ww-2*inset,.025,'#c0cab8');
    });
    box(x-.055,top-h-.06,.035,w+.11,.08,.23,['#e7cfaa','#ba9b7d','#a5876f']);
  }
  function poster(x,y,z,w,h,alongX,variant) {
    wallPane(x,y,z,w,h,alongX,()=>{
      rect(-.02,.025,w+.055,h+.035,'rgba(56,47,36,.19)');
      rect(0,0,w,h,'#755a43'); rect(.03,.03,w-.06,h-.06,'#d6b890');
      rect(.06,.06,w-.12,h-.12,'#f4e3c2');
      ctx.save(); ctx.beginPath(); ctx.rect(.11,.115,w-.22,h-.23); ctx.clip();
      if(variant===0) {
        rect(.11,.115,w-.22,h-.23,'#eac993');
        oval(w*.55,h*.40,w*.19,w*.19,'#c36d47');
        shape([[0,h*.78],[w*.41,h*.55],[w*.78,h*.71],[w,h*.59],[w,h],[0,h]],'#81917a');
        shape([[0,h*.82],[w*.58,h*.67],[w,h*.87],[w,h],[0,h]],'#426259');
      } else {
        rect(.11,.115,w-.22,h-.23,'#b3c4b0');
        oval(w*.55,h*.39,w*.27,w*.27,'#f0d597');
        shape([[0,h*.86],[w*.38,h*.49],[w,h*.95],[w,h],[0,h]],'#637e73');
      }
      ctx.restore();
    });
  }
  function plant(x,y,z,size,seed=0,light=false) {
    const [cx,cy]=project(x,y,z);
    ctx.save(); ctx.translate(cx,cy); ctx.scale(size,size);
    oval(.035,.015,.25,.087,'rgba(75,58,37,.18)');
    const pot=light?['#ded3b7','#b3a383','#f0e2c7']:['#c68158','#a56849','#dfa07a'];
    const potGradient=ctx.createLinearGradient(-.2,0,.2,0);
    potGradient.addColorStop(0,pot[2]);potGradient.addColorStop(.62,pot[0]);potGradient.addColorStop(1,pot[1]);
    shape([[-.18,-.32],[.18,-.32],[.139,-.025],[.09,.006],[-.08,.008],[-.14,-.019]],potGradient);
    oval(0,-.313,.186,.061,pot[2]); oval(0,-.32,.145,.041,'#6b664a');
    const greens=['#355e47','#4d7050','#688649','#8e9f57','#b0b96e','#648d66','#416d54'];
    for(let i=0;i<12;i++) {
      const tx=(noise(seed+i*5)-.5)*.96;
      const ty=-.57-noise(seed+i*11+19)*.78+.14*Math.abs(tx);
      const mx=tx*.47, my=-.4+(ty+.4)*.68;
      ctx.beginPath();ctx.moveTo(0,-.32);ctx.quadraticCurveTo(mx-.02,my+.05,tx,ty);
      ctx.lineWidth=.014;ctx.strokeStyle='#6d7749';ctx.stroke();
      const vx=tx-mx,vy=ty-my,sw=.32+noise(i+seed)*.17;
      ctx.beginPath();ctx.moveTo(mx,my);
      ctx.quadraticCurveTo(mx+vx*.55-vy*sw,my+vy*.55+vx*sw,tx,ty);
      ctx.quadraticCurveTo(mx+vx*.47+vy*sw,my+vy*.47-vx*sw,mx,my);
      ctx.fillStyle=greens[(i+seed)%greens.length];ctx.fill();
      ctx.beginPath();ctx.moveTo(mx,my);ctx.lineTo(tx,ty);ctx.strokeStyle='rgba(208,209,136,.28)';ctx.lineWidth=.008;ctx.stroke();
    }
    ctx.restore();
  }
  function rug(x,z,w,d,color,border) {
    ground(x+.045,z+.05,w,d,'rgba(79,57,40,.16)',.012);
    ground(x,z,w,d,border,.018); ground(x+.065,z+.065,w-.13,d-.13,color,.02);
    for(let i=.11;i<w;i+=.115) {
      edge([x+i,.02,z],[x+i,.02,z-.057],border,.018);
      edge([x+i,.02,z+d],[x+i,.02,z+d+.058],border,.018);
    }
    for(let i=.11;i<d-.08;i+=.1) edge([x+.10,.022,z+i],[x+w-.10,.022,z+i],'rgba(245,229,191,.13)',.011);
    for(const zz of [z+.14,z+d-.14]) edge([x+.135,.025,zz],[x+w-.135,.025,zz],border,.022);
  }
  function books(x,y,z,count,alongX,seed) {
    const palette=['#496f68','#c49055','#ac6752','#a8ad8e','#e3cf9f','#657683','#8a9a77'];
    for(let i=0;i<count;i++) {
      const h=.23+noise(seed+i)*.135;
      const xx=x+(alongX?i*.093:0), zz=z+(alongX?0:i*.093);
      const col=palette[(seed+i)%palette.length];
      box(xx,y,zz,alongX?.073:.23,h,alongX?.23:.073,['#ded4b7',col,col]);
      if(alongX) edge([xx+.012,y+h*.74,zz+.233],[xx+.06,y+h*.74,zz+.233],'#ddd0a5',.013);
      else edge([xx+.232,y+h*.74,zz+.009],[xx+.232,y+h*.74,zz+.065],'#ddd0a5',.013);
    }
  }
  function cabinet() {
    const x=2.2,z=.25;
    box(x+.04,.015,z+.03,3.03,.1,.59,darkWood);
    box(x,.11,z,3.12,.575,.65,['#a18260','#9c7a58','#826248']);
    for(let i=0;i<4;i++) {
      const xx=x+.035+i*.775;
      box(xx,.15,z+.648,.732,.48,.024,['#c5a178',i%2?'#b29570':'#bd9c75','#9e7e5d']);
      edge([xx+.295,.535,z+.678],[xx+.448,.535,z+.678],'#6d624b',.031);
    }
    box(x-.04,.69,z-.025,3.2,.079,.73,oak);
    books(x+.12,.77,z+.16,6,true,4);
    plant(x+2.62,.77,z+.39,.51,11,true);
    cylinder(x+1.45,.77,z+.36,.175,.05,'#b37c49','#916842');
    cylinder(x+1.45,.82,z+.36,.035,.235,'#dab47a','#9f804e');
    const [lx,ly]=project(x+1.45,1.115,z+.36);
    oval(lx,ly,.184,.151,'#e4ba7c');oval(lx-.014,ly-.014,.167,.137,'#ffe1a0');
  }
  function sofa() {
    const x=7.53,z=.39;
    const { sofa:base, cushion, seam } = seating;
    shadow(x+1.22,z+.69,1.21,.37);
    for(const xx of [x+.15,x+2.14]) for(const zz of [z+.1,z+.78]) box(xx,.02,zz,.1,.19,.11,darkWood);
    box(x,.18,z,2.40,.32,1.02,base);
    box(x+.095,.40,z,2.23,.59,.17,base);
    for(let i=0;i<2;i++) {
      const xx=x+.145+i*1.06;
      box(xx,.47,z+.105,1.025,.44,.195,cushion);
      box(xx,.47,z+.32,1.025,.13,.62,cushion);
      edge([xx+.055,.906,z+.306],[xx+.965,.906,z+.306],seam,.014);
    }
    for(const xx of [x,x+2.245]) box(xx,.44,z+.07,.155,.29,.91,base);
    box(x+1.78,.58,z+.32,.37,.32,.115,['#d5ceb1','#c0bda2','#b0a88d']);
  }
  function screen(x,y,z,blue=false) {
    box(x-.135,y,z-.06,.27,.029,.17,steel);
    box(x-.032,y+.027,z,.065,.14,.057,steel);
    box(x-.30,y+.15,z-.025,.6,.38,.055,['#5b6b68','#4a5c59','#2f4242']);
    wallPane(x-.275,y+.505,z+.034,.55,.322,true,(w,h)=>{
      const g=ctx.createLinearGradient(0,0,w,h);
      g.addColorStop(0,blue?'#8ab3b2':'#b9c9be');g.addColorStop(1,blue?'#568087':'#728d8d');
      rect(0,0,w,h,g);
      shape([[0,h],[0,h*.78],[w*.35,h*.39],[w*.72,h],[w*.99,h*.60],[w,h]],'#748f8a');
    });
  }
  function chair(x,z,facingBack=false) {
    shadow(x,z,.34,.104);
    for(const dx of [-.18,.18]) edge([x,.23,z],[x+dx,.09,z+.12], '#495451',.043);
    cylinder(x,.085,z,.043,.32,'#74776a','#555d55');
    box(x-.25,.39,z-.19,.5,.10,.40,steel);
    box(x-.23,.46,z+(facingBack?.15:-.23),.46,.39,.08,['#718484','#5d7373','#4a615f']);
  }
  function desktop(desk) {
    const {x,z}=desk, owner=desk.kind==='owner', manager=desk.kind==='manager';
    const w=owner?1.96:1.60, d=.79;
    for(const dx of [-w/2+.12,w/2-.15]) for(const dz of [.08,d-.15])
      box(x+dx,.04,z+dz,.088,.69,.087,owner?darkWood:steel);
    box(x-w/2+.065,.46,z+.09,w-.13,.19,.075,owner?darkWood:steel);
    const surface = owner ? oak : manager ? brass : ['#94b9c3','#5d8fa6','#4c798b'];
    box(x-w/2,.7,z,w,.096,d,surface);
    const sy=.797;
    if (desk.workingFiles) taskFiles(x + w / 2 - .42, sy, z + .20, desk.workingFiles);
    if (desk.projectColor) {
      ground(x-w/2+.03,z+.03,.28,d-.06,desk.projectColor,sy+.002);
    }
    screen(x+.085,sy,z+.32,desk.kind==='employee');
    box(x-.11,sy,z+.51,.38,.018,.117,steel);
    for(let i=0;i<6;i++) edge([x-.086+i*.057,sy+.021,z+.535],[x-.086+i*.057,sy+.021,z+.598],'#b1b8ae',.009);
    box(x-w/2+.09,sy,z+.38,.25,.034,.29,['#d6b682','#a98058','#aa8c68']);
    box(x-w/2+.112,sy+.034,z+.4,.21,.012,.25,['#e8d8b3','#c0ad8a','#c5b393']);
    cylinder(x+w/2-.19,sy,z+.52,.080,.128,'#ded8b4',owner?'#638378':'#d6b38e',.069);
    spot(x+w/2-.19,sy+.13,z+.52,.055,.022,'#75664d');
  }
  function taskFiles(x, y, z, count) {
    for (let index = 0; index < Math.min(count, 4); index++) {
      box(x, y + index * .038, z, .33, .035, .24, ['#f0d7a0', '#c49158', '#a46d3f']);
    }
  }
  function agentStation(station) {
    const { x, z } = station;
    const tick = station.job.status === 'running' ? Math.floor(animationTime / 200) : 0;
    shadow(x, z, .28, .30, .14);
    box(x - .25, .02, z - .26, .50, .72, .52, ['#cbd9d2', '#829d96', '#607b76']);
    wallPane(x + .251, .34, z - .18, .36, .32, false, (width, height) => {
      rect(0, 0, width, height, '#243f43');
      for (let row = 0; row < 3; row++) {
        rect(.05 + ((row + tick) % 2) * .08, .055 + row * .085, .035, .045, '#aee6cc');
        rect(.19 + ((row + tick + 1) % 2) * .06, .055 + row * .085, .035, .045, '#d5b66f');
      }
    });
    box(x - .18, .74, z - .18, .36, .06, .36, ['#8eaaa1', '#637f78', '#506b66']);
  }
  function glass(x,z,w,d) {
    const alongX=w>d, len=alongX?w:d, h=1.54;
    box(x,0,z,w,.13,d,trim);
    const ex=x+w,ez=z+d;
    shape([[x,.13,z],[ex,.13,ez],[ex,h,ez],[x,h,z]].map(p=>project(...p)),'rgba(155,187,175,.24)');
    for(let i=0;i<=2;i++){
      const t=i/2, xx=x+(alongX?len*t:0), zz=z+(alongX?0:len*t);
      box(xx,.13,zz,.045,h-.13,.045,trim);
    }
    box(x,h,z,w,.052,d,trim);
    edge([x,.34,z],[ex,.34,ez],'rgba(234,236,207,.65)',.025);
  }

  // Soft ambient shadow under the cutaway foundation.
  ground(.01,.10,W+.08,D+.10,'rgba(95,85,57,.08)',-.32);
  ground(.03,.045,W+.015,D+.07,'rgba(95,85,57,.11)',-.27);
  box(-.13,-.23,-.13,W+.26,.23,D+.26,['#bdab88','#ab9475','#918469']);
  box(-.1,-.11,-.10,W+.20,.105,D+.20,['#c6af8e','#bf9e78','#aa906e']);
  const wood=['#d9b88d','#dcbb90','#d6b286','#e1c097','#d9b588','#e0bd90','#d1af87','#e3c39a'];
  for(let iz=0;iz<16;iz++) {
    const plank=D/16, zz=iz*plank;
    let from=0;
    for(let i=0;from<W-.01;i++) {
      const seed=53*iz+i, len=Math.min(W-from,i===0?.7+noise(iz)*1.88:1.67+noise(seed)*1.55);
      ground(from,zz,len,plank,wood[Math.floor(noise(seed+88)*wood.length)],.002);
      edge([from,.004,zz+plank],[from+len,.004,zz+plank],'rgba(125,87,56,.34)',.012);
      edge([from,.004,zz],[from,.004,zz+plank],'rgba(125,87,56,.30)',.012);
      for(let j=0;j<3;j++) {
        const t=noise(seed*4+j+.3), xx=from+len*t*.55, zz2=zz+.06+noise(seed*13+j)*.28;
        edge([xx,.005,zz2],[xx+len*(.14+.17*t),.005,zz2+.008],'rgba(132,88,55,.15)',.009);
      }
      from+=len;
    }
  }
  // Sun washes on the floor, split by the mullions of the rear windows.
  for(let i=0;i<8;i++) {
    const xx=1.20+i*.77;
    shape([[xx,.009,.16],[xx+.63,.009,.16],[xx-.12,.009,2.63],[xx-.75,.009,2.63]].map(p=>project(...p)),'rgba(255,237,179,.22)');
  }
  box(-.115,0,-.11,W+.23,H,.16,['#c2bb9e','#ead8b6','#c5b494']);
  box(-.115,0,-.11,.16,H,D+.23,['#c2bb9e','#bcad90','#d8c4a4']);
  box(-.145,H,-.14,W+.29,.078,.206,trim);
  box(-.145,H,-.14,.206,.078,D+.29,trim);
  box(.035,0,.055,W-.016,.145,.07,trim);
  box(.045,0,.07,.07,.145,D-.02,trim);
  box(-.106,0,D+.023,.156,H,.065,trim);
  box(W-.004,0,-.095,.106,H,.144,trim);
  for(let i=0;i<3;i++) windowUnit(1.14+i*2.1,1.86,i*16+9);
  poster(8.26,2.12,.065,.68,.89,true,0);
  poster(9.14,2.07,.065,.51,.69,true,1);
  {
    wallPane(.09, 2.12, agentDoor.z - .57, 1.14, 2.12, false, (width, height) => {
      rect(0, 0, width, height, trim[1]);
      rect(.06, .06, width - .12, height - .06, '#ab805b');
      rect(.16, .17, width - .32, .62, '#b7d2c8');
      rect(.84, 1.05, .15, .045, brass[0]);
    });
  }
  rug(7.27,1.03,3.05,1.78,...seating.rug);
  rug(7.80,4.09,2.75,2.34,'#bb9170','#d9ba94');

  const objects = [];
  const add=(x,z,draw)=>objects.push({order:depth(x,z),draw});
  const { x, z, height, radiusX, radiusZ } = sharedTable;
  if (!setupOffice) add(x, z, () => {
    shadow(x, z, radiusX, radiusZ, .16);
    for (const offset of [-.8, .8]) {
      box(x + offset - .07, .03, z - .07, .14, height - .1, .14, darkWood);
    }
    const [cx, cy] = project(x, height, z);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(.18);
    oval(0, .07, radiusX, radiusZ, darkWood[2]);
    oval(0, 0, radiusX, radiusZ, oak[0]);
    ctx.restore();
    taskFiles(x - .25, height, z, waitingFiles);
  });
  add(3.71,.60,cabinet);
  if (!setupOffice) add(sharedAgentDesk.x, sharedAgentDesk.z, () => {
    const { x, z, height, width, depth } = sharedAgentDesk;
    const left = x - width / 2, back = z - depth / 2;
    const tabletop = ['#89b5a0', '#669584', '#4c7465'];
    shadow(x, z, width / 2, depth / 2, .16);
    for (const dx of [.08, width - .16]) {
      box(left + dx, .03, back + .07, .08, height - .12, depth - .14, steel);
    }
    box(left, height - .10, back, width, .10, depth, tabletop);
    box(x - .31, height, z - .15, .23, .06, .29, porcelain);
  });
  add(6.76,.62,()=>plant(6.76,.012,.62,1.30,3,true));
  add(8.75,.90,sofa);
  add(10.39,1.12,()=>{
    cylinder(10.39,.02,1.12,.21,.055,'#b89a63','#8f805c');
    cylinder(10.39,.074,1.12,.034,1.36,'#c6a563','#a78d59');
    cylinder(10.39,1.40,1.12,.19,.36,'#f4e4ba','#dfcba3',.28);
  });
  add(8.63,2.10,()=>{
    shadow(8.72,2.17,.44,.138);
    for(const dx of [-.25,.23]) for(const dz of [-.14,.14]) edge([8.63+dx*.75,.34,2.1+dz*.75],[8.63+dx,.04,2.1+dz], '#805d43',.062);
    cylinder(8.63,.33,2.10,.425,.065,'#d2ad80','#ad8561');
    box(8.62,.397,2.04,.23,.033,.18,['#637f73','#506a61','#526e64']);
    cylinder(8.46,.397,2.12,.060,.09,'#e1ceb0','#bb996e');
  });
  add(8.95,3.62,()=>glass(7.75,3.54,2.91,.048));
  add(7.72,4.03,()=>glass(7.73,3.54,.048,.88));
  add(10.52,3.90,()=>plant(10.52,.012,3.90,.78,9));
  add(.61,6.18,()=>plant(.61,.012,6.18,1.00,13,true));
  if (!setupOffice) {
    sharedTableSeats.forEach(({ x, z, facingBack }, index) => {
      const occupant = tableSeats.find(worker => worker.seat === index + 1);
      add(x, z, () => {
        chair(x, z, facingBack);
        if (!occupant) return;
        if (occupant.kind === 'agent') {
          box(x-.16,.49,z-.12,.32,.34,.24,steel);
          box(x-.19,.84,z-.14,.38,.23,.28,porcelain);
          box(x-.13,.91,z+.14,.26,.07,.02,steel);
        } else {
          cylinder(x,.49,z,.17,.37,'#628e87','#46756e');
          cylinder(x,.85,z,.12,.22,'#e3b994','#c99975');
        }
      });
    });
    for (const seat of employeeDesks) {
      if (desks.some(desk => desk.kind === 'employee' && desk.x === seat.x && desk.z === seat.z)) continue;
      add(seat.x, seat.z + .25, () => {
        chair(seat.x, seat.z - .41);
        desktop({ ...seat, kind:'employee' });
      });
    }
    add(chargingDock.x, chargingDock.z, () => {
      const { x,z } = chargingDock;
      box(x-.24,.01,z-.30,.48,.10,.42,steel);
      box(x-.22,.11,z-.30,.44,.36,.10,steel);
      box(x-.15,.33,z-.19,.30,.065,.02,['#91ecc4','#63b391','#63b391']);
    });
    add(waterDispenser.x, waterDispenser.z, () => {
      const x = waterDispenser.x, z = waterDispenser.z - .32;
      box(x-.18,.02,z-.15,.36,.58,.30,porcelain);
      cylinder(x,.60,z,.14,.25,'#bce6ec','#83b8cd');
      box(x-.08,.43,z+.14,.08,.06,.10,steel);
    });
  }
  for(const desk of desks) {
    if (desk.kind === 'station') {
      add(desk.x, desk.z, () => {
        const [cx, cy] = project(desk.x, 0, desk.z);
        ctx.save();
        ctx.translate(cx,cy);
        ctx.scale(desk.scale,desk.scale);
        agentStation({ ...desk, x:0, z:0 });
        ctx.restore();
      });
      continue;
    }
    if (desk.shared) {
      const chairZ = desk.z + (desk.kind === 'manager' ? 1.08 : -.41);
      add(desk.x, chairZ, () => {
        chair(desk.x, chairZ, desk.kind === 'manager');
        if (desk.member && !desk.away) avatar(ctx, desk, project(desk.x, 0, chairZ));
      });
      continue;
    }
    add(desk.x,desk.z+.25,()=>{
      const chairZ = desk.z - .41;
      shadow(desk.x+.07,desk.z+.41,desk.kind==='owner'?.98:.82,.22,.13);
      chair(desk.x,chairZ);
      if (!desk.away) avatar(ctx,desk,project(desk.x,0,chairZ));
      desktop(desk);
    });
  }
  objects.sort((a,b)=>a.order-b.order).forEach(object=>object.draw());
  ctx.restore();
}
