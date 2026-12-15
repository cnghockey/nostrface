import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { WebSocketServer, WebSocket } from "ws";
import { generateSecretKey, finalizeEvent, verifyEvent, type EventTemplate } from "nostr-tools";
import { RelayPool } from "../src/relay.js";
import { createModelEvent } from "../src/nip35.js";

const secretKey = generateSecretKey();

let server: WebSocketServer;
let port: number;
const stored: any[] = [];
const liveSubs = new Map<WebSocket, Map<string, any>>();

beforeAll(async () => {
  // Minimal NIP-01 relay: stores verified EVENTs, answers REQ/EOSE, broadcasts live EVENTs, replies OK.
  server = new WebSocketServer({ port: 0, host: "127.0.0.1" });
  await new Promise<void>((res, rej) => {
    server.once("listening", res);
    server.once("error", rej);
  });
  port = (server.address() as any).port;
  server.on("connection", (ws) => {
    const subs = new Map<string, any>();
    liveSubs.set(ws, subs);
    ws.on("close", () => liveSubs.delete(ws));
    ws.on("message", (data) => {
      let msg: any;
      try {
        msg = JSON.parse(data.toString());
      } catch {
        return;
      }
      if (!Array.isArray(msg)) return;
      if (msg[0] === "EVENT" && msg[1]) {
        const ev = msg[1];
        if (verifyEvent(ev)) {
          stored.push(ev);
          ws.send(JSON.stringify(["OK", ev.id, true, ""]));
          for (const [peer, peerSubs] of liveSubs) {
            if (peer.readyState !== WebSocket.OPEN) continue;
            for (const [subId, filter] of peerSubs) {
              if (!filter.kinds || filter.kinds.includes(ev.kind)) {
                peer.send(JSON.stringify(["EVENT", subId, ev]));
              }
            }
          }
        } else {
          ws.send(JSON.stringify(["OK", ev.id, false, "invalid: bad signature"]));
        }
      } else if (msg[0] === "REQ" && typeof msg[1] === "string" && msg[2]) {
        const [subId, filter] = [msg[1], msg[2]] as const;
        subs.set(subId, filter);
        for (const ev of stored) {
          if (filter.kinds?.includes(ev.kind)) {
            ws.send(JSON.stringify(["EVENT", subId, ev]));
          }
        }
        ws.send(JSON.stringify(["EOSE", subId]));
      } else if (msg[0] === "CLOSE" && typeof msg[1] === "string") {
        subs.delete(msg[1]);
      }
    });
  });
});

afterAll(async () => {
  server?.close();
  await new Promise((res) => setTimeout(res, 50));
});

describe("RelayPool (ws publish/query)", () => {
  it("publishes a signed kind-2003 event and receives OK", async () => {
    const pool = new RelayPool([`ws://127.0.0.1:${port}`], { timeoutMs: 3000 });
    await pool.connect();
    expect(pool.connectedRelays).toHaveLength(1);

    const event = createModelEvent(
      {
        title: "relay-test-model",
        modelId: "test/relay-model",
        infoHashHex: "c".repeat(40),
        files: [{ name: "m.bin", size: 10 }],
      },
      secretKey,
    );
    const result = await pool.publish(event);
    expect(result.accepted).toBe(true);
    expect(stored.some((e) => e.id === event.id)).toBe(true);
    pool.close();
  });

  it("queries kind 2003 events and gets signature-verified results", async () => {
    const pool = new RelayPool([`ws://127.0.0.1:${port}`], { timeoutMs: 3000 });
    await pool.connect();
    const events = await pool.query({ kinds: [2003] });
    expect(events.length).toBeGreaterThanOrEqual(1);
    for (const ev of events) {
      expect(verifyEvent(ev)).toBe(true);
      expect(ev.kind).toBe(2003);
    }
    pool.close();
  });

  it("a relay rejects events with bad signatures", async () => {
    const pool = new RelayPool([`ws://127.0.0.1:${port}`], { timeoutMs: 3000 });
    await pool.connect();
    const template: EventTemplate = {
      kind: 2003,
      created_at: Math.floor(Date.now() / 1000),
      tags: [["t", "forged"]],
      content: "",
    };
    const ev = finalizeEvent(template, secretKey);
    // tamper with content after signing → invalid sig
    const forged = { ...ev, content: "forged!" };
    const result = await pool.publish(forged);
    expect(result.accepted).toBe(false);
    expect(result.rejectedBy).toHaveLength(1);
    pool.close();
  });

  it("connect() rejects when the relay is unreachable", async () => {
    const pool = new RelayPool(["ws://127.0.0.1:1"], { timeoutMs: 1000 });
    await expect(pool.connect()).rejects.toThrow();
  });

  it("connect() settles all relays so healthy ones remain connected when another fails", async () => {
    const pool = new RelayPool(["ws://127.0.0.1:1", `ws://127.0.0.1:${port}`], { timeoutMs: 1500 });
    await expect(pool.connect()).rejects.toThrow();
    expect(pool.connectedRelays).toEqual([`ws://127.0.0.1:${port}`]);
    pool.close();
  });

  it("subscribe() streams live verified events after EOSE until closed", async () => {
    const subPool = new RelayPool([`ws://127.0.0.1:${port}`], { timeoutMs: 3000 });
    const pubPool = new RelayPool([`ws://127.0.0.1:${port}`], { timeoutMs: 3000 });
    await Promise.all([subPool.connect(), pubPool.connect()]);

    const received: string[] = [];
    let eoseFired = false;
    const liveHit = new Promise<void>((resolve) => {
      const sub = subPool.subscribe(
        { kinds: [3] },
        {
          onEvent: (ev) => {
            received.push(ev.id);
            if (eoseFired) {
              sub.close();
              resolve();
            }
          },
          onAllEose: () => {
            eoseFired = true;
            const liveContact = finalizeEvent(
              {
                kind: 3,
                created_at: Math.floor(Date.now() / 1000),
                tags: [["p", "d".repeat(64)]],
                content: "",
              } as EventTemplate,
              secretKey,
            );
            void pubPool.publish(liveContact);
          },
        },
      );
    });

    await liveHit;
    expect(eoseFired).toBe(true);
    expect(received.length).toBeGreaterThanOrEqual(1);
    subPool.close();
    pubPool.close();
  });
});