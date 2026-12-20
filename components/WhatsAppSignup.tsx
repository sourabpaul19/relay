"use client";
// "Connect with Facebook": Meta's Embedded Signup popup. See lib/embeddedSignup.ts for the server side.
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/client";
import { cancelText, parseSignupMessage } from "@/lib/signupMessage";

type FB = {
  init: (o: Record<string, unknown>) => void;
  login: (cb: (r: { authResponse?: { code?: string } | null; status?: string }) => void, o: Record<string, unknown>) => void;
};
declare global {
  interface Window {
    FB?: FB;
    fbAsyncInit?: () => void;
  }
}

let sdk: Promise<FB> | null = null;
function loadSdk(appId: string, version: string): Promise<FB> {
  if (sdk) return sdk;
  sdk = new Promise<FB>((resolve, reject) => {
    window.fbAsyncInit = () => {
      window.FB!.init({ appId, autoLogAppEvents: true, xfbml: false, version });
      resolve(window.FB!);
    };
    const s = document.createElement("script");
    s.src = "https://connect.facebook.net/en_US/sdk.js";
    s.async = true;
    s.defer = true;
    s.crossOrigin = "anonymous";
    s.onerror = () => {
      sdk = null;
      reject(new Error("Couldn't load Facebook's sign-in. Check your internet connection, or turn off an ad blocker for this page."));
    };
    document.body.appendChild(s);
  });
  return sdk;
}

type Phase = "idle" | "open" | "saving";

export default function WhatsAppSignup({ appId, configId, graphVersion, reconnect }: { appId: string; configId: string; graphVersion: string; reconnect?: boolean }) {
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>("idle");
  const [err, setErr] = useState("");
  const [ok, setOk] = useState("");
  // Meta sends the IDs (window message) and the code (login callback) separately, in either order.
  const ids = useRef<{ phoneNumberId: string; wabaId: string; businessId: string } | null>(null);
  const code = useRef<string | null>(null);
  const done = useRef(false);

  useEffect(() => {
    function onMessage(e: MessageEvent) {
      const ev = parseSignupMessage(e.origin, e.data);
      if (!ev) return;
      if (ev.kind === "finish") {
        ids.current = { phoneNumberId: ev.phoneNumberId, wabaId: ev.wabaId, businessId: ev.businessId };
        void finish();
      } else if (ev.kind === "cancel") {
        setPhase("idle");
        setErr(cancelText(ev.step));
      } else {
        setPhase("idle");
        setErr(`Meta reported a problem: ${ev.message}${ev.code ? ` (code ${ev.code})` : ""}${ev.sessionId ? `. Session ${ev.sessionId}` : ""}`);
      }
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function finish() {
    if (done.current || !ids.current || !code.current) return;
    done.current = true;
    setPhase("saving");
    try {
      const r = await api<{ displayNumber: string; verifiedName: string; registered: boolean; warning: string }>(
        "/api/settings/whatsapp/signup",
        "POST",
        { code: code.current, ...ids.current }
      );
      if (r.warning) setErr(r.warning);
      setOk(`Connected ${r.verifiedName || "your business"}${r.displayNumber ? ` (${r.displayNumber})` : ""}. Messages now go out for real.`);
      router.refresh();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setPhase("idle");
    }
  }

  async function start() {
    setErr("");
    setOk("");
    ids.current = null;
    code.current = null;
    done.current = false;
    let fb: FB;
    try {
      fb = await loadSdk(appId, graphVersion);
    } catch (e) {
      setErr((e as Error).message);
      return;
    }
    setPhase("open");
    fb.login(
      (res) => {
        const c = res.authResponse?.code;
        if (!c) {
          // Closed without finishing: the CANCEL message (if any) explains where.
          setPhase((p) => (p === "open" ? "idle" : p));
          return;
        }
        code.current = c;
        if (ids.current) void finish();
        else {
          // The IDs normally arrive first; give them a moment before giving up.
          setTimeout(() => {
            if (!done.current && !ids.current) {
              setPhase("idle");
              setErr("Meta didn't send the number's details. If you finished every step, wait a minute and try again.");
            }
          }, 15000);
          setPhase("saving");
        }
      },
      { config_id: configId, response_type: "code", override_default_response_type: true, extras: { setup: {} } }
    );
  }

  return (
    <div className="stack" style={{ gap: 8 }}>
      <div className="row" style={{ flexWrap: "wrap", gap: 10 }}>
        <button type="button" className="btn btn-primary btn-fb" onClick={start} disabled={phase !== "idle"}>
          <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
            <path fill="currentColor" d="M24 12.07C24 5.4 18.63 0 12 0S0 5.4 0 12.07C0 18.1 4.39 23.1 10.13 24v-8.44H7.08v-3.49h3.05V9.41c0-3.02 1.79-4.7 4.53-4.7 1.31 0 2.68.24 2.68.24v2.97h-1.51c-1.49 0-1.96.93-1.96 1.89v2.26h3.33l-.53 3.49h-2.8V24C19.61 23.1 24 18.1 24 12.07z" />
          </svg>
          {phase === "open" ? "Finish in the Meta window…" : phase === "saving" ? "Connecting…" : reconnect ? "Reconnect with Facebook" : "Connect with Facebook"}
        </button>
        <span className="muted small">Takes about 5 minutes. A Meta window opens; allow pop-ups if your browser asks.</span>
      </div>
      {err && <div className="error">{err}</div>}
      {ok && <div className="success">{ok}</div>}
    </div>
  );
}
