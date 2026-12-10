// Fastify app. Routes and error shapes follow docs/API.md.
import { timingSafeEqual } from "node:crypto";
import rateLimit from "@fastify/rate-limit";
import Fastify, { type FastifyError, type FastifyInstance, type FastifyServerOptions } from "fastify";
import type { Config } from "./config.js";
import type { Db } from "./db.js";
import { descriptionHash, findDescription, lengthsValid, saveDescription } from "./descriptions.js";
import { InvalidPhoneError, lastFour, normalizePhone, phoneHash } from "./phone.js";
import type { InboundSms, SmsProvider } from "./providers/types.js";
import { type Treasury, formatXlm } from "./treasury.js";

export type AppConfig = Pick<Config, "PHONE_HASH_PEPPER" | "DEFAULT_COUNTRY_CODE" | "ONBOARDING_TOKEN" | "WEB_ORIGIN"> & {
  RELAY_MIN_XLM?: number;
};

export interface AppDeps {
  db: Db;
  /** Optional treasury reader for /healthz relay XLM balance checks. */
  treasury?: Pick<Treasury, "relayBalance">;
  /** Cache duration for /healthz relay balance checks (ms). Defaults to 60_000. */
  healthCacheMs?: number;
  /** Clock function for deterministic tests. */
  now?: () => number;
  /** The SMS webhook; without it the route answers 404 UNKNOWN_PROVIDER. */
  sms?: {
    provider: SmsProvider;
    handle(provider: string, sms: InboundSms): Promise<string | null>;
  };
}

/** Request log lines carry the method and path only: query strings can hold the webhook token. */
const requestSerializer = (req: { method: string; url: string }) => ({
  method: req.method,
  url: req.url.split("?")[0] ?? "",
});

const hashParams = {
  type: "object",
  required: ["hash"],
  properties: { hash: { type: "string", pattern: "^[0-9a-f]{64}$" } },
} as const;

const descriptionSchema = {
  type: "object",
  required: ["title", "body"],
  additionalProperties: false,
  properties: { title: { type: "string" }, body: { type: "string" } },
} as const;

function errorBody(code: string, message: string) {
  return { error: { code, message } };
}

function tokenMatches(header: string | undefined, token: string): boolean {
  const presented = Buffer.from(header?.startsWith("Bearer ") ? header.slice(7) : "", "utf8");
  const expected = Buffer.from(token, "utf8");
  return presented.length === expected.length && timingSafeEqual(presented, expected);
}

export async function buildApp(
  config: AppConfig,
  deps: AppDeps,
  options: FastifyServerOptions = {},
): Promise<FastifyInstance> {
  const app = Fastify({
    ...options,
    // Never log request bodies (they can contain phone numbers) or query strings.
    logger:
      options.logger === undefined || options.logger === false
        ? false
        : {
            ...(typeof options.logger === "object" ? options.logger : {}),
            serializers: { req: requestSerializer },
          },
    // Reject what the schema does not allow instead of silently fixing it:
    // no stripping of unknown fields, no number-to-string coercion.
    ajv: { customOptions: { removeAdditional: false, coerceTypes: false } },
  });

  await app.register(rateLimit, { global: false });

  app.setErrorHandler((error: FastifyError, request, reply) => {
    if (error.validation) {
      return reply.status(400).send(errorBody("VALIDATION_FAILED", error.message));
    }
    if (error.statusCode === 429) {
      return reply.status(429).send(errorBody("RATE_LIMITED", "Too many requests. Try again in a minute."));
    }
    // Fastify's own client errors (malformed JSON, wrong media type, body too large) keep their status.
    if (error.statusCode !== undefined && error.statusCode >= 400 && error.statusCode < 500) {
      return reply.status(error.statusCode).send(errorBody("VALIDATION_FAILED", error.message));
    }
    request.log.error({ err: error, reqId: request.id }, "unhandled error");
    return reply.status(500).send(errorBody("INTERNAL", `Unexpected error (request ${request.id}).`));
  });

  // CORS (docs/API.md): only the browser-facing routes, only for WEB_ORIGIN.
  const corsRoute = (url: string) => url === "/v1/phone-hash" || url.startsWith("/descriptions/");
  app.addHook("onRequest", async (request, reply) => {
    const path = request.url.split("?")[0]!;
    if (!corsRoute(path)) return;
    void reply.header("vary", "Origin");
    if (request.headers.origin !== config.WEB_ORIGIN) return;
    void reply.header("access-control-allow-origin", config.WEB_ORIGIN);
    if (request.method === "OPTIONS") {
      return reply
        .header("access-control-allow-methods", path === "/v1/phone-hash" ? "POST" : "GET, PUT")
        .header("access-control-allow-headers", "authorization, content-type")
        .header("access-control-max-age", "600")
        .status(204)
        .send();
    }
  });
  // Preflights from any other origin end here, with no CORS headers.
  for (const url of ["/v1/phone-hash", "/descriptions/:hash"]) {
    app.options(url, async (_request, reply) => reply.status(204).send());
  }

  app.setNotFoundHandler((_request, reply) => reply.status(404).send(errorBody("NOT_FOUND", "No such route.")));

  const healthCacheMs = deps.healthCacheMs ?? 60_000;
  const now = deps.now ?? (() => Date.now());
  const minRelayStroops = BigInt(Math.round((config.RELAY_MIN_XLM ?? 5) * 10_000_000));
  let cachedRelayBalance: { stroops: bigint; fetchedAt: number } | null = null;

  const healthSchema = {
    type: "object",
    properties: {
      status: { type: "string" },
      relay_xlm: { type: ["string", "null"] },
    },
  } as const;

  app.get(
    "/healthz",
    { schema: { response: { 200: healthSchema, 503: healthSchema } } },
    async (_request, reply) => {
      if (!deps.treasury) {
        return reply.status(200).send({ status: "ok", relay_xlm: null });
      }
      const current = now();
      let stroops: bigint;
      if (cachedRelayBalance && current - cachedRelayBalance.fetchedAt < healthCacheMs) {
        stroops = cachedRelayBalance.stroops;
      } else {
        try {
          stroops = await deps.treasury.relayBalance();
          cachedRelayBalance = { stroops, fetchedAt: current };
        } catch {
          return reply.status(200).send({ status: "ok", relay_xlm: null });
        }
      }
      const relayXlm = formatXlm(stroops);
      if (stroops < minRelayStroops) {
        return reply.status(503).send({ status: "relay_low", relay_xlm: relayXlm });
      }
      return reply.status(200).send({ status: "ok", relay_xlm: relayXlm });
    },
  );

  app.post<{ Body: { phone: string } }>(
    "/v1/phone-hash",
    {
      config: { rateLimit: { max: 30, timeWindow: "1 minute" } },
      schema: {
        body: {
          type: "object",
          required: ["phone"],
          additionalProperties: false,
          properties: { phone: { type: "string", minLength: 1, maxLength: 32 } },
        },
        response: {
          200: {
            type: "object",
            properties: { phone_hash: { type: "string" }, last4: { type: "string" } },
          },
        },
      },
    },
    async (request, reply) => {
      if (!tokenMatches(request.headers.authorization, config.ONBOARDING_TOKEN)) {
        return reply.status(401).send(errorBody("UNAUTHORIZED", "A valid onboarding token is required."));
      }
      try {
        const e164 = normalizePhone(request.body.phone, config.DEFAULT_COUNTRY_CODE);
        return {
          phone_hash: phoneHash(e164, config.PHONE_HASH_PEPPER).toString("hex"),
          last4: lastFour(e164),
        };
      } catch (error) {
        if (error instanceof InvalidPhoneError) {
          return reply.status(400).send(errorBody(error.code, error.message));
        }
        throw error;
      }
    },
  );

  // SMS providers post forms. Only the webhook accepts them.
  app.addContentTypeParser(
    "application/x-www-form-urlencoded",
    { parseAs: "string", bodyLimit: 16_384 },
    (request, body, done) => {
      if (!request.url.startsWith("/v1/sms/inbound/")) {
        done(Object.assign(new Error("Unsupported Media Type"), { statusCode: 415 }), undefined);
        return;
      }
      done(null, Object.fromEntries(new URLSearchParams(body as string)));
    },
  );

  app.post<{ Params: { provider: string }; Body: Record<string, string> }>(
    "/v1/sms/inbound/:provider",
    async (request, reply) => {
      const sms = deps.sms;
      if (!sms || request.params.provider !== sms.provider.name) {
        return reply.status(404).send(errorBody("UNKNOWN_PROVIDER", "No such SMS provider."));
      }
      const fields = typeof request.body === "object" && request.body !== null ? request.body : {};
      if (!sms.provider.authenticate({ url: request.url, headers: request.headers, fields })) {
        return reply.status(401).send(errorBody("UNAUTHORIZED", "The webhook could not be authenticated."));
      }
      const message = sms.provider.parse(fields);
      if (!message) return reply.status(400).send(errorBody("VALIDATION_FAILED", "Missing message fields."));
      const text = await sms.handle(sms.provider.name, message);
      const response = await sms.provider.respond(message.from, text);
      return reply.status(200).type(response.contentType).send(response.body);
    },
  );

  app.put<{ Params: { hash: string }; Body: { title: string; body: string } }>(
    "/descriptions/:hash",
    { schema: { params: hashParams, body: descriptionSchema } },
    async (request, reply) => {
      const d = { title: request.body.title, body: request.body.body };
      if (!lengthsValid(d)) {
        return reply
          .status(400)
          .send(errorBody("VALIDATION_FAILED", "title must be 1-120 characters and body 1-20,000."));
      }
      if (descriptionHash(d) !== request.params.hash) {
        return reply.status(400).send(errorBody("HASH_MISMATCH", "The description does not hash to this address."));
      }
      const result = await saveDescription(deps.db, request.params.hash, d);
      return reply.status(result === "created" ? 201 : 200).send({ hash: request.params.hash });
    },
  );

  app.get<{ Params: { hash: string } }>(
    "/descriptions/:hash",
    { schema: { params: hashParams } },
    async (request, reply) => {
      const d = await findDescription(deps.db, request.params.hash);
      if (!d) return reply.status(404).send(errorBody("NOT_FOUND", "No description is stored under this hash."));
      // Content-addressed: the text for a hash never changes.
      void reply.header("cache-control", "public, max-age=31536000, immutable");
      return { title: d.title, body: d.body };
    },
  );

  return app;
}
