import { PrismaClient } from './lib/generated/prisma/client/index.js';
const p = new PrismaClient();
const ws = await p.workspace.findMany({ select: { id: true, name: true, waPhoneNumberId: true, waAccessToken: true } });
console.log(JSON.stringify(ws, null, 2));
await p.$disconnect();
