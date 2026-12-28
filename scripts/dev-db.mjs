// Local Postgres for development without Docker (uses the binaries from the
// `embedded-postgres` npm package). Keeps running until Ctrl+C.
// Prefer `docker compose -f docker-compose.dev.yml up` if you have Docker.
//
// Binaries are copied to a short path first: on Windows, Postgres fails to find its
// extensions when the project lives in a deeply nested folder (260-char path limit).
import { spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";

const require = createRequire(import.meta.url);
const pkg = `@embedded-postgres/${process.platform === "win32" ? "windows" : process.platform}-${process.arch}`;
// The package doesn't export package.json, so find it through Node's lookup paths instead.
const pkgDir = require.resolve.paths(pkg).map((p) => path.join(p, pkg)).find((p) => existsSync(path.join(p, "native")));
if (!pkgDir) throw new Error(`${pkg} is not installed. Run npm install.`);
const src = path.join(pkgDir, "native");

const home = path.join(os.homedir(), ".relay-pg");
const bin = path.join(home, "bin");
const data = path.join(home, "data");
const exe = (n) => path.join(bin, process.platform === "win32" ? `${n}.exe` : n);
const PORT = "5433";

if (!existsSync(exe("postgres"))) {
  console.log(`Copying Postgres binaries to ${home} …`);
  mkdirSync(home, { recursive: true });
  cpSync(src, home, { recursive: true });
}
if (!existsSync(data)) {
  const pw = path.join(home, "pw.txt");
  writeFileSync(pw, "relay");
  const r = spawnSync(exe("initdb"), ["-D", data, "-U", "relay", `--pwfile=${pw}`, "-A", "scram-sha-256", "-E", "UTF8", "--locale=C"], { stdio: "inherit" });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

const ready = () => {
  console.log(`Postgres running at postgresql://relay:relay@localhost:${PORT}/relay  (Ctrl+C to stop)`);
  console.log("First time? Run: npx prisma migrate deploy && npm run db:seed");
};

if (process.platform === "win32") {
  // postgres.exe refuses to run from an administrator account. pg_ctl drops those rights first.
  // stdio is ignored because the server would otherwise inherit, and hold open, our output.
  const log = path.join(home, "log.txt");
  const pgCtl = (...args) => spawnSync(exe("pg_ctl"), [...args, "-D", data], { stdio: "ignore" }).status;
  const running = () => pgCtl("status") === 0;

  if (running()) {
    console.log("Postgres was already running; using it.");
  } else if (pgCtl("start", "-w", "-l", log, "-o", `-p ${PORT}`) !== 0) {
    console.error(`Postgres did not start. See ${log}`);
    process.exit(1);
  }
  ready();

  const stop = () => {
    pgCtl("stop", "-w", "-m", "fast");
    // Ctrl+C also reaches Postgres itself, so it may already be gone: check instead of trusting stop.
    const failed = running();
    if (failed) console.error(`Postgres did not stop. See ${log}`);
    process.exit(failed ? 1 : 0);
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  // The server is not our child process, so poll to notice if it stops on its own.
  setInterval(() => {
    if (running()) return;
    console.error(`Postgres stopped. See ${log}`);
    process.exit(1);
  }, 5000);
} else {
  const pg = spawn(exe("postgres"), ["-D", data, "-p", PORT], { stdio: "inherit" });
  ready();
  const stop = () => pg.kill("SIGINT");
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  pg.on("exit", (code) => process.exit(code ?? 0));
}
