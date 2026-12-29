"use client";
import { useState } from "react";
import { Icon } from "./Icons";

/** A read-only value with a Copy button, for pasting into another website. */
export default function CopyField({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <label className="field">
      {label}
      <span className="row" style={{ gap: 6 }}>
        <input className="input mono" style={{ flex: 1, minWidth: 0 }} readOnly value={value} onFocus={(e) => e.target.select()} />
        <button
          type="button"
          className="btn"
          aria-label={`Copy ${label.toLowerCase()}`}
          onClick={() =>
            navigator.clipboard?.writeText(value).then(
              () => {
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
              },
              () => {}
            )
          }
        >
          {copied ? Icon.check : Icon.copy} {copied ? "Copied" : "Copy"}
        </button>
      </span>
    </label>
  );
}
