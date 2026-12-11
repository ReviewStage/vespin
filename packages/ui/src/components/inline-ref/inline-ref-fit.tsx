import { createContext, type ReactNode, useContext } from "react";

export const INLINE_REF_FIT = {
  FLOW: "flow",
  LINE: "line",
} as const;

export type InlineRefFit = (typeof INLINE_REF_FIT)[keyof typeof INLINE_REF_FIT];

const InlineRefFitContext = createContext<InlineRefFit>(INLINE_REF_FIT.LINE);

export function useInlineRefFit(own: InlineRefFit | undefined): InlineRefFit {
  const scoped = useContext(InlineRefFitContext);

  return own ?? scoped;
}

export function InlineRefFitScope({
  fit,
  children,
}: {
  fit: InlineRefFit;
  children: ReactNode;
}): React.JSX.Element {
  return <InlineRefFitContext value={fit}>{children}</InlineRefFitContext>;
}

const InlineRefStillContext = createContext(false);

export function useInlineRefStill(): boolean {
  return useContext(InlineRefStillContext);
}

export function InlineRefStillScope({ children }: { children: ReactNode }): React.JSX.Element {
  return <InlineRefStillContext value={true}>{children}</InlineRefStillContext>;
}
