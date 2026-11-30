// Fastify app. Routes and error shapes follow docs/API.md. M0 serves
// /healthz and /v1/phone-hash; M3 adds the SMS webhook and description store.
import { timingSafeEqual } from "node:crypto";
import rateLimit from "@fastify/rate-limit";
import Fastify, { type FastifyError, type FastifyInstance, type FastifyServerOptions } from "fastify";
import type { Config } from "./config.js";
import { InvalidPhoneError, lastFour, normalizePhone, phoneHash } from "./phone.js";

export type AppConfig = Pick<Config, "PHONE_HASH_PEPPER" | "DEFAULT_COUNTRY_CODE" | "ONBOARDING_TOKEN">;

function errorBody(code: string, message: string) {
  return { error: { code, message } };
}

function tokenMatches(header: string | undefined, token: string): boolean {
  const presented = Buffer.from(header?.startsWith("Bearer ") ? header.slice(7) : "", "utf8");
  const expected = Buffer.from(token, "utf8");
  return presented.length === expected.length && timingSafeEqual(presented, expected);
}

export async function buildApp(config: AppConfig, options: FastifyServerOptions = {}): Promise<FastifyInstance> {
  const app = Fastify({
    ...options,
    // Never log request bodies: they can contain phone numbers.
    logger: options.logger ?? false,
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
    request.log.error({ err: error, reqId: request.id }, "unhandled error");
    return reply.status(500).send(errorBody("INTERNAL", `Unexpected error (request ${request.id}).`));
  });

  app.setNotFoundHandler((_request, reply) => reply.status(404).send(errorBody("NOT_FOUND", "No such route.")));

  app.get(
    "/healthz",
    { schema: { response: { 200: { type: "object", properties: { status: { type: "string" } } } } } },
    async () => ({ status: "ok" }),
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

  return app;
}
