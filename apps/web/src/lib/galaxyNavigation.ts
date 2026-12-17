import * as THREE from "three";

/** OrbitControls owns the base pose. Free look only offsets the rendered orientation. */
export function galaxyNavigation(canvas: HTMLElement, camera: THREE.PerspectiveCamera,
  target: THREE.Vector3, takeControl: () => void) {
  const forward = new THREE.Vector3();
  const right = new THREE.Vector3();
  const offset = new THREE.Vector3();
  const move = new THREE.Vector3();
  const angles = new THREE.Euler(0, 0, 0, "YXZ");
  let pointer: number | null = null;
  let x = 0, y = 0, yaw = 0, pitch = 0;

  function down(event: PointerEvent) {
    if (event.button !== 2 || event.pointerType === "touch" || pointer !== null) return;
    // Claim the secondary button before OrbitControls starts a pan.
    event.stopImmediatePropagation();
    canvas.setPointerCapture(event.pointerId);
    pointer = event.pointerId;
    x = event.clientX;
    y = event.clientY;
    takeControl();
  }
  function drag(event: PointerEvent) {
    if (pointer !== event.pointerId) return;
    event.stopImmediatePropagation();
    yaw -= (event.clientX - x) * 0.005;
    pitch = THREE.MathUtils.clamp(pitch - (event.clientY - y) * 0.004, -1.5, 1.5);
    x = event.clientX;
    y = event.clientY;
  }
  function release() {
    const id = pointer;
    pointer = null;
    if (id !== null && canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
    yaw = Math.atan2(Math.sin(yaw), Math.cos(yaw));
  }
  function end(event: PointerEvent) {
    if (pointer === event.pointerId) release();
  }
  canvas.addEventListener("pointerdown", down, true);
  canvas.addEventListener("pointermove", drag, true);
  canvas.addEventListener("pointerup", end, true);
  canvas.addEventListener("pointercancel", end, true);
  canvas.addEventListener("lostpointercapture", end);
  window.addEventListener("blur", release);
  return {
    steer(keys: ReadonlySet<string>, dt: number) {
      if (!keys.size) return;
      takeControl();
      const held = (key: string) => Number(keys.has(key));
      const turn = held("arrowleft") - held("arrowright");
      offset.subVectors(target, camera.position);
      if (turn) {
        offset.applyAxisAngle(camera.up, turn * dt * 1.65);
        target.copy(camera.position).add(offset);
      }
      forward.copy(offset).normalize();
      right.crossVectors(forward, camera.up).normalize();
      move.copy(forward).multiplyScalar(Number(keys.has("w") || keys.has("arrowup")) -
        Number(keys.has("s") || keys.has("arrowdown")));
      move.addScaledVector(right, held("d") - held("a"));
      move.y += held("e") - held("q");
      move.normalize().multiplyScalar(dt * THREE.MathUtils.clamp(offset.length()*0.52, 6, 26));
      camera.position.add(move);
      target.add(move);
    },
    // Called after OrbitControls.update() restores the base camera orientation.
    look(dt: number) {
      if (pointer === null) {
        yaw *= Math.exp(-dt / 0.15);
        pitch *= Math.exp(-dt / 0.15);
      }
      if (Math.abs(yaw) + Math.abs(pitch) < 0.0001) return;
      angles.setFromQuaternion(camera.quaternion, "YXZ");
      angles.y += yaw;
      angles.x = THREE.MathUtils.clamp(angles.x + pitch, -1.54, 1.54);
      camera.quaternion.setFromEuler(angles);
    },
    dispose() {
      release();
      canvas.removeEventListener("pointerdown", down, true);
      canvas.removeEventListener("pointermove", drag, true);
      canvas.removeEventListener("pointerup", end, true);
      canvas.removeEventListener("pointercancel", end, true);
      canvas.removeEventListener("lostpointercapture", end);
      window.removeEventListener("blur", release);
    },
  };
}
