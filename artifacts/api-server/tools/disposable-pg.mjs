import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import path from "node:path";

const { Client } = createRequire(new URL("../../../lib/db/package.json", import.meta.url))("pg");

// This never accepts a database URL. Always start a separate local cluster
// with its own password and a random port, not the developer's usual Postgres.
export async function temporaryDatabase() {
  const root = path.resolve(import.meta.dirname, "../.tmp");
  await mkdir(root, { recursive: true });
  const dir = await mkdtemp(path.join(root, "migration-"));
  const bin = process.env.KA_PG_BIN || (process.platform === "win32" ? "C:/Program Files/PostgreSQL/18/bin" : "");
  const socket = createServer();
  await new Promise((ok, fail) => socket.on("error", fail).listen(0, "127.0.0.1", ok));
  const port = socket.address().port;
  await new Promise(resolve => socket.close(resolve));
  const password = randomBytes(28).toString("hex");
  const user = "profile_preview";
  const pgdir = path.join(dir, "postgres");
  const run = (tool, args) => execFileSync(path.join(bin, tool), args, {
    // On Windows a long-lived postgres child can inherit the pg_ctl pipes.
    cwd: dir, windowsHide: true, timeout: 30000, stdio: tool === "pg_ctl" ? "ignore" : ["ignore", "pipe", "pipe"],
  });
  const pwfile = path.join(dir, "pw");
  await writeFile(pwfile, password, { mode: 0o600 });
  run("initdb", ["-D", pgdir, "-U", user, "--no-locale", "-E", "UTF8", "-A", "scram-sha-256", "--pwfile=" + pwfile, "--no-sync"]);
  await rm(pwfile);
  run("pg_ctl", ["-D", pgdir, "-l", path.join(dir, "postgres.log"), "-o", "-p " + port + " -h 127.0.0.1", "-w", "start"]);
  const clients = [];
  const connection = name => "postgresql://" + user + ":" + password + "@127.0.0.1:" + port + "/" + name;
  return {
    dir, connection,
    async client(name = "postgres") {
      const client = new Client({ connectionString: connection(name) });
      await client.connect();
      clients.push(client);
      return client;
    },
    async legacyConfig() {
      const cfg = path.join(dir, "KingdomAdventurersProfilePreview");
      await mkdir(cfg, { recursive: true });
      await writeFile(path.join(cfg, "connection.json"), JSON.stringify({ port, password }), { mode: 0o600 });
    },
    async close() {
      await Promise.all(clients.map(client => client.end()));
      run("pg_ctl", ["-D", pgdir, "-m", "fast", "-w", "stop"]);
      if (path.dirname(dir) !== root || !path.basename(dir).startsWith("migration-")) throw Error("Unexpected test folder");
      await rm(dir, { recursive: true, force: true, maxRetries: 2 });
    },
  };
}
