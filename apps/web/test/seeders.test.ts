import { describe, expect, it } from "vitest";
import { generateSecretKey, getPublicKey } from "nostr-tools";
import {
  createSeedingStatusEvent,
  parseSeedingStatusEvent,
  type ParsedSeedingStatus,
} from "@nostrface/core";
import { rankSeeders, type SeederJudgement } from "../src/lib/seeders";

const infoHashHex = "a".repeat(40);
const alice = generateSecretKey();
const bob = generateSecretKey();
const carol = generateSecretKey();

function status(key: Uint8Array, createdAt: number): ParsedSeedingStatus {
  const parsed = parseSeedingStatusEvent(
    createSeedingStatusEvent({ infoHashHex, modelId: "org/model", createdAt }, key),
  );
  if (!parsed) throw new Error("status did not parse");
  return parsed;
}

const judge =
  (trusted: Uint8Array[] = [], hidden: Uint8Array[] = []) =>
  (pubkey: string): SeederJudgement => ({
    trusted: trusted.some((k) => getPublicKey(k) === pubkey),
    hidden: hidden.some((k) => getPublicKey(k) === pubkey),
  });

describe("rankSeeders", () => {
  it("keeps one row per seeder: their newest status", () => {
    const old = status(alice, 100);
    const fresh = status(alice, 200);
    const { seeders } = rankSeeders([old, fresh], judge());
    expect(seeders).toHaveLength(1);
    expect(seeders[0].status.event.id).toBe(fresh.event.id);
  });

  it("puts trusted seeders first, then the newest", () => {
    const { seeders } = rankSeeders(
      [status(alice, 300), status(bob, 100), status(carol, 200)],
      judge([bob]),
    );
    expect(seeders.map((s) => s.status.event.pubkey)).toEqual(
      [bob, alice, carol].map((k) => getPublicKey(k)),
    );
    expect(seeders.map((s) => s.trusted)).toEqual([true, false, false]);
  });

  it("still lists every seeder as self-claimed when the viewer follows nobody", () => {
    const { seeders, hidden } = rankSeeders([status(alice, 1), status(bob, 2)], judge());
    expect(seeders).toHaveLength(2);
    expect(seeders.every((s) => !s.trusted)).toBe(true);
    expect(hidden).toBe(0);
  });

  it("leaves out muted seeders and counts them", () => {
    const { seeders, hidden } = rankSeeders(
      [status(alice, 1), status(bob, 2), status(bob, 3)],
      judge([], [bob]),
    );
    expect(seeders.map((s) => s.status.event.pubkey)).toEqual([getPublicKey(alice)]);
    expect(hidden).toBe(1);
  });
});
