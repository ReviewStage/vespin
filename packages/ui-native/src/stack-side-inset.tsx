import { createContext, type ReactNode, useContext } from "react";

const StackSideInsetContext = createContext(false);

export function StackSideInset({ children }: { readonly children: ReactNode }) {
  return <StackSideInsetContext value>{children}</StackSideInsetContext>;
}

export function useStackSideInset(): boolean {
  return useContext(StackSideInsetContext);
}
