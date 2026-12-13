import * as THREE from 'three';

// Same orthographic meshes when WebGL is unavailable. A depth buffer lets the
// furniture mask hands and legs even when a whole desk spans several triangles.
export function paintSoftware(canvas, scene, camera) {
  const {width, height} = canvas;
  const ctx = canvas.getContext('2d');
  const image = ctx.createImageData(width, height);
  const pixels = image.data;
  const depth = new Float32Array(width * height).fill(Infinity);
  const sun = new THREE.Vector3(-5.4, 11, -3.1).normalize();
  const fill = new THREE.Vector3(6, 8, 8).normalize();
  const color = new THREE.Color(), normal = new THREE.Vector3(), edge = new THREE.Vector3();
  const textures = new Map();
  const screen = new THREE.Matrix4().makeScale(width / 2, -height / 2, 1);
  screen.setPosition(width / 2, height / 2, 0);
  camera.updateMatrixWorld();
  scene.updateMatrixWorld();
  screen.multiply(camera.projectionMatrix).multiply(camera.matrixWorldInverse);

  function triangle(a, b, c, material) {
    const area = (b.y-a.y)*(c.x-a.x) - (b.x-a.x)*(c.y-a.y);
    if (area <= 0) return;
    const x0 = Math.max(0, Math.ceil(Math.min(a.x,b.x,c.x)-.5));
    const y0 = Math.max(0, Math.ceil(Math.min(a.y,b.y,c.y)-.5));
    const x1 = Math.min(width-1, Math.floor(Math.max(a.x,b.x,c.x)-.5));
    const y1 = Math.min(height-1, Math.floor(Math.max(a.y,b.y,c.y)-.5));
    if (x0 > x1 || y0 > y1) return;
    normal.subVectors(b.world,a.world).cross(edge.subVectors(c.world,a.world)).normalize();
    const light = material.isMeshBasicMaterial ? 1 :
      .52 + .57 * Math.max(0,normal.dot(sun)) + .29 * Math.max(0,normal.dot(fill));
    color.copy(material.color).multiplyScalar(light).convertLinearToSRGB();
    let texture;
    if (material.map) {
      const map = material.map.image;
      if (!textures.has(map)) textures.set(map, map.getContext('2d').getImageData(0,0,map.width,map.height));
      texture = textures.get(map);
    }
    for (let y=y0; y<=y1; y++) for (let x=x0; x<=x1; x++) {
      const dx=x+.5-a.x, dy=y+.5-a.y;
      const u = (dy*(c.x-a.x)-dx*(c.y-a.y))/area;
      const v = (dx*(b.y-a.y)-dy*(b.x-a.x))/area;
      const w = 1-u-v;
      if (u<0 || v<0 || w<0) continue;
      const z = a.z*w + b.z*u + c.z*v, index = x+y*width, offset = index*4;
      if (z > depth[index]) continue;
      if (material.depthWrite) depth[index]=z;
      if (!material.colorWrite) {
        pixels[offset+3] = 0;
        continue;
      }
      let r=255, g=255, blue=255, alpha=material.opacity;
      if (texture) {
        const tx = Math.min(texture.width-1,Math.max(0, Math.floor((a.u*w+b.u*u+c.u*v)*texture.width)));
        const ty = Math.min(texture.height-1,Math.max(0, Math.floor((1-a.v*w-b.v*u-c.v*v)*texture.height)));
        const p = (tx+ty*texture.width)*4;
        r=texture.data[p]; g=texture.data[p+1]; blue=texture.data[p+2]; alpha*=texture.data[p+3]/255;
      }
      const base = pixels[offset+3]/255*(1-alpha), total = base+alpha;
      if (!total) continue;
      pixels[offset] = (color.r*r*alpha+pixels[offset]*base)/total;
      pixels[offset+1] = (color.g*g*alpha+pixels[offset+1]*base)/total;
      pixels[offset+2] = (color.b*blue*alpha+pixels[offset+2]*base)/total;
      pixels[offset+3] = 255*total;
    }
  }
  const meshes = [];
  scene.traverseVisible(node => { if (node.isMesh) meshes.push(node); });
  meshes.sort((a,b) => Number(!!a.material.transparent) - Number(!!b.material.transparent));
  for (const mesh of meshes) {
    const { attributes:{ position, uv }, index, groups } = mesh.geometry;
    const vertices = new Array(position.count);
    function vertex(i) {
      const j = index ? index.getX(i) : i;
      if (!vertices[j]) {
        const world = new THREE.Vector3().fromBufferAttribute(position,j).applyMatrix4(mesh.matrixWorld);
        const projected = world.clone().applyMatrix4(screen);
        vertices[j] = { x:projected.x,y:projected.y,z:projected.z,world,u:uv.getX(j),v:uv.getY(j) };
      }
      return vertices[j];
    }
    const batches = Array.isArray(mesh.material) ? groups : [{start:0,count:index?.count ?? position.count}];
    for (const {start, count, materialIndex} of batches) {
      const material = materialIndex == null ? mesh.material : mesh.material[materialIndex];
      if (!material.depthWrite && !material.colorWrite) continue;
      for (let i=start; i<start+count; i+=3) triangle(vertex(i),vertex(i+1),vertex(i+2),material);
    }
  }
  ctx.putImageData(image,0,0);
}
