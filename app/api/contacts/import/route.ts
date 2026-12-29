// CSV import. Columns: phone, name, email, company, tags (tags separated by ";").
import { handler, readBody, str } from "@/lib/api";
import { clearCache } from "@/lib/cache";
import { prisma } from "@/lib/db";
import { HttpError } from "@/lib/errors";
import { requireApi } from "@/lib/auth";
import { assertActive, assertLimit } from "@/lib/limits";
import { audit } from "@/lib/audit";
import { normalizePhone, parseTags, serializeTags, validPhone } from "@/lib/util";

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim()));
}

export const POST = handler(async (req) => {
  const { workspace, account, user } = await requireApi(["owner", "admin"]);
  assertActive(account);
  const csv = str((await readBody(req)).csv, 5_000_000);
  const rows = parseCsv(csv);
  if (!rows.length) throw new HttpError(400, "The file is empty.");
  if (rows.length > 50001) throw new HttpError(400, "Import up to 50,000 rows at a time.");

  let cols = { phone: 0, name: 1, email: 2, company: 3, tags: 4 };
  const header = rows[0]!.map((h) => h.trim().toLowerCase());
  if (header.some((h) => ["phone", "name", "mobile", "number"].includes(h))) {
    const idx = (...names: string[]) => header.findIndex((h) => names.includes(h));
    cols = {
      phone: idx("phone", "mobile", "number", "whatsapp"),
      name: idx("name", "full name"),
      email: idx("email"),
      company: idx("company", "business"),
      tags: idx("tags", "tag", "labels"),
    };
    rows.shift();
    if (cols.phone < 0) throw new HttpError(400, 'No "phone" column found.');
  }

  const first = await prisma.stage.findFirst({
    where: { workspaceId: workspace.id },
    orderBy: { position: "asc" },
  });
  // Plan limit: count only numbers that aren't already contacts.
  const phones = Array.from(
    new Set(rows.map((r) => normalizePhone((cols.phone >= 0 ? r[cols.phone] : "") ?? "")).filter(validPhone))
  );
  const existingPhones = new Set(
    (
      await prisma.contact.findMany({
        where: { workspaceId: workspace.id, phone: { in: phones } },
        select: { phone: true },
      })
    ).map((c) => c.phone)
  );
  await assertLimit(account, "contacts", phones.filter((p) => !existingPhones.has(p)).length);

  let created = 0;
  let updated = 0;
  let skipped = 0;
  try {
    for (const r of rows) {
      const get = (i: number) => (i >= 0 ? (r[i] ?? "").trim() : "");
      const phone = normalizePhone(get(cols.phone));
      if (!validPhone(phone)) {
        skipped++;
        continue;
      }
      const newTags = get(cols.tags).split(/[;|]/);
      const existing = existingPhones.has(phone)
        ? await prisma.contact.findUnique({ where: { workspaceId_phone: { workspaceId: workspace.id, phone } } })
        : null;
      if (existing) {
        await prisma.contact.update({
          where: { id: existing.id },
          data: {
            name: existing.name || get(cols.name),
            email: existing.email || get(cols.email),
            company: existing.company || get(cols.company),
            tags: serializeTags([...parseTags(existing.tags), ...newTags]),
          },
        });
        updated++;
      } else {
        await prisma.contact.create({
          data: {
            workspaceId: workspace.id,
            phone,
            name: get(cols.name).slice(0, 100),
            email: get(cols.email).slice(0, 200),
            company: get(cols.company).slice(0, 100),
            tags: serializeTags(newTags),
            stageId: first?.id,
          },
        });
        existingPhones.add(phone);
        created++;
      }
    }
  } finally {
    // Also when a row fails: the rows before it are already saved.
    await clearCache(workspace.id, "contacts");
  }
  await audit({ accountId: account.id, workspaceId: workspace.id, user, action: "contacts.imported", detail: `${created} new, ${updated} updated`, req });
  return { created, updated, skipped };
});
