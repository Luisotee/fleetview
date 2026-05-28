import "server-only";

import { neon } from "@neondatabase/serverless";
import { drizzle, type NeonHttpDatabase } from "drizzle-orm/neon-http";

import * as schema from "./schema";

type DB = NeonHttpDatabase<typeof schema>;

let instance: DB | null = null;

function init(): DB {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error("DATABASE_URL is not set. See .env.local.example.");
  }
  return drizzle(neon(url), { schema });
}

/**
 * Lazily-initialised Drizzle client. The connection is only created on first use
 * (not at import), so `next build` doesn't require DATABASE_URL to be present.
 */
export const db = new Proxy({} as DB, {
  get(_target, prop) {
    if (!instance) instance = init();
    const value = Reflect.get(instance, prop, instance);
    return typeof value === "function" ? value.bind(instance) : value;
  },
});

export { schema };
