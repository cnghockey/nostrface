/**
 * Small relay-pool client (PRD §4/§5.2): connects to N relays over
 * WebSocket, publishes signed events (NIP-01 ["EVENT"]) and runs queries
 * (["REQ"]) collecting and signature-verifying responses.
 *
 * Deliberately minimal — no NIP-13/WoS, no auto-reconnect; enough for the
 * MVP client and the local relay in server/relay.
 */

import WebSocket from "ws";
import { verifyEvent, type Event } from "nostr-tools";

export interface RelayPoolOptions {
  /** per-relay/per-query timeout in ms */
  timeoutMs?: number;
}

interface PublishWaiters {
  accepted: Set<string>;
  rejected: Set<string>;
  resolve: (r: PublishResult) => void;
  timer: NodeJS.Timeout;
}

interface PendingQuery {
  subId: string;
  events: Event[];
  seen: Set<string>;
  relaysSeenEose: number;
  relayCount: number;
  resolve: (events: Event[]) => void;
  timer: NodeJS.Timeout;
}

export interface RelaySubscriptionHandlers {
  onEvent: (event: Event, relayUrl: string) => void;
  onEose?: (relayUrl: string) => void;
  onAllEose?: () => void;
  onDisconnect?: () => void;
}

export interface RelaySubscription {
  readonly subId: string;
  close: () => void;
}

interface ActiveSubscription {
  subId: string;
  seen: Set<string>;
  eosedRelays: Set<string>;
  allEoseFired: boolean;
  handlers: RelaySubscriptionHandlers;
}

const MAX_SUB_SEEN_IDS = 2048;

export class RelayPool {
  private sockets = new Map<string, WebSocket>();
  private queries = new Map<string, PendingQuery>();
  private subscriptions = new Map<string, ActiveSubscription>();
  private publishWaiters = new Map<string, PublishWaiters>();
  private timeoutMs: number;

  constructor(public readonly relayUrls: string[], options: RelayPoolOptions = {}) {
    this.timeoutMs = options.timeoutMs ?? 5000;
  }

  get connectedRelays(): string[] {
    return [...this.sockets.keys()];
  }

  /** Connect to every configured relay. Waits for all relays to settle, then rejects if any failed. */
  async connect(): Promise<void> {
    const results = await Promise.allSettled(
      this.relayUrls.map(
        (url) =>
          new Promise<void>((resolve, reject) => {
            const ws = new WebSocket(url);
            const timer = setTimeout(() => {
              ws.terminate();
              reject(new Error(`relay connect timeout: ${url}`));
            }, this.timeoutMs);
            ws.on("open", () => {
              clearTimeout(timer);
              this.sockets.set(url, ws);
              this.attach(url, ws);
              resolve();
            });
            ws.on("error", (err) => {
              clearTimeout(timer);
              reject(err);
            });
          }),
      ),
    );
    const failed = results.find(
      (r): r is PromiseRejectedResult => r.status === "rejected",
    );
    if (failed) throw failed.reason;
  }

  private sendToAll(payload: string): void {
    for (const ws of this.sockets.values()) {
      try {
        if (ws.readyState === WebSocket.OPEN) ws.send(payload);
      } catch {
        /* ignore closed socket */
      }
    }
  }

  private attach(url: string, ws: WebSocket): void {
    ws.on("message", (data) => {
      let msg: unknown;
      try {
        msg = JSON.parse(data.toString());
      } catch {
        return;
      }
      if (!Array.isArray(msg)) return;
      const [type, ...rest] = msg as [string, ...unknown[]];
      if (type === "EVENT" && typeof rest[0] === "string" && rest[1] && typeof rest[1] === "object") {
        const subId = rest[0] as string;
        const ev = rest[1] as Event;
        const q = this.queries.get(subId);
        if (q && typeof ev.id === "string" && !q.seen.has(ev.id) && verifyEvent(ev)) {
          q.seen.add(ev.id);
          q.events.push(ev);
        }
        const sub = this.subscriptions.get(subId);
        if (sub && typeof ev.id === "string" && !sub.seen.has(ev.id) && verifyEvent(ev)) {
          if (sub.seen.size >= MAX_SUB_SEEN_IDS) {
            const oldest = sub.seen.values().next().value;
            if (oldest !== undefined) sub.seen.delete(oldest);
          }
          sub.seen.add(ev.id);
          try {
            sub.handlers.onEvent(ev, url);
          } catch {
            /* isolate subscriber callback errors */
          }
        }
      } else if (type === "EOSE" && typeof rest[0] === "string") {
        const subId = rest[0];
        const q = this.queries.get(subId);
        if (q) {
          q.relaysSeenEose += 1;
          if (q.relaysSeenEose >= q.relayCount) this.finishQuery(q);
        }
        const sub = this.subscriptions.get(subId);
        if (sub) {
          sub.eosedRelays.add(url);
          try {
            sub.handlers.onEose?.(url);
          } catch {
            /* ignore */
          }
          if (!sub.allEoseFired && sub.eosedRelays.size >= this.sockets.size) {
            sub.allEoseFired = true;
            try {
              sub.handlers.onAllEose?.();
            } catch {
              /* ignore */
            }
          }
        }
      } else if (type === "OK" && typeof rest[0] === "string" && typeof rest[1] === "boolean") {
        const w = this.publishWaiters.get(rest[0]);
        if (w) {
          if (rest[1]) w.accepted.add(url);
          else w.rejected.add(url);
          if (w.accepted.size + w.rejected.size >= this.sockets.size) {
            this.finishPublish(rest[0] as string, w);
          }
        }
      }
      // NOTICE / CLOSED ignored for MVP
    });
    ws.on("close", () => {
      this.sockets.delete(url);
      if (this.sockets.size === 0 && this.subscriptions.size > 0) {
        for (const sub of this.subscriptions.values()) {
          try {
            sub.handlers.onDisconnect?.();
          } catch {
            /* ignore */
          }
        }
      }
    });
  }

  private finishQuery(q: PendingQuery): void {
    clearTimeout(q.timer);
    this.queries.delete(q.subId);
    this.sendToAll(JSON.stringify(["CLOSE", q.subId]));
    q.resolve(q.events);
  }

  private finishPublish(eventId: string, w: PublishWaiters): void {
    clearTimeout(w.timer);
    if (this.publishWaiters.get(eventId) === w) this.publishWaiters.delete(eventId);
    w.resolve({
      accepted: w.accepted.size > 0,
      acceptedBy: [...w.accepted],
      rejectedBy: [...w.rejected],
    });
  }

  /** Publish a signed event; resolves once every relay answered OK (or timeout). */
  publish(event: Event): Promise<PublishResult> {
    return new Promise((resolve) => {
      if (this.sockets.size === 0) {
        resolve({ accepted: false, acceptedBy: [], rejectedBy: [] });
        return;
      }
      const waiters: PublishWaiters = {
        accepted: new Set<string>(),
        rejected: new Set<string>(),
        resolve,
        timer: setTimeout(() => this.finishPublish(event.id, waiters), this.timeoutMs),
      };
      this.publishWaiters.set(event.id, waiters);
      const payload = JSON.stringify(["EVENT", event]);
      this.sendToAll(payload);
    });
  }

  /** REQ a filter on every relay; returns signature-verified events. */
  query(filter: Record<string, unknown>): Promise<Event[]> {
    return new Promise((resolve) => {
      if (this.sockets.size === 0) {
        resolve([]);
        return;
      }
      const subId = `sub-${Math.random().toString(36).slice(2, 10)}`;
      const timer = setTimeout(() => this.finishQuery(q), this.timeoutMs);
      const q: PendingQuery = {
        subId,
        events: [],
        seen: new Set<string>(),
        relaysSeenEose: 0,
        relayCount: this.sockets.size,
        resolve,
        timer,
      };
      this.queries.set(subId, q);
      this.sendToAll(JSON.stringify(["REQ", subId, filter]));
    });
  }

  /**
   * Open a persistent NIP-01 subscription across all connected relays.
   * Signature-verified events are delivered before and after EOSE until `close()`.
   */
  subscribe(
    filter: Record<string, unknown> | Record<string, unknown>[],
    handlers: RelaySubscriptionHandlers,
  ): RelaySubscription {
    const subId = `live-${Math.random().toString(36).slice(2, 10)}`;
    if (this.sockets.size === 0) {
      return { subId, close: () => {} };
    }
    const sub: ActiveSubscription = {
      subId,
      seen: new Set<string>(),
      eosedRelays: new Set<string>(),
      allEoseFired: false,
      handlers,
    };
    this.subscriptions.set(subId, sub);
    const filters = Array.isArray(filter) ? filter : [filter];
    this.sendToAll(JSON.stringify(["REQ", subId, ...filters]));
    return {
      subId,
      close: () => {
        if (!this.subscriptions.delete(subId)) return;
        this.sendToAll(JSON.stringify(["CLOSE", subId]));
      },
    };
  }

  close(): void {
    for (const subId of this.subscriptions.keys()) {
      this.sendToAll(JSON.stringify(["CLOSE", subId]));
    }
    this.subscriptions.clear();
    for (const ws of this.sockets.values()) {
      try {
        ws.close();
      } catch {
        /* ignore */
      }
    }
    this.sockets.clear();
  }
}

export interface PublishResult {
  accepted: boolean;
  acceptedBy: string[];
  rejectedBy: string[];
}