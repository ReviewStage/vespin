import { createContext, type ReactNode, useContext, useMemo } from "react";

export const INLINE_REF_FIT = {
  FLOW: "flow",
  LINE: "line",
} as const;

export type InlineRefFit = (typeof INLINE_REF_FIT)[keyof typeof INLINE_REF_FIT];

type InlineRefFitScoped = { fit: InlineRefFit; words: boolean };

const InlineRefFitContext = createContext<InlineRefFitScoped>({
  fit: INLINE_REF_FIT.LINE,
  words: false,
});

export function useInlineRefFit(own: InlineRefFit | undefined): InlineRefFit {
  const scoped = useContext(InlineRefFitContext);

  return own ?? scoped.fit;
}

export function useInlineRefInWords(own: InlineRefFit | undefined): boolean {
  const scoped = useContext(InlineRefFitContext);

  return own === undefined ? scoped.words : own === INLINE_REF_FIT.FLOW;
}

export function useWithinOneLine(): boolean {
  const scoped = useContext(InlineRefFitContext);

  return scoped.fit === INLINE_REF_FIT.LINE && scoped.words;
}

export function InlineRefFitScope({
  fit,
  words = fit === INLINE_REF_FIT.FLOW,
  children,
}: {
  fit: InlineRefFit;
  words?: boolean;
  children: ReactNode;
}): React.JSX.Element {
  const scoped = useMemo(() => ({ fit, words }), [fit, words]);

  return <InlineRefFitContext value={scoped}>{children}</InlineRefFitContext>;
}

const InlineRefStillContext = createContext(false);

export function useInlineRefStill(): boolean {
  return useContext(InlineRefStillContext);
}

export function InlineRefStillScope({ children }: { children: ReactNode }): React.JSX.Element {
  return <InlineRefStillContext value={true}>{children}</InlineRefStillContext>;
}
