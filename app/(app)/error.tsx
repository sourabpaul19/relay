"use client";
import ErrorCard from "@/components/ErrorCard";

// Inside the layout, so the menu stays usable when one page fails.
export default function PanelError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <div className="page">
      <div className="card stack" style={{ maxWidth: 520 }}>
        <ErrorCard error={error} retry={retry} />
      </div>
    </div>
  );
}
