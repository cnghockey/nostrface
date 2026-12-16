import { expect, it, vi } from "vitest";
import type { Event } from "nostr-tools";
import type { ParsedModelEvent } from "@nostrface/core";
import { readModelPage } from "./feed";

vi.mock("@nostrface/core", async (original) => ({
  ...await original<typeof import("@nostrface/core")>(),
  parseModelEvent: (event: Event) => ({ event, infoHashHex: event.id }),
}));

it("replaces cached models atomically across multiple relay slices", async () => {
  const cached = [{ infoHashHex: "stale" }] as ParsedModelEvent[];
  const events = Array.from({ length: 301 }, (_, i) =>
    ({ id: String(i), created_at: i }) as Event);
  const publish = vi.fn();
  const page = await readModelPage([...events, events[0]], false, () => cached, publish, () => false);
  expect(publish).not.toHaveBeenCalled();
  expect(page.map(m => m.infoHashHex)).toEqual(events.map(e => e.id).reverse());
});
