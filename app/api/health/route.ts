// Public, unauthenticated liveness endpoint. Lives under app/api/ so it sits
// outside the (app) session gate. Used as Render's healthCheckPath and as the
// target for the Uptime Kuma keep-warm ping (Render free instances spin down
// after 15min idle; a sub-15min ping keeps the server hot).
export const dynamic = "force-dynamic";

export function GET() {
  return Response.json({ status: "ok" });
}
