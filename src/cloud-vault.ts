import type { SupabaseClient } from "@supabase/supabase-js";
import { parseEnvelope } from "./vault.ts";
import type { Envelope } from "./vault.ts";

export type CloudVault = {
  envelope: Envelope;
  revision: number;
  updatedAt: string;
};

export class CloudVaultError extends Error {
  readonly kind: "connection" | "conflict" | "invalid";
  constructor(message: string, kind: "connection" | "conflict" | "invalid") {
    super(message);
    this.name = "CloudVaultError";
    this.kind = kind;
  }
}

function parseRow(value: unknown): CloudVault {
  const row = value as Record<string, unknown> | null;
  if (
    !row ||
    !Number.isSafeInteger(row.revision) ||
    Number(row.revision) < 1 ||
    typeof row.updated_at !== "string"
  ) {
    throw new CloudVaultError(
      "The cloud vault is invalid. No local data was replaced.",
      "invalid",
    );
  }
  try {
    return {
      envelope: parseEnvelope(JSON.stringify(row.envelope)),
      revision: Number(row.revision),
      updatedAt: row.updated_at,
    };
  } catch {
    throw new CloudVaultError(
      "The cloud vault is invalid. No local data was replaced.",
      "invalid",
    );
  }
}

export async function readCloudVault(
  client: SupabaseClient,
  userId: string,
): Promise<CloudVault | null> {
  const { data, error } = await client
    .from("vaults")
    .select("envelope,revision,updated_at")
    .eq("user_id", userId)
    .abortSignal(AbortSignal.timeout(15_000))
    .maybeSingle();
  if (error)
    throw new CloudVaultError(
      "Could not load your cloud vault. Check your connection and sign-in, then retry.",
      "connection",
    );
  return data === null ? null : parseRow(data);
}

export async function saveCloudVault(
  client: SupabaseClient,
  userId: string,
  envelope: Envelope,
  expectedRevision: number,
): Promise<CloudVault> {
  const validated = parseEnvelope(JSON.stringify(envelope));
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0) {
    throw new CloudVaultError(
      "Invalid vault revision. Reload your vault before saving.",
      "invalid",
    );
  }
  const query =
    expectedRevision === 0
      ? client
          .from("vaults")
          .insert({ user_id: userId, envelope: validated, revision: 1 })
      : client
          .from("vaults")
          .update({ envelope: validated, revision: expectedRevision + 1 })
          .eq("user_id", userId)
          .eq("revision", expectedRevision);
  const { data, error } = await query
    .select("envelope,revision,updated_at")
    .abortSignal(AbortSignal.timeout(15_000))
    .maybeSingle();
  if (error?.code === "23505" || (!error && data === null)) {
    throw new CloudVaultError(
      "Another device changed this vault. Lock and unlock to load the latest version before trying again.",
      "conflict",
    );
  }
  if (error)
    throw new CloudVaultError(
      "Cloud save was not confirmed. Keep a note of your unsaved edits; reconnect and reload before retrying. Backups contain only the last confirmed version.",
      "connection",
    );
  return parseRow(data);
}
