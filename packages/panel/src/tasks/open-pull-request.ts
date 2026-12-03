import type { NumberedAddress } from "@repo/features/link-grammar";
import { createContext, useContext } from "react";

const OpenPullRequestContext = createContext<((pullRequest: NumberedAddress) => void) | undefined>(
  undefined,
);

export const OpenPullRequestProvider = OpenPullRequestContext.Provider;

export function useOpenPullRequest(): ((pullRequest: NumberedAddress) => void) | undefined {
  return useContext(OpenPullRequestContext);
}
