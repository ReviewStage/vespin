import diagnostics from "node:diagnostics_channel";
import { Option, Predicate, Schema } from "effect";
import type { Agent, Dispatcher, RetryHandler } from "undici";

type Undici = typeof import("undici");

const RETRIED: RetryHandler.RetryOptions = {
  methods: ["GET", "HEAD"],
  errorCodes: ["UND_ERR_SOCKET", "ECONNRESET", "EPIPE"],
  statusCodes: [],
  maxRetries: 2,
  minTimeout: 0,
  timeoutFactor: 1,
};

const CONNECTION_ATTRIBUTE = {
  PROTOCOL_VERSION: "network.protocol.version",
  REUSED: "http.connection.reused",
} as const;

const ALPN_HTTP2 = "h2";

const SEND_HEADERS_CHANNEL = "undici:client:sendHeaders";

interface AttributedSpan {
  readonly setAttribute: (key: string, value: string | boolean) => void;
}

export interface HostedFetch {
  readonly fetch: typeof globalThis.fetch;
  readonly reconnect: () => void;
  readonly networkSaid: (online: boolean) => void;
  readonly close: () => Promise<void>;
}

interface Transport {
  readonly fetch: typeof globalThis.fetch;
  readonly replace: () => void;
  readonly close: () => Promise<void>;
}

function transportOver(undici: Undici, connect: Agent.Options["connect"]): Transport {
  const open = () =>
    new undici.Agent({ allowH2: true, ...(connect === undefined ? undefined : { connect }) });

  class ReplaceableDispatcher extends undici.Dispatcher {
    #current = open();

    override dispatch(
      options: Dispatcher.DispatchOptions,
      handler: Dispatcher.DispatchHandler,
    ): boolean {
      return this.#current.dispatch(options, handler);
    }

    replace(): void {
      const old = this.#current;
      this.#current = open();
      void old
        .destroy(new undici.errors.SocketError("the connection was replaced"))
        .catch(() => undefined);
    }

    override close(): Promise<void> {
      return this.#current.close();
    }

    override destroy(): Promise<void> {
      return this.#current.destroy();
    }
  }

  const connections = new ReplaceableDispatcher();
  const dispatcher = connections.compose(undici.interceptors.retry(RETRIED));

  const fetch: typeof globalThis.fetch = async (input, init) => {
    const url = input instanceof Request ? input.url : input;
    // SAFETY: undici's fetch takes the WHATWG options Node's own does, which the DOM's types name apart only by their body and header types.
    const options = { ...(init as Parameters<Undici["fetch"]>[1]), dispatcher };
    const answered: object = await undici.fetch(url, options);

    // SAFETY: undici's fetch answers a WHATWG `Response`, which its own types name apart from the DOM's.
    return answered as Response;
  };

  return { fetch, replace: () => connections.replace(), close: () => connections.close() };
}

export function hostedFetchOverUndici(connect?: Agent.Options["connect"]): HostedFetch {
  let loaded: Promise<Transport> | undefined;

  const transport = () => {
    loaded ??= import("undici").then((undici) => transportOver(undici, connect));

    return loaded;
  };

  const reconnect = () => void loaded?.then((standing) => standing.replace());
  let online = true;

  return {
    fetch: async (input, init) => (await transport()).fetch(input, init),
    reconnect,
    networkSaid: (now) => {
      if (now && !online) reconnect();
      online = now;
    },
    close: async () => {
      await (await loaded)?.close();
    },
  };
}

const connectionsOfCalls = new WeakMap<
  object,
  { readonly protocol: string; readonly reused: boolean }
>();

const socketsUsed = new WeakSet<object>();

const sentHeadersSchema = Schema.Struct({
  request: Schema.declare(Predicate.isObject),
  socket: Schema.declare(Predicate.isObject),
});

const decodeSentHeaders = Schema.decodeUnknownOption(sentHeadersSchema);

const speaksHttp2 = Schema.is(Schema.Struct({ alpnProtocol: Schema.Literal(ALPN_HTTP2) }));

const noteSentHeaders: diagnostics.ChannelListener = (message) => {
  const sent = decodeSentHeaders(message);

  if (Option.isNone(sent)) return;
  const { request, socket } = sent.value;
  const reused = socketsUsed.has(socket);
  socketsUsed.add(socket);
  connectionsOfCalls.set(request, { protocol: speaksHttp2(socket) ? "2" : "1.1", reused });
};

export function followConnections(): () => void {
  diagnostics.subscribe(SEND_HEADERS_CHANNEL, noteSentHeaders);

  return () => diagnostics.unsubscribe(SEND_HEADERS_CHANNEL, noteSentHeaders);
}

export function spanWithConnection(span: AttributedSpan, info: { readonly request: object }): void {
  const connection = connectionsOfCalls.get(info.request);

  if (connection === undefined) return;
  span.setAttribute(CONNECTION_ATTRIBUTE.PROTOCOL_VERSION, connection.protocol);
  span.setAttribute(CONNECTION_ATTRIBUTE.REUSED, connection.reused);
}
