"use client";

// Last resort: the root layout itself failed, so nothing from it (styles, theme) is available here.
const CSS = `
body{margin:0;min-height:100vh;display:grid;place-items:center;font-family:system-ui,"Segoe UI",sans-serif;background:#f6f7f9;color:#0f172a}
main{max-width:420px;padding:30px}
p{color:#586174;line-height:1.5}
button{background:#0f8a63;color:#fff;border:0;border-radius:8px;padding:11px 18px;font:inherit;font-weight:600;cursor:pointer}
@media (prefers-color-scheme:dark){body{background:#0c0f14;color:#e7e9ee}p{color:#a3acbd}}`;

export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  const digest = (error as { digest?: string } | null)?.digest;
  return (
    <html lang="en">
      <body>
        <title>Something went wrong</title>
        <style>{CSS}</style>
        <main>
          <h1>Something went wrong</h1>
          <p>The app didn't load properly. Your data is safe. Try again, and if it keeps happening, contact support{digest ? ` and quote ${digest}` : ""}.</p>
          <button onClick={() => retry()}>Try again</button>
        </main>
      </body>
    </html>
  );
}
