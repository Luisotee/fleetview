import { redirect } from "next/navigation";

import { TopBar } from "@/components/top-bar";
import { getCurrentUserOrNull } from "@/lib/current-user";

// The authentication gate for the whole app. Any unauthenticated request to a
// route in this group is redirected to /login (SSR redirect — no flash). The
// TopBar (and the rest of the chrome) only renders for signed-in users.
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUserOrNull();
  if (!user) redirect("/login");

  return (
    <div className="ambient-bg flex h-full w-full flex-col">
      <TopBar user={{ name: user.name, email: user.email, role: user.role }} />
      <main className="scroll min-h-0 flex-1 overflow-y-auto">{children}</main>
    </div>
  );
}
