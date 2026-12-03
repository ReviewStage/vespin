import { markdownTooDeep } from "@repo/features/markdown-nesting";
import { Predicate } from "effect";
import type { Element, ElementContent, Root } from "hast";
import type { Root as MarkdownRoot, PhrasingContent, RootContent } from "mdast";
import { memo, type ReactNode, useMemo, useRef } from "react";
import remarkGfm from "remark-gfm";
import {
  type AllowedTags,
  Block,
  type Components,
  defaultRehypePlugins,
  defaultRemarkPlugins,
  type ExtraProps,
  Streamdown,
  type StreamdownProps,
  type UrlTransform,
} from "streamdown";
import { cn } from "../cn.js";
import { FileText } from "../components/file-text/file-text.js";
import { INLINE_REF_FIT, InlineRefFitScope } from "../components/inline-ref/inline-ref-fit.js";
import { QUOTE_CLASS } from "../quote-face.js";
import { alertKindOf, alertQuotes, MarkdownAlert } from "./markdown-alerts.js";
import { MARKDOWN_CLASS, markdownClass } from "./markdown-class.js";
import {
  type MarkdownTaskBox,
  type MarkdownTaskTick,
  orderedTaskInput,
  placeTaskItems,
  readTaskInput,
  TaskBox,
  type TaskWrite,
  taskInput,
} from "./markdown-tasks.js";
import { keepMarkdownTrees } from "./markdown-trees.js";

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

function streamdownStep(name: "raw" | "sanitize" | "harden"): MarkdownStep {
  const step = defaultRehypePlugins[name];

  if (step === undefined) throw new Error(`Streamdown holds no ${name} step`);

  return step;
}

const REFUSED_LINK_LOOK = { TEXT_ONLY: "text-only" } as const;

function hardenStep(): MarkdownStep {
  // SAFETY: Streamdown's harden step is the hardening and the options it is attached with.
  const [harden, options] = streamdownStep("harden") as [unknown, object];

  // SAFETY: a step's tuple is the step, then the options it is attached with.
  return [harden, { ...options, linkBlockPolicy: REFUSED_LINK_LOOK.TEXT_ONLY }] as MarkdownStep;
}

export const TRANSCRIPT_REMARK_STEPS: MarkdownSteps = Object.values(defaultRemarkPlugins);

interface MarkdownHtmlSteps {
  readonly PARSE: MarkdownStep;
  readonly SANITIZE: MarkdownStep;
  readonly HARDEN: MarkdownStep;
}

export const MARKDOWN_HTML_STEP: MarkdownHtmlSteps = {
  PARSE: streamdownStep("raw"),
  SANITIZE: streamdownStep("sanitize"),
  HARDEN: hardenStep(),
} as const;

interface SanitizeSchema {
  readonly tagNames?: readonly string[] | null | undefined;
  readonly attributes?: Readonly<Record<string, readonly unknown[]>> | null | undefined;
}

function transcriptHtmlSteps(allowedTags: AllowedTags | undefined): MarkdownSteps {
  if (allowedTags === undefined || Object.keys(allowedTags).length === 0) {
    return Object.values(MARKDOWN_HTML_STEP);
  }

  // SAFETY: Streamdown's sanitize step is the sanitizer and the schema it is attached with.
  const [sanitize, schema] = MARKDOWN_HTML_STEP.SANITIZE as [unknown, SanitizeSchema];

  const kept: SanitizeSchema = {
    ...schema,
    tagNames: [...(schema.tagNames ?? []), ...Object.keys(allowedTags)],
    attributes: { ...schema.attributes, ...allowedTags },
  };

  // SAFETY: a step's tuple is the step, then the options it is attached with.
  return [MARKDOWN_HTML_STEP.PARSE, [sanitize, kept] as MarkdownStep, MARKDOWN_HTML_STEP.HARDEN];
}

const NOTE_REMARK_STEPS: MarkdownSteps = [[remarkGfm, { singleTilde: false }]];

function heading(level: number, children: ReactNode): React.JSX.Element {
  return (
    <p className={MARKDOWN_CLASS.HEADING} data-level={level}>
      {children}
    </p>
  );
}

const FLOW_COMPONENTS: Components = {
  h1: ({ children }) => heading(1, children),
  h2: ({ children }) => heading(2, children),
  h3: ({ children }) => heading(3, children),
  h4: ({ children }) => heading(4, children),
  h5: ({ children }) => heading(5, children),
  h6: ({ children }) => heading(6, children),
  blockquote: ({ children, node }) => {
    const alert = alertKindOf(node);

    return alert === undefined ? (
      <blockquote className={QUOTE_CLASS}>{children}</blockquote>
    ) : (
      <MarkdownAlert kind={alert}>{children}</MarkdownAlert>
    );
  },
  hr: () => <hr />,
  ul: ({ children }) => <ul>{children}</ul>,
  ol: ({ children, start }) => <ol start={start}>{children}</ol>,
  li: ({ children, className }) => <li className={className}>{children}</li>,
  strong: ({ children }) => <strong>{children}</strong>,
};

const NOTE_COMPONENTS: Components = {
  ...FLOW_COMPONENTS,
  img: ({ alt }) => <>{alt ?? ""}</>,
};

const NO_WRITE: TaskWrite = { run: () => undefined, asked: undefined };

const untickable: MarkdownTaskBox = ({ label, checked }) => (
  <TaskBox label={label} checked={checked} write={NO_WRITE} />
);

const untickableOrdinal: MarkdownTaskTick = ({ label, checked }) => (
  <TaskBox label={label} checked={checked} write={NO_WRITE} />
);

const INLINE_TAGS: ReadonlySet<string> = new Set([
  "a",
  "br",
  "code",
  "del",
  "em",
  "img",
  "ins",
  "mark",
  "span",
  "strong",
]);

function inlineChildren(children: readonly ElementContent[]): ElementContent[] {
  return children.flatMap((child): ElementContent[] => {
    if (child.type !== "element") return [child];

    if (child.tagName === "input") return [];
    const kept = inlineChildren(child.children);

    return INLINE_TAGS.has(child.tagName) ? [{ ...child, children: kept }] : kept;
  });
}

const htmlBlocksAsParagraphs = () => (tree: Root) => {
  paragraphedHtml(tree);
};

function paragraphedHtml(holder: Root | Element): void {
  holder.children = holder.children.map((child) => {
    if (child.type === "text" && child.value.trim() !== "") {
      return { type: "element", tagName: "p", properties: {}, children: [child] };
    }

    if (child.type === "element" && child.tagName === "blockquote") paragraphedHtml(child);

    return child;
  });
}

const unwrapBlocks = () => (tree: Root) => {
  tree.children = inlineChildren(
    tree.children.filter((child): child is ElementContent => child.type !== "doctype"),
  );
};

const LINE_SPACE: RootContent = { type: "text", value: " " };

const BLOCK_HOLDERS: ReadonlySet<string> = new Set([
  "blockquote",
  "list",
  "listItem",
  "table",
  "tableRow",
]);

const WORD_MARKS: ReadonlySet<string> = new Set(["emphasis", "strong", "delete"]);

function spaced(parts: readonly RootContent[][]): RootContent[] {
  return parts.flatMap((part, at) => (at === 0 ? part : [LINE_SPACE, ...part]));
}

function lineContent(node: RootContent): RootContent[] {
  if (node.type === "break") return [LINE_SPACE];

  if (node.type === "thematicBreak") return [];

  if (node.type === "code") {
    return [{ type: "inlineCode", value: node.value.replaceAll("\n", " ") }];
  }

  if (!("children" in node) || node.type === "link" || node.type === "linkReference") return [node];
  const parts = node.children.map((child) => lineContent(child));
  const kept = BLOCK_HOLDERS.has(node.type) ? spaced(parts) : parts.flat();

  // SAFETY: a word mark holds phrasing content, which is what `lineContent` answers, so the node keeps its own type.
  return WORD_MARKS.has(node.type) ? [{ ...node, children: kept } as RootContent] : kept;
}

const runOnOneLine = () => (tree: MarkdownRoot) => {
  const defines = (node: RootContent) =>
    node.type === "definition" || node.type === "footnoteDefinition";

  const definitions = tree.children.filter(defines);
  const blocks = tree.children.filter((node) => !defines(node));
  // SAFETY: `lineContent` answers each block's phrasing content, which is what a paragraph holds.
  const words = spaced(blocks.map(lineContent)) as PhrasingContent[];
  tree.children = [{ type: "paragraph", children: words }, ...definitions];
};

const oneBlock = (markdown: string): string[] => [markdown];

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

const transformSerials = new WeakMap<UrlTransform, number>();

function transformKey(transform: UrlTransform | undefined): number {
  if (transform === undefined) return 0;
  const held = transformSerials.get(transform);

  if (held !== undefined) return held;
  nextStepSerial += 1;
  transformSerials.set(transform, nextStepSerial);

  return nextStepSerial;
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

function WholeWords({
  words,
  look,
  components,
  remarkPlugins,
  rehypePlugins,
  urlTransform,
  taskBox,
}: Omit<MarkdownProps, "className">): React.JSX.Element {
  const drawer = useRef(taskBox);
  drawer.current = taskBox;
  const toggles = taskBox !== undefined;

  const steps = useMemo(
    () => [
      placeTaskItems,
      alertQuotes,
      ...(look === MARKDOWN_LOOK.NOTE ? [htmlBlocksAsParagraphs] : []),
      ...(rehypePlugins ?? []),
      ...(look === MARKDOWN_LOOK.INLINE ? [unwrapBlocks] : []),
      keepMarkdownTrees,
    ],
    [look, rehypePlugins],
  );

  const drawn = useMemo<Components>(() => {
    const own = look === MARKDOWN_LOOK.DOCUMENT ? {} : NOTE_COMPONENTS;

    const input = toggles
      ? taskInput((item) => (drawer.current ?? untickable)(item))
      : readTaskInput;

    return { ...own, input, ...components };
  }, [look, toggles, components]);

  return (
    <Block
      key={transformKey(urlTransform)}
      content={words}
      index={0}
      isIncomplete={false}
      shouldParseIncompleteMarkdown={false}
      shouldNormalizeHtmlIndentation={false}
      components={drawn}
      remarkPlugins={remarkPlugins ?? NOTE_REMARK_STEPS}
      rehypePlugins={steps}
      {...(urlTransform === undefined ? {} : { urlTransform })}
    />
  );
}

function ParsedMarkdown({
  className,
  streaming = false,
  taskTick,
  ...whole
}: MarkdownProps): React.JSX.Element {
  const {
    words,
    look,
    components,
    remarkPlugins,
    rehypePlugins,
    allowedTags,
    literalTagContent,
    urlTransform,
    normalizeHtmlIndentation,
  } = whole;

  const transcriptSteps = useMemo(
    () => [
      ...(rehypePlugins ?? transcriptHtmlSteps(allowedTags)),
      placeTaskItems,
      alertQuotes,
      ...(streaming ? [] : [keepMarkdownTrees]),
    ],
    [rehypePlugins, allowedTags, streaming],
  );

  const lineSteps = useMemo(
    () => [...(remarkPlugins ?? TRANSCRIPT_REMARK_STEPS), runOnOneLine],
    [remarkPlugins],
  );

  const ticker = useRef(taskTick);
  ticker.current = taskTick;
  const ticks = taskTick !== undefined;

  const transcriptComponents = useMemo<Components>(() => {
    const input = ticks
      ? orderedTaskInput((item) => ticker.current?.(item) ?? untickableOrdinal(item))
      : readTaskInput;

    return { ...FLOW_COMPONENTS, input, ...components };
  }, [components, ticks]);

  if (look === MARKDOWN_LOOK.TRANSCRIPT || look === MARKDOWN_LOOK.TRANSCRIPT_LINE) {
    const line = look === MARKDOWN_LOOK.TRANSCRIPT_LINE;
    const steps = line ? lineSteps : remarkPlugins;
    const root = line ? cn(className, "whitespace-nowrap") : cn(MARKDOWN_CLASS.FLOW, className);

    return (
      <InlineRefFitScope fit={line ? INLINE_REF_FIT.LINE : INLINE_REF_FIT.FLOW}>
        <Streamdown
          mode={streaming ? "streaming" : "static"}
          className={root}
          components={transcriptComponents}
          {...(steps === undefined ? {} : { remarkPlugins: steps })}
          {...(line ? { parseMarkdownIntoBlocksFn: oneBlock } : {})}
          rehypePlugins={transcriptSteps}
          {...(allowedTags === undefined ? {} : { allowedTags })}
          {...(literalTagContent === undefined ? {} : { literalTagContent })}
          {...(urlTransform === undefined ? {} : { urlTransform })}
          {...(normalizeHtmlIndentation === undefined ? {} : { normalizeHtmlIndentation })}
        >
          {words}
        </Streamdown>
      </InlineRefFitScope>
    );
  }

  if (look === MARKDOWN_LOOK.DOCUMENT || look === MARKDOWN_LOOK.INLINE) {
    return (
      <InlineRefFitScope fit={INLINE_REF_FIT.FLOW}>
        <WholeWords {...whole} />
      </InlineRefFitScope>
    );
  }

  return (
    <InlineRefFitScope fit={INLINE_REF_FIT.FLOW}>
      <div className={markdownClass(className)}>
        <WholeWords {...whole} />
      </div>
    </InlineRefFitScope>
  );
}

function PlainWords({ words, look, className }: MarkdownProps): React.JSX.Element {
  if (look === MARKDOWN_LOOK.NOTE || look === MARKDOWN_LOOK.TRANSCRIPT) {
    return <FileText text={words} label="Message text" />;
  }

  return <span className={className}>{words}</span>;
}

export const Markdown = memo(function Markdown(props: MarkdownProps): React.JSX.Element {
  const tooDeep = useMemo(() => markdownTooDeep(props.words), [props.words]);

  return tooDeep ? <PlainWords {...props} /> : <ParsedMarkdown {...props} />;
});
