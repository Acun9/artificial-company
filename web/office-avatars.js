import * as THREE from 'three';
import { cameraBasis, project } from './office-illustration.js';

const bounds = { left: -.82, right: .82, top: 1.76, bottom: -.23 };
const width = bounds.right - bounds.left, height = bounds.top - bounds.bottom;
const cameraDirection = new THREE.Vector3(
  cameraBasis.sin * cameraBasis.vertical, cameraBasis.rise, cameraBasis.cos * cameraBasis.vertical
);
const keyDirection = new THREE.Vector3(-3, 6, 4).normalize();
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
  const [jacket,shirt,skin,hair,trousers] = card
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
    limb(torso,[side*.256,.704,.14],[side*.22,.772+handY,.331],.061,jacket);
    oval(torso,side*.211,.781+handY,.385,.062,.043,.084,skin);
    const stride = side * (walking === 'left' ? .19 : -.19);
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
  head.rotation.set(attentive?-.055:.075,attentive?.36:.15,owner?.028:-.036);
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

// Renders the same triangles on a 2D canvas when hardware WebGL is unavailable.
function paintSoftware(canvas, person) {
  const ctx=canvas.getContext('2d'), faces=[];
  const a=new THREE.Vector3(),b=new THREE.Vector3(),c=new THREE.Vector3();
  const ab=new THREE.Vector3(),normal=new THREE.Vector3();
  person.updateMatrixWorld(true);
  person.traverse(mesh=>{
    if(!mesh.isMesh) return;
    const vertices=mesh.geometry.attributes.position, indices=mesh.geometry.index;
    const count=indices?indices.count:vertices.count;
    for(let i=0;i<count;i+=3) {
      const at=j=>indices?indices.getX(j):j;
      a.fromBufferAttribute(vertices,at(i)).applyMatrix4(mesh.matrixWorld);
      b.fromBufferAttribute(vertices,at(i+1)).applyMatrix4(mesh.matrixWorld);
      c.fromBufferAttribute(vertices,at(i+2)).applyMatrix4(mesh.matrixWorld);
      normal.subVectors(b,a).cross(ab.subVectors(c,a)).normalize();
      if(normal.dot(cameraDirection)<=0) continue;
      const diffuse=.64+.43*Math.max(0,normal.dot(keyDirection));
      const color=mesh.material.color.clone().multiplyScalar(diffuse).getStyle();
      faces.push({
        order:(a.dot(cameraDirection)+b.dot(cameraDirection)+c.dot(cameraDirection))/3,
        points:[project(a.x,a.y,a.z),project(b.x,b.y,b.z),project(c.x,c.y,c.z)],color
      });
    }
  });
  ctx.setTransform(canvas.width/width,0,0,canvas.height/height,-bounds.left*canvas.width/width,bounds.top*canvas.height/height);
  ctx.lineJoin='round';ctx.lineWidth=.0027;
  faces.sort((a,b)=>a.order-b.order).forEach(({points,color})=>{
    ctx.beginPath();ctx.moveTo(...points[0]);ctx.lineTo(...points[1]);ctx.lineTo(...points[2]);ctx.closePath();
    ctx.fillStyle=color;ctx.strokeStyle=color;ctx.fill();ctx.stroke();
  });
}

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
  const scene=new THREE.Scene();
  const camera=new THREE.OrthographicCamera(bounds.left,bounds.right,bounds.top,bounds.bottom,.1,21);
  camera.position.copy(cameraDirection).multiplyScalar(9);camera.lookAt(0,0,0);
  scene.add(new THREE.HemisphereLight(0xfff5de,0xcfaf93,1.72));
  const light=new THREE.DirectionalLight(0xffefda,1.82);
  light.position.copy(keyDirection);scene.add(light);
  const sprites=new Map();
  return {
    sprite(member,variation,attentive,walking) {
      const { card } = member;
      const key=[member.role,variation,attentive,walking,card?.hairStyle,card?.hair,card?.skin,card?.shirt,
        card?.bottomStyle,card?.bottom,card?.shoes].join('/');
      const webgl = renderer?.getContext();
      const webglAvailable = webgl && !webgl.isContextLost();
      const cached = sprites.get(key);
      if (cached && (cached.drawnWithWebgl || !webglAvailable)) return cached.canvas;
      const person=makePerson(member,variation,attentive,walking);
      scene.add(person);
      const canvas=document.createElement('canvas');canvas.width=160;canvas.height=194;
      if (webglAvailable) renderer.render(scene, camera);
      const drawnWithWebgl = webglAvailable && !webgl.isContextLost();
      if (drawnWithWebgl) {
        canvas.getContext('2d').drawImage(buffer,0,0);
      } else paintSoftware(canvas,person);
      scene.remove(person);
      const geometries=new Set(),materials=new Set();
      person.traverse(item=>{if(item.isMesh){geometries.add(item.geometry);materials.add(item.material);}});
      for(const geometry of geometries)geometry.dispose();
      for(const material of materials)material.dispose();
      sprites.set(key, { canvas, drawnWithWebgl });
      return canvas;
    },
    draw(ctx,desk,foot,variation,attentive,walking) {
      ctx.drawImage(this.sprite(desk.member,variation,attentive,walking),foot[0]+bounds.left,foot[1]-bounds.top,width,height);
    },
    dispose() {
      sprites.clear();
      releaseRenderer();
    }
  };
}
