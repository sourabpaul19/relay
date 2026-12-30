import Link from "next/link";
import { APP_NAME } from "@/lib/brand";

export const metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <div className="auth">
      <div className="auth-card stack">
        <Link href="/" className="brand" style={{ color: "var(--text)", textDecoration: "none" }}>
          <div className="brand-mark">{APP_NAME.slice(0, 1)}</div> {APP_NAME}
        </Link>
        <h1>Page not found</h1>
        <p className="muted">The address may be mistyped, or the page may have moved.</p>
        <div className="row">
          <Link className="btn btn-primary" href="/dashboard">Open the app</Link>
          <Link className="btn" href="/">Home page</Link>
        </div>
      </div>
    </div>
  );
}
