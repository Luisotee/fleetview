import { adminClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";

// Client-safe Better Auth client. No `server-only`, no import from `lib/auth.ts`.
// baseURL defaults to the current origin, which is what we want. Used by the
// login form (email + password) and the top-bar sign-out. Sign-up, which sets
// the username, runs server-side in acceptInviteAction, so no usernameClient.
export const authClient = createAuthClient({
  plugins: [adminClient()],
});
