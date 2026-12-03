import { createContext, type ReactNode, useContext } from "react";

const SteppedBackContext = createContext(false);

export function SteppedBack({ children }: { readonly children: ReactNode }) {
  return <SteppedBackContext.Provider value={true}>{children}</SteppedBackContext.Provider>;
}

export function useSteppedBack(): boolean {
  return useContext(SteppedBackContext);
}
