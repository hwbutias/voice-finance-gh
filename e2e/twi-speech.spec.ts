/**
 * Twi speech (decision 3): in Twi, the microphone records on the phone, our server sends the
 * recording to Khaya AI (a stand-in here), and the Twi text it returns is understood like a
 * typed request. Chromium's fake microphone plays a tone, then silence, so listening ends
 * by itself.
 */
import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { FAKE_KHAYA } from "../playwright.config.js";

/** 1.5 s of a 440 Hz tone, then 2.5 s of silence, as 16-bit mono WAV (what Chromium's fake mic plays). */
function testRecording(): string {
  const rate = 48_000;
  const samples = rate * 4;
  const buf = Buffer.alloc(44 + samples * 2);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + samples * 2, 4);
  buf.write("WAVEfmt ", 8);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < rate * 1.5; i++) buf.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 440 * i) / rate) * 0.3 * 32767), 44 + i * 2);
  const file = join(tmpdir(), "vf-e2e-twi-speech.wav");
  writeFileSync(file, buf);
  return file;
}

test.use({
  permissions: ["microphone"],
  launchOptions: { args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", `--use-file-for-fake-audio-capture=${testRecording()}`] },
});

test("speaking in Twi: the recording goes through our server to Khaya and the answer comes back", async ({ page }) => {
  page.on("pageerror", (error) => {
    throw error;
  });
  await page.addInitScript(() => {
    localStorage.setItem(
      "onboarding",
      JSON.stringify({ phone: "+233244123456", language: "tw", mode: "individual", agreedAt: "2026-12-16T00:00:00Z", contactsAllowed: true, microphoneAllowed: true }),
    );
  });
  await page.goto("/?data=api&lang=tw&mode=individual");
  await expect(page.getByText("connected", { exact: false }).first()).toBeVisible();
  await page.getByRole("button", { name: "Kasa", exact: true }).click();
  await page.getByRole("button", { name: "Mia na kasa" }).first().click();

  // Consent first: it says where Twi recordings go.
  await expect(page.getByText(/Khaya AI/).first()).toBeVisible();
  await page.getByRole("button", { name: "Ma microphone kwan" }).click();
  await expect(page.getByText("Microphone ankasa · Twi, ɛfa Khaya AI so.")).toBeVisible();

  // Allowing the microphone starts listening straight away.

  // The stand-in heard "Me sika sɛn?" ("How much money do I have?"): a balance answer in Twi.
  await expect(page.getByText("Me sika sɛn?")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(/Wo sika/).first()).toBeVisible();

  // What reached "Khaya": a 16 kHz WAV, with our server's key, never the phone's.
  const last = (await (await fetch(`${FAKE_KHAYA}/last`)).json()) as Record<string, unknown>;
  expect(last).toMatchObject({ url: "/asr/v1/transcribe?language=twi", authorization: "Bearer e2e-khaya-key", contentType: "audio/wav", header: "RIFF/WAVE", sampleRate: 16_000 });
  // Tone plus the pause that ends listening: about 2–6 seconds at 32,000 bytes a second (the fake mic may start mid-pause).
  expect(last.bytes as number).toBeGreaterThan(32_000 * 2);
  expect(last.bytes as number).toBeLessThan(32_000 * 6);

  // The answer is read aloud with Khaya's Twi voice: amounts as words, our server's key.
  await expect
    .poll(async () => ((await (await fetch(`${FAKE_KHAYA}/spoken`)).json()) as Array<{ text: string }>).map((s) => s.text).join(" | "))
    // Balances depend on what earlier tests did (one shared database), so check the shape.
    .toMatch(/Wo sika: AT Money: sidi \d+.*MTN MoMo: sidi \d+.*Ne nyinaa: sidi \d+/);
  expect(((await (await fetch(`${FAKE_KHAYA}/spoken`)).json()) as Array<{ text: string }>).at(-1)!.text).not.toContain("GH₵");
  const spoken = (await (await fetch(`${FAKE_KHAYA}/spoken`)).json()) as Array<Record<string, unknown>>;
  expect(spoken.at(-1)).toMatchObject({ language: "twi", speaker_id: "female", format: "mp3", authorization: "Bearer e2e-khaya-key" });
});

test("onboarding in Twi can read its steps aloud before sign-in", async ({ page }) => {
  page.on("pageerror", (error) => {
    throw error;
  });
  const before = ((await (await fetch(`${FAKE_KHAYA}/spoken`)).json()) as unknown[]).length;
  await page.goto("/?data=api&lang=tw&onboarding=1");
  // "Read this to me" is offered only when there's a Twi voice: here, Khaya's through our server.
  const readToMe = page.getByRole("button", { name: /^Kenkan ma me/ });
  await expect(readToMe).toBeVisible();
  await readToMe.click();
  await expect.poll(async () => ((await (await fetch(`${FAKE_KHAYA}/spoken`)).json()) as unknown[]).length).toBeGreaterThan(before);
});
