import { Toast as BaseToast } from "@base-ui/react/toast";
import { Duration } from "effect";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AlertIcon, CircleCheckIcon } from "../../icons/lucide-glyphs.js";
import { type MarkProvider, PROVIDER_MARK_SIZE, ProviderMark } from "../../marks/provider-mark.js";
import { ReplayPrivate, ReplayWords } from "../../session-replay-marks.js";
import { STATUS_TONE } from "../../status-tone.js";
import { BUTTON_SIZE } from "../button/button.js";
import { CopyButton } from "../copy-button/copy-button.js";
import { EdgeClip } from "../edge-clip/edge-clip.js";
import {
  INLINE_REF_LOOK,
  INLINE_REF_NAME,
  InlineRef,
  type InlineRefName,
} from "../inline-ref/inline-ref.js";
import { INLINE_REF_FIT } from "../inline-ref/inline-ref-fit.js";
import { SpinnerRing } from "../spinner/spinner.js";
import { type StandingToast, TOAST_HOLD, type ToastStackManager } from "../toast/toast.js";

export type ToastTone =
  | typeof STATUS_TONE.COMPLETE
  | typeof STATUS_TONE.DANGER
  | typeof STATUS_TONE.ATTENTION
  | typeof STATUS_TONE.WORKING;

export interface ToastChip {
  readonly glyph: ReactNode;
  readonly label: string;
  readonly kind?: string | undefined;
  readonly name?: InlineRefName | undefined;
}

export interface ToastCopy {
  readonly text: string;
  readonly what: string;
  readonly copy: (text: string) => Promise<void>;
}

export interface NotificationAction {
  readonly label: string;
  readonly href?: string | undefined;
  readonly onPress: () => void;
}

export interface NotificationCardProps {
  readonly tone: ToastTone;
  readonly glyph?: (() => React.JSX.Element) | undefined;
  readonly mark?: MarkProvider | undefined;
  readonly words: string;
  readonly replayMasked?: boolean | undefined;
  readonly chip?: ToastChip | undefined;
  readonly afterChip?: string | undefined;
  readonly detail?: string | undefined;
  readonly action?: NotificationAction | undefined;
  readonly copy?: ToastCopy | undefined;
  readonly onDismiss: () => void;
}

const PATTERN = {
  ORBIT: "orbit",
  GRID: "grid",
  RAYS: "rays",
} as const;

type NoticePattern = (typeof PATTERN)[keyof typeof PATTERN];

const BADGE = {
  [STATUS_TONE.COMPLETE]: { label: "Notice", pattern: PATTERN.ORBIT },
  [STATUS_TONE.DANGER]: { label: "Error", pattern: PATTERN.RAYS },
  [STATUS_TONE.ATTENTION]: { label: "Attention", pattern: PATTERN.GRID },
  [STATUS_TONE.WORKING]: { label: "Working", pattern: PATTERN.ORBIT },
} as const satisfies Record<ToastTone, { label: string; pattern: NoticePattern }>;

const PEEK = 12;
const DEEPEST = 2;
const LEAVING_SLIDE = 40;

function Stack<Data extends object>({
  label,
  container,
  draw,
}: {
  label: string;
  container: HTMLElement | null | undefined;
  draw: (toast: StandingToast<Data>) => ReactNode;
}): ReactNode {
  const { toasts: items } = BaseToast.useToastManager<Data>();
  const [heights, setHeights] = useState<Readonly<Record<string, number>>>({});
  const refs = useRef(new Map<string, HTMLElement>());

  const visible = items.filter((item) => item.transitionStatus !== "ending");
  const behind = Math.min(visible.length - 1, DEEPEST);

  useLayoutEffect(() => {
    const measure = () => {
      const next: Record<string, number> = {};

      for (const [id, body] of refs.current) next[id] = body.offsetHeight;
      setHeights(next);
    };

    measure();

    if (typeof ResizeObserver === "undefined") return;
    const resized = new ResizeObserver(measure);

    for (const body of refs.current.values()) resized.observe(body);

    return () => resized.disconnect();
  }, [items]);

  const front = visible[0] ? (heights[visible[0].id] ?? 0) : 0;

  return createPortal(
    <BaseToast.Viewport
      render={<section />}
      className="ui-ns"
      aria-label={label}
      style={{ height: visible.length > 0 ? front + behind * PEEK : 0 }}
    >
      {items.map((item, index) => {
        const gone = item.transitionStatus === "ending";
        const depth = items.slice(0, index).filter((above) => visible.includes(above)).length;
        const isBehind = depth > 0;
        const step = Math.min(depth, DEEPEST);
        const deepest = gone ? Math.min(visible.length, DEEPEST) : behind;
        const y = (step - deepest) * PEEK;
        const slides = gone && !isBehind;

        return (
          <BaseToast.Root
            key={item.id}
            toast={item}
            swipeDirection={[]}
            render={<article />}
            className="ui-ns__card"
            data-depth={gone ? undefined : depth}
            data-leaving={gone || undefined}
            tabIndex={isBehind || gone ? -1 : 0}
            {...(isBehind || gone ? { "aria-hidden": true } : {})}
            style={{
              zIndex: 10 - depth,
              transform: slides
                ? `translate(${LEAVING_SLIDE}px, ${y}px) scale(0.98)`
                : `translateY(${y}px) scale(${1 - step * 0.05})`,
              opacity: depth > DEEPEST ? 0 : undefined,
              maxHeight: isBehind && front > 0 ? front : undefined,
            }}
          >
            <EdgeClip>
              <div
                ref={(body) => {
                  if (body) refs.current.set(item.id, body);
                  else refs.current.delete(item.id);
                }}
                className="ui-ns__body"
                inert={isBehind || gone}
              >
                {draw(item)}
              </div>
            </EdgeClip>
          </BaseToast.Root>
        );
      })}
    </BaseToast.Viewport>,
    container ?? document.body,
  );
}

export function NotificationStack<Data extends object>({
  manager,
  label,
  container,
  children,
}: {
  manager: ToastStackManager<Data>;
  label: string;
  container?: HTMLElement | null | undefined;
  children: (toast: StandingToast<Data>) => ReactNode;
}): React.JSX.Element {
  return (
    <BaseToast.Provider toastManager={manager} timeout={Duration.toMillis(TOAST_HOLD)}>
      <Stack label={label} container={container} draw={children} />
    </BaseToast.Provider>
  );
}

export function NotificationCard({
  tone,
  glyph,
  mark,
  words,
  replayMasked,
  chip,
  afterChip,
  detail,
  action,
  copy,
  onDismiss,
}: NotificationCardProps): React.JSX.Element {
  const press = () => {
    onDismiss();
    action?.onPress();
  };

  return (
    <>
      <Pattern kind={BADGE[tone].pattern} />
      <div className="ui-ns__top">
        <span className="ui-ns__badge">
          <span className="ui-ns__glyph" data-tone={tone} aria-hidden="true">
            <Lead tone={tone} glyph={glyph} mark={mark} />
          </span>
          {BADGE[tone].label}
        </span>
        <span className="ui-ns__acts">
          {copy === undefined ? null : (
            <CopyButton
              text={copy.text}
              what={copy.what}
              copy={copy.copy}
              size={BUTTON_SIZE.COMPACT}
            />
          )}
          <button type="button" className="ui-ns__close" aria-label="Dismiss" onClick={onDismiss}>
            <CloseIcon />
          </button>
        </span>
      </div>
      <BaseToast.Title className="ui-ns__title" dir="auto">
        <ReplayWords masked={replayMasked}>{words}</ReplayWords>
        {chip === undefined ? null : (
          <>
            {" "}
            <ReplayPrivate>
              <InlineRef
                look={INLINE_REF_LOOK.PILL}
                fit={INLINE_REF_FIT.FLOW}
                name={chip.name ?? INLINE_REF_NAME.NAME}
                glyph={chip.glyph}
                label={chip.label}
                kind={chip.kind}
                hint={false}
              />
            </ReplayPrivate>
          </>
        )}
        {afterChip === undefined ? null : ` ${afterChip}`}
      </BaseToast.Title>
      {detail === undefined ? null : (
        <BaseToast.Description className="ui-ns__text" dir="auto">
          <ReplayWords masked={replayMasked}>{detail}</ReplayWords>
        </BaseToast.Description>
      )}
      {action === undefined ? null : action.href === undefined ? (
        <button type="button" className="ui-ns__btn" dir="auto" onClick={press}>
          {action.label}
        </button>
      ) : (
        <a
          className="ui-ns__btn"
          dir="auto"
          href={action.href}
          onClick={(event) => {
            event.preventDefault();
            press();
          }}
        >
          {action.label}
          <ArrowIcon />
        </a>
      )}
    </>
  );
}

function Lead({
  tone,
  glyph: Glyph,
  mark,
}: Pick<NotificationCardProps, "tone" | "glyph" | "mark">): React.JSX.Element {
  if (mark !== undefined) return <ProviderMark provider={mark} size={PROVIDER_MARK_SIZE.SLOT} />;

  if (Glyph !== undefined) return <Glyph />;

  if (tone === STATUS_TONE.WORKING) return <SpinnerRing />;

  return tone === STATUS_TONE.COMPLETE ? <CircleCheckIcon /> : <AlertIcon />;
}

function Pattern({ kind }: { kind: NoticePattern }): React.JSX.Element {
  return (
    <svg
      className="ui-ns__pattern"
      viewBox="0 0 220 160"
      preserveAspectRatio="xMaxYMin slice"
      fill="none"
      aria-hidden="true"
    >
      {kind === PATTERN.ORBIT && (
        <>
          <circle cx="190" cy="10" r="46" />
          <circle cx="190" cy="10" r="86" />
          <circle cx="190" cy="10" r="128" />
          <path d="M60 160 220 0M0 58h220M150 0v160" />
          <circle cx="150" cy="58" r="3.5" className="ui-ns__dot" />
        </>
      )}
      {kind === PATTERN.GRID && (
        <>
          {[30, 60, 90, 120, 150, 180, 210].map((x) => (
            <path key={`x${x}`} d={`M${x} 0v160`} />
          ))}
          {[20, 50, 80, 110, 140].map((y) => (
            <path key={`y${y}`} d={`M0 ${y}h220`} />
          ))}
          <rect x="150" y="50" width="30" height="30" className="ui-ns__fill" />
          <circle cx="180" cy="50" r="3.5" className="ui-ns__dot" />
        </>
      )}
      {kind === PATTERN.RAYS && (
        <>
          {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
            <path
              key={i}
              d={`M210 6 L${210 - Math.cos((i * Math.PI) / 16) * 230} ${6 + Math.sin((i * Math.PI) / 16) * 230}`}
            />
          ))}
          <path d="M120 6a90 90 0 0 0 90 90" />
          <circle cx="146" cy="70" r="3.5" className="ui-ns__dot" />
        </>
      )}
    </svg>
  );
}

function CloseIcon(): React.JSX.Element {
  return (
    <svg
      viewBox="0 0 16 16"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d="m4 4 8 8M12 4l-8 8" />
    </svg>
  );
}

function ArrowIcon(): React.JSX.Element {
  return (
    <svg
      viewBox="0 0 16 16"
      width="14"
      height="14"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M5 11 11 5M6 5h5v5" />
    </svg>
  );
}
