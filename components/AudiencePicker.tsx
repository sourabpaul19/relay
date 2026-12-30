"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/client";
import { ACTIVITIES, type Activity, type Audience } from "@/lib/audience";

/** How many people the audience reaches; null while counting. Asks the server, so all filters are combined correctly. */
export function useAudienceCount(audience: Audience, active: boolean) {
  const key = JSON.stringify(audience);
  const [got, setGot] = useState<{ key: string; count: number; error: string } | null>(null);
  useEffect(() => {
    if (!active) return;
    let stop = false;
    const t = setTimeout(() => {
      api<{ count: number }>(`/api/broadcasts/audience?a=${encodeURIComponent(key)}`)
        .then((r) => !stop && setGot({ key, count: r.count, error: "" }))
        .catch((e: Error) => !stop && setGot({ key, count: 0, error: e.message }));
    }, 250);
    return () => {
      stop = true;
      clearTimeout(t);
    };
  }, [key, active]);
  const fresh = active && got?.key === key ? got : null;
  return { count: fresh && !fresh.error ? fresh.count : null, error: fresh?.error ?? "" };
}

export default function AudiencePicker({
  value,
  onChange,
  tagCounts,
  stages,
}: {
  value: Audience;
  onChange: (a: Audience) => void;
  tagCounts: Record<string, number>;
  stages: { id: string; name: string }[];
}) {
  const set = (patch: Partial<Audience>) => onChange({ ...value, ...patch });
  const unused = Object.entries(tagCounts).filter(([t]) => !value.tags.includes(t)).sort();
  return (
    <div className="stack" style={{ gap: 8 }}>
      <div className="grid3">
        <label className="field">
          Tags
          <select className="select" value="" disabled={value.tags.length >= 20} onChange={(e) => e.target.value && set({ tags: [...value.tags, e.target.value] })}>
            <option value="">{value.tags.length ? "Add another tag…" : "Any tag"}</option>
            {unused.map(([t, n]) => (
              <option key={t} value={t}>{t} ({n})</option>
            ))}
          </select>
        </label>
        <label className="field">
          Pipeline stage
          <select className="select" value={value.stage} onChange={(e) => set({ stage: e.target.value })}>
            <option value="">Any stage</option>
            {stages.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
        </label>
        <label className="field">
          Activity
          <select className="select" value={value.activity} onChange={(e) => set({ activity: e.target.value as Activity | "" })}>
            <option value="">Any time</option>
            {Object.entries(ACTIVITIES).map(([k, label]) => (
              <option key={k} value={k}>{label}</option>
            ))}
          </select>
        </label>
      </div>
      {value.tags.length > 0 && (
        <div className="row wrap">
          {value.tags.map((t) => (
            <span key={t} className="chip">
              {t}{" "}
              <button type="button" aria-label={`Remove tag ${t}`} onClick={() => set({ tags: value.tags.filter((x) => x !== t) })}>×</button>
            </span>
          ))}
          {value.tags.length > 1 && (
            <select className="select" style={{ width: "auto" }} aria-label="How tags combine" value={value.match} onChange={(e) => set({ match: e.target.value as "any" | "all" })}>
              <option value="any">Has any of these tags</option>
              <option value="all">Has all of these tags</option>
            </select>
          )}
        </div>
      )}
    </div>
  );
}
