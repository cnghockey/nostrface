/**
 * §3.13 co-op client React lifecycle hook.
 *
 * The CoopClient was previously created during React render (a `useState`
 * initializer in Swarm3D.tsx and a lazy `if (!ref.current)` init in
 * CatalogTree.tsx). Under React 18 StrictMode the render-phase initializer
 * runs twice, so one session/transport was created and silently dropped —
 * leaking its relay connection and 2 s presence ticker (session leak).
 *
 * This hook creates the client strictly inside an effect and disposes it in
 * the cleanup, so the StrictMode mount → cleanup → remount cycle creates one
 * transport per attempt and closes each one it created (no leaked session).
 * Consumers render nothing (or a disabled HUD) until the client exists.
 */
import { useEffect, useRef, useState } from "react";
import { createCoop, type CoopClient, type CoopOptions } from "./multiplayer";

export interface CoopMount {
  client: CoopClient;
  dispose(): void;
}

/**
 * Create a CoopClient paired with an idempotent dispose. Exported so the
 * mount/unmount lifecycle can be verified offline without a DOM.
 */
export function acquireCoopSession(options?: CoopOptions): CoopMount {
  const client = createCoop(options);
  let disposed = false;
  return {
    client,
    dispose() {
      if (disposed) return;
      disposed = true;
      client.dispose();
    },
  };
}

/**
 * StrictMode-safe co-op client. Returns the CoopClient once mounted, or null
 * on the first render (and after cleanup) — callers must null-check before
 * rendering any UI that needs it.
 */
export function useCoopClient(options?: CoopOptions): CoopClient | null {
  const [client, setClient] = useState<CoopClient | null>(null);
  const optionsRef = useRef(options);
  optionsRef.current = options ?? optionsRef.current;
  useEffect(() => {
    const mount = acquireCoopSession(optionsRef.current);
    setClient(mount.client);
    return () => {
      setClient(null);
      mount.dispose();
    };
  }, []);
  return client;
}