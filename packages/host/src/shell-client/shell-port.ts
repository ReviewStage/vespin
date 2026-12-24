import { CALL_FAULT, type CallAnswer, callAnswered } from "@repo/features";
import { type ProductEvent, productEventFromWire } from "@repo/features/analytics";
import type { HttpMethod, WireBoundaryInput } from "@repo/wire";
import { HTTP_METHOD, HTTP_STATUS, unparsedWire } from "@repo/wire";
import { type Context, Effect, Exit, Fiber, Option, Schema } from "effect";
import { type CallService, SERVICE_CALL_AS, type ServiceCallAs } from "../service-calls.js";

export interface PortEnd {
  readonly post: (message: ShellAsk | ShellSaid) => void;
  readonly onMessage: (listener: (message: WireBoundaryInput) => void) => void;
  readonly onClose: (then: () => void) => void;
}

const ASK = {
  CALL: "call",
  ABORT: "abort",
  OPEN: "open",
  EVENT: "event",
} as const;

const SAID = {
  ANSWER: "answer",
  FAILED: "failed",
  OPENED: "opened",
  WOKE: "woke",
} as const;

const headersSchema = Schema.Record(Schema.String, Schema.String);

const signedSchema = Schema.Struct({
  as: Schema.Literals(Object.values(SERVICE_CALL_AS)),
  accountId: Schema.NonEmptyString,
});

const askSchema = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal(ASK.CALL),
    id: Schema.Int,
    method: Schema.Literals(Object.values(HTTP_METHOD)),
    path: Schema.String,
    headers: headersSchema,
    body: Schema.optional(Schema.String),
    signed: Schema.optional(signedSchema),
  }),
  Schema.Struct({ kind: Schema.Literal(ASK.ABORT), id: Schema.Int }),
  Schema.Struct({ kind: Schema.Literal(ASK.OPEN), id: Schema.Int, url: Schema.String }),
  Schema.Struct({ kind: Schema.Literal(ASK.EVENT), event: Schema.Unknown }),
]);

type ShellAsk = typeof askSchema.Type;

const saidSchema = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal(SAID.ANSWER),
    id: Schema.Int,
    status: Schema.Int,
    headers: headersSchema,
    body: Schema.Uint8Array,
  }),
  Schema.Struct({ kind: Schema.Literal(SAID.FAILED), id: Schema.Int }),
  Schema.Struct({ kind: Schema.Literal(SAID.OPENED), id: Schema.Int }),
  Schema.Struct({ kind: Schema.Literal(SAID.WOKE) }),
]);

type ShellSaid = typeof saidSchema.Type;

const readAsk = Schema.decodeUnknownOption(askSchema);

const readSaid = Schema.decodeUnknownOption(saidSchema);

const AUTHORIZATION = "authorization";

const UNSENT_HEADERS: ReadonlySet<string> = new Set([AUTHORIZATION, "content-type"]);

const UNTOLD_HEADERS: ReadonlySet<string> = new Set(["set-cookie"]);

const NO_BODY_STATUSES: ReadonlySet<number> = new Set([204, 205, 304]);

const SIGNED_SEPARATOR = " ";

export function signedMark(as: ServiceCallAs, accountId: string): string {
  return `${as}${SIGNED_SEPARATOR}${accountId}`;
}

const readSigned = Schema.decodeUnknownOption(signedSchema);

function signedOf(mark: string | null): typeof signedSchema.Type | undefined {
  if (mark === null) return undefined;
  const at = mark.indexOf(SIGNED_SEPARATOR);
  const signed = readSigned({ as: mark.slice(0, at), accountId: mark.slice(at + 1) });

  if (Option.isNone(signed)) throw new TypeError("A service call carries a mark no shell signs");

  return signed.value;
}

function headersWithout(headers: Headers, left: ReadonlySet<string>): Record<string, string> {
  return Object.fromEntries([...headers].filter(([name]) => !left.has(name)));
}

export interface ShellDoors {
  readonly fetch: typeof globalThis.fetch;
  readonly openExternal: (url: string) => Promise<void>;
  readonly count: (event: ProductEvent) => void;
  readonly onWoke: (listener: () => void) => () => void;
}

interface Waiting {
  readonly said: (message: ShellSaid) => void;
  readonly failed: (error: Error) => void;
}

export function shellDoors(port: PortEnd, serviceBaseUrl: string): ShellDoors {
  const { origin } = new URL(serviceBaseUrl);
  const waiting = new Map<number, Waiting>();
  const woken = new Set<() => void>();
  let asked = 0;
  let closed = false;

  port.onMessage((message) => {
    const said = readSaid(message);

    if (Option.isNone(said)) return;

    if (said.value.kind === SAID.WOKE) {
      for (const listener of [...woken]) listener();

      return;
    }

    const asker = waiting.get(said.value.id);
    waiting.delete(said.value.id);
    asker?.said(said.value);
  });

  port.onClose(() => {
    closed = true;

    for (const asker of waiting.values()) asker.failed(new TypeError("The shell's port closed"));
    waiting.clear();
  });

  const ask = (message: (id: number) => ShellAsk, signal?: AbortSignal): Promise<ShellSaid> =>
    new Promise((resolve, reject) => {
      if (closed) {
        reject(new TypeError("The shell's port closed"));

        return;
      }

      const id = ++asked;

      const abandon = () => {
        if (!waiting.delete(id)) return;
        port.post({ kind: ASK.ABORT, id });
        reject(signal?.reason);
      };

      const settled =
        <Value>(settle: (value: Value) => void) =>
        (value: Value) => {
          signal?.removeEventListener("abort", abandon);
          settle(value);
        };

      waiting.set(id, { said: settled(resolve), failed: settled(reject) });
      signal?.addEventListener("abort", abandon, { once: true });
      port.post(message(id));
    });

  return {
    fetch: async (input, init) => {
      const request = new Request(input, init);
      const url = new URL(request.url);

      if (url.origin !== origin) {
        throw new TypeError("The shell's client reaches only its own service");
      }

      const body = request.body === null ? undefined : await request.text();
      request.signal.throwIfAborted();
      const signed = signedOf(request.headers.get(AUTHORIZATION));

      const said = await ask(
        (id) => ({
          kind: ASK.CALL,
          id,
          // SAFETY: the shell's own schema reads the method again.
          method: request.method as HttpMethod,
          path: `${url.pathname}${url.search}`,
          headers: headersWithout(request.headers, UNSENT_HEADERS),
          ...(body === undefined ? undefined : { body }),
          ...(signed === undefined ? undefined : { signed }),
        }),
        request.signal,
      );

      if (said.kind !== SAID.ANSWER) throw new TypeError("The shell's service call failed");

      return new Response(NO_BODY_STATUSES.has(said.status) ? null : new Uint8Array(said.body), {
        status: said.status,
        headers: said.headers,
      });
    },
    openExternal: async (url) => {
      const said = await ask((id) => ({ kind: ASK.OPEN, id, url }));

      if (said.kind !== SAID.OPENED) throw new Error("The shell did not open that address");
    },
    count: (event) => port.post({ kind: ASK.EVENT, event }),
    onWoke: (listener) => {
      woken.add(listener);

      return () => {
        woken.delete(listener);
      };
    },
  };
}

export interface ShellServing {
  readonly serviceBaseUrl: string;
  readonly callService: CallService;
  readonly openExternal: (url: string) => Promise<void>;
  readonly count: (event: ProductEvent) => void;
  readonly services: Context.Context<never>;
}

type Unnumbered<Said> = Said extends { readonly id: number } ? Omit<Said, "id"> : never;

type Sealed = Unnumbered<
  Extract<ShellSaid, { readonly kind: typeof SAID.ANSWER | typeof SAID.FAILED }>
>;

export interface ServedShellClient {
  readonly woke: () => void;
}

const UNSIGNED: Sealed = {
  kind: SAID.ANSWER,
  status: HTTP_STATUS.UNAUTHORIZED,
  headers: {},
  body: new Uint8Array(),
};

const sealed = (answer: CallAnswer): Effect.Effect<Sealed> =>
  callAnswered(answer)
    ? Effect.map(
        Effect.promise(() => answer.response.arrayBuffer()),
        (body) => ({
          kind: SAID.ANSWER,
          status: answer.response.status,
          headers: headersWithout(answer.response.headers, UNTOLD_HEADERS),
          body: new Uint8Array(body),
        }),
      )
    : Effect.succeed(answer.fault === CALL_FAULT.NETWORK ? { kind: SAID.FAILED } : UNSIGNED);

function opensInBrowser(url: string, serviceBaseUrl: string): boolean {
  if (!URL.canParse(url)) return false;
  const { protocol, origin } = new URL(url);

  return protocol === "https:" || origin === new URL(serviceBaseUrl).origin;
}

export function serveShellClient(port: PortEnd, serving: ShellServing): ServedShellClient {
  const { serviceBaseUrl, callService, openExternal, count, services } = serving;
  const running = new Map<number, Fiber.Fiber<unknown>>();
  let closed = false;

  const answer = (said: ShellSaid): void => {
    if (!closed) port.post(said);
  };

  port.onMessage((message) => {
    const ask = readAsk(message);

    if (closed || Option.isNone(ask)) return;

    switch (ask.value.kind) {
      case ASK.CALL: {
        const { kind: _, id, ...call } = ask.value;

        const fiber = Effect.runForkWith(services)(Effect.flatMap(callService(call), sealed));

        running.set(id, fiber);

        fiber.addObserver((exit) => {
          running.delete(id);
          answer(Exit.isSuccess(exit) ? { ...exit.value, id } : { kind: SAID.FAILED, id });
        });

        return;
      }

      case ASK.ABORT: {
        const fiber = running.get(ask.value.id);

        if (fiber !== undefined) Effect.runFork(Fiber.interrupt(fiber));

        return;
      }

      case ASK.OPEN: {
        const { id, url } = ask.value;

        const opening = opensInBrowser(url, serviceBaseUrl)
          ? openExternal(url)
          : Promise.reject(new Error("refused"));

        opening.then(
          () => answer({ kind: SAID.OPENED, id }),
          () => answer({ kind: SAID.FAILED, id }),
        );

        return;
      }

      case ASK.EVENT: {
        // SAFETY: a port hands over a structured clone, which the event's own guard reads.
        const event = productEventFromWire(unparsedWire(ask.value.event as WireBoundaryInput));

        if (event !== undefined) count(event);
      }
    }
  });

  port.onClose(() => {
    closed = true;

    for (const fiber of running.values()) Effect.runFork(Fiber.interrupt(fiber));
  });

  return { woke: () => answer({ kind: SAID.WOKE }) };
}
