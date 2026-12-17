import * as THREE from "three";
import type { GalaxySkinDef } from "./skins";

/** Shared geometry per skin. None of the background layers participate in picking. */
export function galaxyScenery(scene: THREE.Scene, glow: THREE.Texture, sphere: THREE.BufferGeometry) {
  const root = new THREE.Group();
  scene.add(root);
  const hive = new THREE.CylinderGeometry(1, 1, 1.35, 6);
  const chip = new THREE.BoxGeometry(1.85, 0.84, 1.85);
  const matrix = new THREE.Object3D();
  let seed = 117;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;

  // Three dusty arms with a cool outer edge and a warm central nursery.
  const dust = new THREE.BufferGeometry();
  const positions = [], colors = [];
  for (let i = 0; i < 1400; i++) {
    const r = 4 + random()*51;
    const a = i%3 * Math.PI*2/3 + r*0.069 + (random()-0.5)*0.52;
    positions.push(Math.cos(a)*r, -5 + (random()-0.5)*6, Math.sin(a)*r);
    colors.push(0.85 - r*0.012, 0.12 + r*0.004, 0.52 + random()*0.46);
  }
  dust.setAttribute("position", new THREE.Float32BufferAttribute(positions,3));
  dust.setAttribute("color", new THREE.Float32BufferAttribute(colors,3));
  const nebula = new THREE.Points(dust, new THREE.PointsMaterial({
    map: glow, size: 9, vertexColors: true, transparent: true, opacity: 0.21,
    blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  root.add(nebula);

  const belt = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1,0),
    new THREE.MeshStandardMaterial({color: 0x7998bb, flatShading: true}), 850);
  for (let i=0; i<belt.count; i++) {
    const a = random()*Math.PI*2;
    const r = 33 + random()*3.8;
    matrix.position.set(Math.cos(a)*r, random()*1.8-0.9, Math.sin(a)*r);
    matrix.rotation.set(a,random()*6,random()*6);
    const scale = 0.07 + random()**3*0.38;
    matrix.scale.set(scale,scale*0.7,scale*1.35);
    matrix.updateMatrix();
    belt.setMatrixAt(i,matrix.matrix);
  }
  belt.rotation.z = 0.19;
  root.add(belt);

  // Raised honeycomb cells, with luminous rims at staggered heights.
  const rims: number[] = [];
  const cells = new THREE.InstancedMesh(new THREE.CylinderGeometry(1.92,1.92,1,6),
    new THREE.MeshStandardMaterial({color:0x573108, metalness:0.4}), 1000);
  let count = 0;
  for (let i=-14;i<=14;i++) for (let j=-16;j<=16;j++) {
    const x = (i+(j&1)*0.5)*Math.sqrt(12), z = j*3;
    if (Math.hypot(x,z)>48) continue;
    const height = 0.5+random()**3*3;
    cells.setMatrixAt(count++, new THREE.Matrix4().makeScale(1,height,1).setPosition(x,-11+height/2,z));
    for (let k=0;k<6;k++) for (const a of [k*Math.PI/3,(k+1)*Math.PI/3]) {
      rims.push(x+1.92*Math.sin(a), -10.98+height, z+1.92*Math.cos(a));
    }
  }
  cells.count = count;
  root.add(cells);

  function lines(coords: number[], color: number) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position",new THREE.Float32BufferAttribute(coords,3));
    const layer = new THREE.LineSegments(geometry,new THREE.LineBasicMaterial({
      color, transparent:true, opacity:0.5, depthWrite:false,
    }));
    root.add(layer);
    return layer;
  }
  const honey = lines(rims,0xffac24);
  const traces: number[] = [], contacts: number[] = [];
  for (let i=0; i<112; i++) {
    const a = Math.floor(i/28)*Math.PI/2;
    const lane = (i%28-13.5)*0.68;
    const bend = 11+random()*15;
    const tip = bend+11+random()*12;
    const path = [[lane,4],[lane,bend],[lane*2.6,bend+Math.abs(lane)*1.6],[lane*2.6,tip+Math.abs(lane)*1.6]];
    const points = path.map(([x,z]) => [x*Math.cos(a)-z*Math.sin(a),-7.5,z*Math.cos(a)+x*Math.sin(a)]);
    for (let j=1;j<points.length;j++) traces.push(...points[j-1], ...points[j]);
    contacts.push(...points[3]);
  }
  const board = lines(traces,0xe4b849);
  const pins = new THREE.InstancedMesh(new THREE.BoxGeometry(0.52,0.16,0.52),
    new THREE.MeshBasicMaterial({color:0x50ffaa}), contacts.length/3);
  for (let i=0;i<pins.count;i++) pins.setMatrixAt(i,new THREE.Matrix4().makeTranslation(
    contacts[3*i],contacts[3*i+1],contacts[3*i+2]));
  root.add(pins);
  return {
    apply(skin: GalaxySkinDef) {
      nebula.visible = skin.id === "nebula";
      belt.visible = skin.id === "orbital-dark";
      cells.visible = honey.visible = skin.id === "swarm-hive";
      board.visible = pins.visible = skin.id === "circuit-board";
      return skin.nodeShape === "chip-box" ? chip : skin.nodeShape === "hive-sphere" ? hive : sphere;
    },
    update(t: number) {
      nebula.rotation.y = t*0.012;
      belt.rotation.y = t*0.027;
      honey.material.opacity = 0.38 + Math.sin(t*1.4)*0.13;
      pins.material.color.setHSL(0.42,1,0.55 + Math.sin(t*3)*0.16);
    },
    dispose() {
      scene.remove(root);
      for (const obj of [nebula,belt,cells,honey,board,pins]) {
        if (obj instanceof THREE.InstancedMesh) obj.dispose();
        obj.geometry.dispose();
        obj.material.dispose();
      }
      hive.dispose();
      chip.dispose();
    },
  };
}
