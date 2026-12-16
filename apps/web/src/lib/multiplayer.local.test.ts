/**
 * Local demo-environment integration check for the multiplayer co-explore
 * module (technical plan v1.1 §3.13 acceptance criteria).
 *
 * Runs ONLY against a local demo relay (scripts/demo / @nostrface/relay) via
 * COOP_RELAY_URL — never any external service. Skipped by default so the
 * offline suite stays hermetic:
 *
 *   node scripts/demo/src/demo.js --port=7878 &        # local demo relay
 *   COOP_RELAY_URL=ws://127.0.0.1:7878 npx vitest run src/lib/multiplayer.local.test.ts
 */
import { describe, expect, it } from "vitest";
import { createCoop } from "./multiplayer";

const RELAY_URL = process.env.COOP_RELAY_URL;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe.runIf(Boolean(RELAY_URL))("local demo relay co-explore (§3.13)", () => {
  it(
    "two clients join & sync (≤3s), marks, squad rally, exit + expired cleanup, disabled ⇒ zero broadcast",
    async () => {
      const base = { relays: [RELAY_URL as string], storage: null };
      const a = createCoop(base);
      const b = createCoop(base);

      // 验收 1: two sessions on the same relay see each other, latency ≤ 3s
      a.setEnabled(true);
      b.setEnabled(true);
      a.updatePosition([10, 20, 30], "forest");
      b.updatePosition([-5, 1, 2], "galaxy");
      await sleep(3_000);
      const peersA = a.peers();
      const peersB = b.peers();
      expect(peersA).toHaveLength(1);
      expect(peersB).toHaveLength(1);
      expect(peersA[0].sid).toBe(b.sid);
      expect(peersA[0].pos).toEqual([-5, 1, 2]);
      expect(peersB[0].sid).toBe(a.sid);

      // 验收 3 (marks): badge counting across sessions
      a.markInteresting("coop-demo-infohash");
      await sleep(1_500);
      expect(a.marksFor("coop-demo-infohash")).toBe(1);
      expect(b.marksFor("coop-demo-infohash")).toBe(1);

      // 验收 3 (squad): ≥2 members → rally centroid = members' mean position
      const gid = a.createSquad();
      b.joinSquad(gid);
      await sleep(3_000);
      const squad = a.squad();
      expect(squad?.groupId).toBe(gid);
      expect(squad?.members).toHaveLength(1);
      expect(a.rallyCentroid()).toEqual([-5, 1, 2]);

      // 退出 + 过期清理: b leaves (disable) → a's light point fades after 5s TTL
      b.setEnabled(false);
      await sleep(6_000);
      expect(a.peers()).toHaveLength(0);

      // 验收 2/4 (privacy + zero broadcast): a client that never opts in
      // publishes nothing — verified against the relay's stored events.
      const c = createCoop(base);
      expect(c.isEnabled()).toBe(false);
      const { RelayPool } = await import("@nostrface/core");
      const auditor = new RelayPool([RELAY_URL as string], { timeoutMs: 4000 });
      try {
        await auditor.connect();
        const stored = await auditor.query({ kinds: [20013] });
        const fromC = stored.filter((e) => {
          try {
            return JSON.parse(e.content).sid === c.sid;
          } catch {
            return false;
          }
        });
        expect(fromC).toHaveLength(0); // zero broadcast while not enabled
      } finally {
        auditor.close();
      }

      a.dispose();
      b.dispose();
      c.dispose();
    },
    { timeout: 90_000 },
  );
});