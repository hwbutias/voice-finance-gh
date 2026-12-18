import { describe, expect, it } from "vitest";
import type { BalanceCapRule } from "../../../../src/automation.js";
import { rulesFor } from "./RuleControlCard";

const rule = (id: string, status: BalanceCapRule["status"], source: string, destination: string) =>
  ({ id, status, sourceAccountId: source, destinationAccountId: destination, name: id }) as BalanceCapRule;
const rules = [rule("a", "active", "mtn", "gcb"), rule("b", "active", "telecel", "gcb"), rule("c", "paused", "mtn", "telecel"), rule("d", "draft", "at", "gcb")];
const ids = (list: BalanceCapRule[]) => list.map((r) => r.id);

describe("which rule a spoken request means", () => {
  it("pause: running rules that use the account (either side), or all running ones", () => {
    expect(ids(rulesFor(rules, { action: "pause", accountId: "mtn", accountName: null, changes: null }))).toEqual(["a"]);
    expect(ids(rulesFor(rules, { action: "pause", accountId: "gcb", accountName: null, changes: null }))).toEqual(["a", "b"]);
    expect(ids(rulesFor(rules, { action: "pause", accountId: null, accountName: null, changes: null }))).toEqual(["a", "b"]);
  });
  it("turn back on: paused rules only (a draft still needs its approval first)", () => {
    expect(ids(rulesFor(rules, { action: "resume", accountId: null, accountName: null, changes: null }))).toEqual(["c"]);
    expect(ids(rulesFor(rules, { action: "resume", accountId: "at", accountName: null, changes: null }))).toEqual([]);
  });
  it("stop all: every running rule whatever was named; change: any rule using the account", () => {
    expect(ids(rulesFor(rules, { action: "stop_all", accountId: "mtn", accountName: null, changes: null }))).toEqual(["a", "b"]);
    expect(ids(rulesFor(rules, { action: "change", accountId: "mtn", accountName: null, changes: null }))).toEqual(["a", "c"]);
  });
});
