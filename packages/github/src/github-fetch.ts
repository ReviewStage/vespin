import type { Context } from "effect";
import { Effect, Schema, Stream } from "effect";
import * as HttpBody from "effect/http/HttpBody";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";

const CONDITIONAL = {
  KEPT_PER_IDENTITY: 256,
  LARGEST_BODY: 512 * 1024,
} as const;

const STATUS = { OK: 200, NO_CONTENT: 204, NOT_MODIFIED: 304 } as const;

const BODILESS_STATUSES: ReadonlySet<number> = new Set([STATUS.NO_CONTENT, STATUS.NOT_MODIFIED]);

const HttpMethod = Schema.Literals(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]);

const RATE_HEADER_PREFIX = "x-ratelimit-";

interface KeptAnswer {
  readonly etag: string | undefined;
  readonly lastModified: string | undefined;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: ArrayBuffer;
}

export type Kept = Map<string, KeptAnswer>;

interface Answer {
  readonly headers: Readonly<Record<string, string>>;
  readonly body: ArrayBuffer;
}

type Bounded =
  | { readonly whole: true; readonly body: ArrayBuffer }
  | { readonly whole: false; readonly body: ReadableStream<Uint8Array> };

function header(headers: Readonly<Record<string, string>>, name: string): string | undefined {
  return headers[name];
}

function recall(kept: Kept, url: string): KeptAnswer | undefined {
  const answer = kept.get(url);

  if (answer === undefined) return undefined;
  kept.delete(url);
  kept.set(url, answer);

  return answer;
}

function keep(kept: Kept, url: string, answer: Answer): void {
  const etag = header(answer.headers, "etag");
  const lastModified = header(answer.headers, "last-modified");

  if (etag === undefined && lastModified === undefined) return;
  kept.delete(url);
  kept.set(url, { etag, lastModified, headers: answer.headers, body: answer.body });

  for (const oldest of kept.keys()) {
    if (kept.size <= CONDITIONAL.KEPT_PER_IDENTITY) break;
    kept.delete(oldest);
  }
}

function at(response: Response, url: string): Response {
  Object.defineProperty(response, "url", { value: url });

  return response;
}

function fromKept(answer: KeptAnswer, confirmed: Readonly<Record<string, string>>): Response {
  const headers = new globalThis.Headers(answer.headers);

  for (const [name, value] of Object.entries(confirmed)) {
    if (name.startsWith(RATE_HEADER_PREFIX) || name === "date") headers.set(name, value);
  }

  return new Response(answer.body.slice(0), { status: STATUS.OK, headers });
}

async function readUpTo(body: ReadableStream<Uint8Array>, bound: number): Promise<Bounded> {
  const reader = body.getReader();
  const read: Uint8Array[] = [];
  let total = 0;

  while (total <= bound) {
    const next = await reader.read();

    if (next.done) {
      const whole = new Uint8Array(total);
      let at = 0;

      for (const chunk of read) {
        whole.set(chunk, at);
        at += chunk.byteLength;
      }

      return { whole: true, body: whole.buffer };
    }

    read.push(next.value);
    total += next.value.byteLength;
  }

  const rest = new ReadableStream<Uint8Array>({
    start: (controller) => {
      for (const chunk of read) controller.enqueue(chunk);
    },
    pull: async (controller) => {
      const next = await reader.read();

      if (next.done) controller.close();
      else controller.enqueue(next.value);
    },
    cancel: (reason) => reader.cancel(reason),
  });

  return { whole: false, body: rest };
}

function bodyOf(init: RequestInit, headers: Headers): HttpBody.HttpBody {
  return init.body === undefined || init.body === null
    ? HttpBody.empty
    : HttpBody.raw(init.body, { contentType: headers.get("content-type") ?? undefined });
}

export function githubFetch(
  client: HttpClient.HttpClient,
  context: Context.Context<never>,
  kept: Kept,
): (input: string | URL, init?: RequestInit) => Promise<Response> {
  const following = HttpClient.followRedirects(client);
  const run = Effect.runPromiseWith(context);

  return async (input, init = {}) => {
    const url = input.toString();
    const method = Schema.decodeUnknownSync(HttpMethod)(init.method ?? "GET");
    const headers = new globalThis.Headers(init.headers);
    const known = method === "GET" ? recall(kept, url) : undefined;

    if (known?.etag !== undefined && !headers.has("if-none-match")) {
      headers.set("if-none-match", known.etag);
    } else if (known?.lastModified !== undefined && !headers.has("if-modified-since")) {
      headers.set("if-modified-since", known.lastModified);
    }

    const request = HttpClientRequest.make(method)(url, {
      headers: Object.fromEntries(headers),
      body: bodyOf(init, headers),
    });

    const response = await run(
      following.execute(request),
      init.signal === null || init.signal === undefined ? undefined : { signal: init.signal },
    );

    const { status } = response;
    const answered = response.headers;

    if (status === STATUS.NOT_MODIFIED && known !== undefined) {
      return at(fromKept(known, answered), url);
    }

    if (BODILESS_STATUSES.has(status)) {
      return at(new Response(null, { status, headers: answered }), url);
    }

    const body = Stream.toReadableStreamWith(response.stream, context);

    const keepable =
      method === "GET" &&
      status === STATUS.OK &&
      (header(answered, "etag") !== undefined || header(answered, "last-modified") !== undefined);

    if (!keepable) return at(new Response(body, { status, headers: answered }), url);
    const bounded = await readUpTo(body, CONDITIONAL.LARGEST_BODY);

    if (bounded.whole) keep(kept, url, { headers: answered, body: bounded.body });

    return at(new Response(bounded.body, { status, headers: answered }), url);
  };
}
