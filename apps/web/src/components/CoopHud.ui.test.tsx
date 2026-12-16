// @vitest-environment jsdom
/**
 * §3.2/§3.3/§3.13 production UI wiring — review fix (Medium).
 *
 * The squad-join and interesting-model marker used to exist only as internal
 * logic (lib/multiplayer.ts createCoop.joinSquad / markInteresting) with no
 * real mount point. These tests pin the production wiring inside CoopHud:
 * the join-by-group-id input + 加入 button call client.joinSquad, and the
 * 有趣 button calls client.markInteresting with the focused model hash
 * (disabled until a model is focused).
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import type { CoopClient } from "../lib/multiplayer";
import { CoopHud } from "./CoopHud";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

interface Calls {
  joined: string[];
  marked: string[];
  created: number;
  left: number;
}

function makeClient() {
  const calls: Calls = { joined: [], marked: [], created: 0, left: 0 };
  const client = {
    isEnabled: () => true,
    setEnabled: () => undefined,
    squad: () => null,
    peers: () => [],
    createSquad: () => void (calls.created += 1),
    joinSquad: (id: string) => void calls.joined.push(id),
    leaveSquad: () => void (calls.left += 1),
    rallyCentroid: () => null,
    markInteresting: (h: string) => void calls.marked.push(h),
  } as unknown as CoopClient;
  return { client, calls };
}

let root: Root | null = null;
afterEach(() => {
  root?.unmount();
  root = null;
  document.body.innerHTML = "";
});

function mount(node: React.ReactElement) {
  const el = document.createElement("div");
  document.body.appendChild(el);
  root = createRoot(el);
  act(() => {
    root!.render(node);
  });
  return el;
}

function button(el: ParentNode, ariaLabel: string): HTMLButtonElement {
  const btn = [...el.querySelectorAll("button")].find(
    (b) => b.getAttribute("aria-label") === ariaLabel,
  ) as HTMLButtonElement | undefined;
  if (!btn) throw new Error(`button ${ariaLabel} not mounted`);
  return btn;
}

describe("CoopHud production UI wiring (Medium #6)", () => {
  it("mounts a join-by-group-id control that calls client.joinSquad", () => {
    const { client, calls } = makeClient();
    const el = mount(<CoopHud client={client} />);

    const input = el.querySelector(
      'input[aria-label="Join squad group id"]',
    ) as HTMLInputElement | null;
    expect(input).toBeTruthy();
 // 加入 disabled until an id is typed.
    expect(button(el, "Join squad").disabled).toBe(true);

 // Type into the controlled input (React native setter + input event).
    const setter = Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      "value",
    )!.set!;
    act(() => {
      setter.call(input, "  squad-42  ");
      input!.dispatchEvent(new Event("input", { bubbles: true }));
    });
    act(() => {
      button(el, "Join squad").click();
    });
    expect(calls.joined).toEqual(["squad-42"]);
  });

  it("mounts an interesting-model button that marks the focused model", () => {
    const { client, calls } = makeClient();
    const el = mount(<CoopHud client={client} focusedHash="HASH-1" />);
    act(() => {
      button(el, "Mark interesting model").click();
    });
    expect(calls.marked).toEqual(["HASH-1"]);
  });

  it("keeps Interesting disabled when no model is focused", () => {
    const { client, calls } = makeClient();
    const el = mount(<CoopHud client={client} />);
    const btn = button(el, "Mark interesting model");
    expect(btn.disabled).toBe(true);
    act(() => {
      btn.click();
    });
    expect(calls.marked).toEqual([]);
  });

  it("keeps Interesting enabled-only while co-op is enabled", () => {
    const client = {
      isEnabled: () => false,
      setEnabled: () => undefined,
      squad: () => null,
      peers: () => [],
      createSquad: () => undefined,
      joinSquad: () => undefined,
      leaveSquad: () => undefined,
      rallyCentroid: () => null,
      markInteresting: () => undefined,
    } as unknown as CoopClient;
    const el = mount(<CoopHud client={client} focusedHash="HASH-1" />);
    expect(
      el.querySelector('button[aria-label="Mark interesting model"]'),
    ).toBeNull();
  });
});