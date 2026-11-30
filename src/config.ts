// Reads and validates the environment once at start-up and fails fast, naming
// the bad variable (docs/API.md, "Configuration"). M0 validates what the code
// uses now; M3 adds the relay key and SMS provider settings.
import { z } from "zod";

const hex = (min: number) =>
  z
    .string()
    .regex(/^[0-9a-fA-F]+$/, "must be hex")
    .refine((v) => v.length >= min && v.length % 2 === 0, `must be at least ${min} hex characters, even length`);

const schema = z.object({
  STELLAR_NETWORK: z.enum(["testnet", "futurenet", "mainnet"]),
  STELLAR_RPC_URL: z.url({ protocol: /^https?$/ }),
  STELLAR_NETWORK_PASSPHRASE: z.string().min(1),
  TREASURY_ID: z
    .string()
    .regex(/^C[A-Z2-7]{55}$/, "must be a contract id starting with C")
    .optional()
    .or(z.literal("").transform(() => undefined)),
  ASSET_CODE: z.string().min(1).max(12).default("XLM"),
  ASSET_DECIMALS: z.coerce.number().int().min(0).max(18).default(7),
  DATABASE_URL: z.string().regex(/^postgres(ql)?:\/\//, "must be a postgres:// URL"),
  PORT: z.coerce.number().int().min(1).max(65_535).default(8080),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  PHONE_HASH_PEPPER: hex(64),
  DEFAULT_COUNTRY_CODE: z.string().regex(/^[1-9]\d{0,2}$/, "must be 1-3 digits, no +"),
  ONBOARDING_TOKEN: z.string().min(32, "must be at least 32 characters"),
});

export type Config = z.infer<typeof schema>;

export class ConfigError extends Error {}

export function loadConfig(env: NodeJS.ProcessEnv): Config {
  const result = schema.safeParse(env);
  if (!result.success) {
    const problems = result.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`);
    throw new ConfigError(`Invalid configuration:\n  ${problems.join("\n  ")}`);
  }
  return result.data;
}
