import type { FeedbackWorkspace } from "@repo/features/feedback";
import { createContext, useContext } from "react";

export interface FeedbackFeature {
  readonly flag: string;
  readonly name: string;
}

const OpenFeedbackContext = createContext<(about: FeedbackFeature) => void>(() => undefined);

const OpenConnectionRequestContext = createContext<
  (workspace: FeedbackWorkspace | undefined) => void
>(() => undefined);

export const OpenFeedbackProvider = OpenFeedbackContext.Provider;

export const OpenConnectionRequestProvider = OpenConnectionRequestContext.Provider;

export function useOpenFeedback(): (about: FeedbackFeature) => void {
  return useContext(OpenFeedbackContext);
}

export function useOpenConnectionRequest(): (workspace: FeedbackWorkspace | undefined) => void {
  return useContext(OpenConnectionRequestContext);
}
