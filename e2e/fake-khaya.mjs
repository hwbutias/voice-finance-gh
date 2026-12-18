/**
 * A stand-in for Khaya AI's speech API (api.khaya.ai/asr/v1) for the browser tests.
 * POST /asr/v1/transcribe answers like Khaya's reference; GET /last says what it received
 * (never the audio itself), so a test can check the recording that reached it.
 * Usage: PORT=8798 KHAYA_TEXT="Me sika sɛn?" node e2e/fake-khaya.mjs
 */
import { createServer } from "node:http";

const port = Number(process.env.PORT ?? 8798);
const text = process.env.KHAYA_TEXT ?? "Me sika sɛn?";
let last = null;

createServer(async (req, res) => {
  const reply = (status, body) => {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(body));
  };
  if (req.method === "GET" && req.url === "/healthz") return reply(200, { ok: true });
  if (req.method === "GET" && req.url === "/last") return reply(200, last ?? {});
  if (req.method === "POST" && req.url?.startsWith("/asr/v1/transcribe")) {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks);
    last = {
      url: req.url,
      authorization: req.headers.authorization ?? null,
      contentType: req.headers["content-type"] ?? null,
      bytes: body.length,
      header: body.subarray(0, 4).toString("latin1") + "/" + body.subarray(8, 12).toString("latin1"),
      sampleRate: body.length >= 28 ? body.readUInt32LE(24) : null,
    };
    if (req.headers.authorization !== "Bearer e2e-khaya-key") return reply(401, { detail: "NOT_AUTHENTICATED" });
    return reply(200, { text });
  }
  reply(404, { detail: "NOT_FOUND" });
}).listen(port, "127.0.0.1");
