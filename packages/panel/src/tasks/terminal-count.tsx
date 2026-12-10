import { countWords } from "@repo/features/words";
import { useContext } from "react";
import { useHeldShells } from "./terminal-held.js";
import type { TerminalKind } from "./terminal-session.js";
import { TerminalsContext } from "./use-terminal-session.js";
import { useWindowAccount } from "./window-account.js";

export function TerminalCount({
  kind,
  agentId,
}: {
  kind: TerminalKind;
  agentId: string;
}): React.JSX.Element {
  const count = useHeldShells(
    useContext(TerminalsContext).held,
    useWindowAccount(),
    kind,
    agentId,
  ).length;

  return <>{count === 0 ? null : countWords(count, { one: "terminal", many: "terminals" })}</>;
}
