import type { SpanAttributes } from "@sentry/core";
import { Option, Schema } from "effect";

const TAP_CATEGORY = { TOUCH: "touch", RAGE_TAP: "ui.multiClick" } as const;

const TAP_CATEGORIES: ReadonlySet<string | undefined> = new Set(Object.values(TAP_CATEGORY));

const TOUCH_MESSAGE = "Touch event within element: ";

const UNNAMED_COMPONENT = "unnamed";

const TouchedPathSchema = Schema.Array(
  Schema.Struct({
    name: Schema.optional(Schema.String),
    element: Schema.optional(Schema.String),
    file: Schema.optional(Schema.String),
  }),
);

type TouchedPath = typeof TouchedPathSchema.Type;

const decodeTouchedPath = Schema.decodeUnknownOption(TouchedPathSchema);

interface BreadcrumbText {
  readonly category?: string;
  readonly message?: string;
  readonly data?: { readonly path?: unknown; readonly node?: unknown };
}

interface SpanRouteKeys {
  readonly data?: SpanAttributes;
}

interface TransactionRouteKeys {
  readonly contexts?: { readonly trace?: SpanRouteKeys };
  readonly spans?: readonly SpanRouteKeys[];
}

function touchedName(path: TouchedPath): string {
  const touched = path.find(({ name }) => name !== undefined);

  if (touched?.name === undefined) return UNNAMED_COMPONENT;

  return touched.file === undefined ? touched.name : `${touched.name} (${touched.file})`;
}

function spanWithoutRouteKeys<Span extends SpanRouteKeys>(span: Span): Span {
  if (span.data === undefined) return span;
  const { "route.key": _key, "previous_route.key": _previousKey, ...data } = span.data;

  return { ...span, data };
}

export function tapWithoutWords<Crumb extends BreadcrumbText>(breadcrumb: Crumb): Crumb {
  if (!TAP_CATEGORIES.has(breadcrumb.category)) return breadcrumb;
  const { node: _node, path, ...data } = breadcrumb.data ?? {};
  const touched = Option.getOrElse(decodeTouchedPath(path), (): TouchedPath => []);
  const name = touchedName(touched);

  return {
    ...breadcrumb,
    message: breadcrumb.category === TAP_CATEGORY.TOUCH ? `${TOUCH_MESSAGE}${name}` : name,
    data: { ...data, path: touched },
  };
}

export function transactionWithoutRouteKeys<Transaction extends TransactionRouteKeys>(
  transaction: Transaction,
): Transaction {
  const { contexts, spans } = transaction;

  return {
    ...transaction,
    ...(contexts?.trace
      ? { contexts: { ...contexts, trace: spanWithoutRouteKeys(contexts.trace) } }
      : undefined),
    ...(spans ? { spans: spans.map(spanWithoutRouteKeys) } : undefined),
  };
}
