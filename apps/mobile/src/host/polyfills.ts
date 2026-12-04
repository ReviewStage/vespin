import { Predicate } from "effect";
import "@formatjs/intl-getcanonicallocales/polyfill.js";
import "@formatjs/intl-locale/polyfill.js";
import "@formatjs/intl-pluralrules/polyfill.js";
import "@formatjs/intl-pluralrules/locale-data/en.js";
import "@formatjs/intl-numberformat/polyfill.js";
import "@formatjs/intl-numberformat/locale-data/en.js";
import "@formatjs/intl-datetimeformat/polyfill.js";
import "@formatjs/intl-datetimeformat/locale-data/en.js";
import "@formatjs/intl-datetimeformat/add-all-tz.js";
import "@formatjs/intl-listformat/polyfill.js";
import "@formatjs/intl-listformat/locale-data/en.js";
import type { DateTimeFormatConstructor as FormatJsDateTimeFormat } from "@formatjs/intl-datetimeformat";
import type { WireValue } from "@repo/wire";
import { fetch as streamingFetch } from "expo/fetch";
import { CryptoDigestAlgorithm, digest, getRandomValues, randomUUID } from "expo-crypto";
import { getCalendars } from "expo-localization";

const deviceZone = getCalendars()[0]?.timeZone;

if (deviceZone && "polyfilled" in Intl.DateTimeFormat) {
  try {
    // SAFETY: a polyfilled `Intl.DateTimeFormat` is FormatJS's, which adds `__setDefaultTimeZone`.
    (Intl.DateTimeFormat as FormatJsDateTimeFormat).__setDefaultTimeZone(deviceZone);
  } catch {}
}

if (!("Segmenter" in Intl)) {
  Object.defineProperty(Intl, "Segmenter", {
    configurable: true,
    get: () => {
      require("@formatjs/intl-segmenter/polyfill-force.js");

      return Intl.Segmenter;
    },
  });
}

const DIGEST_ALGORITHM: ReadonlyMap<string, CryptoDigestAlgorithm> = new Map([
  ["SHA-1", CryptoDigestAlgorithm.SHA1],
  ["SHA-256", CryptoDigestAlgorithm.SHA256],
  ["SHA-384", CryptoDigestAlgorithm.SHA384],
  ["SHA-512", CryptoDigestAlgorithm.SHA512],
]);

function algorithmNamed(algorithm: AlgorithmIdentifier): CryptoDigestAlgorithm {
  const name = Predicate.isString(algorithm) ? algorithm : algorithm.name;
  const named = DIGEST_ALGORITHM.get(name.toUpperCase());

  if (named === undefined) throw new Error(`Unrecognized digest algorithm: ${name}`);

  return named;
}

if (globalThis.crypto === undefined) {
  const subtle: Pick<SubtleCrypto, "digest"> = {
    digest: (algorithm, data) => digest(algorithmNamed(algorithm), data),
  };

  // SAFETY: the host calls `getRandomValues`, `randomUUID`, and `subtle.digest` alone of `Crypto`.
  globalThis.crypto = { getRandomValues, randomUUID, subtle } as Crypto;
}

function indexWithin(length: number, index: number): number | undefined {
  const at = index < 0 ? length + index : index;

  return at >= 0 && at < length ? at : undefined;
}

if (!Predicate.isFunction(Array.prototype.toSorted)) {
  const copying = {
    toSorted<Item>(this: readonly Item[], compare?: (a: Item, b: Item) => number) {
      return [...this].sort(compare);
    },
    toReversed() {
      return [...this].reverse();
    },
    toSpliced(start: number, deleteCount?: number, ...items: unknown[]) {
      const copy = [...this];

      if (deleteCount === undefined) copy.splice(start);
      else copy.splice(start, deleteCount, ...items);

      return copy;
    },
    with<Item>(this: readonly Item[], index: number, value: Item) {
      const at = indexWithin(this.length, index);

      if (at === undefined) throw new RangeError(`Invalid index : ${index}`);
      const copy = [...this];
      copy[at] = value;

      return copy;
    },
  } satisfies Record<string, (this: readonly unknown[], ...args: never[]) => unknown[]>;

  for (const [name, method] of Object.entries(copying)) {
    Object.defineProperty(Array.prototype, name, {
      value: method,
      writable: true,
      configurable: true,
    });
  }
}

// SAFETY: the two are read-only in the lib's declaration and absent in the runtime; this writes them once.
const symbols = Symbol as Record<"dispose" | "asyncDispose", symbol | undefined>;

symbols.dispose ??= Symbol.for("Symbol.dispose");

symbols.asyncDispose ??= Symbol.for("Symbol.asyncDispose");

async function readWhole(stream: ReadableStream<Uint8Array>): Promise<Uint8Array<ArrayBuffer>> {
  const chunks: Uint8Array[] = [];
  const reader = stream.getReader();

  for (let read = await reader.read(); !read.done; read = await reader.read()) {
    chunks.push(read.value);
  }

  const whole = new Uint8Array(chunks.reduce((length, chunk) => length + chunk.length, 0));
  let at = 0;

  for (const chunk of chunks) {
    whole.set(chunk, at);
    at += chunk.length;
  }

  return whole;
}

const PlatformResponse = globalThis.Response;

class StreamingResponse extends PlatformResponse {
  readonly #stream: ReadableStream<Uint8Array<ArrayBuffer>> | undefined;
  readonly #words: string | undefined;

  constructor(body?: BodyInit | null, init?: ResponseInit) {
    // SAFETY: whatwg-fetch and React Native hand a stream of bytes, each chunk a Uint8Array over an ArrayBuffer.
    const stream =
      body instanceof ReadableStream
        ? (body as ReadableStream<Uint8Array<ArrayBuffer>>)
        : undefined;

    super(stream === undefined ? body : null, init);
    this.#stream = stream;
    this.#words = Predicate.isString(body) ? body : undefined;
  }

  override get body(): ReadableStream<Uint8Array<ArrayBuffer>> | null {
    if (this.#stream !== undefined) return this.#stream;
    const words = this.#words;

    const whole = () =>
      words === undefined
        ? super.arrayBuffer().then((bytes) => new Uint8Array(bytes))
        : Promise.resolve(new TextEncoder().encode(words));

    return new ReadableStream<Uint8Array<ArrayBuffer>>({
      start: async (controller) => {
        controller.enqueue(await whole());
        controller.close();
      },
    });
  }

  override async arrayBuffer(): Promise<ArrayBuffer> {
    if (this.#stream === undefined) return super.arrayBuffer();
    const whole = await readWhole(this.#stream);

    return whole.buffer.slice(whole.byteOffset, whole.byteOffset + whole.byteLength);
  }

  override async text(): Promise<string> {
    if (this.#stream === undefined) return super.text();

    return new TextDecoder().decode(await readWhole(this.#stream));
  }

  override async json(): Promise<WireValue> {
    return JSON.parse(await this.text());
  }
}

// SAFETY: the subclass answers every member of `Response` the host and Effect read, and its constructor takes the platform's arguments.
globalThis.Response = StreamingResponse as typeof Response;

// SAFETY: Expo's `fetch` takes the web's arguments and answers a `Response`; its declaration names its own narrower input and answer types.
globalThis.fetch = streamingFetch as typeof globalThis.fetch;
