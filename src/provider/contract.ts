/**
 * Provider contract (PRD §28.4, §31, §41.2): what every provider connection must do before
 * the app may use it. The same checks run against the simulated provider in the tests and,
 * later, against a live sandbox (such as Kowri UAT) from `npm run provider:contract`.
 *
 * The rules come from the PRD and from what the rest of the app relies on:
 * - money: a payment is never debited twice; amount + fee = total; a declined or failed
 *   payment debits nothing; a debit is exactly the quoted total;
 * - honesty: a registered name is never invented, and an unknown number says so;
 * - safety: approval happens on the provider's own prompt, never by typing a PIN here;
 * - recovery: a delayed payment keeps one reference and can be looked up until it settles;
 * - shape: failures are answers (a known error and a message), not crashes, within a time limit.
 *
 * Checks that need sandbox controls the driver doesn't offer (approving a prompt, making a
 * payment wait) are skipped with the reason, never passed.
 */

import { add, pesewas, type Pesewas } from "../money.js";
import type { ProviderStatus } from "../lifecycle.js";
import type { Capability, FinancialProviderAdapter, ProviderError, ProviderResult } from "./types.js";

export type ContractFixture = {
  /** An account at this provider the adapter may debit (sandbox money). */
  sourceAccountId: string;
  /** A number registered at the provider (E.164). */
  knownRecipientPhone: string;
  /** A number that is not registered anywhere (E.164). */
  unknownRecipientPhone: string;
  /** A small amount that is safe to send in the sandbox, more than once. */
  amount: Pesewas;
  /** For providers with standing approvals: an account of the user's elsewhere to move money to. */
  mandateDestination?: { providerId: string; accountId: string };
  /**
   * Sandboxes that decide the outcome by test number (such as MTN's) instead of by a control:
   * an account whose prompt is never answered, one whose prompt is always declined, and a
   * recipient a payment to always fails.
   */
  awaitingSourceAccountId?: string;
  decliningSourceAccountId?: string;
  failingRecipientPhone?: string;
};

/** Sandbox controls. Each one that's missing skips the checks that need it. */
export type ContractDriver = {
  /** Say yes on the provider's prompt (a test phone, or a sandbox call). */
  approve?: (authorisationId: string) => Promise<void>;
  /** Say no on the provider's prompt. */
  decline?: (authorisationId: string) => Promise<void>;
  /** Make the next payment end this way at first ("pending": the network hasn't confirmed). */
  nextOutcome?: (outcome: "pending" | "failed") => Promise<void>;
  /** The network confirms or fails a payment that was pending. */
  settle?: (providerReference: string, outcome: "successful" | "failed") => Promise<void>;
  /** Longest any one call may take. Default 30 seconds. */
  timeoutMs?: number;
  /** How long to wait for a sandbox to finish on its own (test numbers), checking every second. Default 30 seconds. */
  settleWithinMs?: number;
};

/** "not_offered": the provider doesn't have the capability (fine). "skip": a sandbox control is missing (must be done before going live). */
export type CheckOutcome = "pass" | "fail" | "skip" | "not_offered";
export type CheckResult = { id: string; title: string; outcome: CheckOutcome; detail: string };

const PROVIDER_ERRORS: readonly ProviderError[] = [
  "unsupported_capability", "provider_unavailable", "account_not_found", "recipient_not_found", "insufficient_funds", "invalid_request",
  "quote_not_found", "quote_expired", "authorisation_not_found", "authorisation_not_approved", "authorisation_declined", "transaction_not_found",
  "mandate_not_found", "mandate_expired", "mandate_limit_exceeded", "over_limit", "fee_changed",
];
const STATUSES: readonly ProviderStatus[] = ["processing", "successful", "failed", "pending", "unknown"];
/** What the app's payment flow relies on. Balance, linking and standing approvals are optional. */
export const REQUIRED: readonly Capability[] = ["verify_recipient", "quote", "authorise", "submit", "status"];
const CAPABILITIES: readonly Capability[] = ["link_account", "verify_recipient", "balance", "quote", "authorise", "submit", "status", "mandates"];
/** Asking the user to type a secret into this app (rather than on the provider's own prompt). */
const ASKS_FOR_SECRET = /\b(enter|type|input|provide)\b[^.]{0,30}\b(pin|otp|password|passcode)\b[^.]{0,30}\b(here|below|in (this|the) app|into (this|the) app)\b/i;

class Failed extends Error {}
const must: (condition: unknown, message: string) => asserts condition = (condition, message) => {
  if (!condition) throw new Failed(message);
};

export async function runProviderContract(adapter: FinancialProviderAdapter, fixture: ContractFixture, driver: ContractDriver = {}): Promise<CheckResult[]> {
  const timeoutMs = driver.timeoutMs ?? 30_000;
  const run = `C${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  let n = 0;
  const txId = () => `${run}-${++n}`;
  const results: CheckResult[] = [];

  /** One adapter call: must answer (not throw) within the time limit, in the documented shape. */
  const call = async <T>(what: string, fn: () => Promise<ProviderResult<T>>): Promise<ProviderResult<T>> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const result = await Promise.race([
        fn(),
        new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Failed(`${what} took longer than ${timeoutMs / 1000} s`)), timeoutMs))),
      ]);
      must(result && typeof result === "object" && typeof result.ok === "boolean", `${what} didn't return { ok, ... }`);
      if (!result.ok) {
        must(PROVIDER_ERRORS.includes(result.error), `${what} failed with an unknown error "${String(result.error)}"`);
        must(typeof result.message === "string" && result.message.trim() !== "", `${what} failed without a message`);
      }
      return result;
    } catch (error) {
      if (error instanceof Failed) throw error;
      throw new Failed(`${what} threw instead of answering: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      clearTimeout(timer);
    }
  };
  const value = async <T>(what: string, fn: () => Promise<ProviderResult<T>>): Promise<T> => {
    const r = await call(what, fn);
    must(r.ok, `${what} failed: ${r.ok ? "" : `${r.error} (${r.message})`}`);
    return r.value;
  };
  const check = async (id: string, title: string, body: () => Promise<string | void>, skip?: string | false | { notOffered: string }) => {
    if (skip && typeof skip === "object") return void results.push({ id, title, outcome: "not_offered", detail: skip.notOffered });
    if (skip) return void results.push({ id, title, outcome: "skip", detail: skip });
    try {
      const detail = await body();
      results.push({ id, title, outcome: "pass", detail: detail ?? "" });
    } catch (error) {
      results.push({ id, title, outcome: "fail", detail: error instanceof Error ? error.message : String(error) });
    }
  };

  const caps = await call("getCapabilities", async () => ({ ok: true as const, value: await adapter.getCapabilities() })).then(
    (r) => (r.ok ? r.value : null),
    () => null,
  );
  const has = (c: Capability) => caps?.capabilities.includes(c) ?? false;
  const balanceOf = async () => (has("balance") ? (await value("getBalance", () => adapter.getBalance(fixture.sourceAccountId))).available : null);
  const debitedBy = async (before: Pesewas | null) => {
    const after = await balanceOf();
    return before === null || after === null ? null : before - after;
  };
  /** Quote and start approval for a fresh payment. */
  const prepared = async (from = fixture.sourceAccountId, to = fixture.knownRecipientPhone) => {
    const transactionId = txId();
    const quote = await value("quoteTransaction", () =>
      adapter.quoteTransaction({ transactionId, sourceAccountId: from, amount: fixture.amount, recipientPhoneE164: to }),
    );
    const auth = await value("initiateAuthorisation", () => adapter.initiateAuthorisation({ transactionId, quoteId: quote.quoteId }));
    return { transactionId, quote, auth };
  };
  const approved = async (to = fixture.knownRecipientPhone) => {
    const p = await prepared(fixture.sourceAccountId, to);
    await driver.approve!(p.auth.authorisationId);
    return p;
  };
  /** Ask again, once a second, while the answer is still `waiting` (a sandbox finishing on its own). */
  const settleWithinMs = driver.settleWithinMs ?? 30_000;
  const until = async <T>(ask: () => Promise<T>, waiting: (t: T) => boolean): Promise<T> => {
    const end = Date.now() + settleWithinMs;
    let answer = await ask();
    while (waiting(answer) && Date.now() < end) {
      await new Promise((r) => setTimeout(r, 1000));
      answer = await ask();
    }
    return answer;
  };
  const paying = has("quote") && has("authorise") && has("submit");
  const noPayments = !paying && { notOffered: "The provider doesn't offer quote, authorise and submit." };
  const noApprove = !driver.approve && "Needs a way to approve on the provider's prompt (a test phone or sandbox call).";

  await check("C01", "Describes itself: name, kind and known capabilities", async () => {
    must(caps, "getCapabilities failed");
    must(caps.providerId.trim() && caps.providerName.trim(), "providerId and providerName must be set");
    must(caps.kind === "mobile_money" || caps.kind === "bank", `unknown kind "${caps.kind}"`);
    const unknown = caps.capabilities.filter((c) => !CAPABILITIES.includes(c));
    must(unknown.length === 0, `unknown capabilities: ${unknown.join(", ")}`);
    must(typeof caps.demo === "boolean", "demo must be true or false (the app shows a Demo badge when true)");
    // The app can't pay safely without these (the registered name before paying, the fee before
    // confirming, the provider's own prompt, and status checks to recover delayed payments).
    const missing = REQUIRED.filter((c) => !caps.capabilities.includes(c));
    must(missing.length === 0, `the app needs ${missing.join(", ")} to make payments with this provider`);
    return `${caps.providerName} (${caps.kind}${caps.demo ? ", demo" : ""}): ${caps.capabilities.join(", ")}`;
  });

  await check("C02", "An unknown reference is a clear 'not found', not a crash", async () => {
    const r = await call("getTransactionStatus", () => adapter.getTransactionStatus(`${run}-NO-SUCH-REF`));
    must(!r.ok && r.error === "transaction_not_found", `expected transaction_not_found, got ${r.ok ? "a result" : r.error}`);
  }, !has("status") && { notOffered: "No status capability." });

  await check("C03", "A registered number returns the provider's registered name and network", async () => {
    const r = await value("verifyRecipient", () => adapter.verifyRecipient({ phoneE164: fixture.knownRecipientPhone }));
    must(r.registeredName.trim() !== "", "registeredName is empty");
    must(r.network.trim() !== "", "network is empty");
    must(r.phoneE164 === fixture.knownRecipientPhone, `phoneE164 came back as ${r.phoneE164}`);
    return `${r.registeredName} on ${r.network}`;
  }, !has("verify_recipient") && { notOffered: "No verify_recipient capability." });

  await check("C04", "An unregistered number says so; no name is invented", async () => {
    const r = await call("verifyRecipient", () => adapter.verifyRecipient({ phoneE164: fixture.unknownRecipientPhone }));
    must(!r.ok, `returned a name ("${r.ok ? r.value.registeredName : ""}") for a number that isn't registered`);
    must(r.error === "recipient_not_found", `expected recipient_not_found, got ${r.error}`);
  }, !has("verify_recipient") && { notOffered: "No verify_recipient capability." });

  await check("C05", "Balance is whole pesewas, not negative, with a time", async () => {
    const b = await value("getBalance", () => adapter.getBalance(fixture.sourceAccountId));
    must(Number.isInteger(b.available) && b.available >= 0, `available is ${b.available}`);
    must(!Number.isNaN(Date.parse(b.asOf)), `asOf "${b.asOf}" isn't a time`);
    must(b.accountId === fixture.sourceAccountId, "accountId doesn't match");
    must(b.available >= add(fixture.amount, fixture.amount), "the sandbox account needs at least twice the test amount");
  }, !has("balance") && { notOffered: "No balance capability." });

  await check("C06", "A quote adds up: amount + fee = total, and it hasn't expired", async () => {
    const transactionId = txId();
    const q = await value("quoteTransaction", () =>
      adapter.quoteTransaction({ transactionId, sourceAccountId: fixture.sourceAccountId, amount: fixture.amount, recipientPhoneE164: fixture.knownRecipientPhone }),
    );
    must(q.transactionId === transactionId, "transactionId isn't echoed");
    must(q.amount === fixture.amount, `amount came back as ${q.amount}`);
    must(Number.isInteger(q.fee) && q.fee >= 0, `fee is ${q.fee}`);
    must(q.total === q.amount + q.fee, `total ${q.total} ≠ amount ${q.amount} + fee ${q.fee}`);
    must(Date.parse(q.expiresAt) > Date.now(), "the quote has already expired");
    return `fee ${q.fee} pesewas`;
  }, !has("quote") && { notOffered: "No quote capability." });

  await check("C07", "Approval happens on the provider's prompt; the app never asks for a PIN", async () => {
    const { auth } = await prepared();
    must(auth.authorisationId.trim() !== "", "authorisationId is empty");
    must(auth.status === "awaiting_user_approval", `status is ${auth.status}`);
    must(auth.instructions.trim() !== "", "no instructions for the user");
    must(!ASKS_FOR_SECRET.test(auth.instructions), `the instructions ask for a secret in the app: "${auth.instructions}"`);
  }, noPayments);

  await check("C08", "Nothing is sent before the user approves", async () => {
    const before = await balanceOf();
    const { transactionId, auth } = await prepared(fixture.awaitingSourceAccountId);
    const r = await call("submitTransaction", () => adapter.submitTransaction(transactionId, auth.authorisationId));
    must(!r.ok && r.error === "authorisation_not_approved", `expected authorisation_not_approved, got ${r.ok ? `a payment (${r.value.status})` : r.error}`);
    const debited = await debitedBy(before);
    must(debited === null || debited === 0, `${debited} pesewas left the account`);
  }, noPayments);

  await check("C09", "A declined approval sends nothing", async () => {
    const before = await balanceOf();
    const byNumber = !driver.decline;
    const { transactionId, auth } = await prepared(byNumber ? fixture.decliningSourceAccountId : fixture.sourceAccountId);
    if (!byNumber) await driver.decline!(auth.authorisationId);
    const submit = () => call("submitTransaction", () => adapter.submitTransaction(transactionId, auth.authorisationId));
    const r = byNumber ? await until(submit, (a) => !a.ok && a.error === "authorisation_not_approved") : await submit();
    must(!r.ok && r.error === "authorisation_declined", `expected authorisation_declined, got ${r.ok ? `a payment (${r.value.status})` : r.error}`);
    const debited = await debitedBy(before);
    must(debited === null || debited === 0, `${debited} pesewas left the account`);
  }, noPayments || (!driver.decline && !fixture.decliningSourceAccountId && "Needs a way to decline on the provider's prompt."));

  let sent: { reference: string; status: ProviderStatus } | null = null;
  await check("C10", "An approved payment debits exactly the quoted total, once", async () => {
    const before = await balanceOf();
    const { transactionId, quote, auth } = await approved();
    const r = await value("submitTransaction", () => adapter.submitTransaction(transactionId, auth.authorisationId));
    must(r.providerReference.trim() !== "", "no provider reference");
    must(STATUSES.includes(r.status), `unknown status "${r.status}"`);
    sent = { reference: r.providerReference, status: r.status };
    if (r.status === "successful") {
      const debited = await debitedBy(before);
      must(debited === null || debited === quote.total, `debited ${debited}, quoted total ${quote.total}`);
    }
    // Sending the same payment again returns the same payment and debits nothing more.
    const again = await value("submitTransaction (again)", () => adapter.submitTransaction(transactionId, auth.authorisationId));
    must(again.providerReference === r.providerReference, `a repeat got a new reference (${again.providerReference})`);
    if (r.status === "successful") {
      const debited = await debitedBy(before);
      must(debited === null || debited === quote.total, `after a repeat, debited ${debited} (quoted total ${quote.total})`);
    }
    return `${r.status}, reference ${r.providerReference}`;
  }, noPayments || noApprove);

  await check("C11", "Three sends of one payment at the same moment debit once, with one reference", async () => {
    const before = await balanceOf();
    const { transactionId, quote, auth } = await approved();
    const all = await Promise.all([1, 2, 3].map(() => call("submitTransaction", () => adapter.submitTransaction(transactionId, auth.authorisationId))));
    const refs = new Set(all.filter((r) => r.ok).map((r) => (r.ok ? r.value.providerReference : "")));
    must(refs.size === 1, `${refs.size} different references`);
    const debited = await debitedBy(before);
    const succeeded = all.some((r) => r.ok && r.value.status === "successful");
    must(debited === null || !succeeded || debited === quote.total, `debited ${debited}, quoted total ${quote.total}`);
  }, noPayments || noApprove);

  await check("C12", "A sent payment can be looked up by its reference", async () => {
    must(sent, "C10 didn't send a payment to look up");
    const r = await value("getTransactionStatus", () => adapter.getTransactionStatus(sent!.reference));
    must(r.providerReference === sent.reference, "a different reference came back");
    must(STATUSES.includes(r.status), `unknown status "${r.status}"`);
  }, noPayments || (!has("status") && { notOffered: "No status capability." }) || noApprove);

  await check("C13", "A delayed payment keeps its reference until the network settles it", async () => {
    await driver.nextOutcome!("pending");
    const { transactionId, auth } = await approved();
    const r = await value("submitTransaction", () => adapter.submitTransaction(transactionId, auth.authorisationId));
    must(r.status === "pending" || r.status === "processing", `expected pending, got ${r.status}`);
    const waiting = await value("getTransactionStatus", () => adapter.getTransactionStatus(r.providerReference));
    must(waiting.status === "pending" || waiting.status === "processing", `looked up as ${waiting.status} before settling`);
    await driver.settle!(r.providerReference, "successful");
    const done = await value("getTransactionStatus", () => adapter.getTransactionStatus(r.providerReference));
    must(done.providerReference === r.providerReference && done.status === "successful", `after settling: ${done.providerReference} ${done.status}`);
  }, noPayments || noApprove || ((!driver.nextOutcome || !driver.settle) && "Needs sandbox controls to make a payment wait and then settle it."));

  await check("C14", "A failed payment debits nothing", async () => {
    const byNumber = !driver.nextOutcome;
    if (!byNumber) await driver.nextOutcome!("failed");
    const before = await balanceOf();
    const { transactionId, auth } = await approved(byNumber ? fixture.failingRecipientPhone : fixture.knownRecipientPhone);
    let r = await value("submitTransaction", () => adapter.submitTransaction(transactionId, auth.authorisationId));
    if (byNumber && r.status !== "failed") {
      const reference = r.providerReference;
      r = await until(() => value("getTransactionStatus", () => adapter.getTransactionStatus(reference)), (s) => s.status !== "failed" && s.status !== "successful");
    }
    must(r.status === "failed", `expected failed, got ${r.status}`);
    const debited = await debitedBy(before);
    must(debited === null || debited === 0, `${debited} pesewas left the account`);
  }, noPayments || noApprove || (!driver.nextOutcome && !fixture.failingRecipientPhone && "Needs a sandbox control to make a payment fail."));

  await check("C15", "Standing approvals: within the limit, once per payment, the expected fee, and revocable", async () => {
    const destination = fixture.mandateDestination!;
    const mandate = await value("createMandate", () =>
      adapter.createMandate({ sourceAccountId: fixture.sourceAccountId, maxAmountPerDebit: fixture.amount, expiresAt: new Date(Date.now() + 86_400_000).toISOString() }),
    );
    const quote = await value("quoteTransaction", () =>
      adapter.quoteTransaction({ transactionId: txId(), sourceAccountId: fixture.sourceAccountId, amount: fixture.amount, recipientPhoneE164: fixture.knownRecipientPhone }),
    );
    const debit = (transactionId: string, amount: Pesewas, fee: Pesewas) =>
      call("debitUnderMandate", () => adapter.debitUnderMandate({ mandateId: mandate.mandateId, transactionId, sourceAccountId: fixture.sourceAccountId, amount, fee, destination }));
    const over = await debit(txId(), pesewas(fixture.amount + 1), quote.fee);
    must(!over.ok && over.error === "mandate_limit_exceeded", `more than the limit: expected mandate_limit_exceeded, got ${over.ok ? "a debit" : over.error}`);
    const wrongFee = await debit(txId(), fixture.amount, pesewas(quote.fee + 1));
    must(!wrongFee.ok && wrongFee.error === "fee_changed", `a different fee: expected fee_changed, got ${wrongFee.ok ? "a debit" : wrongFee.error}`);
    const before = await balanceOf();
    const id = txId();
    const first = await debit(id, fixture.amount, quote.fee);
    must(first.ok, `debit failed: ${first.ok ? "" : first.error}`);
    const second = await debit(id, fixture.amount, quote.fee);
    must(second.ok && second.value.providerReference === first.value.providerReference, "the same debit twice got a different reference");
    const debited = await debitedBy(before);
    must(debited === null || first.value.status !== "successful" || debited === quote.total, `debited ${debited}, expected ${quote.total}`);
    await value("revokeMandate", () => adapter.revokeMandate(mandate.mandateId));
    const afterRevoke = await debit(txId(), fixture.amount, quote.fee);
    must(!afterRevoke.ok && (afterRevoke.error === "mandate_not_found" || afterRevoke.error === "mandate_expired"), `after revoking: ${afterRevoke.ok ? "it still debited" : afterRevoke.error}`);
  }, (!has("mandates") && { notOffered: "No mandates capability." }) || (!fixture.mandateDestination && "No destination account given for standing approvals.") || (!has("quote") && { notOffered: "No quote capability." }));

  return results;
}

/** A plain-text report, one line per check. */
export function contractReport(name: string, results: CheckResult[]): string {
  const mark: Record<CheckOutcome, string> = { pass: "PASS", fail: "FAIL", skip: "skip", not_offered: "n/a " };
  const count = (o: CheckOutcome) => results.filter((r) => r.outcome === o).length;
  return [
    `Provider contract: ${name}`,
    ...results.map((r) => `  ${mark[r.outcome]}  ${r.id}  ${r.title}${r.detail ? `\n         ${r.detail}` : ""}`),
    `${count("pass")} passed, ${count("fail")} failed, ${count("skip")} skipped, ${count("not_offered")} not offered.${count("fail") ? " Not ready: the app must not use this provider." : count("skip") ? " Skipped checks must pass before going live." : ""}`,
  ].join("\n");
}
