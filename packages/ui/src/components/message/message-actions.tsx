import {
  type MouseEventHandler,
  type ReactNode,
  type Ref,
  useEffect,
  useRef,
  useState,
} from "react";
import { REPLAY_PRIVATE } from "../../session-replay-marks.js";
import { ANNOUNCE, announce } from "../announcer/announcer.js";

const COPIED_MS = 1600;

const SWAP_MS = 300;

type Line = { id: string; node: ReactNode };

function Swap({ id, children }: { id: string; children: ReactNode }): React.JSX.Element {
  const last = useRef<Line>({ id, node: children });
  const [shownId, setShownId] = useState(id);
  const [out, setOut] = useState<Line | null>(null);

  if (shownId !== id) {
    setShownId(id);
    setOut(last.current);
  }

  last.current = { id, node: children };
  useEffect(() => {
    if (!out) return undefined;
    const timer = window.setTimeout(() => setOut(null), SWAP_MS);

    return () => window.clearTimeout(timer);
  }, [out]);

  return (
    <span className="ui-ma__swap">
      {out && (
        <span key={`out-${out.id}`} className="ui-ma__swap-item" data-out="" aria-hidden="true">
          {out.node}
        </span>
      )}
      <span key={id} className="ui-ma__swap-item">
        {children}
      </span>
    </span>
  );
}

const Glyph = ({ d }: { d: string }) => (
  <svg viewBox="0 0 24 24" className="ui-ma__glyph" aria-hidden="true">
    <path d={d} />
  </svg>
);

const icons = {
  copy: "M9 9.5A1.5 1.5 0 0 1 10.5 8h8A1.5 1.5 0 0 1 20 9.5v9a1.5 1.5 0 0 1-1.5 1.5h-8A1.5 1.5 0 0 1 9 18.5zM15 8V5.5A1.5 1.5 0 0 0 13.5 4h-8A1.5 1.5 0 0 0 4 5.5v9A1.5 1.5 0 0 0 5.5 16H9",
  check: "M5.5 12.5l4.2 4.2L18.5 7.8",
  thumb:
    "M7.5 10.5v9M7.5 10.5l3.3-6a1.8 1.8 0 0 1 3.3 1.2l-.6 3.8H18a2 2 0 0 1 2 2.3l-1.2 6.4a2 2 0 0 1-2 1.8H5a1 1 0 0 1-1-1v-7.5a1 1 0 0 1 1-1z",
};

export function MessageActions({
  quiet = true,
  floating = false,
  held = false,
  label = "Message actions",
  children,
}: {
  quiet?: boolean | undefined;
  floating?: boolean | undefined;
  held?: boolean | undefined;
  label?: string | undefined;
  children?: ReactNode;
}): React.JSX.Element {
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = rootRef.current;
    const message = quiet ? el?.closest<HTMLElement>("[data-ui-message]") : null;

    if (!el || !message) return undefined;
    let pointer = false;

    const sync = () =>
      el.toggleAttribute("data-hot", pointer || message.contains(document.activeElement));

    const enter = () => {
      pointer = true;
      sync();
    };

    const leave = () => {
      pointer = false;
      sync();
    };

    const focus = () => requestAnimationFrame(sync);
    message.addEventListener("pointerenter", enter);
    message.addEventListener("pointerleave", leave);
    message.addEventListener("focusin", focus);
    message.addEventListener("focusout", focus);

    return () => {
      message.removeEventListener("pointerenter", enter);
      message.removeEventListener("pointerleave", leave);
      message.removeEventListener("focusin", focus);
      message.removeEventListener("focusout", focus);
      el.removeAttribute("data-hot");
    };
  }, [quiet]);

  return (
    <div
      ref={rootRef}
      className="ui-ma"
      data-quiet={quiet ? "" : undefined}
      data-floating={floating ? "" : undefined}
      data-active={held ? "" : undefined}
    >
      {/* biome-ignore lint/a11y/useSemanticElements: a fieldset groups form fields, and these are buttons. */}
      <div className="ui-ma__bar" role="group" aria-label={label}>
        {children}
      </div>
    </div>
  );
}

export interface MessageActionButtonProps {
  label: string;
  tip?: string | undefined;
  pressed?: boolean | undefined;
  disabled?: boolean | undefined;
  flash?: boolean | undefined;
  done?: boolean | undefined;
  ref?: Ref<HTMLButtonElement> | undefined;
  onClick: MouseEventHandler<HTMLButtonElement>;
  "aria-haspopup"?: "menu" | "dialog" | undefined;
  "aria-expanded"?: boolean | undefined;
  "aria-controls"?: string | undefined;
  children: ReactNode;
}

export function MessageActionButton({
  label,
  tip = label,
  pressed,
  disabled = false,
  flash = false,
  done = false,
  ref,
  onClick,
  children,
  ...popup
}: MessageActionButtonProps): React.JSX.Element {
  return (
    <span className="ui-ma__item" data-flash={flash ? "" : undefined}>
      <button
        ref={ref}
        type="button"
        className="ui-ma__btn"
        aria-label={label}
        aria-description={tip === label || flash ? undefined : tip}
        aria-pressed={pressed}
        aria-disabled={disabled || undefined}
        data-done={done ? "" : undefined}
        onClick={disabled ? undefined : onClick}
        {...popup}
      >
        <span className="ui-ma__icon">{children}</span>
      </button>
      <span className={`ui-ma__tip ${REPLAY_PRIVATE}`} aria-hidden="true">
        <Swap id={tip}>{tip}</Swap>
      </span>
    </span>
  );
}

const COPY_ANSWER = {
  COPIED: "Copied",
  FAILED: "Could not copy",
} as const;

type CopyAnswer = (typeof COPY_ANSWER)[keyof typeof COPY_ANSWER];

export function CopyMessageButton({
  text,
  copy: write,
}: {
  text: string;
  copy: (text: string) => Promise<void>;
}): React.JSX.Element {
  const [answer, setAnswer] = useState<{ readonly words: CopyAnswer } | undefined>(undefined);
  useEffect(() => {
    if (!answer) return undefined;
    const t = window.setTimeout(() => setAnswer(undefined), COPIED_MS);

    return () => window.clearTimeout(t);
  }, [answer]);

  const copy = () => {
    write(text).then(
      () => {
        setAnswer({ words: COPY_ANSWER.COPIED });
        announce(ANNOUNCE.POLITE, COPY_ANSWER.COPIED);
      },
      () => {
        setAnswer({ words: COPY_ANSWER.FAILED });
        announce(ANNOUNCE.ALERT, COPY_ANSWER.FAILED);
      },
    );
  };

  const copied = answer?.words === COPY_ANSWER.COPIED;

  return (
    <MessageActionButton
      label="Copy message"
      tip={answer?.words ?? "Copy"}
      flash={answer !== undefined}
      done={copied}
      onClick={copy}
    >
      <span className="ui-ma__morph">
        <span className="ui-ma__layer" data-on={copied ? undefined : ""}>
          <Glyph d={icons.copy} />
        </span>
        <span className="ui-ma__layer ui-ma__layer--check" data-on={copied ? "" : undefined}>
          <Glyph d={icons.check} />
        </span>
      </span>
    </MessageActionButton>
  );
}

export function ThumbGlyph({ down = false }: { down?: boolean | undefined }): React.JSX.Element {
  return (
    <span className="ui-ma__thumb" data-down={down ? "" : undefined}>
      <Glyph d={icons.thumb} />
    </span>
  );
}
