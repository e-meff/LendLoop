// Signed requests between Convex and n8n, used in both directions.
//
//   signature = hex( HMAC-SHA256( secret, `${timestamp}.${nonce}.${rawBody}` ) )
//
// The timestamp limits how long a captured request is useful, and the nonce
// makes it single-use inside that window.

export const HEADERS = {
  timestamp: "x-lendloop-timestamp",
  nonce: "x-lendloop-nonce",
  signature: "x-lendloop-signature",
} as const;

export const MAX_CLOCK_SKEW_MS = 5 * 60 * 1000;

const encoder = new TextEncoder();

function importKey(secret: string, usage: "sign" | "verify") {
  return crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    [usage],
  );
}

function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

function fromHex(hex: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[0-9a-f]{64}$/.test(hex)) return null;
  const bytes = new Uint8Array(32);
  for (let i = 0; i < 32; i++) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

export async function signedHeaders(
  secret: string,
  body: string,
  timestamp: number = Date.now(),
  nonce: string = crypto.randomUUID(),
): Promise<Record<string, string>> {
  const key = await importKey(secret, "sign");
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(`${timestamp}.${nonce}.${body}`),
  );
  return {
    "content-type": "application/json",
    [HEADERS.timestamp]: String(timestamp),
    [HEADERS.nonce]: nonce,
    [HEADERS.signature]: toHex(signature),
  };
}

export type VerifyResult =
  | { ok: true; nonce: string }
  | { ok: false; reason: string };

/**
 * Checks the timestamp and signature. The caller must then store the nonce
 * and refuse it if it was already used (see `consumeNonce`).
 */
export async function verifySignature(
  secret: string,
  headers: Headers,
  body: string,
  now: number = Date.now(),
): Promise<VerifyResult> {
  const timestamp = headers.get(HEADERS.timestamp);
  const nonce = headers.get(HEADERS.nonce);
  const signature = headers.get(HEADERS.signature);
  if (!timestamp || !nonce || !signature) {
    return { ok: false, reason: "missing signature headers" };
  }
  if (
    !/^\d+$/.test(timestamp) ||
    Math.abs(now - Number(timestamp)) > MAX_CLOCK_SKEW_MS
  ) {
    return { ok: false, reason: "stale timestamp" };
  }
  const signatureBytes = fromHex(signature);
  if (signatureBytes === null) return { ok: false, reason: "bad signature" };
  // subtle.verify compares in constant time.
  const valid = await crypto.subtle.verify(
    "HMAC",
    await importKey(secret, "verify"),
    signatureBytes,
    encoder.encode(`${timestamp}.${nonce}.${body}`),
  );
  return valid ? { ok: true, nonce } : { ok: false, reason: "bad signature" };
}
