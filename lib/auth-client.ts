import { adminClient, usernameClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";

// Client-safe Better Auth client. No `server-only`, no import from `lib/auth.ts`.
// baseURL defaults to the current origin, which is what we want. Used by the
// login form, invite-accept form, and the top-bar sign-out.
export const authClient = createAuthClient({
  plugins: [usernameClient(), adminClient()],
});
