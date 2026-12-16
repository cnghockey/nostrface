// @vitest-environment jsdom
/**
 * §3.3 领地标记 production UI wiring — review fix (Medium).
 *
 * The territory badge logic lived only inside lib/identityFx.ts
 * (markTerritory/unmarkTerritory) with no real mount point. These tests pin
 * the IdentityHud wiring: when logged in with a focused model, a 🚩
 * 标记领地 button is mounted, its click delegates to onToggleTerritory with
 * the focused hash, and the label flips to 取消领地 once isTerritory reports
 * the badge as persisted.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { IdentityHud } from "./IdentityHud";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("../lib/useViewer", () => ({
  useViewer: () => ({ loggedIn: true, viewerPubkey: "viewer-pk" }),
  useContributionStats: (total: number) => ({ mine: 3, total }),
}));

let root: Root | null = null;
afterEach(() => {
  root?.unmount();
  root = null;
  document.body.innerHTML = "";
});

function button(el: ParentNode, ariaLabel: string): HTMLButtonElement {
  const btn = [...el.querySelectorAll("button")].find(
    (b) => b.getAttribute("aria-label") === ariaLabel,
  ) as HTMLButtonElement | undefined;
  if (!btn) throw new Error(`button ${ariaLabel} not mounted`);
  return btn;
}

describe("IdentityHud territory wiring (Medium #6)", () => {
  it("mounts the territory button and delegates toggles to the scene callback", () => {
    const toggles: string[] = [];
    let marked = false;
    const el = document.createElement("div");
    document.body.appendChild(el);
    root = createRoot(el);
    act(() => {
      root!.render(
        <IdentityHud
          totalModels={10}
          focusedHash="abc123"
          isTerritory={() => marked}
          onToggleTerritory={(h) => {
            toggles.push(h);
            marked = !marked;
          }}
        />,
      );
    });

    const btn = button(el, "Claim territory");
    expect(btn.textContent).toContain("Claim territory");
    act(() => {
      btn.click();
    });
    expect(toggles).toEqual(["abc123"]);
 // After the toggle the label flips to Release territory (badge persisted).
    expect(button(el, "Release territory").textContent).toContain("Release territory");

    act(() => {
      button(el, "Release territory").click();
    });
    expect(toggles).toEqual(["abc123", "abc123"]);
    expect(button(el, "Claim territory")).toBeTruthy();
  });

  it("hides the territory button when no model is focused", () => {
    const el = document.createElement("div");
    document.body.appendChild(el);
    root = createRoot(el);
    act(() => {
      root!.render(<IdentityHud totalModels={10} focusedHash={null} />);
    });
    expect(
      el.querySelector('button[aria-label="Claim territory"]'),
    ).toBeNull();
  });
});