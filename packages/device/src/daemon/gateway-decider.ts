import { randomBytes, timingSafeEqual } from "node:crypto";
import { createServer as createHttpServer, request as httpRequest } from "node:http";
import { connect, createServer, type Server, type Socket } from "node:net";
import { pipeline } from "node:stream";
import { GATEWAY_ENV, RUNNER_ENV, RUNNER_GATEWAY } from "@repo/agent-runner/protocol";
import { gatewayThroughHost } from "@repo/features/gateway-base-url";
import { Data, Effect, Predicate, type Scope } from "effect";
import type { SmolvmInterceptor } from "../node/smolvm/smolvm-client.js";

export const HOST_VM_GATEWAY_STAND_IN = "192.0.2.1";

const DECIDER_ADDRESS = "127.0.0.1";

const TOKEN_BYTES = 32;

const PRELUDE = {
  MAGIC: Buffer.from("SMOLMEG2"),
  TOKEN_AT: 8,
  FAMILY_AT: 72,
  PORT_AT: 73,
  ADDRESS_AT: 75,
  LENGTH_BYTES: 2,
  ADDRESS_BYTES: { 4: 4, 6: 16 },
} as const;

const PRELUDE_SHORT = {
  UNREAD: "unread",
  REFUSED: "refused",
} as const;

type PreludeShort = (typeof PRELUDE_SHORT)[keyof typeof PRELUDE_SHORT];

const DECISION = {
  DENY: 1,
  REDIRECT: 2,
} as const;

const UPSTREAM_WITHIN_MS = 10_000;

const DECIDED_WITHIN_MS = 10_000;

const HTTP_PORT = 80;

const GATEWAY_URLS = [GATEWAY_ENV.ANTHROPIC_BASE_URL, GATEWAY_ENV.OPENAI_BASE_URL] as const;

class GatewayDeciderUnbound extends Data.TaggedError("GatewayDeciderUnbound")<{
  readonly reason: string;
}> {}

interface GatewayOrigin {
  readonly authority: string;
  readonly host: string;
  readonly port: number;
}

interface Flow {
  readonly token: Buffer;
  readonly address: string;
  readonly port: number;
  readonly rest: Buffer;
}

export interface GatewayDecider {
  readonly interceptorFor: (name: string) => Effect.Effect<SmolvmInterceptor>;
  readonly envFor: (
    name: string,
    env: Readonly<Record<string, string>> | undefined,
  ) => Effect.Effect<Readonly<Record<string, string>> | undefined>;
  readonly forget: (name: string) => Effect.Effect<void>;
}

const v4Of = (bytes: Buffer) => [...bytes].join(".");

const flowOf = (bytes: Buffer): Flow | PreludeShort => {
  const magic = bytes.subarray(0, PRELUDE.MAGIC.length);

  if (!PRELUDE.MAGIC.subarray(0, magic.length).equals(magic)) return PRELUDE_SHORT.REFUSED;

  if (bytes.length <= PRELUDE.FAMILY_AT) return PRELUDE_SHORT.UNREAD;
  const family = bytes[PRELUDE.FAMILY_AT];

  if (family !== 4 && family !== 6) return PRELUDE_SHORT.REFUSED;
  const lengthAt = PRELUDE.ADDRESS_AT + PRELUDE.ADDRESS_BYTES[family];

  if (bytes.length < lengthAt + PRELUDE.LENGTH_BYTES) return PRELUDE_SHORT.UNREAD;
  const restAt = lengthAt + PRELUDE.LENGTH_BYTES + bytes.readUInt16BE(lengthAt);

  if (bytes.length < restAt) return PRELUDE_SHORT.UNREAD;

  return {
    token: bytes.subarray(PRELUDE.TOKEN_AT, PRELUDE.TOKEN_AT + TOKEN_BYTES),
    address: family === 4 ? v4Of(bytes.subarray(PRELUDE.ADDRESS_AT, lengthAt)) : "",
    port: bytes.readUInt16BE(PRELUDE.PORT_AT),
    rest: bytes.subarray(lengthAt + PRELUDE.LENGTH_BYTES),
  };
};

const originOf = (raw: string): GatewayOrigin => {
  const url = new URL(raw);

  return {
    authority: url.host,
    host: url.hostname.replace(/^\[(.*)\]$/u, "$1"),
    port: url.port === "" ? HTTP_PORT : Number(url.port),
  };
};

const standInOf = (raw: string, origin: GatewayOrigin) => {
  const url = new URL(raw);
  url.hostname = HOST_VM_GATEWAY_STAND_IN;
  url.port = String(origin.port);

  return url.href.replace(/\/$/u, raw.endsWith("/") ? "/" : "");
};

const denied = (guest: Socket) => guest.end(Buffer.of(DECISION.DENY));

const relayTo = (origin: GatewayOrigin) =>
  createHttpServer({ keepAliveTimeout: 0, requestTimeout: 0, headersTimeout: 0 }, (asked, said) => {
    const upstream = httpRequest(
      {
        agent: false,
        host: origin.host,
        port: origin.port,
        method: asked.method,
        path: asked.url,
        headers: { ...asked.headers, host: origin.authority },
      },
      (answer) => {
        said.writeHead(answer.statusCode ?? 502, answer.statusMessage, answer.headers);
        said.flushHeaders();
        pipeline(answer, said, () => undefined);
      },
    );

    upstream.on("error", () => said.destroy());
    said.once("close", () => upstream.destroy());
    asked.pipe(upstream);
  });

const redirected = (guest: Socket, origin: GatewayOrigin, opening: Buffer) => {
  const reached = connect({ host: origin.host, port: origin.port });
  reached.setTimeout(UPSTREAM_WITHIN_MS, () => {
    reached.destroy();
    denied(guest);
  });
  reached.once("error", () => denied(guest));
  reached.once("connect", () => {
    reached.destroy();
    guest.setTimeout(0);
    guest.write(Buffer.of(DECISION.REDIRECT));
    guest.unshift(opening);
    relayTo(origin).emit("connection", guest);
    guest.resume();
  });
};

const listening = (decided: (guest: Socket) => void) =>
  Effect.callback<Server, GatewayDeciderUnbound>((resume) => {
    const server = createServer({ allowHalfOpen: true }, decided);

    const unbound = (error: Error) =>
      resume(Effect.fail(new GatewayDeciderUnbound({ reason: error.message })));

    server.once("error", unbound);
    server.listen({ host: DECIDER_ADDRESS, port: 0, exclusive: true }, () => {
      server.off("error", unbound);
      server.on("error", () => undefined);
      resume(Effect.succeed(server));
    });
  });

export const gatewayDecider: Effect.Effect<GatewayDecider, GatewayDeciderUnbound, Scope.Scope> =
  Effect.gen(function* () {
    const tokens = new Map<string, Buffer>();
    const gateways = new Map<string, Map<number, GatewayOrigin>>();
    const guests = new Set<Socket>();

    const machineOf = (token: Buffer) =>
      [...tokens].find(([, held]) => timingSafeEqual(held, token))?.[0];

    const originFor = (flow: Flow) => {
      const name = machineOf(flow.token);

      if (name === undefined || flow.address !== HOST_VM_GATEWAY_STAND_IN) return undefined;

      return gateways.get(name)?.get(flow.port);
    };

    const decided = (guest: Socket) => {
      guests.add(guest);
      guest.once("close", () => guests.delete(guest));
      guest.on("error", () => undefined);
      guest.setTimeout(DECIDED_WITHIN_MS, () => guest.destroy());
      guest.once("end", () => guest.destroy());
      let held = Buffer.alloc(0);

      const read = (chunk: Buffer) => {
        held = Buffer.concat([held, chunk]);
        const flow = flowOf(held);

        if (flow === PRELUDE_SHORT.REFUSED) {
          guest.destroy();

          return;
        }

        if (flow === PRELUDE_SHORT.UNREAD) return;
        guest.removeAllListeners("end");
        guest.off("data", read);
        guest.pause();
        const origin = originFor(flow);

        if (origin === undefined) denied(guest);
        else redirected(guest, origin, flow.rest);
      };

      guest.on("data", read);
    };

    const server = yield* Effect.acquireRelease(listening(decided), (held) =>
      Effect.sync(() => {
        held.close();

        for (const guest of guests) guest.destroy();
      }),
    );

    const bound = server.address();

    const address =
      Predicate.isString(bound) || bound === null ? "" : `${DECIDER_ADDRESS}:${bound.port}`;

    const interceptorFor = (name: string) =>
      Effect.sync(() => {
        const token = tokens.get(name) ?? randomBytes(TOKEN_BYTES);
        tokens.set(name, token);

        return { address, token: token.toString("hex") };
      });

    const forget = (name: string) =>
      Effect.sync(() => {
        tokens.delete(name);
        gateways.delete(name);
      });

    const envFor = (name: string, env: Readonly<Record<string, string>> | undefined) =>
      Effect.sync(() => {
        if (env === undefined || env[RUNNER_ENV.GATEWAY] !== RUNNER_GATEWAY.HANDED) return env;

        const through = GATEWAY_URLS.flatMap((key) => {
          const raw = env[key];

          return raw !== undefined && gatewayThroughHost(raw) ? [[key, raw] as const] : [];
        });

        if (through.length === 0) return env;
        const held = gateways.get(name) ?? new Map<number, GatewayOrigin>();
        gateways.set(name, held);

        return {
          ...env,
          ...Object.fromEntries(
            through.map(([key, raw]) => {
              const origin = originOf(raw);
              held.set(origin.port, origin);

              return [key, standInOf(raw, origin)];
            }),
          ),
        };
      });

    return { interceptorFor, envFor, forget } satisfies GatewayDecider;
  });
