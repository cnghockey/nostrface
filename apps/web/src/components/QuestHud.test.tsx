// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";
import type { ParsedModelEvent } from "@nostrface/core";
import { createQuestHudFor } from "../lib/questHud";
import { GardenerHud } from "./QuestHud";

it("pages a large gardener list and clamps the page after filtering", () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  const models = Array.from({ length: 392 }, (_, i) => ({
    title: `Tree ${i}`, infoHashHex: i.toString(16).padStart(40, "0"),
  } as ParsedModelEvent));
  const controller = createQuestHudFor([]);
  const render = (count: number) => act(() => {
    root.render(<GardenerHud controller={controller} models={models.slice(0, count)} seedersOf={() => 0} />);
  });
  try {
    render(392);
    expect(host.querySelectorAll("button[title]")).toHaveLength(6);
    act(() => host.querySelector<HTMLButtonElement>('button[aria-label="Next page"]')!.click());
    expect(host.textContent).toContain("Tree 6");
    render(2);
    expect(host.querySelectorAll("button[title]")).toHaveLength(2);
    expect(host.textContent).toContain("Tree 0");
  } finally {
    act(() => root.unmount());
  }
});
