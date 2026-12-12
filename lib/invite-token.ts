import { createHash } from "node:crypto";

/** SHA-256 hex of an invite token. Only this hash is stored at rest. */
export function hashInviteToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}
