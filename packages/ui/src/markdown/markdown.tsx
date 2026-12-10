import { plainWords } from "@repo/features/plain-words";
import { Predicate } from "effect";
import { lazy, memo, useState } from "react";
import type {
  AllowedTags,
  Components,
  ExtraProps,
  StreamdownProps,
  UrlTransform,
} from "streamdown";
import { LANDED_FAILURE, LazyBoundary } from "../components/lazy-boundary/lazy-boundary.js";
import { markdownClass } from "./markdown-class.js";
import type * as Drawn from "./markdown-drawn.js";
import type { MarkdownTaskBox, MarkdownTaskTick } from "./markdown-tasks.js";

export type {
  MarkdownTaskBox,
  MarkdownTaskTick,
  TaskBoxItem,
  TaskBoxOrdinal,
} from "./markdown-tasks.js";

export { TaskBox } from "./markdown-tasks.js";

export const MARKDOWN_LOOK = {
  NOTE: "note",
  TRANSCRIPT: "transcript",
  TRANSCRIPT_LINE: "transcript-line",
  DOCUMENT: "document",
  INLINE: "inline",
} as const;

type MarkdownLook = (typeof MARKDOWN_LOOK)[keyof typeof MARKDOWN_LOOK];

export type MarkdownComponents = Components;

export type MarkdownNodeProps = ExtraProps;

export type MarkdownSteps = NonNullable<StreamdownProps["rehypePlugins"]>;

type MarkdownStep = MarkdownSteps[number];

function stepMark(name: string): MarkdownStep {
  const mark = () => {
    throw new Error(`The ${name} step reached a processor before the drawn markdown resolved it`);
  };

  Object.defineProperty(mark, "name", { value: name });

  return mark;
}

interface MarkdownStepMarks {
  readonly TRANSCRIPT_REMARK: MarkdownStep;
  readonly LINE_BREAKS: MarkdownStep;
  readonly HTML_PARSE: MarkdownStep;
  readonly HTML_SANITIZE: MarkdownStep;
  readonly HTML_HARDEN: MarkdownStep;
}

export const MARKDOWN_STEP: MarkdownStepMarks = {
  TRANSCRIPT_REMARK: stepMark("transcriptRemark"),
  LINE_BREAKS: stepMark("lineBreaks"),
  HTML_PARSE: stepMark("htmlParse"),
  HTML_SANITIZE: stepMark("htmlSanitize"),
  HTML_HARDEN: stepMark("htmlHarden"),
};

const stepSerials = new WeakMap<WeakKey, number>();
let nextStepSerial = 0;

const keyedSteps = new WeakMap<object, MarkdownStep>();

function serialOf(value: WeakKey): number {
  const held = stepSerials.get(value);

  if (held !== undefined) return held;
  nextStepSerial += 1;
  stepSerials.set(value, nextStepSerial);

  return nextStepSerial;
}

export function markdownStep<Values extends readonly unknown[], Tree>(
  step: (...values: Values) => (tree: Tree) => void,
  ...values: Values
): MarkdownStep {
  let keyed = keyedSteps.get(step);

  if (keyed === undefined) {
    const attach = <Serials,>(_serials: Serials, ...attached: Values) => step(...attached);
    Object.defineProperty(attach, "name", { value: step.name });
    // SAFETY: a unified attacher takes its options and answers a transformer, which `step` does.
    keyed = attach as MarkdownStep;
    keyedSteps.set(step, keyed);
  }

  const serials = values.map((value) =>
    Predicate.isObjectOrArray(value) || Predicate.isFunction(value) ? serialOf(value) : value,
  );

  // SAFETY: a step's tuple is the step, then the options it is attached with.
  return [keyed, { serials }, ...values] as MarkdownStep;
}

export interface MarkdownProps {
  words: string;
  look: MarkdownLook;
  className?: string | undefined;
  streaming?: boolean | undefined;
  components?: Components | undefined;
  remarkPlugins?: MarkdownSteps | undefined;
  rehypePlugins?: MarkdownSteps | undefined;
  allowedTags?: AllowedTags | undefined;
  literalTagContent?: string[] | undefined;
  urlTransform?: UrlTransform | undefined;
  normalizeHtmlIndentation?: boolean | undefined;
  taskBox?: MarkdownTaskBox | undefined;
  taskTick?: MarkdownTaskTick | undefined;
}

let landed: typeof Drawn | undefined;
let landing: Promise<typeof Drawn> | undefined;

function landDrawn(): Promise<typeof Drawn> {
  landing ??= import("./markdown-drawn.js").then(
    (drawn) => {
      landed = drawn;

      return drawn;
    },
    (cause: unknown) => {
      landing = undefined;

      throw cause;
    },
  );

  return landing;
}

const landedDrawn = (): typeof Drawn | undefined => landed;

export const markdownLoaded = (): boolean => landed !== undefined;

export function loadMarkdown(): Promise<void> {
  return landDrawn().then(
    () => undefined,
    () => undefined,
  );
}

const LazyDrawn = lazy(() => landDrawn().then((drawn) => ({ default: drawn.MarkdownDrawn })));

function WordsBeforeMarkdown({ words, look, className }: MarkdownProps): React.JSX.Element {
  if (look === MARKDOWN_LOOK.INLINE || look === MARKDOWN_LOOK.TRANSCRIPT_LINE) {
    return <span className={className}>{plainWords(words)}</span>;
  }

  return (
    <div className={markdownClass(className)}>
      <p>{plainWords(words)}</p>
    </div>
  );
}

export const Markdown = memo(function Markdown(props: MarkdownProps): React.JSX.Element {
  const [drawn] = useState(landedDrawn);

  if (drawn !== undefined) return <drawn.MarkdownDrawn {...props} />;

  return (
    <LazyBoundary
      fallback={<WordsBeforeMarkdown {...props} />}
      loaded={markdownLoaded}
      landedFailure={LANDED_FAILURE.PASSED_UP}
    >
      <LazyDrawn {...props} />
    </LazyBoundary>
  );
});
