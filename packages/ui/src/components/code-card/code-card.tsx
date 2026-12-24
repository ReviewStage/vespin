import { CODE_ROW, type CodeRow } from "@repo/features/code-fence";
import type { CodeLines, CodeToken } from "@repo/features/tasks-view";
import { type ReactNode, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { CODE_CARD_CLASS, CODE_CLASS, CODE_PRE_CLASS, CODE_SCROLL_CLASS } from "../../code-face.js";
import { cssCustomProperties } from "../../css.js";
import { useUntilFound } from "../../use-until-found.js";
import { COPY_LOOK, CopyButton } from "../copy-button/copy-button.js";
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
  marked: ReadonlySet<number>;
}): ReactNode {
  return text.map((words, at) => {
    const tokens = lines?.[at];
    const number = from + at + 1;

    return (
      <span
        key={at}
        className="ui-code__line"
        data-row={rows?.[at] ?? CODE_ROW.CONTEXT}
        data-marked={marked.has(number) || undefined}
      >
        {numbered ? (
          <span className="ui-code__ln" aria-hidden="true">
            {number}
          </span>
        ) : null}
        <span className="ui-code__text">
          {words === "" ? "\n" : tokens === undefined ? words : lineRuns(tokens)}
        </span>
      </span>
    );
  });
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
          {copied === undefined ? null : (
            <CopyButton text={copied} what={COPY_WHAT} look={COPY_LOOK.CODE} copy={copy} />
          )}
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
  const marked = useMemo(() => new Set(highlightedLines), [highlightedLines]);
  const scroller = useRef<HTMLDivElement>(null);
  const [scrolls, setScrolls] = useState(false);
  useLayoutEffect(() => {
    const element = scroller.current;

    if (element === null || typeof ResizeObserver === "undefined") return;
    const check = () => setScrolls(element.scrollWidth > element.clientWidth + 1);
    check();
    const resized = new ResizeObserver(check);
    resized.observe(element);

    if (element.firstElementChild !== null) resized.observe(element.firstElementChild);

    return () => resized.disconnect();
  }, [code, wrap, lineNumbers]);
  const lead = cut ? CODE_CARD_CUT_LINES : text.length;

  const drawLines = (from: number, to: number): ReactNode => (
    <CodeRows
      text={text.slice(from, to)}
      lines={lines?.slice(from, to)}
      rows={rows?.slice(from, to)}
      from={from}
      numbered={lineNumbers}
      marked={marked}
    />
  );

  return (
    <figure
      className={CODE_CARD_CLASS}
      aria-label={label}
      data-wrap={wrap || undefined}
      data-numbers={lineNumbers || undefined}
      style={cssCustomProperties({ "--ui-code-digits": String(text.length).length })}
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
        <div className={CODE_SCROLL_CLASS}>{body}</div>
      ) : (
        <div
          ref={scroller}
          id={bodyId}
          className={CODE_SCROLL_CLASS}
          {...(scrolls ? { role: "region", tabIndex: 0, "aria-label": SCROLLED_LABEL } : {})}
        >
          <pre className={CODE_PRE_CLASS} dir="ltr">
            <code className={CODE_CLASS}>
              {drawLines(0, lead)}
              {cut ? (
                <span ref={rest} className="ui-code__rest block">
                  {drawLines(lead, text.length)}
                </span>
              ) : null}
            </code>
          </pre>
        </div>
      )}
      {cut ? (
        <div className="ui-code__foot">
          <TextButton
            aria-expanded={whole}
            aria-controls={bodyId}
            onClick={() => setWhole((was) => !was)}
          >
            {whole ? CUT_LABEL.WHOLE : CUT_LABEL.CUT}
          </TextButton>
        </div>
      ) : null}
      {foot === undefined ? null : <div className="ui-code__foot">{foot}</div>}
    </figure>
  );
}
