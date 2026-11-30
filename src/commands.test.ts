import { describe, expect, it } from "vitest";
import { parseCommand } from "./commands.js";

describe("parseCommand", () => {
  it.each([
    ["YES 12", true, 12n],
    ["yes 12", true, 12n],
    ["Yes #12", true, 12n],
    ["  YES   12  ", true, 12n],
    ["NO 0", false, 0n],
    ["n 7", false, 7n],
    ["y 7", true, 7n],
    ["Ndiyo 3", true, 3n],
    ["hapana 3", false, 3n],
    ["Eh 4", true, 4n],
    ["A'a 4", false, 4n],
    ["A’a 4", false, 4n],
    ["YES 18446744073709551615", true, 18446744073709551615n],
  ])("%j is a vote", (body, support, proposalId) => {
    expect(parseCommand(body)).toEqual({ kind: "vote", support, proposalId });
  });

  it("recognises BALANCE and LIST in any case", () => {
    expect(parseCommand("balance")).toEqual({ kind: "balance" });
    expect(parseCommand(" List ")).toEqual({ kind: "list" });
  });

  it.each([
    "",
    "   ",
    "HELP",
    "YES",
    "YES twelve",
    "YES 12 13",
    "YES -1",
    "YES 1.5",
    "YES 18446744073709551616",
    "MAYBE 12",
    "BALANCE please",
    "12 YES",
  ])("%j is help", (body) => {
    expect(parseCommand(body)).toEqual({ kind: "help" });
  });
});
