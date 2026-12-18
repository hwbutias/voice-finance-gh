/**
 * A stand-in for Khaya AI's speech API (api.khaya.ai/asr/v1) for the browser tests.
 * POST /asr/v1/transcribe and /tts/v1/synthesize answer like Khaya's reference. GET /last says
 * what the last recording was (never the audio itself) and GET /spoken lists the sentences asked
 * of the voice, so a test can check what reached "Khaya".
 * Usage: PORT=8798 KHAYA_TEXT="Me sika sɛn?" node e2e/fake-khaya.mjs
 */
import { createServer } from "node:http";

const port = Number(process.env.PORT ?? 8798);
const text = process.env.KHAYA_TEXT ?? "Me sika sɛn?";
let last = null;
/** Sentences asked of the voice, oldest first. */
const spoken = [];

createServer(async (req, res) => {
  const reply = (status, body) => {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(body));
  };
  if (req.method === "GET" && req.url === "/healthz") return reply(200, { ok: true });
  if (req.method === "GET" && req.url === "/last") return reply(200, last ?? {});
  if (req.method === "GET" && req.url === "/spoken") return reply(200, spoken);
  if (req.method === "POST" && req.url === "/tts/v1/synthesize") {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    spoken.push({ ...body, authorization: req.headers.authorization ?? null });
    if (req.headers.authorization !== "Bearer e2e-khaya-key") return reply(401, { detail: "NOT_AUTHENTICATED" });
    // Not real MP3: the browser test checks the request, not the sound.
    res.writeHead(200, { "Content-Type": "audio/mpeg" });
    return res.end(Buffer.from("ID3-test-audio"));
  }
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
