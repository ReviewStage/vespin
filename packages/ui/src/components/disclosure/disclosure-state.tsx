import { createContext, type ReactNode, type RefObject, useContext, useState } from "react";
import { useUntilFound } from "../../use-until-found.js";

export interface DisclosureState {
  readonly open: boolean;
  readonly toggle: () => void;
}

export interface DisclosureControl {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}

export interface DisclosureFound<Element extends HTMLElement> {
  readonly state: DisclosureState;
  readonly drawn: boolean;
  readonly rest: RefObject<Element | null>;
}

const FindContext = createContext(false);

export interface FrameCells {
  readonly lead: boolean;
  readonly actions: boolean;
}

export const FrameContext = createContext<FrameCells | undefined>(undefined);
export const ScopeFrameContext = createContext<FrameCells | undefined>(undefined);

const StateContext = createContext<DisclosureState | undefined>(undefined);

export function useDisclosureScope(): DisclosureState | undefined {
  return useContext(StateContext);
}

export function useDisclosureState(): DisclosureState {
  const state = useDisclosureScope();

  if (state === undefined) throw new Error("A disclosure's parts must be drawn inside one");

  return state;
}

export function useDisclosureBodyDrawn(): boolean {
  const { open } = useDisclosureState();
  const finding = useContext(FindContext);

  return open || finding;
}

export function useDisclosurePreviewShown(inBody: boolean): boolean {
  const drawn = useDisclosureBodyDrawn();

  return !(inBody && drawn);
}

export function useDisclosureFold(
  defaultOpen: boolean,
  control?: DisclosureControl | undefined,
): DisclosureState {
  const [kept, setKept] = useState(defaultOpen);
  const open = control === undefined ? kept : control.open;

  return {
    open,
    toggle: () => {
      if (control === undefined) setKept(!open);
      else control.onOpenChange(!open);
    },
  };
}

export function DisclosureScope({
  state,
  children,
}: {
  state: DisclosureState;
  children: ReactNode;
}): React.JSX.Element {
  const frame = useContext(FrameContext);

  return (
    <StateContext value={state}>
      <ScopeFrameContext value={frame}>
        <FrameContext value={undefined}>{children}</FrameContext>
      </ScopeFrameContext>
    </StateContext>
  );
}

export function DisclosureFind({
  finding,
  children,
}: {
  finding: boolean;
  children: ReactNode;
}): React.JSX.Element {
  return <FindContext value={finding}>{children}</FindContext>;
}

export function useDisclosureFinding(): boolean {
  return useContext(FindContext);
}

export function useDisclosureFound<Element extends HTMLElement>(
  state: DisclosureState,
  folds: boolean,
): DisclosureFound<Element> {
  const finding = useContext(FindContext);
  const [found, setFound] = useState(false);

  if (found && !finding) setFound(false);
  const shown = found ? { open: true, toggle: () => setFound(false) } : state;
  const rest = useUntilFound<Element>(folds && finding && !shown.open, () => setFound(true));

  return { state: shown, drawn: !folds || shown.open || finding, rest };
}
