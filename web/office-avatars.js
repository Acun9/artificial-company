import * as THREE from 'three';
import { cameraBasis, roomBounds } from './office-illustration.js';
import { chairPosition, room, sharedTable, workstation } from './office-layout.mjs';
import { createOfficeModel, makeStation } from './office-model.js';
import { paintSoftware } from './office-software.js';

const bounds = { left: -.82, right: .82, top: 1.76, bottom: -.23 };
const width = bounds.right - bounds.left, height = bounds.top - bounds.bottom;
const cameraDirection = new THREE.Vector3(
  cameraBasis.sin * cameraBasis.vertical, cameraBasis.rise, cameraBasis.cos * cameraBasis.vertical
);

const looks = [
  ['#b16644','#e3ceb2','#d7a07c','#48413d','#484d48'],
  ['#577d70','#e8d8ad','#b47d5b','#392e28','#374955'],
  ['#627d96','#efdbbc','#e7b594','#75543b','#434749'],
  ['#986a72','#efdbb9','#a56e53','#3a302d','#414c51'],
  ['#a88b53','#e3d6c3','#c68e69','#68564c','#414c52']
];

function makePerson(member, variation, attentive, walking) {
  const owner = member.role === 'owner';
  const card = member.card;
  const [jacket,shirt,skin,hair,trousers] = card?.shirt
    ? [card.shirt, card.shirt, card.skin, card.hair, card.bottom] : looks[owner ? 0 : 1+variation%4];
  const person = new THREE.Group();
  const materials = new Map();
  const sphere = new THREE.SphereGeometry(1, 12, 10);
  const tube = new THREE.CylinderGeometry(1, 1, 1, 10);
  function mesh(parent, geometry, color) {
    if (!materials.has(color)) materials.set(color, new THREE.MeshLambertMaterial({color}));
    const object = new THREE.Mesh(geometry,materials.get(color));
    parent.add(object);
    return object;
  }
  function oval(parent,x,y,z,sx,sy,sz,color) {
    const object=mesh(parent,sphere,color);
    object.position.set(x,y,z);object.scale.set(sx,sy,sz);
    return object;
  }
  function limb(parent,from,to,radius,color) {
    const start=new THREE.Vector3(...from), end=new THREE.Vector3(...to);
    const vector=end.clone().sub(start), mid=start.clone().lerp(end,.5);
    const object=mesh(parent,tube,color);
    object.position.copy(mid);
    object.scale.set(radius,vector.length(),radius);
    object.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),vector.normalize());
    oval(parent,...from,radius,radius,radius,color);
    oval(parent,...to,radius,radius,radius,color);
  }
  const torso=new THREE.Group(); person.add(torso);
  oval(torso,0,.77,0,.246,.33,.17,jacket);
  oval(torso,0,.792,.096,.127,.255,.081,shirt);
  for(const side of [-1,1]) {
    oval(torso,side*.138,.77,.095,.077,.245,.08,jacket);
    oval(torso,side*.094,1.007,.133,.046,.067,.04,jacket).rotation.z=side*.39;
    const handY=attentive&&side===1?.033:0;
    limb(torso,[side*.195,.94,.015],[side*.256,.704,.13],.079,jacket);
    limb(torso,[side*.256,.704,.14],[side*.19,.829+handY,.38],.061,jacket);
    oval(torso,side*.17,.831+handY,.452,.062,.043,.084,skin);
    const stride = side * (walking === 'left' ? .19 : walking === 'right' ? -.19 : 0);
    const knee = walking ? [side*.134,.31,stride * .53] : [side*.155,.48,.29];
    const ankle = walking ? [side*.15,.11,stride] : [side*.161,.157,.355];
    limb(person,[side*.134,.49,-.015],knee,.109,card?.bottomStyle === 'skirt' ? skin : trousers);
    limb(person,knee,ankle,.078,card?.bottomStyle === 'skirt' ? skin : trousers);
    oval(person,ankle[0],.105,ankle[2]+.056,.097,.063,.15,card?.shoes ?? '#5e4b3e');
    oval(person,ankle[0],.073,ankle[2]+.063,.098,.027,.15,'#453c33');
  }
  if (card?.bottomStyle === 'skirt') oval(person,0,.43,walking ? 0 : .11,.29,.19,.24,trousers);
  oval(torso,0,1.042,.018,.088,.116,.083,skin);
  const head=new THREE.Group();
  torso.add(head);head.position.set(0,1.251,.035);
  head.rotation.set(attentive?-.055:.075,attentive?.26:.025,owner?.028:-.036);
  oval(head,0,0,0,.219,.252,.208,skin);
  for(const side of [-1,1]) {
    oval(head,side*.215,-.005,-.005,.041,.064,.033,skin);
    oval(head,side*.080,.003,.191,.012,.017,.011,'#3b332e');
    oval(head,side*.084,.049,.187,.046,.013,.012,hair).rotation.z=side*.08;
  }
  oval(head,0,-.049,.196,.033,.039,.044,skin);
  oval(head,.009,-.113,.179,.044,.008,.012,'#ad7160');
  if (card?.hairStyle !== 'bald') {
  oval(head,0,.174,-.022,.223,.132,.202,hair);
  oval(head,0,.032,-.13,.205,.183,.101,hair);
  for(let i=0;i<7;i++) {
    const t=(i-3)/3;
    const lock=oval(head,t*.165,.168+.027*Math.cos(t*2),.098+.026*(1-t*t),
      .093,.062+(i%2)*.018,.102,hair);
    lock.rotation.z=.21+t*.48;
  }
  oval(head,-.177,.078,.061,.059,.11,.116,hair);
  if(card?.hairStyle === 'long' || (!card && !owner && variation%2===1)) {
    oval(head,-.02,.199,-.148,.135,.135,.117,hair);
    oval(head,.18,.051,-.06,.065,.16,.098,hair);
    oval(head,0,.17,-.207,.148,.151,.155,hair);
  }
  }
  if(owner) {
    const ring=new THREE.TorusGeometry(.061,.008,5,16);
    for(const side of [-1,1]) {
      const glass=mesh(head,ring,'#554b3d');
      glass.position.set(side*.081,.007,.205);glass.scale.set(1,.82,1);
    }
    limb(head,[-.023,.018,.211],[.024,.018,.211],.007,'#554b3d');
  }
  return person;
}

// These surfaces write only depth. The cached room supplies their visible pixels.
function maskSeat(group, seat, shared, owner) {
  const depth = new THREE.MeshBasicMaterial({ colorWrite:false });
  function mask(parent, shape, x, y, z) {
    const block = new THREE.Mesh(shape, depth);
    block.position.set(x,y,z);
    block.renderOrder = -1;
    parent.add(block);
    return block;
  }
  const local = new THREE.Group();
  local.rotation.y = seat.yaw;
  group.add(local);
  mask(local, new THREE.BoxGeometry(.51,.55,.09), 0,.7,-.226).rotation.x=-.10;
  if (shared) {
    const table = mask(group, new THREE.CylinderGeometry(1,1,.141,64),
      sharedTable.x-seat.x, sharedTable.height-.071, sharedTable.z-seat.z);
    table.scale.set(sharedTable.radiusX,1,sharedTable.radiusZ);
  } else {
    const {width, ownerWidth, depth, height, chair, monitor} = workstation;
    mask(local, new THREE.BoxGeometry(owner ? ownerWidth : width,.11,depth), 0,height-.055,-chair);
    mask(local, new THREE.BoxGeometry(.71,.42,.06), 0,height+.36,monitor-chair);
  }
}

function addLights(scene, shadows) {
  scene.add(new THREE.HemisphereLight('#fffaf2','#efdfd3',1.83));
  const main = new THREE.DirectionalLight('#ffdcaa',1.99);
  main.position.set(-5.4,11,-3.1);
  if (shadows) {
    main.target.position.set(room.width/2,0,room.depth/2);
    main.position.add(main.target.position);
    main.castShadow=true;
    Object.assign(main.shadow.camera,{left:-11.8,right:11.8,top:11.8,bottom:-11.8,near:.5,far:31});
    main.shadow.mapSize.set(3072,3072);
    main.shadow.bias=-.00022;
    main.shadow.normalBias=.013;
    main.shadow.radius=3.75;
  }
  const fill = new THREE.DirectionalLight('#fffaf5',1.03);
  fill.position.set(6,8,8);
  scene.add(main.target,main,fill);
}

function disposeModel(scene) {
  const resources = new Set();
  scene.traverse(object=>{
    if (object.shadow) resources.add(object.shadow);
    if (!object.isMesh) return;
    resources.add(object.geometry);
    for (const material of [object.material].flat()) {
      resources.add(material);
      if (material.map) resources.add(material.map);
    }
  });
  for (const resource of resources) resource.dispose();
}

// Only the empty scenery is shared across sessions. Names, profiles, occupancy
// and project colors never enter this cache.
let background;

export function makeAvatarStudio() {
  const buffer=document.createElement('canvas');
  let renderer;
  function releaseRenderer() {
    if (!renderer) return;
    renderer.dispose();
    if (!renderer.getContext().isContextLost()) renderer.forceContextLoss();
    renderer = undefined;
  }
  try {
    const context=buffer.getContext('webgl2',{alpha:true,antialias:true,premultipliedAlpha:true});
    if(context) {
      renderer=new THREE.WebGLRenderer({canvas:buffer,context,alpha:true,antialias:true});
      renderer.setSize(160,194,false);
      renderer.setClearColor(0,0);
    }
  } catch {
    releaseRenderer();
  }

  const sprites=new Map();
  function raster(scene, view, w, h, shadows=false) {
    const canvas=document.createElement('canvas');
    canvas.width=w;
    canvas.height=h;
    const camera=new THREE.OrthographicCamera(view.left,view.right,view.top,view.bottom,.1,90);
    camera.position.copy(cameraDirection).multiplyScalar(35);
    camera.lookAt(0,0,0);
    const webgl=renderer?.getContext();
    const hardware=webgl && !webgl.isContextLost();
    try {
      if (hardware) {
        addLights(scene,shadows);
        renderer.shadowMap.enabled=shadows;
        renderer.shadowMap.type=THREE.PCFShadowMap;
        if (buffer.width!==w || buffer.height!==h) renderer.setSize(w,h,false);
        renderer.render(scene,camera);
        if (!webgl.isContextLost()) {
          canvas.getContext('2d').drawImage(buffer,0,0);
          return {canvas,drawnWithWebgl:true};
        }
      }
      paintSoftware(canvas,scene,camera);
      return {canvas,drawnWithWebgl:false};
    } finally {
      disposeModel(scene);
    }
  }
  function cached(entry) {
    return entry && (entry.drawnWithWebgl || !renderer || renderer.getContext().isContextLost());
  }
  function sprite(key, create) {
    const existing=sprites.get(key);
    if (cached(existing)) return existing.canvas;
    const scene=new THREE.Scene();
    create(scene);
    const entry=raster(scene,bounds,160,194);
    sprites.set(key,entry);
    return entry.canvas;
  }
  return {
    room(preset,setupOffice) {
      const key = [preset || 'classic',setupOffice].join('/');
      if (background?.key!==key || !cached(background)) {
        const w=renderer ? 2240 : 1440;
        const h=Math.round(w*(roomBounds.top-roomBounds.bottom)/(roomBounds.right-roomBounds.left));
        const model=createOfficeModel(preset,setupOffice);
        background={key,...raster(model,roomBounds,w,h,true)};
      }
      return background.canvas;
    },
    draw(ctx,desk,foot,variation,attentive,walking) {
      const { member }=desk;
      const { card }=member;
      const seat=chairPosition(desk);
      const shared=desk.shared || !!desk.tableSeat;
      const yaw=walking ? 0 : seat.yaw;
      const key=[member.role,variation,attentive,walking,card?.hairStyle,card?.hair,card?.skin,card?.shirt,
        card?.bottomStyle,card?.bottom,card?.shoes,yaw,shared && seat.x,shared && seat.z].join('/');
      const person=sprite(key, scene=>{
        const model=makePerson(member,variation,attentive,walking);
        model.rotation.y=yaw;
        if (!walking) maskSeat(scene,seat,shared,desk.kind==='owner');
        scene.add(model);
      });
      ctx.drawImage(person,foot[0]+bounds.left,foot[1]-bounds.top,width,height);
    },
    station(ctx,foot,yaw,scale) {
      const station=sprite('station/'+yaw,scene=>{
        const model=makeStation();
        model.rotation.y=yaw;
        scene.add(model);
      });
      ctx.drawImage(station,foot[0]+bounds.left*scale,foot[1]-bounds.top*scale,width*scale,height*scale);
    },
    dispose() {
      sprites.clear();
      releaseRenderer();
    }
  };
}
