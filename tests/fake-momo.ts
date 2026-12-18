/** Test helper (not a test file): a stand-in for MTN's MoMo sandbox. */

/**
 * A stand-in for MTN's sandbox, following MTN's documentation: separate subscription keys
 * per product, OAuth tokens from the API user and key, "sandbox" target environment, EUR,
 * a 409 for a reused reference, and outcomes chosen by MTN's published test numbers.
 */
export class FakeMomo {
  readonly keys = { collection: "col-sub", disbursement: "dis-sub" };
  users: Record<"collection" | "disbursement", readonly [string, string]> = { collection: ["col-user", "col-key"], disbursement: ["dis-user", "dis-key"] };
  /** Sandbox provisioning: API users made with each product's key. */
  provisioned = 0;
  private readonly pendingUsers = new Map<string, "collection" | "disbursement">();
  tokenCalls = 0;
  requests: { method: string; path: string; headers: Record<string, string>; body: string }[] = [];
  readonly rtp = new Map<string, { status: string; amount: string; payer: string; reason?: string }>();
  readonly transfers = new Map<string, { status: string; amount: string; payee: string; reason?: string }>();
  readonly refunds = new Map<string, { status: string; amount: string; of: string }>();
  /** Test hook: the amount MTN reports for a request to pay, if not the one asked for. */
  collectedAmountOverride: string | null = null;
  names: Record<string, { given_name?: string; family_name?: string }> = {};
  down = false;

  fetch: typeof fetch = async (input, init) => {
    if (this.down) throw new TypeError("fetch failed");
    const url = new URL(String(input));
    const headers = Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v]));
    const body = typeof init?.body === "string" ? init.body : "";
    const method = init?.method ?? "GET";
    this.requests.push({ method, path: url.pathname, headers, body });
    const reply = (status: number, json?: unknown) => new Response(json === undefined ? null : JSON.stringify(json), { status });
    // Sandbox User Provisioning (either product's key).
    const keyProduct = headers["ocp-apim-subscription-key"] === this.keys.collection ? "collection" : headers["ocp-apim-subscription-key"] === this.keys.disbursement ? "disbursement" : null;
    if (url.pathname === "/v1_0/apiuser" && method === "POST") {
      if (!keyProduct) return reply(401, { message: "Access denied due to invalid subscription key." });
      this.pendingUsers.set(headers["x-reference-id"]!, keyProduct);
      return reply(201);
    }
    const made = /^\/v1_0\/apiuser\/([^/]+)\/apikey$/.exec(url.pathname);
    if (made && method === "POST") {
      const p = this.pendingUsers.get(made[1]!);
      if (!p || p !== keyProduct) return reply(404, { code: "RESOURCE_NOT_FOUND" });
      const key = `key-${++this.provisioned}`;
      this.users[p] = [made[1]!, key];
      return reply(201, { apiKey: key });
    }
    const product = url.pathname.startsWith("/collection/") ? "collection" : url.pathname.startsWith("/disbursement/") ? "disbursement" : null;
    if (!product) return reply(404, { code: "RESOURCE_NOT_FOUND" });
    if (headers["ocp-apim-subscription-key"] !== this.keys[product]) return reply(401, { statusCode: 401, message: "Access denied due to invalid subscription key." });

    if (url.pathname === `/${product}/token/` && method === "POST") {
      const [u, k] = this.users[product];
      if (headers.authorization !== `Basic ${Buffer.from(`${u}:${k}`).toString("base64")}`) return reply(401, { error: "login_failed" });
      this.tokenCalls++;
      return reply(200, { access_token: `tok-${product}`, token_type: "access_token", expires_in: 3600 });
    }
    if (headers.authorization !== `Bearer tok-${product}`) return reply(401, { error: "invalid token" });
    if (headers["x-target-environment"] !== "sandbox") return reply(500, { code: "NOT_ALLOWED_TARGET_ENVIRONMENT", message: "Access to target environment is forbidden." });

    const ref = headers["x-reference-id"] ?? "";
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
    const json = body ? (JSON.parse(body) as Record<string, any>) : {};
    let m: RegExpExecArray | null;

    if ((m = /^\/(collection|disbursement)\/v1_0\/accountholder\/msisdn\/(\d+)\/active$/.exec(url.pathname))) {
      if (m[2] === "46733123450") return reply(404, { code: "RESOURCE_NOT_FOUND", message: "Requested resource was not found." });
      return reply(200, { result: true });
    }
    if ((m = /^\/collection\/v1_0\/accountholder\/msisdn\/(\d+)\/basicuserinfo$/.exec(url.pathname))) {
      return reply(200, this.names[m[1]!] ?? { given_name: "Sand", family_name: "Box", locale: "sv_SE" });
    }
    if (url.pathname === "/collection/v1_0/requesttopay" && method === "POST") {
      if (!uuid.test(ref)) return reply(400, { code: "INVALID_REFERENCE" });
      if (this.rtp.has(ref)) return reply(409, { code: "RESOURCE_ALREADY_EXIST", message: "Duplicated reference id. Creation of resource failed." });
      if (json.currency !== "EUR") return reply(500, { code: "INVALID_CURRENCY", message: "Currency not supported." });
      const payer = json.payer.partyId as string;
      if (/[']/.test(`${json.payerMessage}${json.payeeNote}`)) return reply(400, { code: "BAD_REQUEST" });
      const status = payer === "46733123451" ? "FAILED" : payer === "46733123453" ? "PENDING" : "SUCCESSFUL";
      this.rtp.set(ref, { status, amount: json.amount, payer, ...(status === "FAILED" ? { reason: "APPROVAL_REJECTED" } : {}) });
      return reply(202);
    }
    if ((m = /^\/collection\/v1_0\/requesttopay\/(.+)$/.exec(url.pathname))) {
      const r = this.rtp.get(m[1]!);
      if (!r) return reply(404, { code: "RESOURCE_NOT_FOUND", message: "Requested resource was not found." });
      return reply(200, {
        amount: this.collectedAmountOverride ?? r.amount,
        currency: "EUR",
        payer: { partyIdType: "MSISDN", partyId: r.payer },
        status: r.status,
        ...(r.reason ? { reason: r.reason } : { financialTransactionId: "123" }),
      });
    }
    if (url.pathname === "/disbursement/v1_0/transfer" && method === "POST") {
      if (!uuid.test(ref)) return reply(400, { code: "INVALID_REFERENCE" });
      if (this.transfers.has(ref)) return reply(409, { code: "RESOURCE_ALREADY_EXIST", message: "Duplicated reference id. Creation of resource failed." });
      const payee = json.payee.partyId as string;
      const status = payee === "46733123450" ? "FAILED" : payee === "46733123453" ? "PENDING" : "SUCCESSFUL";
      this.transfers.set(ref, { status, amount: json.amount, payee, ...(status === "FAILED" ? { reason: "INTERNAL_PROCESSING_ERROR" } : {}) });
      return reply(202);
    }
    if ((m = /^\/disbursement\/v1_0\/transfer\/(.+)$/.exec(url.pathname))) {
      const t = this.transfers.get(m[1]!);
      if (!t) return reply(404, { code: "RESOURCE_NOT_FOUND", message: "Requested resource was not found." });
      return reply(200, { amount: t.amount, currency: "EUR", payee: { partyIdType: "MSISDN", partyId: t.payee }, status: t.status, ...(t.reason ? { reason: t.reason } : {}) });
    }
    if (url.pathname === "/disbursement/v1_0/refund" && method === "POST") {
      if (this.refunds.has(ref)) return reply(409, { code: "RESOURCE_ALREADY_EXIST" });
      if (!this.rtp.has(json.referenceIdToRefund)) return reply(404, { code: "RESOURCE_NOT_FOUND" });
      this.refunds.set(ref, { status: "SUCCESSFUL", amount: json.amount, of: json.referenceIdToRefund });
      return reply(202);
    }
    if ((m = /^\/disbursement\/v1_0\/refund\/(.+)$/.exec(url.pathname))) {
      const r = this.refunds.get(m[1]!);
      return r ? reply(200, { amount: r.amount, currency: "EUR", status: r.status }) : reply(404, { code: "RESOURCE_NOT_FOUND" });
    }
    return reply(404, { code: "RESOURCE_NOT_FOUND" });
  };
}
