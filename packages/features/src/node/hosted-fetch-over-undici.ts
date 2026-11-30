/**
 * hosted-fetch-over-undici.ts -- the fetch a Node process's calls to the service go out on: one warm HTTP/2 connection per origin, every call multiplexed on it, moved to a new one at once where the old may be dead.
 *
 * Node's own fetch speaks HTTP/1.1 on a socket a call, keeps an idle one
 * four seconds, and opens another for each call made while the held reads
 * hold the rest, so a call made as a tab opens mostly paid a TCP and TLS
 * handshake, and a large answer TCP's slow start on a cold connection.
 * Here every call to an origin that speaks HTTP/2 shares one connection the
 * held reads keep warm, up to as many streams at once as the origin allows,
 * so a call costs one round trip and a burst never queues behind the holds;
 * an origin that speaks only HTTP/1.1, as behind a proxy that reads TLS, is
 * spoken to as Node's own fetch does, a socket a call.
 *
 * Note that it is undici's own fetch over undici 8, not Node's: Node's
 * bundles undici 7, whose HTTP/2 holds a connection to one stream at a time
 * unless it is told to pipeline, which would pipeline HTTP/1.1 behind the
 * holds too, and which fails every stream open on a connection an edge
 * drains with a GOAWAY, those the frame said it would answer among them.
 * Undici 8 caps HTTP/2 by the origin's own stream limit alone and finishes a
 * drained connection's streams as the frame says.
 *
 * One connection is what every call then waits on, so a connection that
 * died without a word, as one does across a Mac's sleep or a change of
 * network, would hold every call until a timeout: on a wake, or as the
 * network comes back from offline (`networkSaid`), `reconnect` moves every
 * later call to a new connection and fails those on the old one as dropped,
 * and the reads among them are asked again at once on the new (`RETRIED`),
 * as they never got an answer; a write is not, since its caller reads a
 * failed write itself and sends it again under its key.
 *
 * Each call's span says whether it went out on a connection already used
 * and on which protocol (`CONNECTION_ATTRIBUTE`), read from the socket the
 * call's headers were sent on, never from the call itself, so no address,
 * header, or credential reaches it.
 */

import { AsyncLocalStorage } from "node:async_hooks";
import diagnostics from "node:diagnostics_channel";
import { Option, Predicate, Schema } from "effect";
import type { Agent, Dispatcher, RetryHandler } from "undici";

/** Undici, as it is loaded on the first call rather than as the process starts. */
type Undici = typeof import("undici");

/** The calls asked again where `reconnect` dropped their connection under them: the reads, which change nothing the second time. */
const RETRIED: RetryHandler.RetryOptions = {
  methods: ["GET", "HEAD"],
  /** Only a dropped connection; a status the service answered is the caller's to read. */
  errorCodes: ["UND_ERR_SOCKET", "ECONNRESET", "EPIPE"],
  statusCodes: [],
  maxRetries: 2,
  minTimeout: 0,
  timeoutFactor: 1,
};

/** What a call's span says of the connection it went out on, by the attribute names OpenTelemetry's conventions give them. */
const CONNECTION_ATTRIBUTE = {
  /** The HTTP version the connection speaks: `2` or `1.1`. */
  PROTOCOL_VERSION: "network.protocol.version",
  /** Whether the call went out on a connection an earlier call had already opened. */
  REUSED: "http.connection.reused",
} as const;

/** The protocol a connection negotiated, by its ALPN name. */
const ALPN_HTTP2 = "h2";

/** The diagnostics channel undici names each call's headers on, with the socket they were sent on. */
const SEND_HEADERS_CHANNEL = "undici:client:sendHeaders";

/** What a span is told of a connection: its attributes by name. */
interface AttributedSpan {
  readonly setAttribute: (key: string, value: string | boolean) => void;
}

/** The connection one call went out on: the HTTP version it speaks, and whether an earlier call had already sent on it. */
export interface CallConnection {
  readonly protocolVersion: number;
  readonly reused: boolean;
}

/** Where a call asks to be told the connection it went out on, which its fetch fills as the call is answered (`withConnectionSlot`). */
export interface ConnectionSlot {
  connection?: CallConnection;
}

/** The fetch a process's calls to the service go out on, and its connection's care. */
export interface HostedFetch {
  /** The fetch every call goes out on. */
  readonly fetch: typeof globalThis.fetch;
  /** Moves every later call to a new connection and fails those on the old one as dropped, which the reads among them ask again on the new: what a wake asks, when the connection may have died in the sleep. */
  readonly reconnect: () => void;
  /**
   * What the machine's network says, as it changes: the connection is
   * replaced (`reconnect`) only as the network comes back from offline, and
   * never as the service answers again while the network stood, since that
   * answer is still arriving on the very connection.
   */
  readonly networkSaid: (online: boolean) => void;
  /** Closes the connections, failing nothing still open. */
  readonly close: () => Promise<void>;
}

/** The fetch over undici once it is loaded, and its connection's care. */
interface Transport {
  readonly fetch: typeof globalThis.fetch;
  readonly replace: () => void;
  readonly close: () => Promise<void>;
}

/**
 * The fetch over `undici`: every call through a dispatcher that hands it to
 * the connection standing, HTTP/2 where the origin speaks it, and can
 * replace it, the reads failed by a replacement asked again (`RETRIED`).
 */
function transportOver(undici: Undici, connect: Agent.Options["connect"]): Transport {
  const open = () =>
    new undici.Agent({ allowH2: true, ...(connect === undefined ? undefined : { connect }) });

  /** The dispatcher every call goes out through. */
  class ReplaceableDispatcher extends undici.Dispatcher {
    #current = open();

    override dispatch(
      options: Dispatcher.DispatchOptions,
      handler: Dispatcher.DispatchHandler,
    ): boolean {
      return this.#current.dispatch(options, handler);
    }

    /** A new connection for every later call, and the old one's calls failed as dropped. */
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

  /**
   * One call's way to the connection standing, which names its slot to each
   * request undici makes of it as it makes it, its retries among them, since
   * the retries go back through it.
   */
  class SlottedDispatcher extends undici.Dispatcher {
    readonly #slot: ConnectionSlot;

    constructor(slot: ConnectionSlot) {
      super();
      this.#slot = slot;
    }

    override dispatch(
      options: Dispatcher.DispatchOptions,
      handler: Dispatcher.DispatchHandler,
    ): boolean {
      return dispatchingFor(this.#slot, () => connections.dispatch(options, handler));
    }

    override close(): Promise<void> {
      return Promise.resolve();
    }

    override destroy(): Promise<void> {
      return Promise.resolve();
    }
  }

  const connections = new ReplaceableDispatcher();
  const retried = undici.interceptors.retry(RETRIED);
  const unslotted = connections.compose(retried);

  // Note that the HTTP client hands a URL and plain options, never a `Request`, whose own options would be lost here.
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const url = input instanceof Request ? input.url : input;
    const slot = slotOf(init);

    const dispatcher =
      slot === undefined ? unslotted : new SlottedDispatcher(slot).compose(retried);

    // SAFETY: undici's fetch takes the WHATWG options Node's own does, which the DOM's types name apart only by their body and header types.
    const options = { ...(init as Parameters<Undici["fetch"]>[1]), dispatcher };
    const answered: object = await undici.fetch(url, options);

    // SAFETY: undici's fetch answers a WHATWG `Response`, which its own types name apart from the DOM's.
    return answered as Response;
  };

  return { fetch, replace: () => connections.replace(), close: () => connections.close() };
}

/**
 * The fetch a process's calls to the service go out on. `connect` is what
 * a connection's TLS is opened with where it is not the platform's own, as
 * a test's server with a certificate of its own asks.
 *
 * Note that undici is loaded on the first call, not as the module is,
 * because loading it takes about a tenth of a second, which a process that
 * starts with this would otherwise spend before it draws anything.
 */
export function hostedFetchOverUndici(connect?: Agent.Options["connect"]): HostedFetch {
  let loaded: Promise<Transport> | undefined;

  const transport = () => {
    loaded ??= import("undici").then((undici) => transportOver(undici, connect));

    return loaded;
  };

  // Note that before the first call there is no connection to replace.
  const reconnect = () => void loaded?.then((standing) => standing.replace());
  // Whether the network last said it was online; it is until it says otherwise.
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

/** What each call's span is told of its connection, by the call undici sent it as. */
const connectionsOfCalls = new WeakMap<
  object,
  { readonly protocol: string; readonly reused: boolean }
>();

/** The sockets a call has already gone out on. */
const socketsUsed = new WeakSet<object>();

/** What undici names as each call's headers are sent: the call, and the socket it went out on. */
const sentHeadersSchema = Schema.Struct({
  request: Schema.declare(Predicate.isObject),
  socket: Schema.declare(Predicate.isObject),
});

const decodeSentHeaders = Schema.decodeUnknownOption(sentHeadersSchema);

/** A socket that negotiated HTTP/2. */
const speaksHttp2 = Schema.is(Schema.Struct({ alpnProtocol: Schema.Literal(ALPN_HTTP2) }));

/** The diagnostics channel undici names each request on as it makes it, inside the dispatch that asked for it. */
const CREATE_CHANNEL = "undici:request:create";

/**
 * The slot of the call whose dispatch is making requests now, which undici
 * makes within the dispatch, or later in its async context where a pool
 * queues it (`QueuedRequest`'s `runInAsyncScope`).
 */
const dispatching = new AsyncLocalStorage<ConnectionSlot>();

/** `dispatch` run as `slot`'s call's, so each request undici makes of it is named that slot. */
function dispatchingFor<A>(slot: ConnectionSlot, dispatch: () => A): A {
  return dispatching.run(slot, dispatch);
}

/** The slot each request undici made fills, by the request, for the requests of a call that asked to be told its connection. */
const slotsOfRequests = new WeakMap<object, ConnectionSlot>();

const decodeCreated = Schema.decodeUnknownOption(
  Schema.Struct({ request: Schema.declare(Predicate.isObject) }),
);

/** Names each request undici makes to the slot of the call dispatching it, where that call asked to be told its connection. */
const noteCreated: diagnostics.ChannelListener = (message) => {
  const created = decodeCreated(message);
  const slot = dispatching.getStore();

  if (slot === undefined || Option.isNone(created)) return;
  slotsOfRequests.set(created.value.request, slot);
};

/** The key a call's options carry the token of its slot under, which survives the options being spread on their way to the fetch. */
const CONNECTION_SLOT = Symbol("@repo/features/node/connection-slot");

/** The slots handed out, by the token their call's options carry. */
const slotsByToken = new WeakMap<object, ConnectionSlot>();

/** Options that carry a slot's token. */
const decodeSlotted = Schema.decodeUnknownOption(
  Schema.Struct({ [CONNECTION_SLOT]: Schema.declare(Predicate.isObject) }),
);

/** The slot a call's options carry, where `withConnectionSlot` gave them one. */
function slotOf(init: RequestInit | undefined): ConnectionSlot | undefined {
  const slotted = decodeSlotted(init);

  return Option.isSome(slotted) ? slotsByToken.get(slotted.value[CONNECTION_SLOT]) : undefined;
}

/** Notes, as each call's headers are sent, the socket it went out on: its protocol and whether an earlier call used it. */
const noteSentHeaders: diagnostics.ChannelListener = (message) => {
  const sent = decodeSentHeaders(message);

  if (Option.isNone(sent)) return;
  const { request, socket } = sent.value;
  const reused = socketsUsed.has(socket);
  socketsUsed.add(socket);
  const protocolVersion = speaksHttp2(socket) ? 2 : 1.1;
  connectionsOfCalls.set(request, { protocol: speaksHttp2(socket) ? "2" : "1.1", reused });
  // Note that a request a retry made in its place says over what the one before it said, so the call is told the connection it was answered on.
  const slot = slotsOfRequests.get(request);

  if (slot !== undefined) slot.connection = { protocolVersion, reused };
};

/**
 * Hears which connection each call goes out on, for `spanWithConnection` to
 * say and a call's slot to be told, until the answer it returns is run.
 */
export function followConnections(): () => void {
  diagnostics.subscribe(CREATE_CHANNEL, noteCreated);
  diagnostics.subscribe(SEND_HEADERS_CHANNEL, noteSentHeaders);

  return () => {
    diagnostics.unsubscribe(CREATE_CHANNEL, noteCreated);
    diagnostics.unsubscribe(SEND_HEADERS_CHANNEL, noteSentHeaders);
  };
}

/**
 * `init` asking that the call made with it be told, in `slot`, the
 * connection it went out on, as the socket its own request's headers were
 * sent on says, the last of them where it was asked again; the call's slot
 * stays empty where nothing heard which connection it went out on
 * (`followConnections`). Note that a slot is filled from its own call's
 * requests alone, so another call to the same path, a read asked in the
 * place of one let go among them, never fills or empties it.
 */
export function withConnectionSlot(
  init: RequestInit | undefined,
  slot: ConnectionSlot,
): RequestInit {
  const token = {};
  slotsByToken.set(token, slot);

  // Note that the token rides under a key of its own, which a fetch's options keep as they are spread and no fetch reads.
  const asked: RequestInit & { readonly [CONNECTION_SLOT]: object } = {
    ...init,
    [CONNECTION_SLOT]: token,
  };

  return asked;
}

/** Tells a call's span the connection it went out on, as `followConnections` heard it; nothing where it heard none. */
export function spanWithConnection(span: AttributedSpan, info: { readonly request: object }): void {
  const connection = connectionsOfCalls.get(info.request);

  if (connection === undefined) return;
  span.setAttribute(CONNECTION_ATTRIBUTE.PROTOCOL_VERSION, connection.protocol);
  span.setAttribute(CONNECTION_ATTRIBUTE.REUSED, connection.reused);
}
