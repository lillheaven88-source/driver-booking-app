import { createGoogleVerifier } from './auth/google.ts';
import { buildApp, type Deps } from './app.ts';
import { loadConfig } from './config.ts';
import { openDb } from './db/index.ts';
import { purgeRejectedDocuments } from './drivers/docs-store.ts';
import { systemClock } from './lib/clock.ts';
import { createGateway } from './payments/gateway.ts';
import { attachRealtime } from './realtime/io.ts';
import { RelayNotifier } from './realtime/notifier.ts';
import { recoverOnBoot } from './recovery.ts';
import { ConsoleSmsSender } from './sms/sender.ts';

const config = loadConfig(process.env);
const db = openDb(config.dbPath);
const relay = new RelayNotifier();
const deps: Deps = {
  config,
  db,
  clock: systemClock,
  googleVerifier: createGoogleVerifier(config.googleClientId),
  sms: new ConsoleSmsSender(),
  payments: createGateway(config),
  notifier: relay,
};

const app = await buildApp(deps);
const rt = attachRealtime(app.server, deps);
relay.target = rt.notifier;

// Recover before accepting traffic, so boot-time webhooks can't race the cleanup.
const recovered = await recoverOnBoot(deps, app.services);
if (recovered) console.warn(`marked ${recovered} in-flight booking(s) unmatched after restart`);
await app.listen({ port: config.port, host: '127.0.0.1' });

const sweep = setInterval(() => {
  try {
    app.services.trips.sweep();
  } catch (e) {
    app.log.error(e);
  }
}, 30_000);
const purge = setInterval(() => purgeRejectedDocuments(deps), 24 * 3600_000);
purgeRejectedDocuments(deps);

console.log(`Driven On Demand api listening on 127.0.0.1:${config.port} (payments: ${deps.payments.mode}, env: ${config.nodeEnv})`);

const shutdown = async () => {
  clearInterval(sweep);
  clearInterval(purge);
  rt.io.close();
  await app.close();
  db.close();
  process.exit(0);
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
