// Entry point: validate configuration, then serve.
import { ConfigError, loadConfig } from "./config.js";
import { pgDb } from "./db.js";
import { buildApp } from "./server.js";

try {
  const config = loadConfig(process.env);
  const db = pgDb(config.DATABASE_URL);
  const app = await buildApp(config, { db }, { logger: { level: config.LOG_LEVEL } });
  app.addHook("onClose", () => db.close());
  await app.listen({ port: config.PORT, host: "0.0.0.0" });
} catch (error) {
  if (error instanceof ConfigError) {
    console.error(error.message);
    process.exit(1);
  }
  throw error;
}
