import type { FeedbackWorkspace } from "@repo/features/feedback";
import type { Experiment } from "@repo/settings";
import { createContext, useContext } from "react";

const OpenFeedbackContext = createContext<(about: Experiment) => void>(() => undefined);

const OpenConnectionRequestContext = createContext<
  (workspace: FeedbackWorkspace | undefined) => void
>(() => undefined);

export const OpenFeedbackProvider = OpenFeedbackContext.Provider;

export const OpenConnectionRequestProvider = OpenConnectionRequestContext.Provider;

export function useOpenFeedback(): (about: Experiment) => void {
  return useContext(OpenFeedbackContext);
}

export function useOpenConnectionRequest(): (workspace: FeedbackWorkspace | undefined) => void {
  return useContext(OpenConnectionRequestContext);
}
