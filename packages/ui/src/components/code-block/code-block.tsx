import { createContext, Fragment, type ReactNode, useContext, useId, useState } from "react";
import { cn } from "../../cn.js";
import { CODE_BLOCK_CLASS, CODE_BODY_CLASS, CODE_LINES_CLASS } from "../../code-face.js";
import type { CodeLines, CodeToken } from "../../code-lines.js";
import { cssCustomProperties } from "../../css.js";
import { ChevronDownIcon } from "../../icons/lucide-glyphs.js";
import { useUntilFound } from "../../use-until-found.js";
import { CARD_CORNER, CARD_ELEMENT, CARD_LOOK, CARD_PADDING, Card } from "../card/card.js";
import { CopyButton } from "../copy-button/copy-button.js";
import { OneLine } from "../one-line/one-line.js";
import { TextButton } from "../text-button/text-button.js";
import { wholeWordsHint } from "../tooltip/hint.js";

const CODE_ROW = {
  ADDED: "added",
  REMOVED: "removed",
  CONTEXT: "context",
} as const;

type CodeRow = (typeof CODE_ROW)[keyof typeof CODE_ROW];

const CODE_BLOCK_CUT_LINES = 40;

const CUT_LABEL = {
  CUT: "Show all",
  WHOLE: "Show less",
} as const;

const ROW_CLASS = {
  [CODE_ROW.ADDED]: "ui-code-block-row block px-list-inset bg-code-added",
  [CODE_ROW.REMOVED]: "ui-code-block-row block px-list-inset bg-code-removed",
  [CODE_ROW.CONTEXT]: "ui-code-block-row block px-list-inset",
} as const satisfies Record<CodeRow, string>;

const BODY_ROWS = `${CODE_BODY_CLASS} px-0 [&>code]:block [&>code]:min-w-fit`;

const WRAPPED_LINES = cn(CODE_LINES_CLASS, "whitespace-pre-wrap wrap-anywhere");

function runColors({ color, lightColor }: CodeToken): React.CSSProperties | undefined {
  if (color === undefined && lightColor === undefined) return undefined;
  const colors: Record<string, string> = {};

  if (color !== undefined) colors["--ui-code-run-dark"] = color;

  if (lightColor !== undefined) colors["--ui-code-run-light"] = lightColor;

  return cssCustomProperties(colors);
}

export function lineRuns(tokens: CodeLines[number]): ReactNode {
  return tokens.map((token, at) => (
    <span key={at} style={runColors(token)}>
      {token.text}
    </span>
  ));
}

export function drawnLine(text: string, tokens: CodeLines[number] | undefined): ReactNode {
  const spelled = tokens?.map((token) => token.text).join("") === text;

  return spelled && tokens !== undefined ? lineRuns(tokens) : text;
}

function CodeRows({
  text,
  lines,
  rows,
}: {
  text: readonly string[];
  lines: CodeLines | undefined;
  rows: readonly CodeRow[];
}): ReactNode {
  return text.map((words, at) => {
    const tokens = lines?.[at];

    return (
      <span
        key={at}
        className={ROW_CLASS[rows[at] ?? CODE_ROW.CONTEXT]}
        data-row={rows[at] ?? CODE_ROW.CONTEXT}
      >
        {words === "" ? "\n" : tokens === undefined ? words : lineRuns(tokens)}
      </span>
    );
  });
}

function CodeRuns({
  text,
  lines,
}: {
  text: readonly string[];
  lines: CodeLines | undefined;
}): ReactNode {
  if (lines === undefined) return text.length === 1 && text[0] === "" ? "\n" : text.join("\n");

  return lines.map((tokens, line) => (
    <Fragment key={line}>
      {line > 0 ? "\n" : null}
      {lineRuns(tokens)}
    </Fragment>
  ));
}

const COPY_WHAT = "code";

const SELECTOR_CLASS =
  "ui-code-block-selector group/selector flex min-w-0 items-center m-0 p-0 [border:0] rounded-ui-6 bg-transparent text-inherit [font:inherit] cursor-press transition-colors duration-(--ui-duration-hover) ease-plain hover:text-foreground focus-visible:text-foreground aria-expanded:text-foreground";

const SELECTOR_CHEVRON =
  "ui-code-block-selector-chevron ms-0.5 inline-flex flex-none opacity-0 transition-opacity duration-(--ui-duration-hover) ease-plain group-hover/selector:opacity-100 group-focus-visible/selector:opacity-100 group-aria-expanded/selector:opacity-100 [&>svg]:size-caption-glyph";

const CodeBlockContext = createContext("");

export type CodeBlockData = Readonly<Record<`data-${string}`, string>>;

export interface CodeBlockContainerProps {
  label?: string | undefined;
  data?: CodeBlockData | undefined;
  children: ReactNode;
}

export function CodeBlockContainer({
  label,
  data,
  children,
}: CodeBlockContainerProps): React.JSX.Element {
  return (
    <Card
      as={CARD_ELEMENT.FIGURE}
      look={CARD_LOOK.CODE}
      corner={CARD_CORNER.CONTROL}
      padding={CARD_PADDING.FLUSH}
      className={CODE_BLOCK_CLASS}
      aria-label={label}
      {...data}
    >
      {children}
    </Card>
  );
}

export function CodeBlockHeader({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <figcaption className="ui-code-block-header flex min-w-0 items-center justify-between gap-control-gap border-b border-border bg-muted pl-list-inset text-caption text-muted-foreground">
      {children}
    </figcaption>
  );
}

export function CodeBlockTitle({ children }: { children: ReactNode }): React.JSX.Element {
  return <span className="ui-code-block-title flex min-w-0 items-center">{children}</span>;
}

export function CodeBlockGlyph({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <span className="ui-code-block-glyph mr-icon-gap inline-flex flex-none text-foreground [&>svg]:size-icon-16">
      {children}
    </span>
  );
}

export function CodeBlockLabel({ children }: { children: string }): React.JSX.Element {
  return (
    <span className="ui-code-block-label flex min-w-0 items-center font-label text-foreground">
      <OneLine hint={wholeWordsHint(children)}>{children}</OneLine>
    </span>
  );
}

export function CodeBlockFilename({ children }: { children: string }): React.JSX.Element {
  return (
    <span className="ui-code-block-filename flex min-w-0 items-center font-mono">
      <OneLine hint={wholeWordsHint(children)}>{children}</OneLine>
    </span>
  );
}

export function CodeBlockActions({ children }: { children: ReactNode }): React.JSX.Element {
  return <span className="ui-code-block-actions ml-auto flex flex-none">{children}</span>;
}

export function CodeBlockCopyButton({
  text,
  copy,
}: {
  text?: string | undefined;
  copy: (text: string) => Promise<void>;
}): React.JSX.Element {
  const code = useContext(CodeBlockContext);

  return <CopyButton text={text ?? code} what={COPY_WHAT} copy={copy} />;
}

export function CodeBlockLanguageSelector({
  label,
  open,
  menuId,
  menu,
  onPress,
  children,
}: {
  label: string;
  open: boolean;
  menuId: string;
  menu: ReactNode;
  onPress: () => void;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <span className="relative flex min-w-0 items-center">
      <button
        type="button"
        className={SELECTOR_CLASS}
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={onPress}
      >
        {children}
        <span className={SELECTOR_CHEVRON} aria-hidden="true">
          <ChevronDownIcon />
        </span>
      </button>
      {menu}
    </span>
  );
}

export function CodeBlockFooter({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <div className="ui-code-block-foot flex min-w-0 items-center justify-between gap-control-gap border-t border-border px-list-inset py-tight-gap text-caption text-muted-foreground">
      {children}
    </div>
  );
}

interface CodeBlockContentProps {
  code: string;
  lines?: CodeLines | undefined;
  rows?: readonly CodeRow[] | undefined;
  wrap?: boolean | undefined;
}

function CodeBlockContent({
  code,
  lines,
  rows,
  wrap = false,
}: CodeBlockContentProps): React.JSX.Element {
  const bodyId = useId();
  const [whole, setWhole] = useState(false);
  const text = (rows === undefined ? code.replace(/\n$/u, "") : code).split("\n");
  const cut = text.length > CODE_BLOCK_CUT_LINES;
  const rest = useUntilFound<HTMLSpanElement>(cut && !whole, () => setWhole(true));
  const lead = cut ? CODE_BLOCK_CUT_LINES : text.length;

  const drawLines = (from: number, to: number): ReactNode =>
    rows === undefined ? (
      <CodeRuns text={text.slice(from, to)} lines={lines?.slice(from, to)} />
    ) : (
      <CodeRows
        text={text.slice(from, to)}
        lines={lines?.slice(from, to)}
        rows={rows.slice(from)}
      />
    );

  return (
    <>
      <pre
        id={bodyId}
        className={rows !== undefined ? BODY_ROWS : wrap ? WRAPPED_LINES : CODE_LINES_CLASS}
        data-rows={rows === undefined ? undefined : true}
      >
        <code>
          {drawLines(0, lead)}
          {cut ? (
            <>
              {rows === undefined ? "\n" : null}
              <span ref={rest} className="ui-code-block-rest block">
                {drawLines(lead, text.length)}
              </span>
            </>
          ) : null}
        </code>
      </pre>
      {cut ? (
        <CodeBlockFooter>
          <TextButton
            aria-expanded={whole}
            aria-controls={bodyId}
            onClick={() => setWhole((was) => !was)}
          >
            {whole ? CUT_LABEL.WHOLE : CUT_LABEL.CUT}
          </TextButton>
        </CodeBlockFooter>
      ) : null}
    </>
  );
}

export function CodeBlock({
  code,
  lines,
  rows,
  wrap,
  children,
  ...container
}: CodeBlockContainerProps & CodeBlockContentProps): React.JSX.Element {
  return (
    <CodeBlockContext value={code}>
      <CodeBlockContainer {...container}>
        {children}
        <CodeBlockContent code={code} lines={lines} rows={rows} wrap={wrap} />
      </CodeBlockContainer>
    </CodeBlockContext>
  );
}
