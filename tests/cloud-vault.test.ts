import { test } from "node:test";
import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";
import {
  CloudVaultError,
  readCloudVault,
  saveCloudVault,
} from "../src/cloud-vault.ts";
import type { Envelope } from "../src/vault.ts";

const userId = "00000000-0000-4000-8000-000000000001";
const envelope: Envelope = {
  version: 1,
  salt: "AAAAAAAAAAAAAAAAAAAAAA==",
  iv: "AAAAAAAAAAAAAAAA",
  data: "AAAAAAAAAAAAAAAAAAAAAA==",
};
const row = { envelope, revision: 2, updated_at: "2026-12-03T12:00:00Z" };

function fixture(body: unknown, status = 200) {
  const requests: {
    url: URL;
    method: string;
    body: Record<string, unknown> | null;
    headers: Headers;
  }[] = [];
  const client = createClient(
    "https://example.supabase.co",
    "test-publishable-key",
    {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
      global: {
        fetch: async (input, init) => {
          requests.push({
            url: new URL(String(input)),
            method: init?.method ?? "GET",
            body: init?.body ? JSON.parse(String(init.body)) : null,
            headers: new Headers(init?.headers),
          });
          return new Response(JSON.stringify(body), {
            status,
            headers: { "content-type": "application/json" },
          });
        },
      },
    },
  );
  return { client, requests };
}

test("cloud reads are scoped to the current account and parse encrypted envelopes", async () => {
  const { client, requests } = fixture([row]);
  assert.deepEqual(await readCloudVault(client, userId), {
    envelope,
    revision: 2,
    updatedAt: row.updated_at,
  });
  assert.equal(requests[0].url.searchParams.get("user_id"), `eq.${userId}`);
  assert.equal(requests[0].method, "GET");
});

test("a missing cloud vault differs from a failed cloud read", async () => {
  assert.equal(await readCloudVault(fixture([]).client, userId), null);
  await assert.rejects(
    () =>
      readCloudVault(fixture({ message: "Unavailable" }, 503).client, userId),
    CloudVaultError,
  );
  await assert.rejects(
    () => readCloudVault(fixture([{ ...row, envelope: {} }]).client, userId),
    CloudVaultError,
  );
});

test("cloud updates send encrypted data and compare the expected revision", async () => {
  const { client, requests } = fixture([row]);
  assert.equal((await saveCloudVault(client, userId, envelope, 1)).revision, 2);
  assert.equal(requests[0].method, "PATCH");
  assert.equal(requests[0].url.searchParams.get("user_id"), `eq.${userId}`);
  assert.equal(requests[0].url.searchParams.get("revision"), "eq.1");
  assert.deepEqual(requests[0].body, { envelope, revision: 2 });
});

test("cloud creation inserts rather than upserting over another device", async () => {
  const { client, requests } = fixture([{ ...row, revision: 1 }], 201);
  await saveCloudVault(client, userId, envelope, 0);
  assert.equal(requests[0].method, "POST");
  assert.deepEqual(requests[0].body, {
    user_id: userId,
    envelope,
    revision: 1,
  });
  assert.ok(!requests[0].headers.get("Prefer")?.includes("merge-duplicates"));
});

test("stale revisions and simultaneous creation are rejected without retries", async () => {
  for (const [body, status] of [
    [[], 200],
    [{ code: "23505", message: "duplicate" }, 409],
  ] as const) {
    const { client, requests } = fixture(body, status);
    await assert.rejects(
      () => saveCloudVault(client, userId, envelope, status === 409 ? 0 : 1),
      (error: unknown) =>
        error instanceof CloudVaultError && error.kind === "conflict",
    );
    assert.equal(requests.length, 1);
  }
});

test("cloud save failures are never reported as confirmed", async () => {
  await assert.rejects(
    () =>
      saveCloudVault(
        fixture({ message: "unavailable" }, 503).client,
        userId,
        envelope,
        1,
      ),
    (error: unknown) =>
      error instanceof CloudVaultError && error.kind === "connection",
  );
});
