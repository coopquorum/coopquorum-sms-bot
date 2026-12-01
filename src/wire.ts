// Builds the configured SMS provider and the dependencies of the SMS handler.
import type { Config } from "./config.js";
import type { Db } from "./db.js";
import { africasTalkingProvider } from "./providers/africastalking.js";
import { twilioProvider } from "./providers/twilio.js";
import type { SmsProvider } from "./providers/types.js";
import type { Log, SmsDeps } from "./sms.js";
import type { Treasury } from "./treasury.js";

export type ProviderConfig = Pick<
  Config,
  | "SMS_PROVIDER"
  | "SMS_PROVIDER_API_KEY"
  | "SMS_PROVIDER_USERNAME"
  | "SMS_PROVIDER_SENDER"
  | "SMS_WEBHOOK_SECRET"
  | "PUBLIC_URL"
>;

export function smsProvider(config: ProviderConfig, log: Pick<Log, "warn">): SmsProvider {
  switch (config.SMS_PROVIDER) {
    case "twilio":
      return twilioProvider(config.SMS_WEBHOOK_SECRET, config.PUBLIC_URL);
    case "africastalking":
      // loadConfig guarantees both are set for this provider.
      return africasTalkingProvider({
        username: config.SMS_PROVIDER_USERNAME!,
        apiKey: config.SMS_PROVIDER_API_KEY!,
        sender: config.SMS_PROVIDER_SENDER,
        webhookToken: config.SMS_WEBHOOK_SECRET,
        onSendError: (reason) => log.warn({ reason }, "sms reply not sent"),
      });
  }
}

export function smsDeps(config: Config, db: Db, treasury: Treasury, log: Log): SmsDeps {
  return {
    db,
    treasury,
    pepperHex: config.PHONE_HASH_PEPPER,
    defaultCountryCode: config.DEFAULT_COUNTRY_CODE,
    assetCode: config.ASSET_CODE,
    assetDecimals: config.ASSET_DECIMALS,
    log,
  };
}
