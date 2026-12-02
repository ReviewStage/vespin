import type { CodeLines } from "@repo/features/tasks-view";
import { Fragment, type KeyboardEvent, type ReactNode, useLayoutEffect, useRef } from "react";
import { isComposingKey } from "../../composing-key.js";
import { cssCustomProperties } from "../../css.js";
import { lineRuns } from "./code-card.js";

const WELL =
  "ui-code-editor grid min-w-0 rounded-control border border-border-strong bg-field transition-[border-color,background-color] duration-(--ui-duration-hover) ease-plain focus-within:bg-field-focus data-[changed=true]:border-accent-fill has-aria-invalid:border-destructive has-disabled:opacity-disabled";

const LAYER_BASE =
  "col-start-1 row-start-1 m-0 box-border min-w-0 border-0 pr-control-inset py-ui-6 font-mono text-body leading-reading whitespace-pre-wrap [overflow-wrap:anywhere] [tab-size:2]";

const LAYER_START = {
  PLAIN: "pl-control-inset",
  NUMBERED:
    "pl-[calc(var(--spacing-control-inset)+var(--ui-code-editor-gutter)+var(--spacing-ui-12))]",
} as const;

const SHOWN = "ui-code-editor-lines pointer-events-none text-code [&_span]:text-code-run";

const TYPED =
  "ui-code-editor-input block h-full w-full resize-none overflow-hidden bg-transparent text-transparent caret-foreground outline-none placeholder:text-muted-foreground disabled:cursor-default";

const NUMBERED_LINE = "ui-code-editor-line relative block";

const LINE_NUMBER =
  "ui-code-editor-line-number absolute top-0 right-full mr-ui-12 select-none whitespace-nowrap tabular-nums text-muted-foreground";

const GUTTER_DIGITS = 2;

const ZERO_WIDTH_SPACE = "\u200b";

const LATIN_LETTER = /^[a-z]$/i;

function savingKey(event: KeyboardEvent): boolean {
  const key = event.key.toLowerCase();
  const isS = key === "s" || (event.code === "KeyS" && !LATIN_LETTER.test(key));
  const saves = isS || event.key === "Enter";

  return saves && (event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey;
}

function drawnLine(text: string, tokens: CodeLines[number] | undefined): ReactNode {
  const spelled = tokens?.map((token) => token.text).join("") === text;

  return spelled && tokens !== undefined ? lineRuns(tokens) : text;
}

function shownLines(code: string, lines: CodeLines | undefined): ReactNode {
  return (
    <>
      {code.split("\n").map((text, at) => (
        <Fragment key={at}>
          {at > 0 ? "\n" : null}
          {drawnLine(text, lines?.[at])}
        </Fragment>
      ))}
      {"\n"}
    </>
  );
}

function numberedLines(code: string, lines: CodeLines | undefined): ReactNode {
  return code.split("\n").map((text, at) => (
    <span key={at} className={NUMBERED_LINE}>
      <span className={LINE_NUMBER}>{at + 1}</span>
      {text === "" ? ZERO_WIDTH_SPACE : drawnLine(text, lines?.[at])}
    </span>
  ));
}

export function CodeEditor({
  value,
  onChange,
  lines,
  id,
  label,
  describedBy,
  invalid,
  placeholder,
  rows = 1,
  lineNumbers = false,
  changed = false,
  onSave,
  onEscape,
  disabled,
  readOnly,
  autoFocus,
}: {
  value: string;
  onChange: (value: string) => void;
  lines?: CodeLines | undefined;
  id?: string | undefined;
  label: string;
  describedBy?: string | undefined;
  invalid?: boolean | undefined;
  placeholder?: string | undefined;
  rows?: number;
  lineNumbers?: boolean;
  changed?: boolean;
  onSave?: (() => void) | undefined;
  onEscape?: (() => void) | undefined;
  disabled?: boolean | undefined;
  readOnly?: boolean | undefined;
  autoFocus?: boolean | undefined;
}): React.JSX.Element {
  const field = useRef<HTMLTextAreaElement | null>(null);
  const focusFirst = useRef(autoFocus === true);
  useLayoutEffect(() => {
    if (focusFirst.current) field.current?.focus();
  }, []);
  const start = lineNumbers ? LAYER_START.NUMBERED : LAYER_START.PLAIN;
  const lineCount = value.split("\n").length;

  const gutter = lineNumbers
    ? cssCustomProperties({
        "--ui-code-editor-gutter": `${Math.max(GUTTER_DIGITS, String(lineCount).length)}ch`,
      })
    : undefined;

  const answerKey = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    const answer =
      onSave !== undefined && savingKey(event)
        ? onSave
        : onEscape !== undefined && event.key === "Escape"
          ? onEscape
          : undefined;

    if (answer === undefined) return;
    event.preventDefault();

    if (!isComposingKey(event)) answer();
  };

  return (
    <div className={WELL} style={gutter} data-changed={changed || undefined}>
      <pre className={`${LAYER_BASE} ${start} ${SHOWN}`} aria-hidden>
        {lineNumbers ? numberedLines(value, lines) : shownLines(value, lines)}
      </pre>
      <textarea
        ref={field}
        className={`${LAYER_BASE} ${start} ${TYPED}`}
        id={id}
        rows={rows}
        aria-label={label}
        aria-describedby={describedBy}
        aria-invalid={invalid === true ? true : undefined}
        placeholder={placeholder}
        disabled={disabled}
        readOnly={readOnly}
        spellCheck={false}
        autoCapitalize="off"
        autoComplete="off"
        autoCorrect="off"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={onSave === undefined && onEscape === undefined ? undefined : answerKey}
      />
    </div>
  );
}
