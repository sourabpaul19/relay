/** Only same-site paths ("/inbox?c=1"), never "//evil.com", "/\evil.com" or full URLs. */
export function safePath(to: string | null | undefined, fallback = "/dashboard") {
  if (!to || !to.startsWith("/") || to.startsWith("//") || to.includes("\\") || /[\u0000-\u001f]/.test(to)) return fallback;
  return to;
}
