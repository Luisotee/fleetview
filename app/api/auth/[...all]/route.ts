import { toNextJsHandler } from "better-auth/next-js";

import { auth } from "@/lib/auth";

// Better Auth's catch-all handler: sign-in/up, sessions, sign-out, admin, etc.
export const { GET, POST } = toNextJsHandler(auth);
