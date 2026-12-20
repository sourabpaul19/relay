import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import NewWorkspace from "@/components/NewWorkspace";

// Shown when a signed-in user has no workspace (e.g. they were removed from all of them).
export default async function WelcomePage() {
  const s = await getSession();
  if (!s) redirect("/login");
  if (s.workspace) redirect("/dashboard");
  return (
    <div className="auth">
      <div className="auth-card stack">
        <h1>Create a workspace</h1>
        <p className="muted">A workspace holds one business&apos;s WhatsApp number, contacts and team.</p>
        <NewWorkspace />
      </div>
    </div>
  );
}
