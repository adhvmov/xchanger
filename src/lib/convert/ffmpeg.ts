import { FFmpeg } from "@ffmpeg/ffmpeg";

import { getFormat } from "@/lib/formats/catalog";
import { baseName } from "@/lib/utils";

import {
  ConvertError,
  mimeForFormat,
  type ConvertOptions,
  type ConvertOutput,
  type ConvertRequest,
} from "./types";

/**
 * Audio and video, via ffmpeg.wasm.
 *
 * This uses the *single-threaded* @ffmpeg/core build on purpose. The
 * multi-threaded core needs SharedArrayBuffer, which requires COOP/COEP
 * response headers — and a static export has no server to send them. The
 * single-threaded core is slower on large video (a known ffmpeg.wasm
 * trade-off, not a bug) but works on any host with zero isolation setup.
 *
 * ffmpeg.wasm already runs its own worker internally, so this module is *not*
 * wrapped in one of ours: doing so would nest workers for no benefit.
 */

type ProgressFn = (value: number, note?: string) => void;

let ffmpegInstance: FFmpeg | undefined;
let loadPromise: Promise<FFmpeg> | undefined;

/** Loads the ~30MB core once and keeps it warm for the rest of the session. */
function loadFfmpeg(onProgress?: ProgressFn): Promise<FFmpeg> {
  if (ffmpegInstance) return Promise.resolve(ffmpegInstance);

  if (!loadPromise) {
    loadPromise = (async () => {
      onProgress?.(2, "Loading video engine (one-time, ~30MB)");
      const instance = new FFmpeg();

      await instance.load({
        // Self-hosted, same-origin: keeps conversions private and lets the
        // service worker precache the engine for offline use.
        coreURL: "/wasm/ffmpeg-core.js",
        wasmURL: "/wasm/ffmpeg-core.wasm",
      });

      ffmpegInstance = instance;
      return instance;
    })().catch((error: unknown) => {
      // Never cache a failed load, or one flaky fetch disables audio and
      // video for the whole session.
      loadPromise = undefined;
      throw new ConvertError(
        error instanceof Error
          ? `Could not load the media engine: ${error.message}`
          : "Could not load the media engine.",
        "engine-load-failed",
      );
    });
  }

  return loadPromise;
}

/** Codec choices that ffmpeg won't infer correctly from the extension alone. */
function codecArgsFor(to: string, options: ConvertOptions): string[] {
  const args: string[] = [];

  switch (to) {
    case "mp3":
      args.push("-c:a", "libmp3lame");
      break;
    case "ogg":
      args.push("-c:a", "libvorbis");
      break;
    case "opus":
      args.push("-c:a", "libopus");
      break;
    case "m4a":
    case "aac":
      args.push("-c:a", "aac");
      break;
    case "flac":
      args.push("-c:a", "flac");
      break;
    case "wav":
      args.push("-c:a", "pcm_s16le");
      break;
    case "webm":
      // libvpx is far slower than H.264 but is the only in-core WebM encoder.
      args.push("-c:v", "libvpx", "-c:a", "libvorbis");
      break;
    case "mp4":
    case "mov":
    case "mkv":
    case "avi":
      args.push("-c:v", "libx264", "-preset", "ultrafast", "-c:a", "aac");
      break;
    default:
      break;
  }

  if (options.bitrateKbps) {
    const stream = getFormat(to)?.category === "audio" ? "-b:a" : "-b:v";
    args.push(stream, `${options.bitrateKbps}k`);
  }
  if (options.sampleRateHz) args.push("-ar", String(options.sampleRateHz));
  if (options.width && options.height) {
    args.push("-vf", `scale=${options.width}:${options.height}`);
  } else if (options.width) {
    // -2 keeps the height even, which H.264 requires.
    args.push("-vf", `scale=${options.width}:-2`);
  }

  return args;
}

function buildArgs(
  input: string,
  outputName: string,
  from: string,
  to: string,
  options: ConvertOptions,
): string[] {
  const args: string[] = [];

  // Seeking before -i is dramatically faster than after it.
  if (options.trimStart) args.push("-ss", String(options.trimStart));
  args.push("-i", input);
  if (options.trimEnd !== undefined) {
    const duration = options.trimEnd - (options.trimStart ?? 0);
    if (duration > 0) args.push("-t", String(duration));
  }

  const targetIsAudio = getFormat(to)?.category === "audio";
  const sourceIsVideo = getFormat(from)?.category === "video";

  // Extracting audio from video (mp4 -> mp3) must drop the video stream,
  // or ffmpeg tries to mux a video track into an audio container.
  if (targetIsAudio && sourceIsVideo) args.push("-vn");

  if (to === "gif") {
    // A generated palette is the difference between a clean GIF and a
    // dithered mess; 12fps at 480px keeps the file size sane.
    args.push(
      "-vf",
      "fps=12,scale=480:-1:flags=lanczos,split[s0][s1];[s0]palettegen[p];[s1][p]paletteuse",
    );
  } else {
    args.push(...codecArgsFor(to, options));
  }

  args.push(outputName);
  return args;
}

export async function convertWithFfmpeg(
  request: ConvertRequest,
  onProgress: ProgressFn,
  signal?: AbortSignal,
): Promise<ConvertOutput[]> {
  const ffmpeg = await loadFfmpeg(onProgress);

  const inputName = `in_${request.jobId}.${request.from}`;
  const outputName = `out_${request.jobId}.${request.to}`;

  const handleProgress = ({ progress }: { progress: number }) => {
    // ffmpeg reports 0-1 and occasionally overshoots; clamp into the 10-95
    // band so the bar never sits at 100% while still encoding.
    onProgress(Math.min(95, Math.max(10, progress * 100)));
  };
  ffmpeg.on("progress", handleProgress);

  const abort = () => ffmpeg.terminate();
  signal?.addEventListener("abort", abort, { once: true });

  try {
    await ffmpeg.writeFile(inputName, new Uint8Array(request.buffer));

    const exitCode = await ffmpeg.exec(
      buildArgs(inputName, outputName, request.from, request.to, request.options),
    );
    if (exitCode !== 0) {
      throw new ConvertError(
        "The media file couldn't be converted — it may use an unsupported codec.",
        "encode-failed",
      );
    }

    const data = await ffmpeg.readFile(outputName);
    const bytes =
      typeof data === "string" ? new TextEncoder().encode(data) : data;

    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);

    return [
      {
        buffer: copy.buffer,
        fileName: `${baseName(request.fileName)}.${request.to}`,
        mime: mimeForFormat(request.to),
      },
    ];
  } finally {
    ffmpeg.off("progress", handleProgress);
    signal?.removeEventListener("abort", abort);
    // ffmpeg's virtual filesystem persists between runs, so a large batch
    // would otherwise accumulate every input and output in memory.
    await ffmpeg.deleteFile(inputName).catch(() => undefined);
    await ffmpeg.deleteFile(outputName).catch(() => undefined);
  }
}
