import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { brotliDecompressSync, gunzipSync, inflateSync } from "node:zlib";

const [port = "9772", log = "posthog-sink.jsonl", frames = "posthog-frames"] =
  process.argv.slice(2);

mkdirSync(frames, { recursive: true });

const DECODE = { gzip: gunzipSync, deflate: inflateSync, br: brotliDecompressSync };

const REPLAY = { endpoint: "/s/", consoleLogRecordingEnabled: false, networkPayloadCapture: null };

const CONFIG = {
  sessionRecording: REPLAY,
  supportedCompression: ["gzip"],
  hasFeatureFlags: false,
  surveys: false,
};

const FLAGS = {
  flags: {},
  featureFlags: {},
  featureFlagPayloads: {},
  errorsWhileComputingFlags: false,
  requestId: "sink",
  sessionRecording: REPLAY,
};

const totals = {};

let saved = 0;

function decoded(request, wire) {
  const named = DECODE[request.headers["content-encoding"] ?? ""];

  if (named) return named(wire);

  if (wire[0] === 0x1f && wire[1] === 0x8b) return gunzipSync(wire);

  return wire;
}

function keepPictures(value, path, found) {
  if (typeof value === "string") {
    const match =
      /^data:image\/(\w+);base64,(.+)$/su.exec(value) ??
      (path.endsWith(".base64") && value.length > 100 ? [value, "img", value] : null);

    if (match) {
      saved += 1;
      const name = `${String(saved).padStart(5, "0")}-${Date.now()}.${match[1]}`;

      writeFileSync(join(frames, name), Buffer.from(match[2], "base64"));
      found.push({ name, path });
    }

    return;
  }

  if (Array.isArray(value)) {
    value.forEach((entry, index) => keepPictures(entry, `${path}[${index}]`, found));

    return;
  }

  if (value !== null && typeof value === "object") {
    for (const [key, entry] of Object.entries(value)) keepPictures(entry, `${path}.${key}`, found);
  }
}

function events(body) {
  const text = body.toString("utf8");

  try {
    return JSON.parse(text);
  } catch {
    const form = new URLSearchParams(text).get("data");

    return form === null ? undefined : JSON.parse(Buffer.from(form, "base64").toString("utf8"));
  }
}

function eventNames(parsed) {
  const list = Array.isArray(parsed) ? parsed : (parsed?.batch ?? [parsed]);

  return list.map((entry) => entry?.event).filter((name) => typeof name === "string");
}

createServer((request, response) => {
  const chunks = [];

  request.on("data", (chunk) => chunks.push(chunk));
  request.on("end", () => {
    const wire = Buffer.concat(chunks);
    const path = (request.url ?? "").split("?")[0];
    const found = [];
    let names = [];
    let error;

    if (request.method === "POST") {
      try {
        const parsed = events(decoded(request, wire));

        names = eventNames(parsed);
        keepPictures(parsed, "", found);
      } catch (cause) {
        error = String(cause);
      }
    }

    const total = totals[path] ?? { requests: 0, bytes: 0, pictures: 0 };

    totals[path] = total;
    total.requests += 1;
    total.bytes += wire.length;
    total.pictures += found.length;
    appendFileSync(
      log,
      `${JSON.stringify({ at: Date.now(), method: request.method, path, wireBytes: wire.length, names, pictures: found, error })}\n`,
    );

    const answer = path.endsWith("/config")
      ? CONFIG
      : path.startsWith("/flags") || path.startsWith("/decide")
        ? FLAGS
        : { status: 1 };

    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify(answer));
  });
}).listen(Number(port), "127.0.0.1", () =>
  process.stdout.write(`posthog sink on 127.0.0.1:${port}\n`),
);

const report = () => {
  process.stdout.write(`${JSON.stringify(totals)}\n`);
  process.exit(0);
};

process.on("SIGTERM", report);
process.on("SIGINT", report);
