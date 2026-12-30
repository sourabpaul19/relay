"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { subscribeEvents } from "@/lib/client";

/** Live progress: refresh on broadcast events, and poll while anything is in flight. */
export function useBroadcastRefresh(inFlight: boolean) {
  const router = useRouter();
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | null = null;
    const unsub = subscribeEvents(
      (e) => {
        if (e.type !== "broadcast" && e.type !== "status") return;
        if (t) clearTimeout(t);
        t = setTimeout(() => router.refresh(), 800);
      },
      () => {}
    );
    return () => {
      if (t) clearTimeout(t);
      unsub();
    };
  }, [router]);
  useEffect(() => {
    if (!inFlight) return;
    const i = setInterval(() => router.refresh(), 4000);
    return () => clearInterval(i);
  }, [inFlight, router]);
}
