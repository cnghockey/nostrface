import * as THREE from "three";
import { ForestRace, GATE_RADIUS } from "./forestRace";

export function createRaceView(scene: THREE.Scene) {
  const root = new THREE.Group();
  scene.add(root);
  const craft = new THREE.Group();
  root.add(craft);
  const shell = new THREE.MeshStandardMaterial({ color: 0x14203c, metalness: 0.5, roughness: 0.35 });
  const trim = new THREE.MeshBasicMaterial();
  const body = new THREE.Mesh(new THREE.OctahedronGeometry(1), shell);
  body.scale.set(0.4, 0.27, 1.1);
  craft.add(body);
  const cockpit = new THREE.Mesh(new THREE.SphereGeometry(1,12,8), trim);
  cockpit.scale.set(0.23,0.16,0.45);
  cockpit.position.set(0,0.16,-0.15);
  craft.add(cockpit);
  const fins = [-1,1].map(side => {
    const pivot = new THREE.Group();
    craft.add(pivot);
    const wing = new THREE.Mesh(new THREE.OctahedronGeometry(1), trim);
    wing.scale.set(0.78,0.08,0.39);
    wing.position.set(side*0.79,0,0.18);
    wing.rotation.y = -side*0.38;
    pivot.add(wing);
    const pod = new THREE.Mesh(new THREE.BoxGeometry(0.2,0.2,0.85), shell);
    pod.position.set(side*0.87,0,0.28);
    pivot.add(pod);
    const exhaust = new THREE.Mesh(new THREE.ConeGeometry(0.09,1,8), trim);
    exhaust.rotation.x = Math.PI / 2;
    pivot.add(exhaust);
    return { pivot, exhaust, side };
  });
  const gates: THREE.Group[] = [];
  let course: ForestRace["points"] | undefined;
  const ring = new THREE.TorusGeometry(GATE_RADIUS,0.105,8,64);
  const active = new THREE.MeshBasicMaterial({ color: 0x52ffbd });
  const upcoming = new THREE.MeshBasicMaterial({ color: 0x76baff, transparent: true, opacity: 0.32 });
  const gold = new THREE.MeshBasicMaterial({ color: 0xffc234 });
  const dark = new THREE.MeshBasicMaterial({ color: 0x111629 });
  const tile = new THREE.BoxGeometry(0.45,0.45,0.18);
  return {
    draw(race: ForestRace, camera: THREE.Camera, target: THREE.Vector3, skin: string, time: number) {
      if (course !== race.points) {
        course = race.points;
        course.slice(1).forEach((p,i) => {
          if (!gates[i]) {
            const gate = new THREE.Group();
            gate.add(new THREE.Mesh(ring, upcoming));
            if (i === race.points.length - 2) {
              for (let j = 0; j < 32; j++) {
                const flag = new THREE.Mesh(tile, (j + Math.floor(j/16)) % 2 ? dark : gold);
                flag.position.set((j%16 - 7.5)*0.45, GATE_RADIUS + 0.25 + Math.floor(j/16)*0.45,0);
                gate.add(flag);
              }
            }
            root.add(gate);
            gates.push(gate);
          }
          gates[i].position.set(p.x,p.y,p.z);
        });
      }
      gates.forEach((gate,i) => {
        gate.visible = i >= race.next - 1;
        const rim = gate.children[0] as THREE.Mesh;
        rim.material = i === gates.length - 1 ? gold : i === race.next - 1 ? active : upcoming;
        rim.scale.setScalar(i === race.next - 1 ? 1 + 0.018*Math.sin(time*5) : 1);
      });
      const cyber = skin === "cyber-mech-forest";
      const ocean = skin === "abyss-coral-forest";
      const day = skin === "sunlit-forest";
      trim.color.setHex(cyber ? 0xff580a : ocean ? 0xff7391 : day ? 0xffdc45 : 0x39fff5);
      shell.color.setHex(cyber ? 0x343744 : ocean ? 0x125574 : day ? 0x246942 : 0x472779);
      craft.position.copy(race.position);
      craft.rotation.y = -race.yaw;
      for (const {pivot, exhaust, side} of fins) {
        pivot.rotation.z = cyber ? 0 : side * Math.sin(time * (ocean ? 3 : 7)) * 0.21;
        const len = race.boost > 0 ? 1.75 : 0.15 + race.speed*0.024;
        exhaust.scale.y = len;
        exhaust.position.set(side*0.87,0,0.7+len/2);
      }
      // Orbit the craft at a fixed screen offset, keeping the camera above ground.
      const s = Math.sin(race.cameraYaw), c = Math.cos(race.cameraYaw);
      const elevation = Math.max(race.elevation, Math.asin(Math.max(-1, (0.45 - craft.position.y) / 6)));
      const radius = 6 * Math.cos(elevation);
      camera.position.set(craft.position.x - s * radius, craft.position.y + 6 * Math.sin(elevation),
        craft.position.z + c * radius);
      const tilt = elevation - 0.254;
      target.set(s * Math.cos(tilt), -Math.sin(tilt), -c * Math.cos(tilt))
        .multiplyScalar(15).add(camera.position);
      camera.lookAt(target);
    },
    dispose() {
      scene.remove(root);
      const geometries = new Set([ring, tile] as THREE.BufferGeometry[]);
      root.traverse(o => { if (o instanceof THREE.Mesh) geometries.add(o.geometry); });
      geometries.forEach(g => g.dispose());
      for (const m of [shell,trim,active,upcoming,gold,dark]) m.dispose();
    },
  };
}
