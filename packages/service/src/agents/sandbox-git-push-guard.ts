import { createHash } from "node:crypto";
import { inflateSync } from "node:zlib";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { Option, Result, Schema } from "effect";

const GUARDED_REF = "refs/heads/pr-assets";

const INSPECT_LIMIT_BYTES = 8 * 1024 * 1024;

const INFLATE_LOOKAHEAD_BYTES = 64 * 1024;

const MAX_WALKED_COMMITS = 10_000;

const FLUSH_PKT = "0000";

const COMMAND_LINE = /^([0-9a-f]{40}|[0-9a-f]{64}) ([0-9a-f]{40}|[0-9a-f]{64}) ([^ \t\n\r\f\v]+)$/u;

const SHALLOW_LINE = /^shallow (?:[0-9a-f]{40}|[0-9a-f]{64})$/u;

const TREE_LINE = /^tree (?:[0-9a-f]{40}|[0-9a-f]{64})$/u;

const PARENT_LINE = /^parent ([0-9a-f]{40}|[0-9a-f]{64})$/u;

const MAX_ENTRY_BYTES = 1024 * 1024;

const MAX_INFLATED_BYTES = 16 * 1024 * 1024;

const PACK_OBJECT = {
  COMMIT: 1,
  TREE: 2,
  BLOB: 3,
  TAG: 4,
  OFS_DELTA: 6,
  REF_DELTA: 7,
} as const;

const OID_FORMAT = {
  40: { algorithm: "sha1", bytes: 20 },
  64: { algorithm: "sha256", bytes: 32 },
} as const;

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

const PUSH_REFUSAL = {
  DELETE: "delete",
  NON_FAST_FORWARD: "non-fast-forward",
} as const;

type PushRefusal = (typeof PUSH_REFUSAL)[keyof typeof PUSH_REFUSAL];

const REFUSAL_REASON = {
  [PUSH_REFUSAL.DELETE]: `${GUARDED_REF} may not be deleted`,
  [PUSH_REFUSAL.NON_FAST_FORWARD]: `${GUARDED_REF} only takes fast-forward pushes`,
} as const;

const REFUSAL_MESSAGE = {
  [PUSH_REFUSAL.DELETE]: `${PRODUCT_NAME} refused deleting ${GUARDED_REF}, which holds every pull request's pictures. Check the refspec you pushed: an empty source side deletes the branch.`,
  [PUSH_REFUSAL.NON_FAST_FORWARD]: `${PRODUCT_NAME} refused rewinding ${GUARDED_REF}, which holds every pull request's pictures. Put a pull request's pictures up with ${AGENT_TOOL.POST_PULL_REQUEST_EVIDENCE}, and show a file already on it with ${AGENT_TOOL.SHOW_MEDIA} by its repository and path; neither needs a fetch, and the branch is too large to fetch into a sandbox, whose disk it can fill.`,
} as const;

interface RefUpdate {
  readonly oldOid: string;
  readonly newOid: string;
  readonly ref: string;
}

interface PushCommands {
  readonly updates: readonly RefUpdate[];
  readonly capabilities: ReadonlySet<string>;
}

export type PushInspection =
  | { readonly kind: "forward"; readonly body: ReadableStream<Uint8Array> | null }
  | { readonly kind: "malformed" }
  | {
      readonly kind: "refused";
      readonly refusal: PushRefusal;
      readonly response: Response;
    };

class BoundedReader {
  private store = new Uint8Array(INFLATE_LOOKAHEAD_BYTES);
  private filled = 0;
  private ended = false;
  private readonly reader: ReadableStreamDefaultReader<Uint8Array>;
  private readonly limit: number;

  constructor(reader: ReadableStreamDefaultReader<Uint8Array>, limit: number) {
    this.reader = reader;
    this.limit = limit;
  }

  get done(): boolean {
    return this.ended;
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

  atLimit(): boolean {
    return this.filled >= this.limit;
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

async function readPktLines(
  source: BoundedReader,
  start: number,
): Promise<{ readonly lines: readonly string[]; readonly end: number } | undefined> {
  const lines: string[] = [];
  let offset = start;

  for (;;) {
    if (!(await source.ensure(offset + 4))) return undefined;
    const header = latin1(source.bytes().subarray(offset, offset + 4));

    if (header === FLUSH_PKT) return { lines, end: offset + 4 };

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
  const updates: RefUpdate[] = [];

  for (const record of records) {
    const ended = record.indexOf("\0");
    const matched = COMMAND_LINE.exec(ended === -1 ? record : record.slice(0, ended));

    if (matched === null) {
      if (certified) continue;

      return undefined;
    }

    const [, oldOid = "", newOid = "", ref = ""] = matched;

    updates.push({ oldOid, newOid, ref });
  }

  return updates.length === 0 ? undefined : { updates, capabilities };
}

function isZero(oid: string): boolean {
  return /^0+$/u.test(oid);
}

interface EntryHeader {
  readonly type: number;
  readonly size: number;
  readonly dataStart: number;
}

async function readEntryHeader(
  source: BoundedReader,
  start: number,
  baseBytes: number,
): Promise<EntryHeader | undefined> {
  let offset = start;

  if (!(await source.ensure(offset + 1))) return undefined;
  let byte = source.bytes()[offset++] ?? 0;
  const type = (byte >> 4) & 0x07;
  let size = byte & 0x0f;
  let shift = 4;

  while (byte & 0x80) {
    if (shift > 49 || !(await source.ensure(offset + 1))) return undefined;
    byte = source.bytes()[offset++] ?? 0;
    size += (byte & 0x7f) * 2 ** shift;
    shift += 7;
  }

  if (type === PACK_OBJECT.OFS_DELTA) {
    do {
      if (!(await source.ensure(offset + 1))) return undefined;
      byte = source.bytes()[offset++] ?? 0;
    } while (byte & 0x80);
  }

  if (type === PACK_OBJECT.REF_DELTA) offset += baseBytes;

  return { type, size, dataStart: offset };
}

const InflatedEntry = Schema.Struct({
  buffer: Schema.instanceOf(Buffer),
  engine: Schema.Struct({ bytesWritten: Schema.Number }),
});

const decodeInflated = Schema.decodeUnknownOption(InflatedEntry);

async function inflateEntry(
  source: BoundedReader,
  start: number,
  size: number,
): Promise<{ readonly content: Buffer; readonly end: number } | undefined> {
  let window = INFLATE_LOOKAHEAD_BYTES;

  for (;;) {
    await source.ensure(start + window);
    const available = source.bytes().subarray(start);

    const inflated = Result.try(() =>
      decodeInflated(inflateSync(available, { info: true, maxOutputLength: Math.max(size, 1) })),
    );

    if (Result.isSuccess(inflated)) {
      if (Option.isNone(inflated.success) || inflated.success.value.buffer.length !== size) {
        return undefined;
      }

      const { buffer, engine } = inflated.success.value;

      return { content: buffer, end: start + engine.bytesWritten };
    }

    if (source.done || source.atLimit()) return undefined;
    window *= 2;
  }
}

function commitParents(content: Buffer): readonly string[] {
  const [tree, ...rest] = content.toString("latin1").split("\n");

  if (tree === undefined || !TREE_LINE.test(tree)) return [];
  const parents: string[] = [];

  for (const line of rest) {
    const matched = PARENT_LINE.exec(line);

    if (matched?.[1] === undefined) break;
    parents.push(matched[1]);
  }

  return parents;
}

async function packCommits(
  source: BoundedReader,
  start: number,
  format: (typeof OID_FORMAT)[keyof typeof OID_FORMAT],
): Promise<ReadonlyMap<string, readonly string[]>> {
  const commits = new Map<string, readonly string[]>();
  let offset = start;

  if (!(await source.ensure(offset + 4))) return commits;

  if (latin1(source.bytes().subarray(offset, offset + 4)) !== "PACK") {
    const options = await readPktLines(source, offset);

    if (options === undefined) return commits;
    offset = options.end;
  }

  if (!(await source.ensure(offset + 12))) return commits;
  const header = Buffer.from(source.bytes().subarray(offset, offset + 12));

  if (header.toString("latin1", 0, 4) !== "PACK") return commits;
  const count = header.readUInt32BE(8);

  offset += 12;
  let inflatedBytes = 0;

  for (let index = 0; index < Math.min(count, MAX_WALKED_COMMITS); index += 1) {
    const entry = await readEntryHeader(source, offset, format.bytes);

    if (entry === undefined) return commits;

    if (entry.type === PACK_OBJECT.TREE || entry.type === PACK_OBJECT.BLOB) return commits;
    inflatedBytes += entry.size;

    if (entry.size > MAX_ENTRY_BYTES || inflatedBytes > MAX_INFLATED_BYTES) return commits;
    const inflated = await inflateEntry(source, entry.dataStart, entry.size);

    if (inflated === undefined) return commits;

    if (entry.type === PACK_OBJECT.COMMIT) {
      const oid = createHash(format.algorithm)
        .update(`commit ${inflated.content.length}\0`)
        .update(inflated.content)
        .digest("hex");

      commits.set(oid, commitParents(inflated.content));
    }

    offset = inflated.end;
  }

  return commits;
}

function descends(
  commits: ReadonlyMap<string, readonly string[]>,
  from: string,
  ancestor: string,
): boolean {
  const seen = new Set<string>();
  const pending = [from];

  while (pending.length > 0 && seen.size < MAX_WALKED_COMMITS) {
    const oid = pending.pop();

    if (oid === undefined || seen.has(oid)) continue;

    if (oid === ancestor) return true;
    seen.add(oid);
    pending.push(...(commits.get(oid) ?? []));
  }

  return false;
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

function refusalResponse(commands: PushCommands, refusal: PushRefusal): Response {
  const message = REFUSAL_MESSAGE[refusal];

  if (
    !commands.capabilities.has("report-status") &&
    !commands.capabilities.has("report-status-v2")
  ) {
    return new Response(`${message}\n`, {
      status: 403,
      headers: { "content-type": "text/plain; charset=utf-8" },
    });
  }

  const report = Buffer.concat([
    pktBytes(Buffer.from("unpack ok\n")),
    ...commands.updates.map((update) =>
      pktBytes(
        Buffer.from(
          `ng ${update.ref} ${update.ref === GUARDED_REF ? REFUSAL_REASON[refusal] : `refused with ${GUARDED_REF}`}\n`,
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
          ...sideBand(SIDE_BAND.PROGRESS, Buffer.from(`${message}\n`), band),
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

async function judge(
  source: BoundedReader,
): Promise<{ readonly commands: PushCommands; readonly refusal?: PushRefusal } | undefined> {
  const section = await readPktLines(source, 0);

  if (section === undefined) return undefined;

  if (section.lines.length === 0) return { commands: { updates: [], capabilities: new Set() } };
  const commands = parseCommands(section.lines);

  if (commands === undefined) return undefined;
  const guarded = commands.updates.filter((update) => update.ref === GUARDED_REF);

  if (guarded.some((update) => isZero(update.newOid))) {
    return { commands, refusal: PUSH_REFUSAL.DELETE };
  }

  const moves = guarded.filter(
    (update) => !isZero(update.oldOid) && !isZero(update.newOid) && update.oldOid !== update.newOid,
  );

  if (moves.length === 0) return { commands };
  const format = OID_FORMAT[commands.updates[0]?.oldOid.length === 64 ? 64 : 40];
  const commits = await packCommits(source, section.end, format);

  return moves.every((update) => descends(commits, update.newOid, update.oldOid))
    ? { commands }
    : { commands, refusal: PUSH_REFUSAL.NON_FAST_FORWARD };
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

  const verdict = await judge(new BoundedReader(reader, INSPECT_LIMIT_BYTES)).catch(
    () => undefined,
  );

  void reader.cancel().catch(() => undefined);

  if (verdict === undefined) {
    void forwarded.cancel().catch(() => undefined);

    return { kind: "malformed" };
  }

  if (verdict.refusal !== undefined) {
    void forwarded.cancel().catch(() => undefined);

    return {
      kind: "refused",
      refusal: verdict.refusal,
      response: refusalResponse(verdict.commands, verdict.refusal),
    };
  }

  return { kind: "forward", body: forwarded };
}
