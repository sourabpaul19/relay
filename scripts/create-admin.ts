// Creates a platform admin, or resets an existing admin's password.
//   npm run admin:create -- admin@yourcompany.com "Your Name"
// In Docker:  docker compose exec app npm run admin:create -- admin@yourcompany.com "Your Name"
// The password is asked for (hidden), or read from ADMIN_PASSWORD.
// A platform admin is its own login: it has no workspace and can't use the customer app,
// so use an email that isn't already a customer account.
import "dotenv/config";
import readline from "node:readline";
import bcrypt from "bcryptjs";
import { prisma } from "../lib/db";

function askHidden(question: string): Promise<string> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  const out = rl as unknown as { _writeToOutput: (s: string) => void; output: NodeJS.WriteStream };
  let asked = false;
  out._writeToOutput = (s: string) => {
    if (!asked) out.output.write(s);
    else if (s.includes("\n")) out.output.write("\n");
  };
  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer);
    });
    asked = true;
  });
}

async function main() {
  const [emailArg, ...nameParts] = process.argv.slice(2);
  const email = (emailArg || "").trim().toLowerCase();
  if (!/^\S+@\S+\.\S+$/.test(email)) {
    console.error('Usage: npm run admin:create -- admin@yourcompany.com "Your Name"');
    process.exit(1);
  }
  const name = nameParts.join(" ").trim() || "Platform Admin";

  const existing = await prisma.user.findUnique({ where: { email }, include: { memberships: { select: { id: true } } } });
  if (existing && existing.memberships.length > 0) {
    console.error(`${email} is already a customer account. Use a different email for the platform admin.`);
    process.exit(1);
  }

  let password = process.env.ADMIN_PASSWORD ?? "";
  if (!password) {
    password = await askHidden("Password (12+ characters): ");
    const again = await askHidden("Repeat password: ");
    if (password !== again) {
      console.error("Passwords don't match.");
      process.exit(1);
    }
  }
  if (password.length < 12) {
    console.error("Use at least 12 characters for an admin password.");
    process.exit(1);
  }

  const passwordHash = await bcrypt.hash(password, 12);
  if (existing) {
    // Bumping sessionVersion signs the admin out everywhere.
    await prisma.user.update({
      where: { id: existing.id },
      data: { isSuperAdmin: true, passwordHash, sessionVersion: { increment: 1 } },
    });
    console.log(`Updated platform admin ${email}. Sign in at /admin/login.`);
  } else {
    await prisma.user.create({ data: { email, name, isSuperAdmin: true, passwordHash, emailVerifiedAt: new Date() } });
    console.log(`Created platform admin ${email}. Sign in at /admin/login.`);
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
