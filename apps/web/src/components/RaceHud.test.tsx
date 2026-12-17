// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { ForestRace } from "../lib/forestRace";
import { RaceHud } from "./RaceHud";

it("steers with a drag, looks independently with right drag and releases on blur", () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  const race = new ForestRace();
  race.start([]);
  const active = vi.fn();
  act(() => root.render(<RaceHud controller={race} canopies={[]} onActive={active} />));
  try {
    const area = host.querySelector<HTMLElement>('[data-testid="race-camera"]')!;
    area.setPointerCapture = vi.fn();
    function send(type: string, x: number, button = 0) {
      const event = new MouseEvent(type, { bubbles: true, clientX: x, clientY: x, button });
      Object.defineProperty(event, "pointerId", {value: 1});
      area.dispatchEvent(event);
    }
    send("pointerdown", 0);
    send("pointermove", 100);
    expect(race.yaw).toBeCloseTo(0.5);
    expect(race.elevation).toBeGreaterThan(0.367);
    send("lostpointercapture", 100);
    send("pointermove", 250);
    expect(race.yaw).toBeCloseTo(0.5);
    send("pointerdown", 0, 2);
    send("pointermove", 200, 2);
    expect(race.cameraYaw).toBeCloseTo(1.5);
    expect(race.yaw).toBeCloseTo(0.5);
    window.dispatchEvent(new Event("blur"));
    send("pointermove", 300);
    for (let i=0; i<30; i++) race.update(50, new Set());
    expect(race.cameraYaw).toBeCloseTo(race.yaw);
    expect(race.elevation).toBeCloseTo(0.367);
    act(() => window.dispatchEvent(new KeyboardEvent("keydown", {key:"Escape"})));
    expect(race.active()).toBe(false);
    expect(active).toHaveBeenCalledWith(false);
  } finally {
    act(() => root.unmount());
  }
});
