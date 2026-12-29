import { LINK_ORIGIN } from "@repo/features/link-home";
import { escapeHtml, escapeHtmlText } from "@repo/features/text-escape";
import { Predicate } from "effect";

export const FAQ_SPAN = {
  TEXT: "text",
  LINK: "link",
  CODE: "code",
} as const;

export type FaqSpan =
  | { readonly kind: typeof FAQ_SPAN.TEXT; readonly text: string }
  | { readonly kind: typeof FAQ_SPAN.LINK; readonly text: string; readonly href: string }
  | { readonly kind: typeof FAQ_SPAN.CODE; readonly text: string };

export const FAQ_BLOCK = {
  PARAGRAPH: "paragraph",
  LIST: "list",
} as const;

export type FaqBlock =
  | { readonly kind: typeof FAQ_BLOCK.PARAGRAPH; readonly spans: readonly FaqSpan[] }
  | { readonly kind: typeof FAQ_BLOCK.LIST; readonly items: readonly (readonly FaqSpan[])[] };

export interface FaqEntry {
  readonly id: string;
  readonly question: string;
  readonly answer: readonly FaqBlock[];
}

type SpanInput = string | FaqSpan;

function spansOf(inputs: readonly SpanInput[]): readonly FaqSpan[] {
  return inputs.map((input) =>
    Predicate.isString(input) ? { kind: FAQ_SPAN.TEXT, text: input } : input,
  );
}

export function link(text: string, href: string): FaqSpan {
  return { kind: FAQ_SPAN.LINK, text, href };
}

export function code(text: string): FaqSpan {
  return { kind: FAQ_SPAN.CODE, text };
}

export function paragraph(...inputs: readonly SpanInput[]): FaqBlock {
  return { kind: FAQ_BLOCK.PARAGRAPH, spans: spansOf(inputs) };
}

export function list(...items: readonly (readonly SpanInput[])[]): FaqBlock {
  return { kind: FAQ_BLOCK.LIST, items: items.map(spansOf) };
}

export function absoluteHref(href: string): string {
  return href.startsWith("/") ? `${LINK_ORIGIN}${href}` : href;
}

function spanHtml(span: FaqSpan): string {
  switch (span.kind) {
    case FAQ_SPAN.TEXT:
      return escapeHtmlText(span.text);
    case FAQ_SPAN.CODE:
      return `<code>${escapeHtmlText(span.text)}</code>`;
    case FAQ_SPAN.LINK:
      return `<a href="${escapeHtml(absoluteHref(span.href))}">${escapeHtmlText(span.text)}</a>`;
  }
}

function spansHtml(spans: readonly FaqSpan[]): string {
  return spans.map(spanHtml).join("");
}

export function faqAnswerHtml(entry: FaqEntry): string {
  return entry.answer
    .map((block) =>
      block.kind === FAQ_BLOCK.PARAGRAPH
        ? `<p>${spansHtml(block.spans)}</p>`
        : `<ul>${block.items.map((item) => `<li>${spansHtml(item)}</li>`).join("")}</ul>`,
    )
    .join("");
}

export function faqLinks(entries: readonly FaqEntry[]): readonly string[] {
  return entries.flatMap((entry) =>
    entry.answer.flatMap((block) =>
      (block.kind === FAQ_BLOCK.PARAGRAPH ? [block.spans] : block.items).flatMap((spans) =>
        spans.flatMap((span) => (span.kind === FAQ_SPAN.LINK ? [span.href] : [])),
      ),
    ),
  );
}

export function faqStructuredData(entries: readonly FaqEntry[]): string {
  const page = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    "@id": `${LINK_ORIGIN}/#faq`,
    url: `${LINK_ORIGIN}/`,
    mainEntity: entries.map((entry) => ({
      "@type": "Question",
      "@id": `${LINK_ORIGIN}/#${entry.id}`,
      name: entry.question,
      acceptedAnswer: { "@type": "Answer", text: faqAnswerHtml(entry) },
    })),
  };

  return JSON.stringify(page).replaceAll("<", "\\u003c");
}
