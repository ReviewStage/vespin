import { repositoryParts } from "@repo/wire";
import { Data, Effect, Option, Predicate, Result, Stream } from "effect";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import { type GitHubBearer, readStream } from "./github-app.js";

const ARCHIVE_BOUNDS = {
  MAX_ARCHIVE_BYTES: 256 * 1024 * 1024,
  MAX_UNPACKED_BYTES: 1024 * 1024 * 1024,
  MAX_KEPT_BYTES: 16 * 1024 * 1024,
  MAX_LISTED_FILES: 100_000,
} as const;

const CODELOAD = "https://codeload.github.com";

const TAR_BLOCK = 512;

const TAR_TYPE = {
  FILE: "0",
  FILE_OLD: "\0",
  PAX_ENTRY: "x",
  PAX_GLOBAL: "g",
} as const;

const PAX_COMMIT = "comment";

const PAX_PATH = "path";

const COMMIT_SHA = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/u;

export const ARCHIVE_UNREAD = {
  NOT_FOUND: "not-found",
  TOO_LARGE: "too-large",
  UNANSWERED: "unanswered",
} as const;

type ArchiveUnreadReason = (typeof ARCHIVE_UNREAD)[keyof typeof ARCHIVE_UNREAD];

export class ArchiveUnread extends Data.TaggedError("ArchiveUnread")<{
  readonly reason: ArchiveUnreadReason;
}> {}

export const ARCHIVE_PICK = {
  SKIP: "skip",
  SIZE: "size",
  BYTES: "bytes",
} as const;

export type ArchivePick = (typeof ARCHIVE_PICK)[keyof typeof ARCHIVE_PICK];

interface ArchiveFile {
  readonly size: number;
  readonly bytes?: Uint8Array;
}

export interface RepositoryArchive {
  readonly sha: string;
  readonly files: ReadonlyMap<string, ArchiveFile>;
}

function field(header: Uint8Array, offset: number, length: number): string {
  const bytes = header.subarray(offset, offset + length);
  const end = bytes.indexOf(0);

  return new TextDecoder().decode(end === -1 ? bytes : bytes.subarray(0, end));
}

function paxRecords(body: Uint8Array): ReadonlyMap<string, string> {
  const records = new Map<string, string>();
  const decoder = new TextDecoder();
  let at = 0;

  while (at < body.length) {
    const space = body.indexOf(0x20, at);
    const length = Number(decoder.decode(body.subarray(at, space)));

    if (space === -1 || !Number.isInteger(length) || length <= 0) break;
    const record = decoder.decode(body.subarray(space + 1, at + length - 1));
    const equals = record.indexOf("=");

    if (equals > 0) records.set(record.slice(0, equals), record.slice(equals + 1));
    at += length;
  }

  return records;
}

function byteQueue() {
  const chunks: Uint8Array[] = [];
  let head = 0;
  let held = 0;

  const shed = (count: number, into: Uint8Array | undefined) => {
    let at = 0;

    while (at < count) {
      const first = chunks[0];

      if (first === undefined) break;
      const piece = first.subarray(head, head + count - at);
      into?.set(piece, at);
      at += piece.length;
      head += piece.length;

      if (head === first.length) {
        chunks.shift();
        head = 0;
      }
    }

    held -= at;

    return at;
  };

  return {
    held: () => held,
    push: (chunk: Uint8Array) => {
      if (chunk.length === 0) return;
      chunks.push(chunk);
      held += chunk.length;
    },
    take: (count: number) => {
      const taken = new Uint8Array(count);
      shed(count, taken);

      return taken;
    },
    drop: (count: number) => shed(count, undefined),
  };
}

const TAR_STEP = {
  HEADER: "header",
  META: "meta",
  KEEP: "keep",
  SKIP: "skip",
  END: "end",
} as const;

type TarStep =
  | { readonly kind: typeof TAR_STEP.HEADER }
  | { readonly kind: typeof TAR_STEP.META; readonly type: string; readonly size: number }
  | { readonly kind: typeof TAR_STEP.KEEP; readonly path: string; readonly size: number }
  | { readonly kind: typeof TAR_STEP.SKIP; readonly left: number }
  | { readonly kind: typeof TAR_STEP.END };

const AT_HEADER: TarStep = { kind: TAR_STEP.HEADER };

function padded(size: number): number {
  return Math.ceil(size / TAR_BLOCK) * TAR_BLOCK;
}

function tarReader(pick: (path: string) => ArchivePick) {
  const queue = byteQueue();
  const files = new Map<string, ArchiveFile>();
  let step: TarStep = AT_HEADER;
  let sha: string | undefined;
  let longPath: string | undefined;
  let kept = 0;
  let unpacked = 0;

  const entered = (header: Uint8Array): Result.Result<TarStep, ArchiveUnreadReason> => {
    if (header.every((byte) => byte === 0)) return Result.succeed({ kind: TAR_STEP.END });
    const size = Number.parseInt(field(header, 124, 12).trim() || "0", 8);

    if (!Number.isSafeInteger(size) || size < 0) return Result.fail(ARCHIVE_UNREAD.UNANSWERED);
    const type = String.fromCharCode(header[156] ?? 0);

    if (type === TAR_TYPE.PAX_GLOBAL || type === TAR_TYPE.PAX_ENTRY) {
      return Result.succeed({ kind: TAR_STEP.META, type, size });
    }

    const prefix = field(header, 345, 155);
    const path = longPath ?? (prefix === "" ? "" : `${prefix}/`) + field(header, 0, 100);
    const top = path.indexOf("/");
    longPath = undefined;

    const picked =
      (type === TAR_TYPE.FILE || type === TAR_TYPE.FILE_OLD) && top !== -1
        ? pick(path.slice(top + 1))
        : ARCHIVE_PICK.SKIP;

    if (picked !== ARCHIVE_PICK.SKIP && files.size >= ARCHIVE_BOUNDS.MAX_LISTED_FILES) {
      return Result.fail(ARCHIVE_UNREAD.TOO_LARGE);
    }

    if (picked === ARCHIVE_PICK.SIZE) files.set(path.slice(top + 1), { size });

    if (picked !== ARCHIVE_PICK.BYTES)
      return Result.succeed({ kind: TAR_STEP.SKIP, left: padded(size) });
    kept += size;

    return kept > ARCHIVE_BOUNDS.MAX_KEPT_BYTES
      ? Result.fail(ARCHIVE_UNREAD.TOO_LARGE)
      : Result.succeed({ kind: TAR_STEP.KEEP, path: path.slice(top + 1), size });
  };

  const advanced = (): Result.Result<TarStep, ArchiveUnreadReason> | undefined => {
    switch (step.kind) {
      case TAR_STEP.HEADER:
        return queue.held() < TAR_BLOCK ? undefined : entered(queue.take(TAR_BLOCK));
      case TAR_STEP.META: {
        if (queue.held() < padded(step.size)) return undefined;

        const records = paxRecords(queue.take(padded(step.size)).subarray(0, step.size));

        if (step.type === TAR_TYPE.PAX_GLOBAL) sha = records.get(PAX_COMMIT) ?? sha;
        else longPath = records.get(PAX_PATH);

        return Result.succeed(AT_HEADER);
      }

      case TAR_STEP.KEEP: {
        if (queue.held() < padded(step.size)) return undefined;

        files.set(step.path, {
          size: step.size,
          bytes: queue.take(padded(step.size)).subarray(0, step.size),
        });

        return Result.succeed(AT_HEADER);
      }

      case TAR_STEP.SKIP: {
        const left = step.left - queue.drop(step.left);

        if (left === 0) return Result.succeed(AT_HEADER);

        return left === step.left ? undefined : Result.succeed({ ...step, left });
      }

      case TAR_STEP.END:
        queue.drop(queue.held());

        return undefined;
    }
  };

  return {
    push: (chunk: Uint8Array): ArchiveUnreadReason | undefined => {
      unpacked += chunk.length;

      if (unpacked > ARCHIVE_BOUNDS.MAX_UNPACKED_BYTES) return ARCHIVE_UNREAD.TOO_LARGE;
      queue.push(chunk);

      for (;;) {
        const next = advanced();

        if (next === undefined) return undefined;

        if (Result.isFailure(next)) return next.failure;
        step = next.success;
      }
    },
    read: (): Option.Option<RepositoryArchive> =>
      sha !== undefined && COMMIT_SHA.test(sha) ? Option.some({ sha, files }) : Option.none(),
  };
}

function boundedBody<E>(body: Stream.Stream<Uint8Array, E>) {
  return body.pipe(
    Stream.mapAccum(
      () => 0,
      (seen, chunk: Uint8Array) => [seen + chunk.length, [{ chunk, total: seen + chunk.length }]],
    ),
    Stream.mapEffect(({ chunk, total }) =>
      total > ARCHIVE_BOUNDS.MAX_ARCHIVE_BYTES
        ? Effect.fail(new ArchiveUnread({ reason: ARCHIVE_UNREAD.TOO_LARGE }))
        : Effect.succeed<BufferSource>(new Uint8Array(chunk)),
    ),
  );
}

function gunzipped(body: Stream.Stream<BufferSource, ArchiveUnread>) {
  return Stream.fromReadableStream({
    evaluate: () => Stream.toReadableStream(body).pipeThrough(new DecompressionStream("gzip")),
    onError: (error) =>
      error instanceof ArchiveUnread
        ? error
        : new ArchiveUnread({ reason: ARCHIVE_UNREAD.UNANSWERED }),
  });
}

function refPath(ref: string): string {
  return ref.split("/").map(encodeURIComponent).join("/");
}

function publicArchive(fullName: string, ref: string) {
  return Effect.gen(function* () {
    const client = yield* HttpClient.HttpClient;

    const response = yield* client.execute(
      HttpClientRequest.get(`${CODELOAD}/${fullName}/tar.gz/${refPath(ref)}`),
    );

    if (response.status === 404)
      return yield* new ArchiveUnread({ reason: ARCHIVE_UNREAD.NOT_FOUND });

    if (response.status !== 200) {
      yield* Effect.logWarning(`An archive was not served: GitHub answered ${response.status}`);

      return yield* new ArchiveUnread({ reason: ARCHIVE_UNREAD.UNANSWERED });
    }

    return Stream.mapError(
      response.stream,
      () => new ArchiveUnread({ reason: ARCHIVE_UNREAD.UNANSWERED }),
    );
  });
}

function privateArchive(bearer: GitHubBearer, fullName: string, ref: string) {
  return bearer.client
    .request("GET /repos/{owner}/{repo}/tarball/{ref}", {
      ...repositoryParts(fullName),
      ref,
      parseSuccessResponseBody: false,
    })
    .pipe(
      Effect.catchTag("GitHubNotFound", () =>
        Effect.fail(new ArchiveUnread({ reason: ARCHIVE_UNREAD.NOT_FOUND })),
      ),
      Effect.flatMap(readStream),
      Effect.map((body) =>
        Stream.fromReadableStream({
          evaluate: () => body,
          onError: () => new ArchiveUnread({ reason: ARCHIVE_UNREAD.UNANSWERED }),
        }).pipe(Stream.filter(Predicate.isUint8Array)),
      ),
    );
}

export function readRepositoryArchive(
  repository: { readonly fullName: string; readonly public: boolean },
  bearer: GitHubBearer | null,
  ref: string,
  pick: (path: string) => ArchivePick,
): Effect.Effect<RepositoryArchive, ArchiveUnread, HttpClient.HttpClient> {
  const unread = (reason: ArchiveUnreadReason) => new ArchiveUnread({ reason });

  const body =
    repository.public || bearer === null
      ? publicArchive(repository.fullName, ref)
      : privateArchive(bearer, repository.fullName, ref);

  const read = Effect.scoped(
    Effect.gen(function* () {
      const reader = tarReader(pick);

      yield* Stream.runForEach(gunzipped(boundedBody(yield* body)), (chunk) => {
        const refused = reader.push(chunk);

        return refused === undefined ? Effect.void : Effect.fail(unread(refused));
      });

      const archive = reader.read();

      if (Option.isNone(archive)) {
        yield* Effect.logWarning("An archive named no commit");

        return yield* unread(ARCHIVE_UNREAD.UNANSWERED);
      }

      return archive.value;
    }),
  );

  return read.pipe(
    Effect.catch((failure) =>
      failure instanceof ArchiveUnread
        ? Effect.fail(failure)
        : Effect.andThen(
            Effect.logWarning(`An archive was not read: ${failure._tag}`),
            Effect.fail(unread(ARCHIVE_UNREAD.UNANSWERED)),
          ),
    ),
  );
}
