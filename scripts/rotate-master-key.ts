/**
 * Re-encrypt every bot API key from the old master key to a new one.
 *
 *   pnpm db:rotate-master-key
 *
 * Reads DATABASE_URL plus FLEETVIEW_MASTER_KEY_OLD and FLEETVIEW_MASTER_KEY_NEW
 * (base64 32-byte keys) from .env.local. Set ROTATE_MASTER_KEY_CONFIRM=rotate to
 * write; ROTATE_MASTER_KEY_DRY_RUN=1 decrypt-verifies and writes nothing.
 * Run with the app stopped, then point FLEETVIEW_MASTER_KEY at the new key.
 *
 * Standalone (like seed-admin): plain node:crypto in the same AES-256-GCM
 * bundle format as lib/crypto.ts, which is server-only and unusable under tsx.
 * Prints counts only — never key material.
 */
import { config } from "dotenv";

config({ path: ".env.local" });

import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

import { neon } from "@neondatabase/serverless";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/neon-http";

import * as schema from "../lib/db/schema";
import { bots } from "../lib/db/schema";

const ALGORITHM = "aes-256-gcm";
const IV_BYTES = 12;

function parseKey(raw: string | undefined, name: string): Buffer {
  if (!raw) throw new Error(`${name} is not set (see .env.local).`);
  const key = Buffer.from(raw, "base64");
  if (key.length !== 32) throw new Error(`${name} must decode to 32 bytes (got ${key.length}).`);
  return key;
}

function decrypt(key: Buffer, row: { apiKeyCiphertext: string; apiKeyIv: string; apiKeyAuthTag: string }): string {
  const decipher = createDecipheriv(ALGORITHM, key, Buffer.from(row.apiKeyIv, "base64"));
  decipher.setAuthTag(Buffer.from(row.apiKeyAuthTag, "base64"));
  return Buffer.concat([
    decipher.update(Buffer.from(row.apiKeyCiphertext, "base64")),
    decipher.final(),
  ]).toString("utf8");
}

function encrypt(key: Buffer, plaintext: string) {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return {
    apiKeyCiphertext: ciphertext.toString("base64"),
    apiKeyIv: iv.toString("base64"),
    apiKeyAuthTag: cipher.getAuthTag().toString("base64"),
  };
}

async function main() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error("DATABASE_URL is not set (see .env.local).");
  const oldKey = parseKey(process.env.FLEETVIEW_MASTER_KEY_OLD, "FLEETVIEW_MASTER_KEY_OLD");
  const newKey = parseKey(process.env.FLEETVIEW_MASTER_KEY_NEW, "FLEETVIEW_MASTER_KEY_NEW");
  const dryRun = process.env.ROTATE_MASTER_KEY_DRY_RUN === "1";
  if (!dryRun && process.env.ROTATE_MASTER_KEY_CONFIRM !== "rotate") {
    throw new Error("Set ROTATE_MASTER_KEY_CONFIRM=rotate to write (or ROTATE_MASTER_KEY_DRY_RUN=1 to verify only).");
  }

  const db = drizzle(neon(databaseUrl), { schema });
  const rows = await db.select().from(bots);

  // Decrypt-verify every row before writing anything.
  const prepared = rows.map((row) => ({ id: row.id, ...encrypt(newKey, decrypt(oldKey, row)) }));
  if (dryRun) {
    console.log(`✓ Dry run: ${prepared.length} bot key(s) decrypt under the old key; nothing written.`);
    return;
  }

  if (prepared.length > 0) {
    await db.batch(
      prepared.map((p) =>
        db.update(bots).set({
          apiKeyCiphertext: p.apiKeyCiphertext,
          apiKeyIv: p.apiKeyIv,
          apiKeyAuthTag: p.apiKeyAuthTag,
        }).where(eq(bots.id, p.id)),
      ) as never,
    );
  }
  console.log(`✓ Re-encrypted ${prepared.length} bot key(s) under the new master key.`);
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("✗ Rotation failed:", err instanceof Error ? err.message : err);
    process.exit(1);
  });
