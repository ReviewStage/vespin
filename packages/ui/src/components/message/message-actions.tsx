import {
  type MouseEventHandler,
  type ReactNode,
  type Ref,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { GLYPH } from "../../icons/glyph-registry.js";
import { useDisclosure } from "../../use-disclosure.js";
import { ANNOUNCE, announce } from "../announcer/announcer.js";
import { Tooltip } from "../tooltip/hint.js";
import { TooltipPill } from "../tooltip/tooltip.js";

const COPIED_MS = 1600;

const Glyph = ({ d }: { d: string }) => (
  <svg viewBox="0 0 16 16" className="ui-ma__glyph" aria-hidden="true">
    <path d={d} />
  </svg>
);

const icons = {
  copy: "M5.5 2A1.5 1.5 0 0 0 4 3.5V4h5A3 3 0 0 1 12 7v5h.5a1.5 1.5 0 0 0 1.5-1.5v-7A1.5 1.5 0 0 0 12.5 2h-7ZM3.5 5A1.5 1.5 0 0 0 2 6.5v6A1.5 1.5 0 0 0 3.5 14H9a1.5 1.5 0 0 0 1.5-1.5v-6A1.5 1.5 0 0 0 9 5H3.5Z",
  check:
    "M1.5 8a6.5 6.5 0 1 1 13 0 6.5 6.5 0 0 1-13 0Zm8.9-1.2a.5.5 0 0 0-.8-.6L7.44 9.23 6.35 8.15a.5.5 0 1 0-.7.7l1.5 1.5a.5.5 0 0 0 .76-.06l2.5-3.5Z",
  thumb:
    "M4.5 7v6.5H3a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1h1.5Zm1 6.5h5.95a1.5 1.5 0 0 0 1.47-1.2l.86-4.3A1.5 1.5 0 0 0 12.31 6.2H9.5l.42-2.08A1.4 1.4 0 0 0 7.3 3.1L5.5 6.8v6.7Z",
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
  tip?: string | null | undefined;
  pressed?: boolean | undefined;
  disabled?: boolean | undefined;
  done?: boolean | undefined;
  failed?: boolean | undefined;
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
  done = false,
  failed = false,
  ref,
  onClick,
  children,
  ...popup
}: MessageActionButtonProps): React.JSX.Element {
  return (
    <Tooltip label={tip ?? undefined}>
      <button
        ref={ref}
        type="button"
        className="ui-ma__btn"
        aria-label={label}
        aria-pressed={pressed}
        aria-disabled={disabled || undefined}
        data-done={done ? "" : undefined}
        data-failed={failed ? "" : undefined}
        onClick={disabled ? undefined : onClick}
        {...popup}
      >
        <span className="ui-ma__icon">{children}</span>
      </button>
    </Tooltip>
  );
}

const COPY_ANSWER = {
  COPIED: "Copied",
  FAILED: "Could not copy",
} as const;

type CopyAnswer = (typeof COPY_ANSWER)[keyof typeof COPY_ANSWER];

interface Answered {
  readonly words: CopyAnswer;
  readonly anchor: HTMLElement;
}

export function CopyMessageButton({
  text,
  copy: write,
}: {
  text: string;
  copy: (text: string) => Promise<void>;
}): React.JSX.Element {
  const id = useId();
  const [answer, setAnswer] = useState<Answered | undefined>(undefined);
  const [answering, setAnswering] = useState(false);
  const pill = useDisclosure(answering);
  useEffect(() => {
    if (!answer) return undefined;
    const t = window.setTimeout(() => setAnswering(false), COPIED_MS);

    return () => window.clearTimeout(t);
  }, [answer]);

  const say = (answered: Answered) => {
    setAnswer(answered);
    setAnswering(true);
  };

  const copy = (anchor: HTMLElement) => {
    write(text).then(
      () => {
        say({ words: COPY_ANSWER.COPIED, anchor });
        announce(ANNOUNCE.POLITE, COPY_ANSWER.COPIED);
      },
      () => {
        say({ words: COPY_ANSWER.FAILED, anchor });
        announce(ANNOUNCE.ALERT, COPY_ANSWER.FAILED);
      },
    );
  };

  const copied = answering && answer?.words === COPY_ANSWER.COPIED;
  const failed = answering && answer?.words === COPY_ANSWER.FAILED;

  return (
    <>
      <MessageActionButton
        label="Copy message"
        tip={pill.mounted ? null : "Copy"}
        done={copied}
        failed={failed}
        onClick={(event) => copy(event.currentTarget)}
      >
        <span className="ui-ma__morph">
          <span className="ui-ma__layer" data-on={answering ? undefined : ""}>
            <Glyph d={icons.copy} />
          </span>
          <span className="ui-ma__layer" data-on={copied ? "" : undefined}>
            <Glyph d={icons.check} />
          </span>
          <span className="ui-ma__layer" data-on={failed ? "" : undefined}>
            <GLYPH.FAILED />
          </span>
        </span>
      </MessageActionButton>
      {pill.mounted && answer?.anchor.isConnected ? (
        <TooltipPill
          id={id}
          ref={pill.ref}
          anchor={answer.anchor}
          leaving={pill.leaving}
          label={answer.words}
          fixedCopy
        />
      ) : null}
    </>
  );
}

export function ThumbGlyph({ down = false }: { down?: boolean | undefined }): React.JSX.Element {
  return (
    <span className="ui-ma__thumb" data-down={down ? "" : undefined}>
      <Glyph d={icons.thumb} />
    </span>
  );
}
