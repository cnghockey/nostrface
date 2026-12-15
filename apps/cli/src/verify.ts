/**
 * ow verify --event-file ev.json --dir ./downloads
 * Reports per-file verified/tampered/missing against the published
 * kind-2003 hashes. Exit codes: 0 = all verified, 1 = tampered/missing,
 * 2 = invalid/unsigned event.
 */

import { readFileSync } from "node:fs";
import path from "node:path";

import { parseModelEvent, verifyModelFiles, allVerified } from "@nostrface/core/node";
import { safeJoin } from "./engine/store.js";

export interface VerifySummary {
  verified: number;
  tampered: number;
  missing: number;
  noHashPublished: number;
}

export async function runVerify(
  eventFile: string,
  dir: string,
  write: (s: string) => void = (s) => process.stdout.write(s),
): Promise<number> {
  const raw = JSON.parse(readFileSync(eventFile, "utf8"));
  const parsed = parseModelEvent(raw);
  if (!parsed) {
    write(
      JSON.stringify({
        ok: false,
        error: "invalid or unsigned kind-2003 event: " + eventFile,
      }) + "\n",
    );
    return 2;
  }

  const root = path.resolve(dir);
  for (const f of parsed.files) {
    if (!safeJoin(root, f.name)) {
      write(
        JSON.stringify({
          ok: false,
          error: `unsafe file path in event: ${f.name}`,
        }) + "\n",
      );
      return 2;
    }
  }
  const results = await verifyModelFiles(root, parsed.files, (name) =>
    safeJoin(root, name) ?? path.join(root, "__invalid__"),
  );

  const summary: VerifySummary = { verified: 0, tampered: 0, missing: 0, noHashPublished: 0 };
  for (const r of results) {
    if (r.status === "verified") summary.verified++;
    else if (r.status === "tampered") summary.tampered++;
    else if (r.status === "missing") summary.missing++;
    else if (r.status === "no-hash-published") summary.noHashPublished++;
  }

  const ok = allVerified(results);
  write(
    JSON.stringify(
      {
        ok,
        modelId: parsed.modelId,
        infoHash: parsed.infoHashHex,
        summary,
        results,
      },
      null,
      2,
    ) + "\n",
  );
  return ok ? 0 : 1;
}
