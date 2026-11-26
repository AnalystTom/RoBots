import { Database } from "bun:sqlite";
import { betterAuth } from "better-auth";
import { getMigrations } from "better-auth/db/migration";

interface SeededAccount {
  email: string;
  password: string;
  name: string;
  emailVerified: boolean;
}

const [databasePath, portValue, accountsJson] = process.argv.slice(2);
const port = Number(portValue);
if (!databasePath || !Number.isInteger(port) || !accountsJson) {
  throw new Error("Pass the database path, the port and the accounts JSON.");
}
const accounts: SeededAccount[] = JSON.parse(accountsJson);
const origin = `http://127.0.0.1:${port}`;
const database = new Database(databasePath);
const auth = betterAuth({
  database,
  baseURL: origin,
  secret: crypto.getRandomValues(new Uint8Array(32)).toBase64(),
  trustedOrigins: [origin],
  emailAndPassword: { enabled: true, requireEmailVerification: false },
  rateLimit: { enabled: false },
  telemetry: { enabled: false },
});

const { runMigrations } = await getMigrations(auth.options);
await runMigrations();
for (const account of accounts) {
  await auth.api.signUpEmail({ body: { email: account.email, password: account.password, name: account.name } });
  database
    .query('UPDATE "user" SET "emailVerified" = ? WHERE "email" = ?')
    .run(account.emailVerified ? 1 : 0, account.email.toLowerCase());
}
database.query('DELETE FROM "session"').run();

const server = Bun.serve({ hostname: "127.0.0.1", port, fetch: (request) => auth.handler(request) });
process.stdout.write(`robots-account ready ${server.url.origin}\n`);
const stop = () => {
  void server.stop(true).finally(() => process.exit(0));
};
process.once("SIGTERM", stop);
process.once("SIGINT", stop);
