import { AGENT_TOOL } from "@repo/features/agent-tools";
import { PRODUCT_NAME } from "@repo/features/product-name";

const GUARDED_REF = "refs/heads/pr-assets";

const INSPECT_LIMIT_BYTES = 8 * 1024 * 1024;

const INITIAL_BUFFER_BYTES = 64 * 1024;

const FLUSH_PKT = "0000";

const COMMAND_LINE =
  /^(?:[0-9a-f]{40}|[0-9a-f]{64}) (?:[0-9a-f]{40}|[0-9a-f]{64}) ([^ \t\n\r\f\v]+)$/u;

const SHALLOW_LINE = /^shallow (?:[0-9a-f]{40}|[0-9a-f]{64})$/u;

const BODY_ENCODING = {
  PLAIN: "plain",
  GZIP: "gzip",
} as const;

type BodyEncoding = (typeof BODY_ENCODING)[keyof typeof BODY_ENCODING];

const SIDE_BAND = {
  DATA: 1,
  PROGRESS: 2,
} as const;

const SIDE_BAND_PAYLOAD = {
  "side-band-64k": 65_515,
  "side-band": 995,
} as const;

const REFUSAL_REASON = `${GUARDED_REF} takes no pushes from a sandbox`;

const REFUSAL_MESSAGE = `${PRODUCT_NAME} refused a push to ${GUARDED_REF}, which holds every pull request's pictures. Put a pull request's pictures up with ${AGENT_TOOL.POST_PULL_REQUEST_EVIDENCE}, and show a file already on it with ${AGENT_TOOL.SHOW_MEDIA} by its repository and path; neither needs a fetch, and the branch is too large to fetch into a sandbox, whose disk it can fill.`;

interface PushCommands {
  readonly refs: readonly string[];
  readonly capabilities: ReadonlySet<string>;
}

export type PushInspection =
  | { readonly kind: "forward"; readonly body: ReadableStream<Uint8Array> | null }
  | { readonly kind: "malformed" }
  | { readonly kind: "refused"; readonly response: Response };

class BoundedReader {
  private store = new Uint8Array(INITIAL_BUFFER_BYTES);
  private filled = 0;
  private ended = false;
  private readonly reader: ReadableStreamDefaultReader<Uint8Array>;
  private readonly limit: number;

  constructor(reader: ReadableStreamDefaultReader<Uint8Array>, limit: number) {
    this.reader = reader;
    this.limit = limit;
  }

  bytes(): Uint8Array {
    return this.store.subarray(0, this.filled);
  }

  async ensure(size: number): Promise<boolean> {
    const wanted = Math.min(size, this.limit);

    while (this.filled < wanted && !this.ended) {
      const next = await this.reader.read();

      if (next.done) {
        this.ended = true;
      } else {
        this.append(next.value);
      }
    }

    return this.filled >= size;
  }

  private append(whole: Uint8Array): void {
    const chunk = whole.subarray(0, Math.max(0, this.limit - this.filled));

    if (chunk.length < whole.length) this.ended = true;

    if (this.filled + chunk.length > this.store.length) {
      let capacity = this.store.length;

      while (capacity < this.filled + chunk.length) capacity *= 2;
      const grown = new Uint8Array(capacity);

      grown.set(this.bytes());
      this.store = grown;
    }

    this.store.set(chunk, this.filled);
    this.filled += chunk.length;
  }
}

function latin1(bytes: Uint8Array): string {
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("latin1");
}

async function readPktLines(source: BoundedReader): Promise<readonly string[] | undefined> {
  const lines: string[] = [];
  let offset = 0;

  for (;;) {
    if (!(await source.ensure(offset + 4))) return undefined;
    const header = latin1(source.bytes().subarray(offset, offset + 4));

    if (header === FLUSH_PKT) return lines;

    if (!/^[0-9a-f]{4}$/u.test(header)) return undefined;
    const length = Number.parseInt(header, 16);

    if (length < 5) return undefined;

    if (!(await source.ensure(offset + length))) return undefined;
    lines.push(latin1(source.bytes().subarray(offset + 4, offset + length)));
    offset += length;
  }
}

function parseCommands(lines: readonly string[]): PushCommands | undefined {
  const records = lines.flatMap((line) => {
    const record = line.replace(/\n$/u, "");

    return SHALLOW_LINE.test(record) ? [] : [record];
  });

  const [first] = records;

  if (first === undefined) return undefined;
  const nul = first.indexOf("\0");

  const capabilities = new Set(
    nul === -1
      ? []
      : first
          .slice(nul + 1)
          .trim()
          .split(" ")
          .filter((each) => each.length > 0),
  );

  const certified = first.startsWith("push-cert");
  const refs: string[] = [];

  for (const record of records) {
    const ended = record.indexOf("\0");
    const matched = COMMAND_LINE.exec(ended === -1 ? record : record.slice(0, ended));

    if (matched?.[1] === undefined) {
      if (certified) continue;

      return undefined;
    }

    refs.push(matched[1]);
  }

  return refs.length === 0 ? undefined : { refs, capabilities };
}

function pktBytes(payload: Uint8Array): Buffer {
  const length = (payload.length + 4).toString(16).padStart(4, "0");

  return Buffer.concat([Buffer.from(length, "latin1"), payload]);
}

function sideBand(channel: number, payload: Buffer, chunk: number): Buffer[] {
  const frames: Buffer[] = [];

  for (let offset = 0; offset < payload.length; offset += chunk) {
    frames.push(
      pktBytes(Buffer.concat([Buffer.from([channel]), payload.subarray(offset, offset + chunk)])),
    );
  }

  return frames;
}

function refusalResponse(commands: PushCommands): Response {
  if (
    !commands.capabilities.has("report-status") &&
    !commands.capabilities.has("report-status-v2")
  ) {
    return new Response(`${REFUSAL_MESSAGE}\n`, {
      status: 403,
      headers: { "content-type": "text/plain; charset=utf-8" },
    });
  }

  const report = Buffer.concat([
    pktBytes(Buffer.from("unpack ok\n")),
    ...commands.refs.map((ref) =>
      pktBytes(
        Buffer.from(
          `ng ${ref} ${ref === GUARDED_REF ? REFUSAL_REASON : `refused with ${GUARDED_REF}`}\n`,
          "latin1",
        ),
      ),
    ),
    Buffer.from(FLUSH_PKT, "latin1"),
  ]);

  const band = commands.capabilities.has("side-band-64k")
    ? SIDE_BAND_PAYLOAD["side-band-64k"]
    : commands.capabilities.has("side-band")
      ? SIDE_BAND_PAYLOAD["side-band"]
      : undefined;

  const body =
    band === undefined
      ? report
      : Buffer.concat([
          ...sideBand(SIDE_BAND.PROGRESS, Buffer.from(`${REFUSAL_MESSAGE}\n`), band),
          ...sideBand(SIDE_BAND.DATA, report, band),
          Buffer.from(FLUSH_PKT, "latin1"),
        ]);

  return new Response(body, {
    status: 200,
    headers: {
      "content-type": "application/x-git-receive-pack-result",
      "cache-control": "no-cache",
    },
  });
}

function bodyEncoding(contentEncoding: string | null): BodyEncoding | undefined {
  const value = (contentEncoding ?? "").trim().toLowerCase();

  if (value === "" || value === "identity") return BODY_ENCODING.PLAIN;

  if (value === "gzip" || value === "x-gzip") return BODY_ENCODING.GZIP;

  return undefined;
}

async function readCommands(source: BoundedReader): Promise<PushCommands | undefined> {
  const lines = await readPktLines(source);

  if (lines === undefined) return undefined;

  return lines.length === 0 ? { refs: [], capabilities: new Set() } : parseCommands(lines);
}

export async function inspectReceivePack(request: Request): Promise<PushInspection> {
  const encoding = bodyEncoding(request.headers.get("content-encoding"));

  if (encoding === undefined) return { kind: "malformed" };

  if (request.body === null) return { kind: "malformed" };
  const [inspected, forwarded] = request.body.tee();

  const plain =
    encoding === BODY_ENCODING.GZIP
      ? inspected.pipeThrough(new DecompressionStream("gzip"))
      : inspected;

  const reader = plain.getReader();

  const commands = await readCommands(new BoundedReader(reader, INSPECT_LIMIT_BYTES)).catch(
    () => undefined,
  );

  void reader.cancel().catch(() => undefined);

  if (commands === undefined) {
    void forwarded.cancel().catch(() => undefined);

    return { kind: "malformed" };
  }

  if (commands.refs.includes(GUARDED_REF)) {
    void forwarded.cancel().catch(() => undefined);

    return { kind: "refused", response: refusalResponse(commands) };
  }

  return { kind: "forward", body: forwarded };
}
