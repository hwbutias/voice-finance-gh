/**
 * Managing connected accounts (PRD ACC-001):
 *
 *   GET    /accounts/manage              every linked account with its status, and the providers you can add
 *   POST   /accounts/link                start adding an account: the provider asks you to approve on its own prompt
 *   POST   /accounts/:id/reconnect       start reconnecting an expired or disconnected account (same approval)
 *   GET    /accounts/links/:id           has the provider said yes yet?
 *   POST   /accounts/links/:id/finish    once approved: the account is connected (optionally with your own name)
 *   PATCH  /accounts/:id                 your own name for it, make it the default account to pay from, or mark it personal / business (ACC-10)
 *   DELETE /accounts/:id                 disconnect: kept in history, no longer usable; rules that use it are paused
 *
 * (GET /accounts, the list of accounts you can pay from, is in payments.ts.)
 *
 * Safety:
 *  - The provider proves the account is yours: you approve on its own app or
 *    USSD prompt. This app never asks for a PIN, password or OTP, and unknown
 *    request fields are rejected, so none can be sent.
 *  - An account already linked to someone else can't be linked again.
 *  - Full account numbers are never stored or returned; only a masked form.
 */

import { randomUUID } from "node:crypto";
import { z } from "zod";
import { pauseRule } from "../automation.js";
import { ACCOUNT_PURPOSES, AccountRepository, AutomationRepository, type Database, type LinkRequest, type ManagedAccount } from "../db/index.js";
import { maskPhone, normalizeGhanaPhone } from "../phone.js";
import type { FinancialProviderAdapter } from "../provider/types.js";
import { badRequest, json, problem, Router, signedIn, type Authenticate, type Handler } from "./http.js";

export type AccountsDeps = {
  db: Database;
  providers: Readonly<Record<string, FinancialProviderAdapter>>;
  authenticate: Authenticate;
  now?: () => Date;
  newId?: () => string;
};

/** How long a provider's permission lasts before reconnecting (a demo value: real terms depend on each provider). */
export const DEMO_CONSENT_DAYS = 90;
/** How long the user has to approve on the provider's prompt. */
export const LINK_REQUEST_TTL_MS = 10 * 60 * 1000;

/** "024 ••• 1250" for a phone number, "••• 2345" for a bank account: never the full number. */
export function maskAccountNumber(number: string): string {
  const phone = normalizeGhanaPhone(number);
  if (phone.ok) return maskPhone(phone.phone);
  return `••• ${number.replace(/\D/g, "").slice(-4)}`;
}

const AccountNumber = z
  .string()
  .trim()
  .regex(/^\+?[\d\s-]{6,30}$/, "Use digits only.");
const Nickname = z.string().trim().min(1).max(30);
const LinkBody = z.strictObject({ provider_id: z.string().min(1).max(60), account_number: AccountNumber });
const FinishBody = z.union([z.undefined(), z.strictObject({ nickname: Nickname.optional() })]);
const PatchBody = z
  .strictObject({ nickname: Nickname.nullable().optional(), make_default: z.literal(true).optional(), purpose: z.enum(ACCOUNT_PURPOSES).optional() })
  .refine((b) => b.nickname !== undefined || b.make_default !== undefined || b.purpose !== undefined, "Send nickname, make_default or purpose.");
const EmptyBody = z.union([z.undefined(), z.strictObject({})]);

export function createAccountsApi(deps: AccountsDeps): Handler {
  const now = deps.now ?? (() => new Date());
  const newId = deps.newId ?? (() => randomUUID());
  const accounts = new AccountRepository(deps.db);
  const automation = new AutomationRepository(deps.db);
  const signed = signedIn(deps.authenticate);

  const providerName = async (providerId: string) => (await deps.providers[providerId]?.getCapabilities())?.providerName ?? providerId;

  const view = async (a: ManagedAccount) => ({
    id: a.id,
    name: a.displayName,
    nickname: a.nickname,
    provider_id: a.providerId,
    provider_name: await providerName(a.providerId),
    kind: a.kind,
    masked: a.identifierMasked,
    status: a.status,
    is_default: a.isDefault,
    linked_at: a.linkedAt,
    consent_expires_at: a.consentExpiresAt,
    purpose: a.purpose,
  });

  const linkView = (request: LinkRequest, extra: Record<string, unknown> = {}) => ({
    id: request.id,
    status: request.status,
    provider_id: request.providerId,
    masked: request.identifierMasked,
    reconnects: request.accountId,
    expires_at: request.expiresAt,
    ...extra,
  });

  const managed = (userId: string, accountId: string) => accounts.allAccountsOf(userId, now()).find((a) => a.id === accountId);

  /** The user's own link request that is still in time, or a problem. */
  const ownRequest = (userId: string, id: string) => {
    const request = accounts.getLinkRequest(id);
    if (!request || request.userId !== userId) return { problem: problem(404, "not_found", "No such request.") } as const;
    if (request.status === "waiting" && request.expiresAt <= now().toISOString()) {
      return { problem: problem(410, "link_expired", "That approval request ran out of time. Start again.") } as const;
    }
    return { request } as const;
  };

  /** Ask the provider whether the user approved; record the answer. */
  const refresh = async (request: LinkRequest): Promise<LinkRequest> => {
    if (request.status !== "waiting") return request;
    const provider = deps.providers[request.providerId];
    const answer = await provider?.linkStatus(request.providerLinkId);
    if (!answer?.ok) return request;
    const said = answer.value;
    if (said.status === "approved") {
      accounts.setLinkRequestStatus(request.id, "waiting", "approved", said.accountId);
      return { ...request, status: "approved", providerAccountRef: said.accountId };
    }
    if (said.status === "declined") {
      accounts.setLinkRequestStatus(request.id, "waiting", "declined");
      return { ...request, status: "declined" };
    }
    return request;
  };

  const startLink = async (userId: string, providerId: string, ask: { accountNumber: string } | { accountId: string }, masked: string, reconnects: string | null) => {
    const provider = deps.providers[providerId];
    const capabilities = await provider?.getCapabilities();
    if (!provider || !capabilities?.capabilities.includes("link_account")) {
      return problem(404, "provider_not_found", "That provider can't be connected here.");
    }
    const started = await provider.linkAccount(ask);
    if (!started.ok) {
      const status = started.error === "account_not_found" ? 422 : started.error === "provider_unavailable" ? 503 : 502;
      return problem(status, started.error, started.message);
    }
    const request: LinkRequest = {
      id: `link_${newId()}`,
      userId,
      providerId,
      providerLinkId: started.value.linkId,
      providerAccountRef: null,
      identifierMasked: masked,
      accountId: reconnects,
      status: "waiting",
      createdAt: now().toISOString(),
      expiresAt: new Date(now().getTime() + LINK_REQUEST_TTL_MS).toISOString(),
    };
    accounts.addLinkRequest(request);
    // Some providers answer at once (MTN: the number is checked; each payment is approved on the phone).
    const latest = await refresh(request);
    return json(202, {
      link: linkView(latest, {
        provider_name: capabilities.providerName,
        instructions: started.value.instructions,
        ownership_on_each_payment: started.value.ownershipOnEachPayment === true,
      }),
    });
  };

  const consentEnd = () => new Date(now().getTime() + DEMO_CONSENT_DAYS * 24 * 60 * 60 * 1000);

  const router = new Router();

  router.add(
    "GET",
    "/accounts/manage",
    signed(async (_r, _p, userId) => {
      const list = await Promise.all(accounts.allAccountsOf(userId, now()).map(view));
      const addable = (
        await Promise.all(
          Object.values(deps.providers).map(async (p) => {
            const c = await p.getCapabilities();
            return c.capabilities.includes("link_account") ? { id: c.providerId, name: c.providerName, kind: c.kind, demo: c.demo } : null;
          }),
        )
      ).filter((p) => p !== null);
      return json(200, { accounts: list, default_account_id: accounts.defaultAccountOf(userId), providers: addable });
    }),
  );

  router.add(
    "POST",
    "/accounts/link",
    signed(async (r, _p, userId) => {
      const body = LinkBody.safeParse(r.body);
      if (!body.success) return badRequest(body.error.issues);
      return startLink(userId, body.data.provider_id, { accountNumber: body.data.account_number }, maskAccountNumber(body.data.account_number), null);
    }),
  );

  router.add(
    "POST",
    "/accounts/:id/reconnect",
    signed(async (r, { id }, userId) => {
      if (!EmptyBody.safeParse(r.body).success) return problem(400, "invalid_request", "This request takes no body.");
      const account = managed(userId, id!);
      if (!account) return problem(404, "account_not_found", "No such account.");
      if (account.status === "connected") return problem(409, "already_connected", "This account is already connected.");
      return startLink(userId, account.providerId, { accountId: account.providerAccountRef }, account.identifierMasked, account.id);
    }),
  );

  router.add(
    "GET",
    "/accounts/links/:id",
    signed(async (_r, { id }, userId) => {
      const found = ownRequest(userId, id!);
      if (found.problem) return found.problem;
      return json(200, { link: linkView(await refresh(found.request)) });
    }),
  );

  router.add(
    "POST",
    "/accounts/links/:id/finish",
    signed(async (r, { id }, userId) => {
      const body = FinishBody.safeParse(r.body);
      if (!body.success) return badRequest(body.error.issues);
      const found = ownRequest(userId, id!);
      if (found.problem) return found.problem;
      const request = await refresh(found.request);
      if (request.status === "waiting") return problem(409, "awaiting_approval", "Approve on your provider's prompt first.", { link: linkView(request) });
      if (request.status === "declined") return problem(409, "link_declined", "The provider says it wasn't approved. Nothing was connected.", { link: linkView(request) });
      if (request.status === "finished") return problem(409, "already_finished", "This account is already connected.", { link: linkView(request) });

      const ref = request.providerAccountRef!;
      const existing = accounts.findByProviderRef(request.providerId, ref);
      if (existing && existing.userId !== userId) {
        accounts.setLinkRequestStatus(request.id, "approved", "declined");
        return problem(409, "linked_elsewhere", "This account is connected to another profile. Nothing was connected.");
      }
      if (request.accountId && existing?.id !== request.accountId) return problem(409, "different_account", "The provider approved a different account.");
      // Only one tap can finish a request.
      if (!accounts.setLinkRequestStatus(request.id, "approved", "finished")) return problem(409, "already_finished", "This account is already connected.");

      let accountId: string;
      if (existing) {
        accountId = existing.id;
        accounts.renewConnection(userId, accountId, consentEnd());
      } else {
        const provider = deps.providers[request.providerId]!;
        const capabilities = await provider.getCapabilities();
        const approved = await provider.linkStatus(request.providerLinkId);
        const displayName = approved.ok && approved.value.status === "approved" ? approved.value.displayName : capabilities.providerName;
        accountId = `acc_${newId()}`;
        accounts.linkAccount(
          { id: accountId, userId, providerId: request.providerId, kind: capabilities.kind, displayName, identifierMasked: request.identifierMasked, providerAccountRef: ref },
          now(),
          consentEnd(),
        );
      }
      if (body.data?.nickname) accounts.setNickname(userId, accountId, body.data.nickname);
      return json(200, { account: await view(managed(userId, accountId)!), reconnected: existing !== null });
    }),
  );

  router.add(
    "PATCH",
    "/accounts/:id",
    signed(async (r, { id }, userId) => {
      const body = PatchBody.safeParse(r.body);
      if (!body.success) return badRequest(body.error.issues);
      const account = managed(userId, id!);
      if (!account) return problem(404, "account_not_found", "No such account.");
      if (body.data.make_default && account.status !== "connected") {
        return problem(409, "not_connected", "Reconnect this account before making it your default.");
      }
      if (body.data.nickname !== undefined) accounts.setNickname(userId, account.id, body.data.nickname);
      if (body.data.make_default) accounts.setDefaultAccount(userId, account.id);
      if (body.data.purpose) accounts.setPurpose(userId, account.id, body.data.purpose);
      return json(200, { account: await view(managed(userId, account.id)!) });
    }),
  );

  router.add(
    "DELETE",
    "/accounts/:id",
    signed(async (r, { id }, userId) => {
      if (!EmptyBody.safeParse(r.body).success) return problem(400, "invalid_request", "This request takes no body.");
      const account = managed(userId, id!);
      if (!account) return problem(404, "account_not_found", "No such account.");
      if (account.status === "revoked") return problem(409, "already_disconnected", "This account is already disconnected.");
      accounts.revoke(userId, account.id, now());
      // Rules can't move money from or to an account that's gone: pause them (PRD ACC-001, AUTO safeguards).
      const paused: string[] = [];
      for (const rule of automation.load(userId).rules) {
        const uses = rule.sourceAccountId === account.id || rule.destinationAccountId === account.id;
        if (uses && rule.status === "active" && automation.update(userId, (s) => pauseRule(s, rule.id), now()).ok) paused.push(rule.id);
      }
      return json(200, { account: await view(managed(userId, account.id)!), paused_rule_ids: paused });
    }),
  );

  return router.handler();
}
