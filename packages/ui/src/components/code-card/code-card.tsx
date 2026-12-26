import { Fragment, type ReactNode, useId, useState } from "react";
import { cn } from "../../cn.js";
import { CODE_BODY_CLASS, CODE_CARD_CLASS, CODE_LINES_CLASS } from "../../code-face.js";
import type { CodeLines, CodeToken } from "../../code-lines.js";
import { cssCustomProperties } from "../../css.js";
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
  BlockCardHeader,
  CODE_CARD_TITLE,
  type CodeCardTitle,
  type CodeCardTitlePicker,
} from "./block-card-header.js";

const CODE_ROW = {
  ADDED: "added",
  REMOVED: "removed",
  CONTEXT: "context",
} as const;

type CodeRow = (typeof CODE_ROW)[keyof typeof CODE_ROW];

const CODE_CARD_CUT_LINES = 40;

const CUT_LABEL = {
  CUT: "Show all",
  WHOLE: "Show less",
} as const;

const COPY_WHAT = "code";

const ROW_CLASS = {
  [CODE_ROW.ADDED]: "ui-code-card-row block px-list-inset bg-code-added",
  [CODE_ROW.REMOVED]: "ui-code-card-row block px-list-inset bg-code-removed",
  [CODE_ROW.CONTEXT]: "ui-code-card-row block px-list-inset",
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
  const lead = cut ? CODE_CARD_CUT_LINES : text.length;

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
          id={bodyId}
          className={rows !== undefined ? BODY_ROWS : wrap ? WRAPPED_LINES : CODE_LINES_CLASS}
          data-rows={rows === undefined ? undefined : true}
        >
          <code>
            {drawLines(0, lead)}
            {cut ? (
              <>
                {rows === undefined ? "\n" : null}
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
