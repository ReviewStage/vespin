import { CODE_ROW, type CodeRow } from "@repo/features/code-fence";
import { GLYPH_STATE, glyphStateWords } from "@repo/features/glyph-state";
import { TOOL_BLOCK, TOOL_FAILED, type ToolBlock } from "@repo/features/tool-call-block";
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { REPLAY_PRIVATE, ReplayPrivate } from "../../session-replay-marks.js";
import { ANNOUNCE, announce } from "../announcer/announcer.js";
import {
  DisclosureScope,
  useDisclosureBodyDrawn,
  useDisclosureFinding,
  useDisclosureFold,
  useDisclosureSummaryClick,
} from "../disclosure/disclosure.js";
import { useTenth } from "../time/time-clock.js";
import { Tooltip } from "../tooltip/hint.js";
import { VisuallyHidden } from "../visually-hidden/visually-hidden.js";

export const TOOL_CALL_STATUS = {
  RUNNING: "running",
  SUCCESS: "success",
  ERROR: "error",
} as const;

export type ToolCallStatus = (typeof TOOL_CALL_STATUS)[keyof typeof TOOL_CALL_STATUS];

type DataMarks = { [mark: `data-${string}`]: string | undefined };

type Copy = (text: string) => Promise<void>;

export interface ToolCallOpening {
  readonly hint: string;
  readonly card?: ReactNode;
  readonly onOpen: () => void;
}

export interface ToolCallCardProps {
  name?: ReactNode;
  chip?: ReactNode;
  summary?: ReactNode;
  place?: ReactNode;
  icon: ReactNode;
  iconLabel?: string | undefined;
  status: ToolCallStatus | undefined;
  statusWords?: ReactNode;
  startedAt?: number | undefined;
  error?: string | undefined;
  opensItself?: boolean | undefined;
  opening?: ToolCallOpening | undefined;
  foot?: ReactNode;
  copy: Copy;
  marks?: DataMarks | undefined;
  headMarks?: DataMarks | undefined;
  children?: ReactNode;
}

export function ToolCallCard({
  name,
  chip,
  summary,
  place,
  icon,
  iconLabel,
  status,
  statusWords,
  startedAt,
  error,
  opensItself = status === TOOL_CALL_STATUS.ERROR,
  opening,
  foot,
  copy,
  marks,
  headMarks,
  children,
}: ToolCallCardProps): React.JSX.Element {
  const [open, setOpen] = useState(opensItself);
  const [openedItself, setOpenedItself] = useState(opensItself);

  const [announcedStatus, setAnnouncedStatus] = useState<ToolCallStatus | undefined>(
    status === TOOL_CALL_STATUS.RUNNING ? status : undefined,
  );

  const [prevStatus, setPrevStatus] = useState<ToolCallStatus | undefined>(status);

  if (openedItself !== opensItself) {
    setOpenedItself(opensItself);
    setOpen(opensItself);
  }

  if (prevStatus !== status) {
    setPrevStatus(status);
    setAnnouncedStatus(status);
  }

  const { state, details } = useDisclosureFold(false, { open, onOpenChange: setOpen });
  const folds = opening === undefined && children !== undefined;

  const failure =
    error === undefined || error.trim() === "" ? null : <ErrorNote text={error} copy={copy} />;

  const line = (
    <>
      <span
        className="ui-tcl__icon"
        {...(iconLabel === undefined
          ? { "aria-hidden": true }
          : { role: "img", "aria-label": iconLabel })}
      >
        {icon}
      </span>
      <span className="ui-tcl__main">
        {name === undefined ? null : (
          <code className="ui-one-line ui-tcl__name" data-end="ellipsis">
            {name}
          </code>
        )}
        {chip === undefined ? null : (
          <span className="ui-tcl__chip" data-shares={summary === undefined ? undefined : ""}>
            <ReplayPrivate>{chip}</ReplayPrivate>
            {summary === undefined ? null : " "}
          </span>
        )}
        {summary === undefined ? null : (
          <span className="ui-one-line ui-tcl__summary" data-end="ellipsis" dir="auto">
            <ReplayPrivate>{summary}</ReplayPrivate>
          </span>
        )}
      </span>
      {place === undefined ? null : <span className="ui-tcl__place">{place}</span>}
      <span className="ui-tcl__status" key={status}>
        {status === TOOL_CALL_STATUS.RUNNING && <Spinner />}
        {status === TOOL_CALL_STATUS.SUCCESS && (
          <svg className="ui-tcl__ok" viewBox="0 0 16 16" aria-hidden="true">
            <circle cx="8" cy="8" r="7" />
            <path d="M5.1 8.2 7.1 10.1 10.9 6" pathLength={1} />
          </svg>
        )}
        {status === TOOL_CALL_STATUS.ERROR && <ErrorIcon />}
        {status === TOOL_CALL_STATUS.ERROR ? (
          <span>{TOOL_FAILED}</span>
        ) : status === TOOL_CALL_STATUS.RUNNING && startedAt !== undefined ? (
          <Stopwatch startedAt={startedAt} />
        ) : null}
        {statusWords}
      </span>
    </>
  );

  return (
    <div
      className="ui-tcl"
      data-status={status}
      data-open={(folds ? open : failure !== null) || undefined}
    >
      <VisuallyHidden role="status" aria-live="polite" aria-atomic="true">
        {cardAnnouncement(name, announcedStatus, error)}
      </VisuallyHidden>
      {folds ? (
        <DisclosureScope state={state}>
          <details {...marks} {...details}>
            <Head className="ui-tcl__head" marks={headMarks}>
              {line}
              <Chevron />
            </Head>
            <Body>
              <div className={`ui-tcl__sections ${REPLAY_PRIVATE}`}>
                {failure}
                {children}
              </div>
            </Body>
          </details>
        </DisclosureScope>
      ) : (
        <>
          {opening === undefined ? (
            <div className="ui-tcl__head" data-still="" {...marks} {...headMarks}>
              {line}
            </div>
          ) : (
            <Tooltip label={opening.hint} card={opening.card ?? undefined}>
              <button
                type="button"
                className="ui-tcl__head"
                onClick={opening.onOpen}
                {...marks}
                {...headMarks}
              >
                {line}
              </button>
            </Tooltip>
          )}
          {failure === null ? null : (
            <div className={`ui-tcl__sections ${REPLAY_PRIVATE}`}>{failure}</div>
          )}
        </>
      )}
      {foot === undefined || foot === null ? null : <div className="ui-tcl__foot">{foot}</div>}
    </div>
  );
}

export interface ToolCallSummary {
  readonly icon: ReactNode;
  readonly status: ToolCallStatus;
  readonly startedAt: number | undefined;
}

const STACKED_ICONS = 3;

export function ToolCallGroup({
  label,
  calls,
  running,
  defaultOpen = false,
  marks,
  children,
}: {
  label: string;
  calls: readonly ToolCallSummary[];
  running: boolean;
  defaultOpen?: boolean | undefined;
  marks?: DataMarks | undefined;
  children: ReactNode;
}): React.JSX.Element {
  const { state, details } = useDisclosureFold(defaultOpen);

  const [announcedRunning, setAnnouncedRunning] = useState<boolean | undefined>(
    running ? true : undefined,
  );

  const [prevRunning, setPrevRunning] = useState(running);

  if (prevRunning !== running) {
    setPrevRunning(running);
    setAnnouncedRunning(running);
  }

  const failed = calls.filter((call) => call.status === TOOL_CALL_STATUS.ERROR).length;

  const starts = calls.flatMap((call) =>
    call.status === TOOL_CALL_STATUS.RUNNING && call.startedAt !== undefined
      ? [call.startedAt]
      : [],
  );

  const icons = calls.slice(-STACKED_ICONS);

  return (
    <DisclosureScope state={state}>
      <details
        className="ui-tcl-group"
        data-running={running || undefined}
        data-open={state.open || undefined}
        {...marks}
        {...details}
      >
        <Head className="ui-tcl-group__head">
          {icons.length === 0 ? null : (
            <span className="ui-tcl-group__stack" aria-hidden="true">
              {icons.map((call, at) => (
                <span className="ui-tcl__icon" key={calls.length - icons.length + at}>
                  {call.icon}
                </span>
              ))}
            </span>
          )}
          <span className="ui-tcl-group__title" key={running ? "busy" : "done"}>
            <span
              className={
                running
                  ? "ui-one-line ui-tcl-group__label ui-tcl__shine"
                  : "ui-one-line ui-tcl-group__label"
              }
              data-end="ellipsis"
              data-text={label}
            >
              {label}
            </span>
            {!running && failed > 0 && (
              <span className="ui-tcl-group__failed">· {failed} failed</span>
            )}
            {running && starts.length > 0 && (
              <span className="ui-tcl-group__time">
                · <Stopwatch startedAt={Math.min(...starts)} />
              </span>
            )}
          </span>
          <Chevron />
        </Head>
        <Body>
          <div className="ui-tcl-group__list">{children}</div>
        </Body>
      </details>
      <VisuallyHidden role="status" aria-live="polite" aria-atomic="true">
        {announcedRunning === undefined ? null : groupAnnouncement(announcedRunning, calls.length)}
      </VisuallyHidden>
    </DisclosureScope>
  );
}

function cardAnnouncement(
  name: ReactNode,
  status: ToolCallStatus | undefined,
  error: string | undefined,
): ReactNode {
  if (status === undefined) return null;
  const named = name !== undefined && name !== null && name !== false && name !== "";
  const detail = error?.trim() ?? "";

  switch (status) {
    case TOOL_CALL_STATUS.RUNNING:
      return named ? <>{name} running</> : "Running";
    case TOOL_CALL_STATUS.SUCCESS:
      return named ? <>{name} finished</> : "Finished";
    case TOOL_CALL_STATUS.ERROR:
      if (detail === "") return named ? <>{name} failed</> : "Failed";

      return named ? (
        <>
          {name} failed: <ReplayPrivate>{detail}</ReplayPrivate>
        </>
      ) : (
        <>
          Failed: <ReplayPrivate>{detail}</ReplayPrivate>
        </>
      );
  }
}

function groupAnnouncement(running: boolean, count: number): string {
  if (running) return "Using tools…";

  return count === 1 ? "Used 1 tool" : `Used ${count} tools`;
}

function Head({
  className,
  marks,
  children,
}: {
  className: string;
  marks?: DataMarks | undefined;
  children: ReactNode;
}): React.JSX.Element {
  const toggle = useDisclosureSummaryClick();

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: a summary is the platform's own disclosure control, focusable and opened by Enter and Space; the click it already takes is routed to React's state.
    <summary className={className} {...marks} onClick={toggle}>
      {children}
    </summary>
  );
}

function Body({ children }: { children: ReactNode }): ReactNode {
  return useDisclosureBodyDrawn() ? children : null;
}

const CODE_CAP = 220;
const CAP_SLACK = 24;
const OPEN_MAX = 640;

export function ToolCallSection({
  label,
  block,
  shown = highlight(block),
  copied = block.text,
  copy,
  marks,
}: {
  label: string;
  block: ToolBlock;
  shown?: ReactNode;
  copied?: string | undefined;
  copy: Copy;
  marks?: DataMarks | undefined;
}): React.JSX.Element {
  const code = useRef<HTMLElement>(null);
  const finding = useDisclosureFinding();
  const [pressed, setPressed] = useState(false);
  const [height, setHeight] = useState(0);
  const full = pressed || finding;

  useLayoutEffect(() => {
    const inner = code.current;

    if (inner === null || typeof ResizeObserver === "undefined") return;
    const measure = () => setHeight(inner.parentElement?.scrollHeight ?? 0);
    const resized = new ResizeObserver(measure);
    measure();
    resized.observe(inner);

    return () => resized.disconnect();
  }, []);

  const capped = height > CODE_CAP + CAP_SLACK;

  return (
    <div className="ui-tcl__section" {...marks}>
      <div className="ui-tcl__section-head">
        <span className="ui-tcl__label">{label}</span>
        {copied === "" ? null : (
          <CopyButton text={copied} label={label.toLowerCase()} copy={copy} />
        )}
      </div>
      <pre
        className="ui-tcl__code"
        data-capped={(capped && !full) || undefined}
        data-scroll={(capped && full && height > OPEN_MAX) || undefined}
        style={capped ? { maxHeight: full ? Math.min(height, OPEN_MAX) : CODE_CAP } : undefined}
      >
        <code ref={code}>{shown}</code>
      </pre>
      {capped && !finding && (
        <button
          type="button"
          className="ui-tcl__more"
          aria-expanded={full}
          onClick={() => setPressed(!pressed)}
        >
          {full ? "Show less" : "Show all"}
        </button>
      )}
    </div>
  );
}

export function ToolCallPending({ label }: { label: string }): React.JSX.Element {
  return (
    <div className="ui-tcl__section">
      <div className="ui-tcl__section-head">
        <span className="ui-tcl__label">{label}</span>
      </div>
      <p className="ui-tcl__pending">Waiting for result…</p>
    </div>
  );
}

function ErrorNote({ text, copy }: { text: string; copy: Copy }): React.JSX.Element {
  return (
    <div className="ui-tcl__error" data-tool-error="">
      <ErrorIcon />
      <p className="ui-tcl__error-text" dir="auto">
        {text}
      </p>
      <CopyButton text={text} label="error" copy={copy} />
    </div>
  );
}

const COPIED_MS = 1400;

function CopyButton({
  text,
  label,
  copy,
}: {
  text: string;
  label: string;
  copy: Copy;
}): React.JSX.Element {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), COPIED_MS);

    return () => window.clearTimeout(timer);
  }, [copied]);

  const words = copied ? "Copied" : `Copy ${label}`;

  return (
    <button
      type="button"
      className="ui-tcl__copy"
      data-copied={copied || undefined}
      aria-label={words}
      title={words}
      onClick={() =>
        copy(text).then(
          () => setCopied(true),
          () => announce(ANNOUNCE.ALERT, "Could not copy"),
        )
      }
    >
      <svg className="ui-tcl__copy-icon" viewBox="0 0 16 16" aria-hidden="true">
        <rect x="5.5" y="5.5" width="8.5" height="8.5" rx="2" />
        <path d="M10.5 3.75v-.25A1.5 1.5 0 0 0 9 2H3.5A1.5 1.5 0 0 0 2 3.5V9a1.5 1.5 0 0 0 1.5 1.5h.25" />
      </svg>
      <svg className="ui-tcl__copy-done" viewBox="0 0 16 16" aria-hidden="true">
        <path d="M3.5 8.4 6.6 11.3 12.5 4.9" pathLength={1} />
      </svg>
    </button>
  );
}

function Spinner(): React.JSX.Element {
  return (
    <svg
      className="ui-tcl__spinner"
      viewBox="0 0 16 16"
      role="img"
      aria-label={glyphStateWords(GLYPH_STATE.WORKING, false)}
    >
      <circle cx="8" cy="8" r="6" />
      <path d="M8 2a6 6 0 0 1 6 6" />
    </svg>
  );
}

function ErrorIcon(): React.JSX.Element {
  return (
    <svg className="ui-tcl__err" viewBox="0 0 16 16" aria-hidden="true">
      <circle cx="8" cy="8" r="7" />
      <path d="M8 4.9v3.5M8 10.9v.1" />
    </svg>
  );
}

function Chevron(): React.JSX.Element {
  return (
    <svg className="ui-tcl__chevron" viewBox="0 0 12 12" aria-hidden="true">
      <path d="M3.5 5.25 6 7.75l2.5-2.5" />
    </svg>
  );
}

function Stopwatch({ startedAt }: { startedAt: number }): React.JSX.Element {
  const ms = Math.max(0, useTenth() - startedAt);

  return (
    <time
      className="ui-tcl__time"
      dateTime={`PT${String(Math.floor(ms / 1000))}S`}
      role="timer"
      aria-live="off"
    >
      {formatMs(ms)}
    </time>
  );
}

function formatMs(ms: number): string {
  if (ms < 60_000) return `${(Math.floor(ms / 100) / 10).toFixed(1)}s`;
  const s = Math.floor(ms / 1000);

  if (s < 3600) return `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s`;
  const h = Math.floor(s / 3600);

  if (h < 24) return `${h}h ${String(Math.floor(s / 60) % 60).padStart(2, "0")}m`;

  return `${Math.floor(h / 24)}d ${h % 24}h`;
}

const TOKEN =
  /("(?:[^"\\]|\\.)*")(\s*:)?|\b(?:true|false|null)\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/gu;

const FIELD_NAME = /^(\s*(?:- )*)([^\s:][^:]*:)(.*)$/u;

const LITERAL = /^(?:true|false|null)$/u;
const NUMBER = /^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/u;

function valueKind(value: string): string {
  if (LITERAL.test(value)) return "lit";

  return NUMBER.test(value) ? "num" : "str";
}

function highlight(block: ToolBlock): ReactNode {
  switch (block.kind) {
    case TOOL_BLOCK.JSON:
      return highlightJson(block.text);
    case TOOL_BLOCK.FIELDS:
      return highlightFields(block.text);
    case TOOL_BLOCK.PATCH:
      return patchRows(block.text);
    case TOOL_BLOCK.COMMAND:
    case TOOL_BLOCK.TEXT:
    case TOOL_BLOCK.MARKDOWN:
      return block.text;
  }
}

function highlightJson(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;

  for (const match of text.matchAll(TOKEN)) {
    const [whole, quoted, colon] = match;

    if (match.index > last) out.push(text.slice(last, match.index));

    if (quoted !== undefined && colon !== undefined) {
      out.push(
        <span key={match.index} className="ui-tcl__t-key">
          {quoted}
        </span>,
        colon,
      );
    } else {
      out.push(
        <span key={match.index} className={`ui-tcl__t-${valueKind(whole)}`}>
          {whole}
        </span>,
      );
    }

    last = match.index + whole.length;
  }

  if (last < text.length) out.push(text.slice(last));

  return out;
}

function highlightFields(text: string): ReactNode[] {
  return text.split("\n").map((line, at) => {
    const [, lead = "", name, value = line] = FIELD_NAME.exec(line) ?? [];

    return (
      <span key={at}>
        {at > 0 ? "\n" : null}
        {lead}
        {name === undefined ? null : <span className="ui-tcl__t-key">{name}</span>}
        <span className={`ui-tcl__t-${valueKind(value.trim())}`}>{value}</span>
      </span>
    );
  });
}

function patchRow(line: string): CodeRow {
  if (line.startsWith("+")) return CODE_ROW.ADDED;

  return line.startsWith("-") ? CODE_ROW.REMOVED : CODE_ROW.CONTEXT;
}

function patchRows(text: string): ReactNode[] {
  return text.split("\n").map((line, at) => (
    <span key={at} className="ui-tcl__row" data-row={patchRow(line)}>
      {line === "" ? "\n" : line}
    </span>
  ));
}

export function ToolCallInk({ children }: { children: ReactNode }): React.JSX.Element {
  return <span className="ui-tcl__t-key">{children}</span>;
}
