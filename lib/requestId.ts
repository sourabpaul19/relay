// Ids that stop a repeated send from going out twice. The browser makes one per send and the
// server stores it with the message or broadcast, so asking again returns the first one.

function newId() {
  // Not randomUUID(): it's missing on plain http addresses other than localhost.
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Hands out the id for a send. The same content keeps its id until done() is called, so a retry
 * after a lost connection is recognised; edited content gets a new id. Call done() once the server
 * has answered, so that deliberately sending the same text again works.
 */
export function requestIds() {
  let last: { content: string; id: string } | null = null;
  return {
    idFor(payload: unknown) {
      const content = JSON.stringify(payload);
      if (last?.content !== content) last = { content, id: newId() };
      return last.id;
    },
    done() {
      last = null;
    },
  };
}

/** The id sent by the browser, or undefined when there is none (older tabs, other API callers). */
export function readRequestId(v: unknown): string | undefined {
  return typeof v === "string" && /^[\w-]{16,64}$/.test(v) ? v : undefined;
}
