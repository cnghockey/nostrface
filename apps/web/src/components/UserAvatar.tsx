/**
 * UserAvatar — renders a user's Nostr kind:0 avatar image on clearnet (with
 * strict HTTPS sanitization, `no-referrer`, and error fallback), or a crisp
 * deterministic 5x5 symmetric pixel identicon SVG (minidenticon-style) when
 * no picture is available or when browsing over Tor `.onion`.
 */
import { useEffect, useMemo, useState } from "react";
import { sanitizeAvatarUrl } from "../lib/profiles";
import { isOnionOrigin } from "../lib/store";

export interface UserAvatarProps {
  pubkey: string;
  picture?: string | null;
  name?: string | null;
  size?: number;
  rounded?: boolean;
  className?: string;
}

function hashSeed(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

interface IdenticonData {
  hue: number;
  cells: [number, number][];
}

function buildIdenticon(seed: string): IdenticonData {
  const clean = seed.trim().toLowerCase() || "iris";
  const h1 = hashSeed(clean);
  const h2 = hashSeed(`${clean}:grid`);
  const hue = h1 % 360;
  const cells: [number, number][] = [];
  for (let row = 0; row < 5; row += 1) {
    for (let col = 0; col < 3; col += 1) {
      const bit = row * 3 + col;
      if (((h2 >>> bit) & 1) === 1) {
        cells.push([col, row]);
        if (col < 2) cells.push([4 - col, row]);
      }
    }
  }
  // Ensure at least one center pixel so an identicon is never blank
  if (cells.length === 0) {
    cells.push([2, 1], [1, 2], [2, 2], [3, 2], [2, 3]);
  }
  return { hue, cells };
}

export default function UserAvatar({
  pubkey,
  picture,
  name,
  size = 16,
  rounded = true,
  className = "",
}: UserAvatarProps) {
  const safePicture = !isOnionOrigin() ? sanitizeAvatarUrl(picture) : null;
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  useEffect(() => {
    setFailedSrc(null);
  }, [safePicture, pubkey]);

  const showImage = Boolean(safePicture && failedSrc !== safePicture);
  const identicon = useMemo(() => buildIdenticon(pubkey || name || "iris"), [pubkey, name]);
  const radiusCls = rounded ? "rounded-full" : "rounded";

  if (showImage && safePicture) {
    return (
      <img
        src={safePicture}
        alt=""
        width={size}
        height={size}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => setFailedSrc(safePicture)}
        style={{ width: size, height: size }}
        className={`block shrink-0 object-cover bg-panel-elevated ${radiusCls} ${className}`}
      />
    );
  }

  return (
    <span
      aria-hidden="true"
      style={{
        width: size,
        height: size,
        backgroundColor: `hsl(${identicon.hue} 42% 18%)`,
      }}
      className={`inline-grid shrink-0 place-items-center overflow-hidden select-none ${radiusCls} ${className}`}
    >
      <svg
        viewBox="-1.25 -1.25 7.5 7.5"
        width={size}
        height={size}
        fill={`hsl(${identicon.hue} 78% 66%)`}
        focusable="false"
      >
        {identicon.cells.map(([x, y]) => (
          <rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} rx={0.12} />
        ))}
      </svg>
    </span>
  );
}
