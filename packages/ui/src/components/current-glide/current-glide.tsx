import { m } from "motion/react";
import { createContext, type ReactNode, useContext, useId } from "react";

const CurrentGlideContext = createContext<string | undefined>(undefined);

export function CurrentGlide({ children }: { children: ReactNode }): React.JSX.Element {
  const id = useId();

  return <CurrentGlideContext value={id}>{children}</CurrentGlideContext>;
}

export function useCurrentGlides(): boolean {
  return useContext(CurrentGlideContext) !== undefined;
}

export function CurrentFill(): React.JSX.Element | null {
  const id = useContext(CurrentGlideContext);

  if (id === undefined) return null;

  return (
    <m.span
      layoutId={id}
      className="ui-current-fill pointer-events-none absolute inset-0 -z-1 [border-radius:inherit]"
      aria-hidden="true"
    />
  );
}
