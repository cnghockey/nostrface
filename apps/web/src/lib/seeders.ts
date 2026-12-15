/**
 * Seeders to zap on a model page (NIP-57).
 *
 * A kind-2005 "I'm seeding this" status is a self-claim: anyone can sign one.
 * Seeders the viewer trusts come first, by the same rule as trusted
 * swarm-health reports (`isTrustedAuthority`: self, a local follow, or a follow
 * in the viewer's kind:3 list). Everyone else stays listed and is labelled
 * self-claimed, also when no follow list is loaded. Muted and overmuted
 * seeders are left out, as in the comments.
 */
import type { ParsedSeedingStatus } from "@nostrface/core";

export interface SeederJudgement {
  trusted: boolean;
  hidden: boolean;
}

export interface RankedSeeder {
  /** The newest status this pubkey signed for the infohash. */
  status: ParsedSeedingStatus;
  trusted: boolean;
}

export interface RankedSeeders {
  seeders: RankedSeeder[];
  /** Seeders left out by the mute / overmute filter. */
  hidden: number;
}

/** One row per seeder (their newest status): trusted first, then newest first. */
export function rankSeeders(
  statuses: ParsedSeedingStatus[],
  judge: (pubkey: string) => SeederJudgement,
): RankedSeeders {
  const newest = new Map<string, ParsedSeedingStatus>();
  for (const s of statuses) {
    const pubkey = s.event.pubkey.toLowerCase();
    const current = newest.get(pubkey);
    if (!current || s.event.created_at > current.event.created_at) newest.set(pubkey, s);
  }
  const seeders: RankedSeeder[] = [];
  let hidden = 0;
  for (const [pubkey, status] of newest) {
    const j = judge(pubkey);
    if (j.hidden) {
      hidden += 1;
      continue;
    }
    seeders.push({ status, trusted: j.trusted });
  }
  seeders.sort(
    (a, b) =>
      Number(b.trusted) - Number(a.trusted) ||
      b.status.event.created_at - a.status.event.created_at,
  );
  return { seeders, hidden };
}
