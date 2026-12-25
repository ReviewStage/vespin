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
      data-ui-message=""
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
  return useContext(ActionsDrawnContext) ? children : <span className="ui-ma__held" aria-hidden />;
}
