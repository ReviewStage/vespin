import "./polyfills-core.js";
import "@formatjs/intl-datetimeformat/polyfill.js";
import "@formatjs/intl-datetimeformat/locale-data/en.js";
import "@formatjs/intl-datetimeformat/add-all-tz.js";
import type { DateTimeFormatConstructor as FormatJsDateTimeFormat } from "@formatjs/intl-datetimeformat";
import type { WireValue } from "@repo/wire";
import * as Predicate from "effect/Predicate";
import { fetch as streamingFetch } from "expo/fetch";
import { getCalendars } from "expo-localization";

const deviceZone = getCalendars()[0]?.timeZone;

if (deviceZone && "polyfilled" in Intl.DateTimeFormat) {
  try {
    // SAFETY: a polyfilled `Intl.DateTimeFormat` is FormatJS's, which adds `__setDefaultTimeZone`.
    (Intl.DateTimeFormat as FormatJsDateTimeFormat).__setDefaultTimeZone(deviceZone);
  } catch {}
}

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
