// Client-safe (no server-only imports). Database driver errors carry the full SQL
// and bound parameters in their message, so they must never reach the UI.
export function isInternalDbError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  return (
    err.name === "DrizzleQueryError" ||
    /^Failed query:/i.test(err.message) ||
    ("query" in err && "params" in err)
  );
}

/** Log the detail server-side and return a generic message for the UI. */
export function genericErrorMessage(err: unknown, generic: string): string {
  console.error("internal error hidden from the UI:", err);
  return generic;
}
