import * as THREE from "three";

interface TreeSite {
  origin: THREE.Vector3;
  trunkRadius: number;
  height: number;
}

function layer(scene: THREE.Scene, name: string) {
  const group = new THREE.Group();
  group.name = name;
  const time = { value: 0 };
  scene.add(group);
  const meshes: (THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> | THREE.LineSegments<THREE.BufferGeometry, THREE.ShaderMaterial>)[] = [];
  return {
    time,
    add(mesh: typeof meshes[number]) {
      meshes.push(mesh);
      group.add(mesh);
    },
    setVisible(visible: boolean) { group.visible = visible; },
    update(seconds: number) { time.value = seconds; },
    dispose() {
      scene.remove(group);
      for (const mesh of meshes) {
        if (mesh instanceof THREE.InstancedMesh) mesh.dispose();
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
    },
  };
}

// A tuft is a fan of folded, tapered blades. Broad leaves arch out from a low rosette.
function plantGeometry(broad: boolean) {
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const count = broad ? 7 : 10;
  for (let i = 0; i < count; i++) {
    const a = i * 2.39996;
    const x = Math.cos(a), z = Math.sin(a);
    const h = 0.32 + 0.24 * (i % 4) / 3;
    const reach = broad ? 0.57 - i * 0.057 : 0.22 + 0.12 * Math.sin(i);
    const w = broad ? 0.118 : 0.028;
    const root = broad ? 0 : 0.13;
    const base = positions.length / 3;
    positions.push(
      x * root, 0, z * root,
      x * reach * 0.6 - z * w, h * 0.63, z * reach * 0.6 + x * w,
      x * reach * 0.6, h * 0.75, z * reach * 0.6,
      x * reach * 0.6 + z * w, h * 0.63, z * reach * 0.6 - x * w,
      x * reach, h * (broad ? 0.51 + i * 0.08 : 1), z * reach,
    );
    const light = 0.74 + 0.25 * x;
    colors.push(0.018, 0.05, 0.012, 0.08, 0.23, 0.035, 0.2, 0.46, 0.07,
      0.05, 0.16, 0.028, 0.36 * light, 0.59 * light, 0.09);
    for (const index of [0,1,2, 0,2,3, 1,4,2, 2,4,3]) indices.push(base + index);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("tint", new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  return geometry;
}

export function createMeadow(scene: THREE.Scene, trees: readonly TreeSite[], random: () => number) {
  const meadow = layer(scene, "sunlit-meadow");
  for (const broad of [false, true]) {
    const count = broad ? Math.min(1800, 90 + trees.length * 5) : Math.min(9200, 2100 + trees.length * 22);
    const mesh = new THREE.InstancedMesh(plantGeometry(broad), new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: { time: meadow.time },
      vertexShader: `
        attribute vec3 tint;
        uniform float time;
        varying vec3 shade;
        void main() {
          vec3 p = (instanceMatrix * vec4(position, 1.)).xyz;
          float wave = sin(time * 1.7 + p.x * 0.57 + p.z * 0.21);
          p.x += wave * position.y * position.y * 0.34;
          float d = distance(cameraPosition, p);
          p.y *= 1. - smoothstep(48., 90., d);
          shade = tint * (0.78 + 0.18 * sin(p.x * 0.4 + p.z) + 0.06 * wave);
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
        }
      `,
      fragmentShader: `
        varying vec3 shade;
        void main() { gl_FragColor = vec4(shade, 1.); }
      `,
    }), count);
    const plant = new THREE.Object3D();
    let cx = 0, cz = 0;
    for (let i = 0; i < count; i++) {
      if (i % (broad ? 3 : 9) === 0) {
        const tree = trees[Math.floor(random() * trees.length)];
        const angle = random() * Math.PI * 2;
        const nearRoot = tree && random() < (broad ? 0.86 : 0.58);
        const radius = nearRoot ? tree.trunkRadius + 0.8 + random() * 2.6 : 64 * Math.sqrt(random());
        cx = (nearRoot ? tree.origin.x : 0) + Math.cos(angle) * radius;
        cz = (nearRoot ? tree.origin.z : 0) + Math.sin(angle) * radius;
      }
      const spread = broad ? 0.85 : 2.5;
      plant.position.set(cx + (random() - 0.5) * spread, 0, cz + (random() - 0.5) * spread);
      plant.rotation.y = random() * 6.283;
      plant.scale.setScalar(0.55 + random() * (broad ? 1.25 : 0.78));
      plant.updateMatrix();
      mesh.setMatrixAt(i, plant.matrix);
    }
    meadow.add(mesh);
  }
  return meadow;
}

// One instanced rack per trunk. The display rows and status lights are shaded in UV space.
export function createServerForest(scene: THREE.Scene, trees: readonly TreeSite[], radius: number,
  links: readonly [THREE.Vector3, THREE.Vector3][]) {
  const city = layer(scene, "cyber-grid");
  const uniforms = { time: city.time };
  const racks = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.ShaderMaterial({
    uniforms,
    vertexShader: `
      varying vec2 panel;
      varying float seed;
      varying float side;
      void main() {
        panel = uv;
        seed = instanceMatrix[3].x * 4.1 + instanceMatrix[3].z;
        side = abs(normal.y);
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.);
      }
    `,
    fragmentShader: `
      uniform float time;
      varying vec2 panel;
      varying float side;
      varying float seed;
      void main() {
        vec2 edge = min(panel, 1. - panel);
        float slot = fract(panel.y * 11.);
        float row = floor(panel.y * 11.);
        float scan = pow(max(0., cos(panel.y * 5. - time * 2.6 + seed)), 8.);
        vec3 c = vec3(0.045,0.061,0.085);
        if (side < 0.5 && edge.x > 0.12 && edge.y > 0.05) {
          c *= 0.24 + 0.76 * smoothstep(0.15,0.36,slot);
          if (panel.x < 0.29 && abs(slot - 0.55) < 0.16)
            c = vec3(0.01,0.73,1.) * (0.64 + 0.34 * sin(seed + row * 13. + time * 2.));
          if (panel.x > 0.36 && slot > 0.73) c += vec3(0.12,0.42,0.61) * scan;
        }
        if (abs(edge.x - 0.072) < 0.028 || abs(edge.y - 0.035) < 0.015)
          c = vec3(1.6,0.27,0.022);
        gl_FragColor = vec4(c,1.);
      }
    `,
  }), trees.length);
  const matrix = new THREE.Matrix4();
  trees.forEach((tree, i) => {
    const h = tree.height * 0.49;
    const w = Math.max(0.62, tree.trunkRadius * 4);
    racks.setMatrixAt(i, matrix.makeScale(w, h, w).setPosition(tree.origin.x, h / 2, tree.origin.z));
  });
  city.add(racks);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(radius, 72), new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `
      varying vec3 world;
      void main() {
        world = (modelMatrix * vec4(position, 1.)).xyz;
        gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.);
      }
    `,
    fragmentShader: `
      uniform float time;
      varying vec3 world;
      void main() {
        vec2 p = world.xz / 4.;
        vec2 grid = abs(fract(p - 0.5) - 0.5) / max(fwidth(p), vec2(0.0001));
        float line = 1. - smoothstep(0.,1.35,min(grid.x,grid.y));
        float pulse = pow(fract(length(p) * 0.16 - time * 0.25), 20.);
        float fade = 1. - smoothstep(35.,115.,distance(cameraPosition,world));
        vec3 c = vec3(0.01,0.42,0.59) * line * 0.45 + vec3(1.,0.23,0.03) * pulse * (0.11 + line);
        gl_FragColor = vec4(c,fade);
      }
    `,
  }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = 0.015;
  city.add(floor);

  // Route the catalog's real pollen links through a floor cable tray.
  const coords: number[] = [], lengths: number[] = [];
  links.forEach(([a,b], i) => {
    const y = 0.09;
    const route = [a, new THREE.Vector3(a.x,y,a.z), new THREE.Vector3(b.x,y,a.z),
      new THREE.Vector3(b.x,y,b.z), b];
    let distance = i * 1.618;
    for (let j = 1; j < route.length; j++) {
      const from = route[j - 1], to = route[j];
      coords.push(from.x, from.y, from.z, to.x, to.y, to.z);
      lengths.push(distance);
      distance += from.distanceTo(to);
      lengths.push(distance);
    }
  });
  if (coords.length) {
    const cables = new THREE.BufferGeometry();
    cables.setAttribute("position", new THREE.Float32BufferAttribute(coords, 3));
    cables.setAttribute("travel", new THREE.Float32BufferAttribute(lengths, 1));
    city.add(new THREE.LineSegments(cables, new THREE.ShaderMaterial({
      uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: `
        attribute float travel;
        varying float along;
        void main() {
          along = travel;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
        }
      `,
      fragmentShader: `
        uniform float time;
        varying float along;
        void main() {
          float packet = pow(fract(along / 11. - time * 0.68), 9.);
          gl_FragColor = vec4(vec3(1.,0.19,0.012) * 0.48 + vec3(0.36,1.,1.6) * packet, 0.84);
        }
      `,
    })));
  }
  return city;
}

// One shared pulse per colony ties the cap glow to its pool of light.
export function createNightGarden(scene: THREE.Scene, trees: readonly TreeSite[], random: () => number) {
  const garden = layer(scene, "night-garden");
  const count = Math.min(600, trees.length * 2);
  const profile = [[0.046, 0], [0.028, 0.25], [0.21, 0.22], [0.18, 0.29], [0.09, 0.35], [0, 0.37]];
  const caps = new THREE.LatheGeometry(profile.map(([x,y]) => new THREE.Vector2(x,y)), 9);
  const pools = new THREE.PlaneGeometry(3.6, 3.6).rotateX(-Math.PI / 2);
  const transform = new THREE.Object3D();
  const colonies = Array.from({length: count}, (_, i) => {
    const tree = trees[i % trees.length];
    const angle = random() * 2 * Math.PI;
    const r = tree.trunkRadius + 0.9 + random() * 2.5;
    return { x: tree.origin.x + Math.cos(angle) * r, z: tree.origin.z + Math.sin(angle) * r };
  });
  for (const pool of [true, false]) {
    const copies = pool ? 1 : 5;
    const mesh = new THREE.InstancedMesh(pool ? pools : caps, new THREE.ShaderMaterial({
      uniforms: { time: garden.time },
      transparent: pool, depthWrite: !pool,
      blending: pool ? THREE.AdditiveBlending : THREE.NormalBlending,
      vertexShader: `
        uniform float time;
        varying vec3 glow;
        varying vec2 st;
        void main() {
          float colony = floor(float(gl_InstanceID) / ${copies}.0);
          float pulse = 0.79 + 0.21 * sin(time * 1.35 + colony * 3.7);
          glow = mix(vec3(0.04,0.96,0.88), vec3(0.64,0.24,1.0), fract(colony * 0.618)) * pulse;
          st = uv;
          gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.);
        }
      `,
      fragmentShader: `
        varying vec3 glow;
        varying vec2 st;
        void main() {
          ${pool ? `
            vec2 d = st * 2. - 1.;
            float falloff = max(0., 1. - length(d));
            gl_FragColor = vec4(glow, 0.36 * falloff * falloff);
          ` : `
            float rim = 1. - smoothstep(0., 0.07, abs(st.y - 0.4));
            gl_FragColor = vec4(glow * (0.28 + 0.62 * st.y + 0.72 * rim), 1.);
          `}
        }
      `,
    }), count * copies);
    colonies.forEach(({x,z}, i) => {
      for (let j = 0; j < copies; j++) {
        const angle = j * 2.4 + i;
        const r = j * 0.17;
        transform.position.set(x + r * Math.cos(angle), pool ? 0.025 : 0, z + r * Math.sin(angle));
        transform.scale.setScalar(pool ? 1 : j === 0 ? 1.55 : 0.5 + random() * 0.64);
        transform.updateMatrix();
        mesh.setMatrixAt(i * copies + j, transform.matrix);
      }
    });
    garden.add(mesh);
  }
  return garden;
}
