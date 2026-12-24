import {
  createContext,
  type HTMLAttributes,
  type ReactNode,
  startTransition,
  useContext,
  useEffect,
  useState,
} from "react";
import { afterPaint } from "../../after-paint.js";

const OWN_CONTROL =
  "a, button, summary, input, textarea, select, label, [role='button'], [role='tab']";

const NO_HOVER = "(hover: none)";

const FRAME = "ui-message group/message";

export const MESSAGE_ACTIONS_LOOK = {
  INLINE: "inline",
  FLOATING: "floating",
} as const;

export type MessageActionsLook = (typeof MESSAGE_ACTIONS_LOOK)[keyof typeof MESSAGE_ACTIONS_LOOK];

const ACTIONS =
  "ui-message-actions flex flex-none items-center gap-ui-2 transition-opacity duration-(--ui-duration-pane) ease-motion-exit [&:is(:where(:root[data-keyboard=true])_:focus-within)]:opacity-100 data-[held]:opacity-100 group-hover/message:opacity-100";

const ACTIONS_LOOK = {
  [MESSAGE_ACTIONS_LOOK.INLINE]: "opacity-quiet no-hover:opacity-100",
  [MESSAGE_ACTIONS_LOOK.FLOATING]:
    "pointer-events-none rounded-ui-10 border border-border bg-popover p-ui-2 opacity-0 shadow-card-soft [&:is(:where(:root[data-keyboard=true])_:focus-within)]:pointer-events-auto data-[held]:pointer-events-auto group-hover/message:pointer-events-auto no-hover:group-data-[actions-shown=true]/message:pointer-events-auto no-hover:group-data-[actions-shown=true]/message:opacity-100",
} as const satisfies Record<MessageActionsLook, string>;

const HELD_ACTION = "ui-message-action-held inline-flex size-message-action flex-none";

const ActionsDrawnContext = createContext(true);

interface ActionsDrawn {
  readonly drawn: boolean;
  readonly draw: () => void;
}

function useActionsDrawn(): ActionsDrawn {
  const [drawn, setDrawn] = useState(false);
  useEffect(() => {
    if (drawn) return undefined;

    return afterPaint(() => startTransition(() => setDrawn(true)));
  }, [drawn]);

  return { drawn, draw: () => setDrawn(true) };
}

export function MessageFrame({
  revealActionsOnTap = false,
  className,
  children,
  onFocus,
  onPointerEnter,
  ...props
}: Omit<HTMLAttributes<HTMLDivElement>, "className" | "onClick"> & {
  revealActionsOnTap?: boolean;
  className?: string | undefined;
}): React.JSX.Element {
  const [actionsShown, setActionsShown] = useState(false);
  const actions = useActionsDrawn();

  const tap = (event: React.MouseEvent<HTMLDivElement>) => {
    actions.draw();

    if (event.defaultPrevented) return;

    if (event.target instanceof Element && event.target.closest(OWN_CONTROL) !== null) return;

    if (window.getSelection()?.isCollapsed === false) return;

    if (!window.matchMedia(NO_HOVER).matches) return;
    setActionsShown((shown) => !shown);
  };

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: a tap stands in for the hover a finger lacks; the keyboard reaches the actions themselves, which show while they hold it.
    // biome-ignore lint/a11y/useKeyWithClickEvents: as above, the keyboard needs no key here, since focusing an action shows the bar.
    <div
      {...props}
      className={className === undefined ? FRAME : `${FRAME} ${className}`}
      data-actions-shown={actionsShown ? "true" : undefined}
      onClick={revealActionsOnTap ? tap : undefined}
      onFocus={(event) => {
        actions.draw();
        onFocus?.(event);
      }}
      onPointerEnter={(event) => {
        actions.draw();
        onPointerEnter?.(event);
      }}
    >
      <ActionsDrawnContext value={actions.drawn}>{children}</ActionsDrawnContext>
    </div>
  );
}

export function HeldMessageAction({ children }: { children: ReactNode }): ReactNode {
  return useContext(ActionsDrawnContext) ? children : <span className={HELD_ACTION} aria-hidden />;
}

export function MessageActions({
  held = false,
  look = MESSAGE_ACTIONS_LOOK.INLINE,
  children,
}: {
  look?: MessageActionsLook | undefined;
  held?: boolean | undefined;
  children?: ReactNode;
}): React.JSX.Element {
  return (
    <div className={`${ACTIONS} ${ACTIONS_LOOK[look]}`} data-held={held ? "" : undefined}>
      {children}
    </div>
  );
}
