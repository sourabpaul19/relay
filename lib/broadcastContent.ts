import { str } from "./api";
import { prisma } from "./db";
import { HttpError } from "./errors";
import type { Workspace } from "./generated/prisma/client";
import { assertTemplateUsable, MEDIA_HEADERS } from "./messaging";
import { countVars } from "./util";

/** Checks the template, its variables and its header file, for a broadcast or a test of one. */
export async function readContent(workspace: Workspace, b: Record<string, unknown>) {
  const tpl = await prisma.template.findFirst({ where: { id: str(b.templateId, 100), workspaceId: workspace.id } });
  if (!tpl) throw new HttpError(400, "Choose a template.");
  assertTemplateUsable(workspace, tpl);
  const n = countVars(tpl.body);
  const variables = (Array.isArray(b.variables) ? b.variables : []).slice(0, n).map((v) => str(v, 500));
  if (variables.length < n || variables.some((v) => !v)) throw new HttpError(400, "Fill in every template variable.");
  if (!MEDIA_HEADERS.includes(tpl.headerType)) return { tpl, variables, headerMedia: null };
  const headerMedia = await prisma.media.findFirst({ where: { id: str(b.headerMediaId, 100), workspaceId: workspace.id } });
  if (!headerMedia) throw new HttpError(400, `This template needs a ${tpl.headerType.toLowerCase()} header. Upload one.`);
  return { tpl, variables, headerMedia };
}
