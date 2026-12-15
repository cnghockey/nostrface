import { afterEach, describe, expect, it, vi } from "vitest";
import { finalizeEvent, generateSecretKey, getPublicKey, verifyEvent, type Event } from "nostr-tools";
import {
  bolt11Msat,
  checkZapReceipt,
  fetchZapEndpoint,
  requestZapInvoice,
  signZapRequest,
  tallyZapReceipts,
  type ZapEndpoint,
} from "../src/lib/zap";

// Only the bolt11 prefix (amount) is read, so the rest can be filler.
const invoice = (amount: string) => `lnbc${amount}1${"p".repeat(60)}`;

const publisherKey = generateSecretKey();
const publisher = getPublicKey(publisherKey);
const serverKey = generateSecretKey();
const server = getPublicKey(serverKey);
const senderKey = generateSecretKey();

const model: Event = finalizeEvent(
  { kind: 2003, created_at: 1, tags: [["d", "org/model"]], content: "" },
  publisherKey,
);

const endpoint: ZapEndpoint = {
  lud16: "alice@ln.example",
  callback: "https://ln.example/cb",
  minSendable: 1000,
  maxSendable: 100_000_000,
  nostrPubkey: server,
  lnurl: "lnurl1test",
  commentAllowed: 0,
};

function zapRequest(opts: { e?: string; p?: string; amount?: string } = {}): Event {
  return finalizeEvent(
    {
      kind: 9734,
      created_at: 2,
      content: "",
      tags: [
        ["p", opts.p ?? publisher],
        ["e", opts.e ?? model.id],
        ["amount", opts.amount ?? "21000"],
        ["relays", "wss://relay.example"],
      ],
    },
    senderKey,
  );
}

function receipt(request: Event, bolt11 = invoice("210n"), key = serverKey): Event {
  return finalizeEvent(
    {
      kind: 9735,
      created_at: 3,
      content: "",
      tags: [
        ["p", publisher],
        ["e", model.id],
        ["P", request.pubkey],
        ["bolt11", bolt11],
        ["description", JSON.stringify(request)],
      ],
    },
    key,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("bolt11Msat", () => {
  it("reads the amount from the invoice prefix", () => {
    expect(bolt11Msat(invoice("210n"))).toBe(21_000);
    expect(bolt11Msat(invoice("10u"))).toBe(1_000_000);
  });
});

describe("checkZapReceipt", () => {
  it("counts a receipt that the LNURL server signed for this event", () => {
    expect(checkZapReceipt(receipt(zapRequest()), model.id, publisher, server)).toBe(21_000);
  });

  it("rejects a receipt signed by any other key", () => {
    const spoof = receipt(zapRequest(), invoice("210n"), generateSecretKey());
    expect(checkZapReceipt(spoof, model.id, publisher, server)).toBe(0);
  });

  it("rejects a receipt changed after signing", () => {
    const r = receipt(zapRequest());
    const changed = { ...r, tags: r.tags.map((t) => (t[0] === "bolt11" ? ["bolt11", invoice("10u")] : t)) };
    expect(checkZapReceipt(changed, model.id, publisher, server)).toBe(0);
  });

  it("rejects a zap request for another event or another recipient", () => {
    const otherEvent = "f".repeat(64);
    expect(checkZapReceipt(receipt(zapRequest({ e: otherEvent })), model.id, publisher, server)).toBe(0);
    const otherRecipient = getPublicKey(generateSecretKey());
    expect(checkZapReceipt(receipt(zapRequest({ p: otherRecipient })), model.id, publisher, server)).toBe(0);
  });

  it("rejects a bolt11 amount that is not the requested amount", () => {
    const r = receipt(zapRequest({ amount: "21000" }), invoice("10u"));
    expect(checkZapReceipt(r, model.id, publisher, server)).toBe(0);
  });

  it("rejects a description that is not a validly signed zap request", () => {
    const request = { ...zapRequest(), content: "changed after signing" };
    expect(checkZapReceipt(receipt(request), model.id, publisher, server)).toBe(0);
  });
});

describe("tallyZapReceipts", () => {
  it("counts each invoice once and skips receipts that fail the check", () => {
    const small = receipt(zapRequest());
    const big = receipt(zapRequest({ amount: "1000000" }), invoice("10u"));
    const spoof = receipt(zapRequest({ amount: "1000000000" }), invoice("10m"), generateSecretKey());
    expect(tallyZapReceipts([small, small, big, spoof], model.id, publisher, server)).toEqual({
      sats: 1021,
      count: 2,
    });
  });
});

describe("fetchZapEndpoint", () => {
  const good = {
    tag: "payRequest",
    callback: "https://ln.example/cb",
    minSendable: 1000,
    maxSendable: 100_000_000,
    allowsNostr: true,
    nostrPubkey: server,
    commentAllowed: 140,
  };
  const serve = (body: unknown) => {
    const f = vi.fn(async () => ({ ok: true, json: async () => body }));
    vi.stubGlobal("fetch", f);
    return f;
  };

  it("reads a NIP-57 LNURL-pay endpoint from a lightning address", async () => {
    const f = serve(good);
    const e = await fetchZapEndpoint("alice@ln.example");
    expect(f).toHaveBeenCalledWith("https://ln.example/.well-known/lnurlp/alice", expect.anything());
    expect(e?.nostrPubkey).toBe(server);
    expect(e?.lnurl.startsWith("lnurl1")).toBe(true);
    expect(e?.commentAllowed).toBe(140);
  });

  it.each([
    ["no allowsNostr", { ...good, allowsNostr: false }],
    ["a bad nostrPubkey", { ...good, nostrPubkey: "not-hex" }],
    ["an http callback", { ...good, callback: "http://ln.example/cb" }],
    ["not a payRequest", { ...good, tag: "withdrawRequest" }],
  ])("returns null for %s", async (_name, body) => {
    serve(body);
    expect(await fetchZapEndpoint("alice@ln.example")).toBeNull();
  });

  it("returns null when the request fails (CORS) or the address is malformed", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("Failed to fetch"))));
    expect(await fetchZapEndpoint("alice@ln.example")).toBeNull();
    expect(await fetchZapEndpoint("not-an-address")).toBeNull();
  });
});

describe("requestZapInvoice", () => {
  it("sends the amount, the signed zap request and the lnurl, and returns the invoice", async () => {
    const f = vi.fn(async (_url: string) => ({ json: async () => ({ pr: invoice("210n") }) }));
    vi.stubGlobal("fetch", f);
    const request = zapRequest();
    expect(await requestZapInvoice(endpoint, request, 21_000)).toBe(invoice("210n"));
    const url = new URL(f.mock.calls[0][0]);
    expect(url.origin + url.pathname).toBe("https://ln.example/cb");
    expect(url.searchParams.get("amount")).toBe("21000");
    expect(JSON.parse(url.searchParams.get("nostr")!).id).toBe(request.id);
    expect(url.searchParams.get("lnurl")).toBe("lnurl1test");
  });

  it("refuses an invoice for another amount", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ json: async () => ({ pr: invoice("10u") }) })));
    await expect(requestZapInvoice(endpoint, zapRequest(), 21_000)).rejects.toThrow(/not the zap amount/);
  });

  it("refuses an amount outside the server's range without a request", async () => {
    const f = vi.fn();
    vi.stubGlobal("fetch", f);
    await expect(requestZapInvoice(endpoint, zapRequest(), 500)).rejects.toThrow(/amount must be/);
    expect(f).not.toHaveBeenCalled();
  });
});

describe("signZapRequest", () => {
  const tag = (e: Event, name: string) => e.tags.find((t) => t[0] === name);

  it("signs an anonymous zap request with a new one-time key when there is no NIP-07", async () => {
    const { zapRequest: z, anonymous } = await signZapRequest(model, endpoint, 21_000, "thanks");
    expect(anonymous).toBe(true);
    expect(verifyEvent(z)).toBe(true);
    expect(z.kind).toBe(9734);
    expect(z.content).toBe("thanks");
    expect(tag(z, "p")?.[1]).toBe(publisher);
    expect(tag(z, "e")?.[1]).toBe(model.id);
    expect(tag(z, "amount")?.[1]).toBe("21000");
    expect(tag(z, "lnurl")?.[1]).toBe("lnurl1test");
    expect(tag(z, "anon")).toEqual(["anon"]);
    expect(tag(z, "relays")!.length).toBeGreaterThan(1);
    const again = await signZapRequest(model, endpoint, 21_000);
    expect(again.zapRequest.pubkey).not.toBe(z.pubkey);
  });

  it("signs with the NIP-07 extension when there is one, with no anon tag", async () => {
    const key = generateSecretKey();
    vi.stubGlobal("nostr", {
      getPublicKey: async () => getPublicKey(key),
      signEvent: async (t: Parameters<typeof finalizeEvent>[0]) => finalizeEvent(t, key),
    });
    const { zapRequest: z, anonymous } = await signZapRequest(model, endpoint, 21_000);
    expect(anonymous).toBe(false);
    expect(z.pubkey).toBe(getPublicKey(key));
    expect(tag(z, "anon")).toBeUndefined();
  });
});
