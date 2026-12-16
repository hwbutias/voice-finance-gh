/** Receipts in the in-browser demo, and the text that is shared or downloaded (TXN-07). */
import { describe, expect, it } from "vitest";
import { cedis } from "../../../src/money.js";
import { receiptLines, receiptText } from "../components/ReceiptSheet";
import { STRINGS } from "../i18n";
import { LocalGateway } from "../voice/gateway";
import { VoiceSession } from "../voice/session";

describe("receipts in the voice flow", () => {
  it("none before success; afterwards one with masked numbers, the same each time", async () => {
    const gateway = new LocalGateway();
    const prepared = await gateway.prepare({ sourceAccountId: "mtn-momo-main", payee: { kind: "phone", phone: { e164: "+233558800487", national: "0558800487" } }, amount: cedis(20) });
    if (!prepared.ok) throw new Error(prepared.reason);
    expect(await gateway.receipt(prepared.transaction)).toBeNull();

    const auth = await gateway.confirmAndAuthorise(prepared.transaction);
    if (!auth.ok) throw new Error(auth.reason);
    await gateway.approveOnProvider(auth.transaction);
    await gateway.setNextOutcome(auth.transaction, "successful");
    const done = await gateway.submit(auth.transaction);
    if (!done.ok) throw new Error(done.reason);
    const receipt = await gateway.receipt(done.transaction);
    expect(receipt).toMatchObject({
      kind: "transfer",
      amount_minor: 2000,
      fee_minor: prepared.fee,
      total_minor: 2000 + prepared.fee,
      from: { name: "MTN MoMo", masked: "024 ••• 4321" },
      to: { name: "Ama Mensah", masked: "055 ••• 0487", via: "MTN" },
      provider_reference: done.transaction.providerReference,
      demo: true,
    });
    expect(await gateway.receipt(done.transaction)).toBe(receipt);

    // In English and Twi, with every label; never the full number.
    const en = receiptText(receipt!, STRINGS.en);
    expect(en).toContain(`Receipt number: ${receipt!.number}`);
    expect(en).toContain("Mobile number: 055 ••• 0487");
    expect(en).toContain("Simulated payment");
    expect(en).toContain("never ask for your PIN");
    expect(en).not.toContain("0558800487");
    expect(receiptLines(receipt!, STRINGS.tw).map(([k]) => k)).toContain("Receipt nɔma");
  });

  it("bank transfers label the account and the bank", async () => {
    const gateway = new LocalGateway();
    // Nothing to show before a payment succeeded.
    expect(await new VoiceSession({ delay: async () => {}, gateway }).receipt()).toBeNull();
    const prepared = await gateway.prepare({ sourceAccountId: "telecel-cash-main", payee: { kind: "bank", bankCode: "gcb", accountNumber: "1021300040506" }, amount: cedis(100) });
    if (!prepared.ok) throw new Error(prepared.reason);
    const auth = await gateway.confirmAndAuthorise(prepared.transaction);
    if (!auth.ok) throw new Error(auth.reason);
    await gateway.approveOnProvider(auth.transaction);
    const done = await gateway.submit(auth.transaction);
    if (!done.ok) throw new Error(done.reason);
    const receipt = (await gateway.receipt(done.transaction))!;
    expect(receipt.kind).toBe("bank_transfer");
    expect(receiptLines(receipt, STRINGS.en)).toEqual(expect.arrayContaining([["Account number", "••• 0506"], ["Bank", "GCB Bank"], ["Paid to", "Kwame Boateng"]]));
  });
});
