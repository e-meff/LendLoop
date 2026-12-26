import { createHmac } from "node:crypto";
import { describe, expect, test } from "vitest";
import {
  HEADERS,
  MAX_CLOCK_SKEW_MS,
  signedHeaders,
  verifySignature,
} from "../convex/lib/hmac";

const secret = "test-secret";
const body = '{"hello":"world"}';
const now = 1_800_000_000_000;

const verify = (
  headers: Record<string, string>,
  { payload = body, at = now, key = secret } = {},
) => verifySignature(key, new Headers(headers), payload, at);

describe("HMAC", () => {
  test("matches a plain Node HMAC of timestamp.nonce.body, as n8n computes it", async () => {
    const headers = await signedHeaders(secret, body, now, "nonce-1");
    expect(headers[HEADERS.signature]).toBe(
      createHmac("sha256", secret).update(`${now}.nonce-1.${body}`).digest("hex"),
    );
  });

  test("accepts a valid signature", async () => {
    const headers = await signedHeaders(secret, body, now, "nonce-1");
    expect(await verify(headers)).toEqual({ ok: true, nonce: "nonce-1" });
  });

  test("rejects a changed body, timestamp, nonce, signature or secret", async () => {
    const headers = await signedHeaders(secret, body, now, "nonce-1");
    const bad = { ok: false, reason: "bad signature" };
    expect(await verify(headers, { payload: body + " " })).toEqual(bad);
    expect(await verify(headers, { key: "other" })).toEqual(bad);
    expect(
      await verify({ ...headers, [HEADERS.timestamp]: String(now + 1) }),
    ).toEqual(bad);
    expect(await verify({ ...headers, [HEADERS.nonce]: "nonce-2" })).toEqual(bad);
    for (const signature of ["0".repeat(64), "abc", "zz".repeat(32)]) {
      expect(await verify({ ...headers, [HEADERS.signature]: signature })).toEqual(
        bad,
      );
    }
  });

  test("rejects timestamps outside the window, past or future", async () => {
    const headers = await signedHeaders(secret, body, now);
    const stale = { ok: false, reason: "stale timestamp" };
    const skew = MAX_CLOCK_SKEW_MS;
    expect((await verify(headers, { at: now + skew })).ok).toBe(true);
    expect(await verify(headers, { at: now + skew + 1 })).toEqual(stale);
    expect(await verify(headers, { at: now - skew - 1 })).toEqual(stale);
    expect(await verify({ ...headers, [HEADERS.timestamp]: "NaN" })).toEqual(
      stale,
    );
  });

  test("rejects missing headers", async () => {
    expect((await verify({})).ok).toBe(false);
  });
});
