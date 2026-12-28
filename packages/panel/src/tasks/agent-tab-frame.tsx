import { cssCustomProperties, FILL_ELEMENT, Fill, joinRefs } from "@repo/ui";
import { createContext, type ReactNode, type Ref, useContext, useMemo, useState } from "react";
import { PaneDropScope, usePaneDrop } from "./drop-pane.js";

const AgentTabBox = createContext<HTMLElement | null>(null);

export function useAgentTabBox(): HTMLElement | null {
  return useContext(AgentTabBox);
}

export function AgentTabFrame({
  label,
  ref,
  drops = false,
  chips = false,
  children,
}: {
  label?: string | undefined;
  ref?: Ref<HTMLElement> | undefined;
  drops?: boolean | undefined;
  chips?: boolean | undefined;
  children: ReactNode;
}): React.JSX.Element {
  const [box, setBox] = useState<HTMLElement | null>(null);
  const held = useMemo(() => joinRefs(ref, setBox), [ref]);
  const pane = usePaneDrop();
  const drawn = <AgentTabBox value={box}>{children}</AgentTabBox>;

  return (
    <Fill
      as={FILL_ELEMENT.SECTION}
      ref={held}
      className="agent-tab relative"
      aria-label={label}
      data-chips={chips}
      {...(drops ? pane.target : undefined)}
    >
      {drops ? <PaneDropScope pane={pane}>{drawn}</PaneDropScope> : drawn}
    </Fill>
  );
}

export function AgentTabFoot({
  chipsRoom = 0,
  children,
}: {
  chipsRoom?: number | undefined;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <footer
      className="agent-tab-foot mt-auto flex-none"
      style={cssCustomProperties({ "--phone-dock-room": `${String(chipsRoom)}px` })}
    >
      {children}
    </footer>
  );
}
