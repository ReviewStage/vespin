import { AsyncLocalStorage } from "node:async_hooks";
import { Clock, Context, Effect, Exit, Option, type Tracer } from "effect";

const REQUEST_SPAN = "web/sandboxProviderRequest";

const ID_SEGMENT = "{id}";

const NAMED_SEGMENT = /^[a-z][a-z-]*$/u;

const COLLECTIONS = new Set([
  "machines",
  "operations",
  "snapshots",
  "templates",
  "ports",
  "activity-leases",
  "connections",
  "gpu-queue",
  "sandboxes",
  "sessions",
  "commands",
  "volumes",
]);

const SPAN_ATTRIBUTE = {
  METHOD: "http.request.method",
  PATH: "url.path",
  STATUS: "http.response.status_code",
} as const;

interface ProviderRequestReading {
  readonly path: string;
  readonly body: unknown;
}

interface ProviderFetchOptions {
  readonly readsBody?: (path: string) => boolean;
  readonly attributesOf?: (reading: ProviderRequestReading) => Readonly<Record<string, string>>;
}

type RequestEnd = (attributes: Readonly<Record<string, string | number>>, failed: boolean) => void;

type RequestStart = (method: string, path: string) => RequestEnd;

const requestStarts = new AsyncLocalStorage<RequestStart>();

function pathTemplateOf(pathname: string): string {
  const segments = pathname.split("/");

  return segments
    .map((segment, at) =>
      segment === "" ||
      (NAMED_SEGMENT.test(segment) && !COLLECTIONS.has(segments[at - 1] ?? "")) ||
      at === 1
        ? segment
        : ID_SEGMENT,
    )
    .join("/");
}

function requestOf(input: RequestInfo | URL, init: RequestInit | undefined) {
  const url = input instanceof Request ? new URL(input.url) : new URL(String(input));
  const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();

  return { method, path: pathTemplateOf(url.pathname) };
}

async function bodyAttributes(
  response: Response,
  path: string,
  options: ProviderFetchOptions,
): Promise<Readonly<Record<string, string>>> {
  if (options.attributesOf === undefined || options.readsBody?.(path) !== true) return {};

  try {
    return options.attributesOf({ path, body: await response.clone().json() });
  } catch {
    return {};
  }
}

export function providerFetch(
  fetched: typeof fetch,
  options: ProviderFetchOptions = {},
): typeof fetch {
  return async (input, init) => {
    const start = requestStarts.getStore();

    if (start === undefined) return fetched(input, init);
    const { method, path } = requestOf(input, init);
    const end = start(method, path);

    try {
      const response = await fetched(input, init);
      end(
        {
          [SPAN_ATTRIBUTE.STATUS]: response.status,
          ...(await bodyAttributes(response, path, options)),
        },
        response.status >= 500,
      );

      return response;
    } catch (failure) {
      end({}, true);
      throw failure;
    }
  };
}

function requestStartOn(
  tracer: Tracer.Tracer,
  parent: Tracer.Span,
  clock: Clock.Clock,
): RequestStart {
  return (method, path) => {
    const span = tracer.span({
      name: REQUEST_SPAN,
      parent: Option.some(parent),
      annotations: Context.empty(),
      links: [],
      startTime: clock.currentTimeNanosUnsafe(),
      kind: "client",
      root: false,
      sampled: parent.sampled,
    });

    span.attribute(SPAN_ATTRIBUTE.METHOD, method);
    span.attribute(SPAN_ATTRIBUTE.PATH, path);

    return (attributes, failed) => {
      for (const [key, value] of Object.entries(attributes)) span.attribute(key, value);
      span.end(clock.currentTimeNanosUnsafe(), failed ? Exit.fail(path) : Exit.void);
    };
  };
}

export const providerRequestsTraced: Effect.Effect<<A>(run: () => Promise<A>) => Promise<A>> =
  Effect.gen(function* () {
    const parent = yield* Effect.option(Effect.currentSpan);

    if (Option.isNone(parent) || !parent.value.sampled) return (run) => run();
    const start = requestStartOn(yield* Effect.tracer, parent.value, yield* Clock.Clock);

    return (run) => requestStarts.run(start, run);
  });
