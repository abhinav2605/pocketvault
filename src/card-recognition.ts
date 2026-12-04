import { extractCardFields } from "./card-scan";
import type { ScannedCard } from "./card-scan";
import type { Worker as OcrWorker } from "tesseract.js";

export async function recognizeCardImage(
  image: HTMLCanvasElement,
  signal: AbortSignal,
  progress: (value: number) => void,
): Promise<ScannedCard> {
  const state: { worker: OcrWorker | null } = { worker: null };
  let stopped = false;
  let rejectCancellation: (reason: Error) => void = () => {};
  const cancellation = new Promise<never>((_resolve, reject) => {
    rejectCancellation = reject;
  });
  function stop(reason: Error) {
    stopped = true;
    rejectCancellation(reason);
    if (state.worker) void state.worker.terminate().catch(() => {});
  }
  const abort = () => stop(new Error("Card scan cancelled."));
  signal.addEventListener("abort", abort, { once: true });
  const timeout = setTimeout(
    () =>
      stop(
        new Error(
          "Card scan timed out. Retake the photo or enter details manually.",
        ),
      ),
    45_000,
  );
  if (signal.aborted) abort();

  async function recognize() {
    const { createWorker, OEM, PSM } = await import("tesseract.js");
    if (stopped) throw new Error("Card scan cancelled.");
    const base = new URL(__OCR_ASSET_BASE__, window.location.href).href;
    const created = await createWorker("eng", OEM.LSTM_ONLY, {
      workerPath: `${base}worker.min.js`,
      corePath: base,
      langPath: base,
      workerBlobURL: false,
      cacheMethod: "none",
      legacyCore: false,
      legacyLang: false,
      gzip: true,
      logger: (message) => {
        if (!stopped && message.status === "recognizing text")
          progress(Math.round(message.progress * 100));
      },
      errorHandler: () => {},
    });
    state.worker = created;
    if (stopped) {
      await created.terminate();
      throw new Error("Card scan cancelled.");
    }
    await created.setParameters({
      tessedit_pageseg_mode: PSM.SPARSE_TEXT,
      preserve_interword_spaces: "1",
    });
    const result = await created.recognize(
      image,
      { rotateAuto: true },
      { text: true },
    );
    try {
      return extractCardFields(result.data.text);
    } finally {
      result.data.text = "";
    }
  }

  try {
    return await Promise.race([recognize(), cancellation]);
  } finally {
    stopped = true;
    clearTimeout(timeout);
    signal.removeEventListener("abort", abort);
    if (state.worker) await state.worker.terminate().catch(() => {});
  }
}

export async function imageForRecognition(
  file: Blob,
): Promise<HTMLCanvasElement> {
  if (
    file.size > 15_000_000 ||
    !["image/jpeg", "image/png", "image/webp"].includes(file.type)
  )
    throw new Error("Use a JPEG, PNG or WebP photo smaller than 15 MB.");
  const bitmap = await createImageBitmap(file, {
    imageOrientation: "from-image",
  });
  try {
    if (
      !bitmap.width ||
      !bitmap.height ||
      bitmap.width * bitmap.height > 32_000_000
    )
      throw new Error(
        "This photo is too large. Retake it at a lower resolution.",
      );
    const scale = Math.min(1, 1800 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const context = canvas.getContext("2d");
    if (!context)
      throw new Error(
        "Image processing is unavailable. Enter the card manually.",
      );
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally {
    bitmap.close();
  }
}
