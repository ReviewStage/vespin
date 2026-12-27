import { useEffect, useRef } from "react";

export function useOnSignOut(signedIn: boolean, forget: () => void): void {
  const wasSignedIn = useRef(signedIn);

  useEffect(() => {
    if (wasSignedIn.current && !signedIn) forget();
    wasSignedIn.current = signedIn;
  }, [signedIn, forget]);
}
