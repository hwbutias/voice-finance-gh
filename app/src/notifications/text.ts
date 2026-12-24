/** Notifications in words (English or Twi). Amounts can be hidden (lock screens, "Hide balances"). */

import { formatCedis, pesewas } from "../../../src/money.js";
import type { Notice } from "./store";

export type NoticeText = { title: string; body: string };

const REASONS: Record<string, { en: string; tw: string }> = {
  daily_limit_reached: { en: "it reached its daily limit", tw: "ɛduu ne da biara anohyeto so" },
  fee_exceeds_excess: { en: "the fee would be more than the amount", tw: "ka no bɛboro sika no so" },
  mandate_expired: { en: "its approval expired", tw: "ne pene no bere atwam" },
};

export function noticeText(n: Notice, en: boolean, hideAmounts = false): NoticeText {
  const d = n.data;
  const amount = d.amount_minor === undefined ? "" : hideAmounts ? (en ? "Money" : "Sika") : formatCedis(pesewas(d.amount_minor));
  const amt = amount ? `${amount} ` : "";
  const to = d.counterparty ?? (en ? "the recipient" : "nea ɔnya no");
  const from = d.account_name ? (en ? ` from ${d.account_name}` : ` fi ${d.account_name}`) : "";
  const reason = d.reason ? (REASONS[d.reason]?.[en ? "en" : "tw"] ?? d.reason) : null;
  switch (n.kind) {
    case "payment_succeeded":
      return en
        ? { title: "Payment successful", body: `${amt}sent to ${to}${from}.` }
        : { title: "Sika no akɔ", body: `Wɔde ${amt}akɔma ${to}${from}.` };
    case "payment_failed":
      return en
        ? { title: "Payment failed", body: `${amt}to ${to} didn't go through. No money left your account for it.` }
        : { title: "Sika no ankɔ", body: `${amt}a ɛrekɔ ${to} no ankɔ. Sika biara amfi wo akawnt mu.` };
    case "payment_delayed":
      return en
        ? { title: "Payment still processing", body: `${amt}to ${to} hasn't been confirmed yet. We're tracking it${d.reference ? ` under reference ${d.reference}` : ""}. Don't pay again.` }
        : { title: "Sika no da so rekɔ", body: `${amt}a ɛrekɔ ${to} no, wɔnsii so dua nnya. Yɛrehwɛ so${d.reference ? ` wɔ ${d.reference} ase` : ""}. Mma ntua bio.` };
    case "payment_reversed":
      return en
        ? { title: "Payment reversed", body: `${amt}to ${to} was reversed and returned to your account.` }
        : { title: "Wɔsan de sika no aba", body: `${amt}a ɛkɔɔ ${to} no, wɔsan de aba wo akawnt mu.` };
    case "money_received":
      return d.cash === "cash_in"
        ? en
          ? { title: "Deposit received", body: `${amt}from ${to} arrived${d.account_name ? ` in ${d.account_name}` : ""}.` }
          : { title: "Sika a wode guu mu no aba", body: `${amt}fi ${to} aba${d.account_name ? ` ${d.account_name} mu` : ""}.` }
        : en
          ? { title: "Money received", body: `${amt}arrived${d.account_name ? ` in ${d.account_name}` : ""}.` }
          : { title: "Sika aba", body: `${amt}aba${d.account_name ? ` ${d.account_name} mu` : ""}.` };
    case "rule_moved":
      return en
        ? { title: `Rule: ${d.rule_name ?? "automatic transfer"}`, body: `Moved ${amt}to ${to}${from}.` }
        : { title: `Mmara: ${d.rule_name ?? ""}`, body: `Ɛde ${amt}akɔ ${to}${from}.` };
    case "rule_failed":
      return en
        ? { title: `Rule didn't move money: ${d.rule_name ?? ""}`, body: `The automatic transfer of ${amt}to ${to} failed. Nothing was taken. It will try again next time money arrives.` }
        : { title: `Mmara no antumi: ${d.rule_name ?? ""}`, body: `${amt}a ɛrekɔ ${to} no ankɔ. Wɔamfa hwee. Ɛbɛsan ahwehwɛ bere a sika bɛba bio.` };
    case "rule_ready":
      return en
        ? { title: `Approve a transfer: ${d.rule_name ?? "your rule"}`, body: `Your rule wants to move ${amt}to ${to}${from}. Tap to check it; it moves only after you confirm and approve the provider's prompt.` }
        : { title: `Pene sika soma so: ${d.rule_name ?? "wo mmara"}`, body: `Wo mmara pɛ sɛ ɛde ${amt}kɔ ${to}${from}. Mia so hwɛ; ɛbɛkɔ bere a wasi so dua na woapene provider prompt no so nko ara.` };
    case "rule_skipped":
      return en
        ? { title: `Rule skipped: ${d.rule_name ?? ""}`, body: `Nothing moved this time because ${reason ?? "of its limits"}.` }
        : { title: `Mmara no antu: ${d.rule_name ?? ""}`, body: `Biribiara ankɔ seesei, efisɛ ${reason ?? "ne anohyeto"}.` };
    case "bill_due": {
      const due = d.due_date ? new Date(`${d.due_date}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }) : "";
      const name = d.counterparty ?? (en ? "A bill" : "Ka bi");
      return en
        ? { title: `Bill due ${due}`, body: `${name}${d.reference_masked ? ` (${d.reference_masked})` : ""} is due ${due}. Tap to pay it; you'll confirm and approve it as usual.` }
        : { title: `Ka a ɛsɛ sɛ wotua ${due}`, body: `${name}${d.reference_masked ? ` (${d.reference_masked})` : ""} ka da ne ${due}. Mia so na tua; wobɛsi so dua na woapene so sɛdeɛ wotaa yɛ no.` };
    }
    case "security_sign_in":
      return en
        ? { title: "New sign-in", body: `Your account was signed in on ${d.device ?? "another phone"}. If that wasn't you, sign that phone out in Profile and pause sending in Safety.` }
        : { title: "Obi awura wo akawnt mu foforɔ", body: `Wɔde ${d.device ?? "fon foforɔ"} awura wo akawnt mu. Sɛ ɛnyɛ wo a, yi saa fon no fi mu wɔ Profile na sisi sika soma wɔ Safety.` };
    case "low_balance": {
      const bal = d.amount_minor !== undefined && !hideAmounts ? formatCedis(pesewas(d.amount_minor)) : null;
      const min = d.min_minor !== undefined && !hideAmounts ? formatCedis(pesewas(d.min_minor)) : null;
      const net = d.account_name ?? "MoMo";
      return en
        ? { title: "Low balance", body: `${net}${bal ? ` is at ${bal}` : " is low"}${min ? `, below your alert of ${min}` : ""}. From the network's own message.` }
        : { title: "Wo sika so ate", body: `${net}${bal ? ` wɔ ${bal}` : " so ate"}${min ? `, ɛboro wo alert ${min} ase` : ""}. Firi network no nkra mu.` };
    }
    case "money_reminder":
      // With amounts hidden the server leaves out the words (they hold the amount).
      return en
        ? { title: "Your money reminder", body: d.request && !hideAmounts ? `${d.request}. Tap to get it ready; you approve it yourself.` : "Tap to see it. You approve any payment yourself." }
        : { title: "Wo sika nkaeɛ", body: d.request && !hideAmounts ? `${d.request}. Mia na mɛsiesie; wo ara na wopene so.` : "Mia na wohu. Wo ara na wopene tua biara so." };
    case "security_paused": {
      const until = d.ends_at ? new Date(d.ends_at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Accra" }) : "";
      return en
        ? { title: "Sending paused for your safety", body: `Several payments were declined on the provider's prompt, so sending money is paused${until ? ` until ${until}` : ""}. If that wasn't you, report it in Safety.` }
        : { title: "Yɛasisi sika soma ama wo ahobammɔ", body: `Wɔpoo tua pii wɔ provider prompt no so, enti yɛasisi sika soma${until ? ` kɔsi ${until}` : ""}. Sɛ ɛnyɛ wo a, bɔ ho amanneɛ wɔ Safety.` };
    }
    case "rule_suspended":
      return en
        ? { title: `Rule stopped: ${d.rule_name ?? ""}`, body: `It stopped because ${reason ?? "its approval expired"}. Approve it again on the Rules tab to restart it.` }
        : { title: `Mmara no agyina: ${d.rule_name ?? ""}`, body: `Ɛgyinae efisɛ ${reason ?? "ne pene no bere atwam"}. Pene so bio wɔ Rules so na ɛnsan mfi aseɛ.` };
  }
}
