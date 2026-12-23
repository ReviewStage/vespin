import { createElement, type ReactNode } from "react";
import { PreferencesWorkspaceProvider } from "../account-choices.js";

export const SHOWN_WORKSPACE = "workspace-1";

export function inShown<Held>(held: Held) {
  return { [SHOWN_WORKSPACE]: held };
}

export function inShownWorkspace(children: ReactNode): ReactNode {
  return createElement(PreferencesWorkspaceProvider, { value: SHOWN_WORKSPACE }, children);
}
