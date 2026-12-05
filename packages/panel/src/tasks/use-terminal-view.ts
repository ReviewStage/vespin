import { useQuery } from "@tanstack/react-query";
import { Store, useSelector } from "@tanstack/react-store";
import { useCallback, useEffect, useLayoutEffect, useState } from "react";
import { useSideBundles } from "../bundle-loader.js";
import type { TerminalFind } from "../terminal/contract.js";
import { TERMINAL_STATE, type TerminalAction, type TerminalState } from "./terminal-model.js";
import type { TerminalSession } from "./terminal-session.js";
import { useOpenLink } from "./use-open-link.js";

export interface TerminalView {
  readonly state: TerminalState;
  readonly failed: boolean;
  readonly retryBundle: () => void;
  readonly find: TerminalFind | undefined;
  readonly screen: (element: HTMLDivElement | null) => void;
  readonly onAction: (action: TerminalAction) => void;
}

const NO_TERMINAL = new Store<TerminalState>({ kind: TERMINAL_STATE.CONNECTING });

export function useTerminalView(
  session: TerminalSession | undefined,
  shown: boolean,
): TerminalView {
  const openLink = useOpenLink();
  const { terminal } = useSideBundles();
  const loaded = useQuery(terminal);
  const retryBundle = () => void loaded.refetch();
  const module = loaded.data;
  const state = useSelector(session?.states ?? NO_TERMINAL);
  const [element, setElement] = useState<HTMLDivElement | null>(null);
  const [find, setFind] = useState<TerminalFind | undefined>(undefined);

  useLayoutEffect(() => {
    if (session !== undefined) session.openLink = openLink;
  });

  useEffect(() => {
    if (session === undefined || !shown || module === undefined || element === null) return;
    session.show(module, element);
    session.screen?.focus();
    setFind(session.screen?.find);

    return () => session.hide();
  }, [session, shown, module, element]);

  const onAction = useCallback((action: TerminalAction) => session?.act(action), [session]);

  return {
    state,
    failed: loaded.isError,
    retryBundle,
    find,
    screen: setElement,
    onAction,
  };
}
