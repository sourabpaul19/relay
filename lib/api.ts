import { NextResponse } from "next/server";
import { HttpError } from "./errors";

type Ctx = { params: Promise<Record<string, string>> };

/** Wraps a route handler: awaits params, serialises the result, maps errors to JSON. */
export function handler(
  fn: (req: Request, params: Record<string, string>) => Promise<unknown>
) {
  return async (req: Request, ctx: Ctx) => {
    try {
      const params = ctx?.params ? await ctx.params : {};
      const result = await fn(req, params);
      if (result instanceof Response) return result;
      return NextResponse.json(result ?? { ok: true });
    } catch (e) {
      if (e instanceof HttpError) {
        return NextResponse.json({ error: e.message }, { status: e.status });
      }
      if (isUniqueError(e)) {
        return NextResponse.json({ error: "That already exists." }, { status: 409 });
      }
      // Unexpected errors can quote database calls (IDs, encrypted tokens), so the details
      // go to the server log only and the browser gets a reference to look them up.
      const ref = Math.random().toString(36).slice(2, 8).toUpperCase();
      console.error(`[error ${ref}] ${req.method} ${new URL(req.url).pathname}`, e);
      return NextResponse.json(
        { error: `Something went wrong on our side. Please try again; if it keeps happening, quote reference ${ref}.` },
        { status: 500 }
      );
    }
  };
}

export function isUniqueError(e: unknown) {
  return typeof e === "object" && e !== null && (e as { code?: string }).code === "P2002";
}

export async function readBody<T = Record<string, unknown>>(req: Request): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    throw new HttpError(400, "Invalid JSON body");
  }
}

export function str(v: unknown, max = 2000) {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}
