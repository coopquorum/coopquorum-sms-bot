// Entry point: validate configuration, connect the database and the
// treasury, then serve.
import { setDefaultAutoSelectFamilyAttemptTimeout } from "node:net";
import { ConfigError, loadConfig } from "./config.js";
import { pgDb } from "./db.js";
import { settleSubmitted } from "./relay-votes.js";
import { buildApp } from "./server.js";
import { type Log, handleSms } from "./sms.js";
import { createTreasury } from "./treasury.js";
import { smsDeps, smsProvider } from "./wire.js";

// Node races IPv6 and IPv4 and gives each connection attempt 250 ms by
// default. On slow links (connects to the testnet RPC took 330-560 ms)
// every attempt is cut off and requests fail with ETIMEDOUT. 2 s per attempt
// keeps the race but lets slow connections finish.
setDefaultAutoSelectFamilyAttemptTimeout(2_000);

try {
  const config = loadConfig(process.env);
  const db = pgDb(config.DATABASE_URL);
  const treasury = createTreasury({
    rpcUrl: config.STELLAR_RPC_URL,
    networkPassphrase: config.STELLAR_NETWORK_PASSPHRASE,
    treasuryId: config.TREASURY_ID,
    relaySecretKey: config.RELAY_SECRET_KEY,
  });

  // The app's logger exists only once the app is built; route logs to it then.
  let log: Log = console as unknown as Log;
  const lateLog: Log = {
    info: (o, m) => log.info(o, m),
    warn: (o, m) => log.warn(o, m),
    error: (o, m) => log.error(o, m),
  };
  const provider = smsProvider(config, lateLog);
  const deps = smsDeps(config, db, treasury, lateLog);

  const app = await buildApp(
    config,
    { db, sms: { provider, handle: (name, sms) => handleSms(deps, name, sms) } },
    { logger: { level: config.LOG_LEVEL } },
  );
  log = app.log;
  const settleTimer = setInterval(() => {
    void settleSubmitted(db, treasury, { log }).catch((err: unknown) => {
      log.error({ err }, "settleSubmitted job failed");
    });
  }, 2 * 60 * 1_000);
  settleTimer.unref();
  app.addHook("onClose", async () => {
    clearInterval(settleTimer);
    await db.close();
  });
  await app.listen({ port: config.PORT, host: "0.0.0.0" });
} catch (error) {
  if (error instanceof ConfigError) {
    console.error(error.message);
    process.exit(1);
  }
  throw error;
}
