import { useEffect, useRef, useState } from "react";
import { Camera, Check, ImagePlus, RotateCcw, X } from "lucide-react";
import { Capacitor } from "@capacitor/core";
import type { ScannedCard } from "./card-scan";
import { imageForRecognition, recognizeCardImage } from "./card-recognition";

type Mode = "idle" | "live" | "native" | "reading" | "review" | "error";

export default function CardScanner({
  onApply,
  onActiveChange,
}: {
  onApply: (card: ScannedCard) => void;
  onActiveChange: (active: boolean) => void;
}) {
  const [mode, setMode] = useState<Mode>("idle");
  const [error, setError] = useState("");
  const [progress, setProgress] = useState(0);
  const [review, setReview] = useState<ScannedCard | null>(null);
  const [preview, setPreview] = useState("");
  const [liveStream, setLiveStream] = useState<MediaStream | null>(null);
  const [videoReady, setVideoReady] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const photoInput = useRef<HTMLInputElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const controller = useRef<AbortController | null>(null);
  const imageUrl = useRef("");
  const requestId = useRef(0);

  function release() {
    requestId.current++;
    controller.current?.abort();
    controller.current = null;
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
    if (imageUrl.current) URL.revokeObjectURL(imageUrl.current);
    imageUrl.current = "";
  }
  function cancel() {
    release();
    setLiveStream(null);
    setPreview("");
    setReview(null);
    setError("");
    setMode("idle");
    onActiveChange(false);
  }
  function begin(next: Mode): number {
    release();
    setLiveStream(null);
    setPreview("");
    setReview(null);
    setError("");
    setProgress(0);
    setMode(next);
    onActiveChange(true);
    return requestId.current;
  }

  useEffect(() => {
    function hidden() {
      if (document.hidden && stream.current) {
        requestId.current++;
        controller.current?.abort();
        stream.current.getTracks().forEach((track) => track.stop());
        stream.current = null;
        setLiveStream(null);
        setMode("idle");
        onActiveChange(false);
      }
    }
    document.addEventListener("visibilitychange", hidden);
    const request = requestId;
    const media = stream;
    const abort = controller;
    const previewUrl = imageUrl;
    return () => {
      document.removeEventListener("visibilitychange", hidden);
      request.current++;
      abort.current?.abort();
      media.current?.getTracks().forEach((track) => track.stop());
      if (previewUrl.current) URL.revokeObjectURL(previewUrl.current);
      onActiveChange(false);
    };
  }, [onActiveChange]);

  useEffect(() => {
    if (video.current && liveStream) {
      video.current.srcObject = liveStream;
      void video.current.play().catch(() => {});
    }
  }, [liveStream]);

  async function readPhoto(file: Blob, id: number) {
    if (requestId.current !== id) return;
    setMode("reading");
    setProgress(0);
    controller.current = new AbortController();
    let canvas: HTMLCanvasElement | null = null;
    try {
      canvas = await imageForRecognition(file);
      if (requestId.current !== id) return;
      imageUrl.current = URL.createObjectURL(file);
      setPreview(imageUrl.current);
      const result = await recognizeCardImage(
        canvas,
        controller.current.signal,
        (value) => {
          if (requestId.current === id) setProgress(value);
        },
      );
      if (requestId.current !== id) return;
      setReview(result);
      setMode("review");
    } catch (failure) {
      if (requestId.current !== id) return;
      setError(
        failure instanceof Error &&
          /^(Use a |This photo |Image processing |Card scan )/.test(
            failure.message,
          )
          ? failure.message
          : "Could not read this photo. Retake it or enter the card manually.",
      );
      setMode("error");
      onActiveChange(false);
    } finally {
      if (canvas) {
        canvas.width = 0;
        canvas.height = 0;
      }
    }
  }

  async function openCamera() {
    const id = begin(Capacitor.isNativePlatform() ? "native" : "live");
    setVideoReady(false);
    if (Capacitor.isNativePlatform()) {
      try {
        const { Camera: NativeCamera } = await import("@capacitor/camera");
        const { Filesystem } = await import("@capacitor/filesystem");
        if (requestId.current !== id) return;
        const photo = await NativeCamera.takePhoto({
          quality: 90,
          targetWidth: 1600,
          targetHeight: 1000,
          correctOrientation: true,
          saveToGallery: false,
          includeMetadata: false,
        });
        if (!photo.uri)
          throw new Error("Camera did not provide a temporary image.");
        let blob: Blob | null = null;
        try {
          if (requestId.current === id) {
            const response = await fetch(
              photo.webPath ?? Capacitor.convertFileSrc(photo.uri),
              { signal: AbortSignal.timeout(15_000) },
            );
            if (!response.ok)
              throw new Error("Unable to read the temporary camera image.");
            blob = await response.blob();
          }
        } finally {
          await Filesystem.deleteFile({ path: photo.uri });
        }
        if (blob && requestId.current === id) await readPhoto(blob, id);
      } catch {
        if (requestId.current !== id) return;
        setError(
          "Camera capture was cancelled, unavailable, or its temporary photo could not be removed. Choose a photo or enter details manually. If cleanup failed, clear the app cache.",
        );
        setMode("error");
        onActiveChange(false);
      }
      return;
    }
    try {
      if (!navigator.mediaDevices?.getUserMedia)
        throw new Error("Camera unavailable");
      const media = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: "environment" },
          width: { ideal: 1600 },
          height: { ideal: 1000 },
        },
      });
      if (requestId.current !== id) {
        media.getTracks().forEach((track) => track.stop());
        return;
      }
      stream.current = media;
      setLiveStream(media);
    } catch {
      if (requestId.current !== id) return;
      setError(
        "Camera access is unavailable. Allow camera permission on HTTPS, choose a photo, or enter details manually.",
      );
      setMode("error");
      onActiveChange(false);
    }
  }

  async function capture() {
    const element = video.current;
    if (!element?.videoWidth || !element.videoHeight) return;
    setMode("reading");
    setProgress(0);
    setVideoReady(false);
    const canvas = document.createElement("canvas");
    const scale = Math.min(
      1,
      1800 / Math.max(element.videoWidth, element.videoHeight),
    );
    canvas.width = Math.round(element.videoWidth * scale);
    canvas.height = Math.round(element.videoHeight * scale);
    const context = canvas.getContext("2d");
    if (!context) {
      stream.current?.getTracks().forEach((track) => track.stop());
      stream.current = null;
      setLiveStream(null);
      canvas.width = 0;
      canvas.height = 0;
      setMode("error");
      setError("Capture failed. Enter details manually.");
      onActiveChange(false);
      return;
    }
    context.drawImage(element, 0, 0, canvas.width, canvas.height);
    const id = requestId.current;
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.95),
    );
    canvas.width = 0;
    canvas.height = 0;
    if (requestId.current !== id) return;
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
    setLiveStream(null);
    if (blob) await readPhoto(blob, id);
    else {
      setMode("error");
      setError("Capture failed. Retake the photo or enter details manually.");
      onActiveChange(false);
    }
  }

  return (
    <section className="card-scanner" aria-label="Card camera scanner">
      <input
        className="visually-hidden"
        ref={photoInput}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        aria-label="Choose card photo"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) {
            const id = begin("reading");
            void readPhoto(file, id);
          }
        }}
      />
      <div className="scan-toolbar">
        <button
          className="button"
          type="button"
          disabled={mode === "reading" || mode === "native"}
          onClick={() => void openCamera()}
        >
          <Camera size={17} />
          Scan with camera
        </button>
        <button
          className="icon-button"
          type="button"
          disabled={mode === "reading" || mode === "native"}
          aria-label="Choose a card photo"
          title="Choose a card photo"
          onClick={() => {
            cancel();
            photoInput.current?.click();
          }}
        >
          <ImagePlus size={19} />
        </button>
        {mode !== "idle" && (
          <button
            className="icon-button"
            type="button"
            aria-label="Cancel card scan"
            title="Cancel card scan"
            onClick={cancel}
          >
            <X size={18} />
          </button>
        )}
      </div>
      {mode === "live" && (
        <>
          <div className="scan-media">
            <video
              ref={video}
              autoPlay
              playsInline
              muted
              onLoadedMetadata={() => setVideoReady(true)}
              aria-label="Live card camera preview"
            />
          </div>
          <button
            className="button primary full"
            type="button"
            disabled={!videoReady}
            onClick={() => void capture()}
          >
            <Camera size={17} />
            Capture card front
          </button>
        </>
      )}
      {preview && (
        <div className="scan-media">
          <img src={preview} alt="Temporary card photo for review" />
        </div>
      )}
      {(mode === "reading" || mode === "native") && (
        <div className="scan-progress" role="status">
          <span>
            {mode === "native"
              ? "Opening device camera..."
              : `Reading on this device... ${progress}%`}
          </span>
          {mode === "reading" && (
            <progress
              max={100}
              value={progress}
              aria-label="Card recognition progress"
            />
          )}
        </div>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {mode === "review" && review && (
        <div className="scan-review">
          <h3>Review detected details</h3>
          <label>
            Detected card number
            <input
              inputMode="numeric"
              maxLength={23}
              autoComplete="off"
              value={review.number}
              onChange={(event) =>
                setReview({ ...review, number: event.target.value })
              }
            />
          </label>
          <div className="form-row">
            <label>
              Detected expiry
              <input
                inputMode="numeric"
                maxLength={5}
                placeholder="MM/YY"
                autoComplete="off"
                value={review.expiry}
                onChange={(event) =>
                  setReview({ ...review, expiry: event.target.value })
                }
              />
            </label>
            <label>
              Detected cardholder
              <input
                maxLength={80}
                autoComplete="off"
                value={review.holder}
                onChange={(event) =>
                  setReview({ ...review, holder: event.target.value })
                }
              />
            </label>
          </div>
          {review.warnings.map((warning) => (
            <p className="scan-warning" key={warning}>
              {warning}
            </p>
          ))}
          <div className="scan-review-actions">
            <button
              className="button primary"
              type="button"
              onClick={() => {
                onApply(review);
                cancel();
              }}
            >
              <Check size={17} />
              Use detected details
            </button>
            <button
              className="icon-button"
              type="button"
              title="Retake card photo"
              aria-label="Retake card photo"
              onClick={() => void openCamera()}
            >
              <RotateCcw size={18} />
            </button>
          </div>
        </div>
      )}
      <p className="scan-privacy">
        Cover security codes and scan only the card front. Photos and raw text
        are not uploaded or saved in your vault. Verify every field before
        saving; CVV is not a scan or save field.
      </p>
    </section>
  );
}
