import * as THREE from "three";

// Shared wave phases make the light on the bottom travel with the swells above.
const waves = `
  uniform float seconds;
  vec3 swell(vec2 p) {
    return vec3(dot(p, vec2(0.32, 0.18)) - seconds * 1.18,
                dot(p, vec2(-0.17, 0.54)) - seconds * 1.56,
                dot(p, vec2(0.83, 0.36)) + seconds * 1.86);
  }
`;

export function createCoralOcean(scene: THREE.Scene, radius: number) {
  const ocean = new THREE.Group();
  ocean.name = "coral-ocean";
  const seconds = { value: 0 };
  const uniforms = { seconds };

  // A wave sheet viewed from below. Keep the camera submerged even in overview.
  const surface = new THREE.Mesh(
    new THREE.PlaneGeometry(480, 480, 160, 160),
    new THREE.ShaderMaterial({
      uniforms, side: THREE.BackSide, depthWrite: false,
      vertexShader: `
        ${waves}
        varying vec3 world;
        void main() {
          world = (modelMatrix * vec4(position, 1.)).xyz;
          world.y += dot(sin(swell(world.xz)), vec3(0.85, 0.44, 0.19));
          gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.);
        }
      `,
      fragmentShader: `
        ${waves}
        varying vec3 world;
        void main() {
          vec3 ray = normalize(world - cameraPosition);
          vec3 slope = cos(swell(world.xz));
          float ripple = sin(dot(world.xz, vec2(1.6, 2.1)) + seconds + slope.y);
          vec3 normal = normalize(vec3(dot(slope, vec3(-0.272, 0.075, -0.158)),
                                      1., dot(slope, vec3(-0.153, -0.238, -0.068)) + ripple * 0.07));
          float windowLight = smoothstep(0.54, 0.84, dot(normal, ray));
          float glints = pow(max(0., dot(normal, normalize(vec3(0.38, 1., 0.22) - ray * 0.55))), 28.);
          vec3 water = mix(vec3(0.003, 0.095, 0.16), vec3(0.075, 0.59, 0.68), windowLight);
          float crest = smoothstep(0.55, 1., dot(slope, vec3(0.5, 0.3, 0.2)) + ripple * 0.12);
          water += vec3(0.45, 0.92, 1.) * (glints + crest * 0.23);
          float fade = 1. - smoothstep(115., 224., length(world.xz - cameraPosition.xz));
          gl_FragColor = vec4(water, fade);
        }
      `,
      transparent: true,
    }),
  );
  surface.rotation.x = -Math.PI / 2;
  surface.renderOrder = -10;
  ocean.add(surface);

  // Project intersecting bands of refracted light over the existing shadowed floor.
  const caustics = new THREE.Mesh(
    new THREE.CircleGeometry(radius, 72),
    new THREE.ShaderMaterial({
      uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
      vertexShader: `
        varying vec3 world;
        void main() {
          world = (modelMatrix * vec4(position, 1.)).xyz;
          gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.);
        }
      `,
      fragmentShader: `
        ${waves}
        varying vec3 world;
        void main() {
          float d = distance(cameraPosition, world);
          if (d > 125.) discard;
          vec2 p = world.xz;
          vec3 wave = sin(swell(p));
          vec2 q = p * 1.35 + wave.xy + 0.42 * sin(p.yx * 1.4 + wave.z);
          float folds = sin(q.x) + cos(q.y) + 0.55 * sin(q.x + q.y + wave.x);
          float lace = 1. - smoothstep(0., 0.085 + fwidth(folds), abs(folds));
          float glow = (0.025 + 0.13 * lace) * (0.7 + 0.3 * wave.z);
          gl_FragColor = vec4(vec3(0.12, 0.84, 1.), glow * (1. - smoothstep(20., 125., d)));
        }
      `,
    }),
  );
  caustics.rotation.x = -Math.PI / 2;
  ocean.add(caustics);

  const seeds = new Float32Array(420 * 3);
  for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
  const bubbles = new THREE.Points(
    new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(seeds, 3)),
    new THREE.ShaderMaterial({
      uniforms, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
      vertexShader: `
        uniform float seconds;
        varying float opacity;
        void main() {
          float age = fract(position.y + seconds * (0.024 + 0.023 * position.x));
          vec2 drift = vec2(sin(seconds + position.y * 77.), cos(seconds * 0.7 + position.x * 21.));
          vec2 offset = mod(position.xz * 88. - cameraPosition.xz + 44., 88.) - 44.;
          vec3 world = vec3(cameraPosition.x + offset.x, age * 37., cameraPosition.z + offset.y);
          world.xz += drift * 0.45;
          vec4 eye = viewMatrix * vec4(world, 1.);
          gl_Position = projectionMatrix * eye;
          gl_PointSize = clamp((55. + position.z * 94.) / max(1., -eye.z), 2., 14.);
          opacity = smoothstep(0., 0.12, age) * (1. - smoothstep(0.76, 1., age))
                  * (1. - smoothstep(18., 43., length(offset)));
        }
      `,
      fragmentShader: `
        varying float opacity;
        void main() {
          vec2 p = gl_PointCoord * 2. - 1.;
          float rim = 1. - smoothstep(0., 0.22, abs(length(p) - 0.76));
          float spot = 1. - smoothstep(0., 0.4, length(p + vec2(0.38)));
          gl_FragColor = vec4(vec3(0.54, 0.94, 1.), opacity * (0.36 * rim + 0.7 * spot));
        }
      `,
    }),
  );
  bubbles.frustumCulled = false;
  ocean.add(bubbles);
  scene.add(ocean);

  return {
    setVisible(visible: boolean) { ocean.visible = visible; },
    update(time: number, camera: THREE.Vector3) {
      seconds.value = time;
      surface.position.set(camera.x, Math.max(38, camera.y + 12), camera.z);
    },
    dispose() {
      scene.remove(ocean);
      for (const mesh of [surface, caustics, bubbles]) {
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
    },
  };
}
