import { CODE_ROW, type CodeRow } from "@repo/features/code-fence";
import type { CodeLines, CodeToken } from "@repo/features/tasks-view";
import { Fragment, type ReactNode, useId, useState } from "react";
import { cn } from "../../cn.js";
import { CODE_BODY_CLASS, CODE_CARD_CLASS, CODE_LINES_CLASS } from "../../code-face.js";
import { cssCustomProperties } from "../../css.js";
import { useUntilFound } from "../../use-until-found.js";
import { BUTTON_SIZE } from "../button/button.js";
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

export const CODE_CARD_LOOK = {
  CARD: "card",
  SECTION: "section",
} as const;

export type CodeCardLook = (typeof CODE_CARD_LOOK)[keyof typeof CODE_CARD_LOOK];

const CUT_LINES = {
  [CODE_CARD_LOOK.CARD]: { over: 40, lead: 40 },
  [CODE_CARD_LOOK.SECTION]: { over: 12, lead: 10 },
} as const satisfies Record<CodeCardLook, { over: number; lead: number }>;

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

const SECTION_WELL =
  "ui-code-card-body m-0 max-h-tool-card-code overflow-y-auto overscroll-contain rounded-ui-8 inset-ring inset-ring-card-edge bg-muted py-2.5 font-mono text-caption leading-reading text-muted-foreground whitespace-pre-wrap wrap-anywhere select-text [tab-size:2] [&_span[style]]:text-code-run [&>code]:block [&>code]:[font:inherit] data-[more=true]:[&>code]:[mask-image:linear-gradient(to_bottom,black_calc(100%-3lh),transparent)]";

const SECTION_LINES = cn(SECTION_WELL, "px-list-inset");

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
  look = CODE_CARD_LOOK.CARD,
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
  look?: CodeCardLook;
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
  const cut = code !== undefined && text.length > CUT_LINES[look].over;
  const rest = useUntilFound<HTMLSpanElement>(cut && !whole, () => setWhole(true));
  const lead = cut ? CUT_LINES[look].lead : text.length;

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

  const section = look === CODE_CARD_LOOK.SECTION;

  const linesClass = section
    ? rows === undefined
      ? SECTION_LINES
      : SECTION_WELL
    : rows !== undefined
      ? BODY_ROWS
      : wrap
        ? WRAPPED_LINES
        : CODE_LINES_CLASS;

  const drawn =
    code === undefined ? (
      body
    ) : (
      <pre
        id={bodyId}
        className={linesClass}
        data-rows={rows === undefined ? undefined : true}
        data-more={section && cut && !whole ? true : undefined}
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
    );

  const cutToggle = cut ? (
    <TextButton
      aria-expanded={whole}
      aria-controls={bodyId}
      onClick={() => setWhole((was) => !was)}
    >
      {whole ? CUT_LABEL.WHOLE : CUT_LABEL.CUT}
    </TextButton>
  ) : null;

  if (section) {
    return (
      <figure
        className="ui-code-section m-0 flex min-w-0 flex-col gap-ui-6 text-caption"
        aria-label={label}
        {...data}
      >
        <figcaption className="flex min-h-ui-24 min-w-0 items-center justify-between gap-ui-8 font-label text-muted-foreground">
          {title}
          <span className="flex flex-none items-center">
            {actions}
            {copied === undefined ? null : (
              <CopyButton text={copied} what={COPY_WHAT} size={BUTTON_SIZE.COMPACT} copy={copy} />
            )}
          </span>
        </figcaption>
        {drawn}
        {cutToggle === null ? null : <div>{cutToggle}</div>}
        {foot}
      </figure>
    );
  }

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
      {drawn}
      {cutToggle === null ? null : (
        <div className="ui-code-card-foot border-t border-border px-list-inset py-tight-gap text-caption text-muted-foreground">
          {cutToggle}
        </div>
      )}
      {foot === undefined ? null : (
        <div className="ui-code-card-foot flex min-w-0 items-center justify-between gap-control-gap border-t border-border px-list-inset py-tight-gap text-caption">
          {foot}
        </div>
      )}
    </Card>
  );
}
