import { FILL_ELEMENT, Fill, joinRefs } from "@repo/ui";
import { createContext, type ReactNode, type Ref, useContext, useMemo, useState } from "react";

const AgentTabBox = createContext<HTMLElement | null>(null);

export function useAgentTabBox(): HTMLElement | null {
  return useContext(AgentTabBox);
}

export function AgentTabFrame({
  label,
  ref,
  children,
}: {
  label?: string | undefined;
  ref?: Ref<HTMLElement> | undefined;
  children: ReactNode;
}): React.JSX.Element {
  const [box, setBox] = useState<HTMLElement | null>(null);
  const held = useMemo(() => joinRefs(ref, setBox), [ref]);

  return (
    <Fill as={FILL_ELEMENT.SECTION} ref={held} className="agent-tab relative" aria-label={label}>
      <AgentTabBox value={box}>{children}</AgentTabBox>
    </Fill>
  );
}

export function AgentTabFoot({ children }: { children: ReactNode }): React.JSX.Element {
  return <footer className="agent-tab-foot mt-auto flex-none">{children}</footer>;
}
