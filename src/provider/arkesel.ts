/**
 * Arkesel SMS (Ghana), for sign-in codes and team alerts. Built from Arkesel's own API
 * description (developers.arkesel.com, spec/api_spec.v2.4.0.yaml, "SMS V2"):
 *
 * - POST https://sms.arkesel.com/api/v2/sms/send, the key in the `api-key` header.
 * - Body: `sender` (sender ID, at most 11 characters), `message`, `recipients` (numbers like
 *   "233544919953": country code, no plus sign).
 * - Success: HTTP 200 with `status: "success"` and `data`, one entry per recipient, plus an
 *   `invalid numbers` entry for numbers it refused. Errors: `status: "error"` with `message`
 *   (402 "Insufficient balance or invalid coverage!", 403 "Inactive SMS Gateway!", 422, 500).
 * - Balance: GET https://sms.arkesel.com/api/v2/clients/balance-details, answering
 *   `data.sms_balance` and `data.main_balance`.
 *
 * The key stays in the server's secret settings (ARKESEL_API_KEY); the message text is never
 * logged, since it holds a sign-in code.
 */
export const ARKESEL_HOST = "https://sms.arkesel.com";

export type ArkeselConfig = {
  apiKey: string;
  /** The sender ID Arkesel approved for the account: at most 11 characters. */
  sender: string;
  host?: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
};

const record = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});

async function readJson(res: Response): Promise<Record<string, unknown>> {
  try {
    return record(JSON.parse(await res.text()));
  } catch {
    return {};
  }
}

export function arkeselSms(config: ArkeselConfig) {
  if (!/^.{1,11}$/.test(config.sender)) throw new Error("ARKESEL_SENDER must be your approved sender ID, 1 to 11 characters (Arkesel's rule).");
  const f = config.fetch ?? fetch;
  const host = (config.host ?? ARKESEL_HOST).replace(/\/$/, "");
  const headers = { "api-key": config.apiKey, "Content-Type": "application/json", Accept: "application/json" };
  return {
    name: "Arkesel SMS",
    /**
     * `sandbox: true` is Arkesel's free test send: accepted and checked like a real one, shown in
     * the SMS history report, but not passed to the networks and not billed.
     */
    async send(toE164: string, message: string, options: { sandbox?: boolean } = {}): Promise<void> {
      const recipient = toE164.replace(/^\+/, "");
      const res = await f(`${host}/api/v2/sms/send`, {
        method: "POST",
        headers,
        body: JSON.stringify({ sender: config.sender, message, recipients: [recipient], ...(options.sandbox ? { sandbox: true } : {}) }),
        signal: AbortSignal.timeout(config.timeoutMs ?? 20_000),
      });
      const body = await readJson(res);
      const reason = typeof body.message === "string" ? `: ${body.message.slice(0, 120)}` : "";
      if (res.status !== 200 || body.status !== "success") throw new Error(`Arkesel didn't send the SMS (HTTP ${res.status}${reason}).`);
      const data = Array.isArray(body.data) ? body.data.map(record) : [];
      if (!data.some((d) => d.recipient === recipient)) throw new Error("Arkesel didn't accept this number.");
    },
    /** The account's SMS and main balances, as Arkesel reports them (for the connection check). */
    async balance(): Promise<{ sms: string; main: string }> {
      const res = await f(`${host}/api/v2/clients/balance-details`, { headers, signal: AbortSignal.timeout(config.timeoutMs ?? 20_000) });
      const body = await readJson(res);
      if (res.status !== 200 || body.status !== "success") {
        throw new Error(res.status === 401 || res.status === 403 ? `Arkesel refused the key (HTTP ${res.status}).` : `Arkesel didn't answer the balance check (HTTP ${res.status}).`);
      }
      const data = record(body.data);
      return { sms: String(data.sms_balance ?? "?"), main: String(data.main_balance ?? "?") };
    },
  };
}
