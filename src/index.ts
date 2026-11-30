// Entry point: validate configuration, then serve.
import { ConfigError, loadConfig } from "./config.js";
import { buildApp } from "./server.js";

try {
  const config = loadConfig(process.env);
  const app = await buildApp(config, { logger: { level: config.LOG_LEVEL } });
  await app.listen({ port: config.PORT, host: "0.0.0.0" });
} catch (error) {
  if (error instanceof ConfigError) {
    console.error(error.message);
    process.exit(1);
  }
  throw error;
}
