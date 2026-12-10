import { useKeptOnScreen, whileKeptShown } from "@repo/ui";
import {
  createContext,
  type RefCallback,
  useCallback,
  useContext,
  useLayoutEffect,
  useRef,
} from "react";

export const SHELL_MARK = {
  TASK_PAGE: "data-task-page",
  AGENTS_ROW: "data-agents-row",
  SIDE_PANEL: "data-side-panel",
  FULL_SCREEN_PANEL: "data-full-screen-panel",
} as const;

export type ShellMark = (typeof SHELL_MARK)[keyof typeof SHELL_MARK];

type HoldMark = (mark: ShellMark) => () => void;

interface ShellMarksHolder {
  readonly ref: RefCallback<HTMLElement>;
  readonly hold: HoldMark;
}

const ShellMarksContext = createContext<HoldMark>(() => () => undefined);

export function useShellMarks(): ShellMarksHolder {
  const held = useRef(new Map<ShellMark, number>());
  const element = useRef<HTMLElement | null>(null);

  const wear = useCallback((mark: ShellMark) => {
    const shell = element.current;

    if (shell === null) return;
    const count = held.current.get(mark) ?? 0;

    if (count > 0) shell.setAttribute(mark, "");
    else shell.removeAttribute(mark);
  }, []);

  const ref = useCallback<RefCallback<HTMLElement>>(
    (shell) => {
      element.current = shell;

      for (const mark of held.current.keys()) wear(mark);

      return () => {
        element.current = null;
      };
    },
    [wear],
  );

  const hold = useCallback<HoldMark>(
    (mark) => {
      held.current.set(mark, (held.current.get(mark) ?? 0) + 1);
      wear(mark);

      return () => {
        held.current.set(mark, (held.current.get(mark) ?? 1) - 1);
        wear(mark);
      };
    },
    [wear],
  );

  return { ref, hold };
}

export function ShellMarks({
  hold,
  children,
}: {
  hold: HoldMark;
  children: React.ReactNode;
}): React.JSX.Element {
  return <ShellMarksContext value={hold}>{children}</ShellMarksContext>;
}

export function useShellMark(mark: ShellMark | undefined): void {
  const hold = useContext(ShellMarksContext);
  const shown = useKeptOnScreen();

  useLayoutEffect(
    () => (mark === undefined ? undefined : whileKeptShown(shown, () => hold(mark))),
    [hold, mark, shown],
  );
}
