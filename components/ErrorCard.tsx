"use client";
import { useEffect, useLayoutEffect } from "react";
import { applyTheme, getThemePref } from "@/lib/theme";

/** What people see when a page fails to load. The digest matches the entry in the server log. */
export default function ErrorCard({ error, retry }: { error: unknown; retry: () => void }) {
  const digest = (error as { digest?: string } | null)?.digest;
  // When the server fails, the browser draws the page itself and the theme script in <head> doesn't run.
  useLayoutEffect(() => applyTheme(getThemePref()), []);
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <>
      <h1>Something went wrong</h1>
      <p className="muted">This page didn't load properly. Your data is safe. Try again, and if it keeps happening, contact support{digest ? ` and quote ${digest}` : ""}.</p>
      <div className="row">
        <button className="btn btn-primary" onClick={() => retry()}>Try again</button>
        {/* A full page load on purpose: it also recovers from a broken app state. */}
        <a className="btn" href="/">Go to the home page</a>
      </div>
    </>
  );
}
