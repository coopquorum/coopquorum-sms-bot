import { describe, expect, it } from "vitest";
import { twilioProvider, twilioSignature, twiml } from "./twilio.js";

describe("twilioSignature", () => {
  it("matches the example in Twilio's webhook security docs", () => {
    const fields = {
      CallSid: "CA1234567890ABCDE",
      Caller: "+12349013030",
      Digits: "1234",
      From: "+12349013030",
      To: "+18005551212",
    };
    expect(twilioSignature("12345", "https://mycompany.com/myapp.php?foo=1&bar=2", fields)).toBe(
      "0/KCTR6DLpKmkAf8muzZqo1nDgQ=",
    );
  });
});

describe("twilioProvider", () => {
  const provider = twilioProvider("token-token-token", "https://sms.example.org");
  const fields = { MessageSid: "SM1", From: "+2348031234567", Body: "YES 12", To: "+15550001111" };
  const url = "/v1/sms/inbound/twilio";
  const signed = twilioSignature("token-token-token", `https://sms.example.org${url}`, fields);

  it("accepts a correctly signed request and rejects anything else", () => {
    expect(provider.authenticate({ url, headers: { "x-twilio-signature": signed }, fields })).toBe(true);
    expect(provider.authenticate({ url, headers: {}, fields })).toBe(false);
    expect(
      provider.authenticate({ url, headers: { "x-twilio-signature": signed }, fields: { ...fields, Body: "NO 12" } }),
    ).toBe(false);
    expect(provider.authenticate({ url: `${url}?x=1`, headers: { "x-twilio-signature": signed }, fields })).toBe(
      false,
    );
  });

  it("parses the message and refuses one without its id", () => {
    expect(provider.parse(fields)).toEqual({ messageId: "SM1", from: "+2348031234567", text: "YES 12" });
    expect(provider.parse({ From: "+234", Body: "x" })).toBeNull();
  });

  it("replies with escaped TwiML, or an empty response", async () => {
    expect(await provider.respond("+234", 'Your YES vote on #1 "Seeds & tools" <ok>')).toEqual({
      contentType: "text/xml",
      body: '<?xml version="1.0" encoding="UTF-8"?><Response><Message>Your YES vote on #1 &quot;Seeds &amp; tools&quot; &lt;ok&gt;</Message></Response>',
    });
    expect(twiml(null)).toBe('<?xml version="1.0" encoding="UTF-8"?><Response></Response>');
  });
});
