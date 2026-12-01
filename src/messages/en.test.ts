import { describe, expect, it } from "vitest";
import { SMS_TITLE_MAX, fallbackFailureReason, replies, voteFailureReason } from "./en.js";

const SMS_LIMIT = 160;
const longTitle = "Buy 40 bags of improved maize seed from Kano Seeds Ltd for the dry season";

describe("replies", () => {
  it("fill the documented templates", () => {
    expect(replies.voteRecorded(true, 12n, "Seeds")).toBe('Your YES vote on #12 "Seeds" is recorded. Thank you.');
    expect(replies.balance("1,240.5", "XLM")).toBe("Co-op balance: 1,240.5 XLM.");
    expect(replies.voteFailed(12n, "voting has closed")).toBe("Could not record your vote on #12: voting has closed");
  });

  it("cut long titles", () => {
    const text = replies.voteRecorded(false, 3n, longTitle);
    expect(text).toContain("…");
    expect(text).toContain(longTitle.slice(0, SMS_TITLE_MAX - 1));
  });

  it("each fit in one SMS with typical values", () => {
    const all = [
      replies.voteRecorded(true, 12_345n, longTitle),
      replies.balance("1,234,567.1234567", "USDC"),
      replies.list([
        { id: 41n, title: longTitle },
        { id: 42n, title: "Hire a truck" },
      ]),
      replies.listEmpty(),
      replies.help(),
      replies.notRegistered(),
      replies.rateLimited(),
      replies.voteFailed(12_345n, "you joined after this proposal"),
      replies.unavailable(),
    ];
    for (const text of all) {
      expect(text.length, text).toBeLessThanOrEqual(SMS_LIMIT);
    }
  });
});

describe("voteFailureReason", () => {
  it("maps the contract errors a voter can cause", () => {
    expect(voteFailureReason(6)).toBe("voting has closed");
    expect(voteFailureReason(7)).toBe("you already voted");
    expect(voteFailureReason(5)).toBe("no such proposal");
    expect(voteFailureReason(20)).toBe("you joined after this proposal");
  });

  it("falls back for other and unknown errors", () => {
    expect(voteFailureReason(10)).toBe(fallbackFailureReason);
    expect(voteFailureReason(undefined)).toBe(fallbackFailureReason);
  });
});
