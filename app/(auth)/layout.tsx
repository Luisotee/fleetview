// Public layout for the sign-in and invite-accept screens: a centered card on
// the ambient background, no TopBar (the user isn't authenticated yet).
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="ambient-bg flex min-h-full w-full items-center justify-center px-4 py-10">
      {children}
    </div>
  );
}
