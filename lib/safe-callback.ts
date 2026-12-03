// Same-site relative redirect check for the login `callbackUrl`. Client-safe
// (no server-only imports): used by the login page and again by the form.
//
// A prefix test is not enough: browsers treat `\` like `/` and drop tab/CR/LF
// inside a URL, so "/\evil.example" and "/\t/evil.example" resolve to another
// origin. Reject those characters, then require the parsed URL to stay on a
// dummy origin.
const DUMMY_ORIGIN = "http://fleetview.invalid";

export function safeCallbackUrl(raw: string | null | undefined): string {
  if (!raw || !raw.startsWith("/") || /[\\\t\r\n]/.test(raw)) return "/";
  try {
    const u = new URL(raw, DUMMY_ORIGIN);
    if (u.origin !== DUMMY_ORIGIN) return "/";
    return u.pathname + u.search + u.hash;
  } catch {
    return "/";
  }
}
