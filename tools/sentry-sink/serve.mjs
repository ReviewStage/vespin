import { appendFileSync } from "node:fs";
import { createServer } from "node:http";
import { brotliDecompressSync, gunzipSync, inflateSync } from "node:zlib";

const [port = "9771", log = "sentry-sink.jsonl"] = process.argv.slice(2);

const DECODE = { gzip: gunzipSync, deflate: inflateSync, br: brotliDecompressSync };

function itemsOf(body) {
  const items = [];
  let at = body.indexOf(10);

  if (at < 0) return items;
  at += 1;
  while (at < body.length) {
    const end = body.indexOf(10, at);
    const line = body
      .subarray(at, end < 0 ? body.length : end)
      .toString("utf8")
      .trim();

    if (line === "") {
      at = end < 0 ? body.length : end + 1;
      continue;
    }
    const header = JSON.parse(line);
    const start = end < 0 ? body.length : end + 1;
    let length = header.length;

    if (length === undefined) {
      const next = body.indexOf(10, start);

      length = (next < 0 ? body.length : next) - start;
    }
    items.push({ type: header.type, length });
    at = start + length + 1;
  }

  return items;
}

const totals = {};

createServer((request, response) => {
  const chunks = [];

  request.on("data", (chunk) => chunks.push(chunk));
  request.on("end", () => {
    const wire = Buffer.concat(chunks);
    const decode = DECODE[request.headers["content-encoding"] ?? ""];
    let items = [];

    try {
      items = itemsOf(decode ? decode(wire) : wire);
    } catch (error) {
      items = [{ type: "unparsed", length: wire.length, error: String(error) }];
    }
    for (const item of items) {
      const total = totals[item.type] ?? { count: 0, bytes: 0 };

      totals[item.type] = total;
      total.count += 1;
      total.bytes += item.length;
    }
    appendFileSync(
      log,
      `${JSON.stringify({ at: Date.now(), path: request.url, wireBytes: wire.length, items })}\n`,
    );
    response.writeHead(200, { "content-type": "application/json" });
    response.end("{}");
  });
}).listen(Number(port), "127.0.0.1", () =>
  process.stdout.write(`sentry sink on 127.0.0.1:${port}\n`),
);

const report = () => {
  process.stdout.write(`${JSON.stringify(totals)}\n`);
  process.exit(0);
};

process.on("SIGTERM", report);
process.on("SIGINT", report);
