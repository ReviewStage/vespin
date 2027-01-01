import type { Attachment, Contexts, Primitive } from "@sentry/core";
import { Array as Arr, Predicate } from "effect";
import {
  isAddressAttribute,
  REDACTED,
  scrubbedAttributes,
  scrubbedUrl,
} from "./sentry-addresses.js";

interface BreadcrumbText {
  readonly message?: string;
  readonly data?: { readonly url?: unknown };
}

interface EventText {
  readonly message?: string;
  readonly request?: { readonly url?: string };
  readonly exception?: { readonly values?: readonly { readonly value?: string }[] };
}

interface MinidumpEvent {
  readonly tags?: { readonly [key: string]: Primitive };
  readonly contexts?: Contexts;
}

interface MinidumpHint {
  readonly attachments?: readonly Pick<Attachment, "attachmentType">[];
}

interface TransactionSpanText {
  readonly description?: string;
  readonly data?: object;
}

interface TransactionText {
  readonly contexts?: { readonly trace?: { readonly data?: object } };
  readonly spans?: readonly TransactionSpanText[];
}

interface SpanText {
  readonly name: string;
  readonly attributes: object;
}

type IgnoredSpan = string | { readonly attributes: Readonly<Record<string, string>> };

const BEARER_PARAMETERS = [
  "access_token",
  "vercel-blob-delegation",
  "vercel-blob-signature",
] as const;

const MINIDUMP = {
  ATTACHMENT_TYPE: "event.minidump",
  UNKNOWN_PROCESS: "unknown",
} as const;

const STARTING_ADDRESS_ATTRIBUTES = ["url.full", "http.url", "url"] as const;

const ELEMENT_WORDS = /\[(?:aria-label|name|title|alt)=".*$/su;

function elementWithoutWords(element: string): string {
  return element.replace(ELEMENT_WORDS, "");
}

function namesAccessToken(texts: readonly unknown[]): boolean {
  return texts.some(
    (text) =>
      Predicate.isString(text) && BEARER_PARAMETERS.some((parameter) => text.includes(parameter)),
  );
}

function attributeWithoutAccessToken([name, value]: [string, unknown]): [string, unknown] {
  if (isAddressAttribute(name)) return [name, value];

  if (Arr.isArray(value))
    return [name, value.map((item) => (namesAccessToken([item]) ? REDACTED : item))];

  if (namesAccessToken([value])) return [name, REDACTED];

  return [name, Predicate.isString(value) ? elementWithoutWords(value) : value];
}

const SCHEME_SEPARATOR = "://";

const SCHEME_CHARACTER = /^[a-z0-9+.-]$/i;
const SCHEME_START = /^[a-z]$/i;

function schemeStart(word: string, separatorAt: number): number {
  let at = separatorAt;

  while (at > 0 && SCHEME_CHARACTER.test(word.charAt(at - 1))) at--;

  while (at < separatorAt && !SCHEME_START.test(word.charAt(at))) at++;

  return at === separatorAt ? -1 : at;
}

function urlStarts(word: string): number[] {
  const starts: number[] = [];
  let separatorAt = word.indexOf(SCHEME_SEPARATOR);

  while (separatorAt !== -1) {
    const start = schemeStart(word, separatorAt);

    if (start !== -1) starts.push(start);
    separatorAt = word.indexOf(SCHEME_SEPARATOR, separatorAt + SCHEME_SEPARATOR.length);
  }

  return starts;
}

function scrubbedWord(word: string): string {
  const starts = urlStarts(word);

  if (starts.length === 0) return word.startsWith("/") ? scrubbedUrl(word) : word;
  const urls = starts.map((start, index) => scrubbedUrl(word.slice(start, starts[index + 1])));

  return `${word.slice(0, starts[0])}${urls.join("")}`;
}

function nameWithoutAccessToken(name: string): string {
  if (namesAccessToken([name])) return REDACTED;

  return name.split(" ").map(scrubbedWord).join(" ");
}

function carriesAccessToken(breadcrumb: BreadcrumbText): boolean {
  return namesAccessToken([breadcrumb.message, breadcrumb.data?.url]);
}

export function withoutAccessTokens<Crumb extends BreadcrumbText>(breadcrumb: Crumb): Crumb | null {
  if (carriesAccessToken(breadcrumb)) return null;

  return breadcrumb.message === undefined
    ? breadcrumb
    : { ...breadcrumb, message: elementWithoutWords(breadcrumb.message) };
}

export function eventWithoutAccessTokens<Event extends EventText>(event: Event): Event | null {
  const exceptions = event.exception?.values ?? [];
  const texts = [event.message, event.request?.url, ...exceptions.map((caught) => caught.value)];

  return namesAccessToken(texts) ? null : event;
}

function hasMinidumpAttachment(hint: MinidumpHint | undefined): boolean {
  return (
    hint?.attachments?.some(
      (attachment) => attachment.attachmentType === MINIDUMP.ATTACHMENT_TYPE,
    ) ?? false
  );
}

function isForeignChildMinidump(event: MinidumpEvent, hint: MinidumpHint | undefined): boolean {
  if (!hasMinidumpAttachment(hint)) return false;

  if (event.tags?.["event.process"] !== MINIDUMP.UNKNOWN_PROCESS) return false;
  const electron = event.contexts?.["electron"];

  return electron?.["crashpad.process_type"] === undefined && electron?.["details"] === undefined;
}

export function withoutForeignMinidump<Event extends MinidumpEvent>(
  event: Event | null,
  hint?: MinidumpHint,
): Event | null {
  if (event === null) return null;

  return isForeignChildMinidump(event, hint) ? null : event;
}

export const SPANS_NAMING_ACCESS_TOKENS: IgnoredSpan[] = BEARER_PARAMETERS.flatMap((parameter) => [
  parameter,
  ...STARTING_ADDRESS_ATTRIBUTES.map((name) => ({ attributes: { [name]: parameter } })),
]);

function attributesWithoutAccessTokens<Attributes extends object>(
  attributes: Attributes,
): Attributes {
  const scrubbed = Object.entries(scrubbedAttributes(attributes));

  // SAFETY: each attribute keeps its name, and a value is replaced only by a string, as Sentry's own attributes allow.
  return Object.fromEntries(scrubbed.map(attributeWithoutAccessToken)) as Attributes;
}

export function spanWithoutAccessTokens<Span extends SpanText>(span: Span): Span {
  return {
    ...span,
    name: nameWithoutAccessToken(span.name),
    attributes: attributesWithoutAccessTokens(span.attributes),
  };
}

export function transactionWithoutAccessTokens<Transaction extends TransactionText>(
  transaction: Transaction,
): Transaction {
  const { contexts, spans } = transaction;
  const trace = contexts?.trace;

  return {
    ...transaction,
    ...(trace?.data && {
      contexts: {
        ...contexts,
        trace: { ...trace, data: attributesWithoutAccessTokens(trace.data) },
      },
    }),
    ...(spans && {
      spans: spans.map((span) => ({
        ...span,
        ...(span.description !== undefined && {
          description: nameWithoutAccessToken(span.description),
        }),
        ...(span.data && { data: attributesWithoutAccessTokens(span.data) }),
      })),
    }),
  };
}
