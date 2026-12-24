import { CODE_ROW, type CodeRow } from "@repo/features/code-fence";
import type { CodeLines, CodeToken } from "@repo/features/tasks-view";
import { Fragment, type ReactNode, useId, useState } from "react";
import { cn } from "../../cn.js";
import { CODE_BODY_CLASS, CODE_CARD_CLASS, CODE_LINES_CLASS } from "../../code-face.js";
import { cssCustomProperties } from "../../css.js";
import { useClipped } from "../../use-clipped.js";
import { useUntilFound } from "../../use-until-found.js";
import { CARD_CORNER, CARD_ELEMENT, CARD_LOOK, CARD_PADDING, Card } from "../card/card.js";
import { CopyButton } from "../copy-button/copy-button.js";
import { TextButton } from "../text-button/text-button.js";
import {
  BlockCardHeader,
  CODE_CARD_TITLE,
  type CodeCardTitle,
  type CodeCardTitlePicker,
} from "./block-card-header.js";

export {
  CODE_CARD_TITLE,
  type CodeCardTitle,
  type CodeCardTitlePicker,
} from "./block-card-header.js";

const CODE_CARD_CUT_LINES = 40;

const CUT_LABEL = {
  CUT: "Show all",
  WHOLE: "Show less",
} as const;

const COPY_WHAT = "code";

const SCROLLED_LABEL = "Code";

const ROW = "ui-code-card-row bg-(--ui-code-row-tint)";

const MARKED_ROW =
  "[--ui-code-row-tint:var(--color-muted)] shadow-[inset_2px_0_0_var(--color-muted-foreground)]";

const LINE_NUMBER =
  "ui-code-card-line-number sticky left-0 box-content w-(--ui-code-card-gutter) flex-none bg-card-code bg-[linear-gradient(var(--ui-code-row-tint),var(--ui-code-row-tint))] px-list-inset text-right tabular-nums text-soft-foreground! select-none group-focus-visible/code:[clip-path:inset(0_0_0_var(--ui-focus-ring-width))]";

const MARKED_NUMBER = "text-foreground! shadow-[inset_2px_0_0_var(--color-muted-foreground)]";

const GUTTER_DIGITS = 2;

const ROW_CLASS = {
  [CODE_ROW.ADDED]: "[--ui-code-row-tint:var(--color-code-added)]",
  [CODE_ROW.REMOVED]: "[--ui-code-row-tint:var(--color-code-removed)]",
  [CODE_ROW.CONTEXT]: "[--ui-code-row-tint:transparent]",
} as const satisfies Record<CodeRow, string>;

const BODY_ROWS = `${CODE_BODY_CLASS} group/code px-0 [&>code]:block [&>code]:min-w-fit`;

const WRAP = "whitespace-pre-wrap wrap-anywhere";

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

function CodeRows({
  text,
  lines,
  rows,
  from,
  numbered,
  marked,
}: {
  text: readonly string[];
  lines: CodeLines | undefined;
  rows: readonly CodeRow[] | undefined;
  from: number;
  numbered: boolean;
  marked: readonly number[];
}): ReactNode {
  return text.map((words, at) => {
    const tokens = lines?.[at];
    const kind = rows?.[at] ?? CODE_ROW.CONTEXT;
    const number = from + at + 1;
    const isMarked = marked.includes(number);
    const drawn = words === "" ? "\n" : tokens === undefined ? words : lineRuns(tokens);

    return (
      <span
        key={at}
        className={cn(
          ROW,
          ROW_CLASS[kind],
          numbered ? "flex pr-list-inset" : "block px-list-inset",
          isMarked && MARKED_ROW,
        )}
        data-row={kind}
        data-marked={isMarked || undefined}
      >
        {numbered ? (
          <>
            <span className={cn(LINE_NUMBER, isMarked && MARKED_NUMBER)} aria-hidden="true">
              {number}
            </span>
            <span className="min-w-0 flex-auto">{drawn}</span>
          </>
        ) : (
          drawn
        )}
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

export function CodeCardHeader({
  glyph,
  title,
  titleIs = CODE_CARD_TITLE.NAME,
  picker,
  copied,
  actions,
  copy,
}: {
  glyph?: ReactNode;
  title: ReactNode;
  titleIs?: CodeCardTitle;
  picker?: CodeCardTitlePicker | undefined;
  copied: string | undefined;
  actions?: ReactNode;
  copy: (text: string) => Promise<void>;
}): React.JSX.Element {
  return (
    <BlockCardHeader
      glyph={glyph}
      title={title}
      titleIs={titleIs}
      picker={picker}
      actions={
        <>
          {actions}
          {copied === undefined ? null : <CopyButton text={copied} what={COPY_WHAT} copy={copy} />}
        </>
      }
    />
  );
}

const NO_LINES: readonly number[] = [];

type CodeCardLines =
  | {
      code: string;
      body?: never;
    }
  | {
      body: ReactNode;
      code?: never;
    };

export function CodeCard({
  glyph,
  title,
  titleIs = CODE_CARD_TITLE.NAME,
  code,
  body,
  lines,
  rows,
  copied = code,
  wrap = false,
  lineNumbers = false,
  highlightedLines = NO_LINES,
  actions,
  foot,
  label,
  data,
  copy,
}: CodeCardLines & {
  glyph?: ReactNode;
  title: ReactNode;
  titleIs?: CodeCardTitle;
  lines?: CodeLines | undefined;
  rows?: readonly CodeRow[] | undefined;
  copied?: string | undefined;
  wrap?: boolean | undefined;
  lineNumbers?: boolean | undefined;
  highlightedLines?: readonly number[] | undefined;
  actions?: ReactNode;
  foot?: ReactNode;
  label?: string | undefined;
  data?: Readonly<Record<`data-${string}`, string>> | undefined;
  copy: (text: string) => Promise<void>;
}): React.JSX.Element {
  const bodyId = useId();
  const [whole, setWhole] = useState(false);
  const text = (rows === undefined ? (code ?? "").replace(/\n$/u, "") : (code ?? "")).split("\n");
  const cut = code !== undefined && text.length > CODE_CARD_CUT_LINES;
  const rest = useUntilFound<HTMLSpanElement>(cut && !whole, () => setWhole(true));
  const [scroller, scrolls] = useClipped(code ?? "");
  const byRow = rows !== undefined || lineNumbers || highlightedLines.length > 0;
  const lead = cut ? CODE_CARD_CUT_LINES : text.length;

  const drawLines = (from: number, to: number): ReactNode =>
    byRow ? (
      <CodeRows
        text={text.slice(from, to)}
        lines={lines?.slice(from, to)}
        rows={rows?.slice(from, to)}
        from={from}
        numbered={lineNumbers}
        marked={highlightedLines}
      />
    ) : (
      <CodeRuns text={text.slice(from, to)} lines={lines?.slice(from, to)} />
    );

  return (
    <Card
      as={CARD_ELEMENT.FIGURE}
      look={CARD_LOOK.CODE}
      corner={CARD_CORNER.CONTROL}
      padding={CARD_PADDING.FLUSH}
      className={CODE_CARD_CLASS}
      aria-label={label}
      {...data}
    >
      <CodeCardHeader
        glyph={glyph}
        title={title}
        titleIs={titleIs}
        copied={copied}
        actions={actions}
        copy={copy}
      />
      {code === undefined ? (
        body
      ) : (
        <pre
          ref={scroller}
          id={bodyId}
          className={cn(byRow ? BODY_ROWS : CODE_LINES_CLASS, wrap && WRAP)}
          style={
            lineNumbers
              ? cssCustomProperties({
                  "--ui-code-card-gutter": `${Math.max(GUTTER_DIGITS, String(text.length).length)}ch`,
                })
              : undefined
          }
          data-rows={byRow || undefined}
          {...(scrolls ? { role: "region", tabIndex: 0, "aria-label": SCROLLED_LABEL } : {})}
        >
          <code>
            {drawLines(0, lead)}
            {cut ? (
              <>
                {byRow ? null : "\n"}
                <span ref={rest} className="ui-code-card-rest block">
                  {drawLines(lead, text.length)}
                </span>
              </>
            ) : null}
          </code>
        </pre>
      )}
      {cut ? (
        <div className="ui-code-card-foot border-t border-border px-list-inset py-tight-gap text-caption text-muted-foreground">
          <TextButton
            aria-expanded={whole}
            aria-controls={bodyId}
            onClick={() => setWhole((was) => !was)}
          >
            {whole ? CUT_LABEL.WHOLE : CUT_LABEL.CUT}
          </TextButton>
        </div>
      ) : null}
      {foot === undefined ? null : (
        <div className="ui-code-card-foot flex min-w-0 items-center justify-between gap-control-gap border-t border-border px-list-inset py-tight-gap text-caption">
          {foot}
        </div>
      )}
    </Card>
  );
}
