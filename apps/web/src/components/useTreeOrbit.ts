import { useEffect, type RefObject } from "react";
import type { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";

export function useTreeOrbit(orbit: RefObject<OrbitControls | null>, paused: boolean, camera: object, animate?: (elapsed: number) => void) {
  useEffect(() => {
    const controls = orbit.current;
    if (!controls || paused) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    let visible = false;
    let interacting = false;
    let resumeAt = 0;
    let last = 0;
    controls.autoRotateSpeed = .75; // One revolution every 80 seconds.

    const tick = (now: number) => {
      const elapsed = Math.min(now - last, 50);
      last = now;
      if (now > resumeAt) {
        if (animate) animate(elapsed);
        else {
          controls.autoRotate = true;
          controls.update(elapsed / 1000);
          controls.autoRotate = false;
        }
      }
      frame = requestAnimationFrame(tick);
    };
    const sync = () => {
      cancelAnimationFrame(frame);
      if (visible && !interacting && !reduced.matches) {
        last = performance.now();
        frame = requestAnimationFrame(tick);
      }
    };
    const start = () => { interacting = true; sync(); };
    const end = () => {
      interacting = false;
      resumeAt = performance.now() + 3000;
      sync();
    };
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      sync();
    });
    observer.observe(controls.domElement!);
    reduced.addEventListener("change", sync);
    controls.addEventListener("start", start);
    controls.addEventListener("end", end);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      reduced.removeEventListener("change", sync);
      controls.removeEventListener("start", start);
      controls.removeEventListener("end", end);
    };
  }, [orbit, paused, camera, animate]);

}
