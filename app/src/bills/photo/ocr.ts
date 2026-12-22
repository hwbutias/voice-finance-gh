/**
 * Reading a photo of a bill on the website (the Android app reads it with the phone's own
 * reader, see scanBillPhoto). The OCR engine runs in this browser, from files this site serves
 * under /ocr/ (app/vite.config.ts): the photo never leaves the phone, only the words are used.
 * The English data (about 3 MB) is downloaded the first time and then kept by the browser.
 */
const MAX_SIDE = 1800;

/** A big phone photo is made smaller first: faster to read, and just as clear for printed text. */
async function smaller(photo: Blob): Promise<Blob> {
  if (typeof createImageBitmap !== "function" || typeof document === "undefined") return photo;
  try {
    const bitmap = await createImageBitmap(photo);
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    if (scale === 1) return photo;
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((done) => canvas.toBlob((b) => done(b ?? photo), "image/jpeg", 0.92));
  } catch {
    return photo;
  }
}

export async function readPhotoText(photo: Blob): Promise<string> {
  const { createWorker, OEM } = await import("tesseract.js");
  const worker = await createWorker("eng", OEM.LSTM_ONLY, {
    workerPath: "/ocr/worker.min.js",
    corePath: "/ocr/core",
    langPath: "/ocr",
    workerBlobURL: false,
    gzip: true,
  });
  try {
    const { data } = await worker.recognize(await smaller(photo));
    return data.text;
  } finally {
    await worker.terminate();
  }
}
