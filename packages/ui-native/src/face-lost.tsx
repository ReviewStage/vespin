import type { FaceKindLost, PictureFailure } from "@repo/features/picture-failure";
import { createContext, type ReactNode, useContext } from "react";

export type FaceLost = (address: string, failure: PictureFailure, kind: FaceKindLost) => void;

const FaceLostDoor = createContext<FaceLost>(() => undefined);

export function FaceLostProvider({
  lost,
  children,
}: {
  readonly lost: FaceLost;
  readonly children: ReactNode;
}) {
  return <FaceLostDoor.Provider value={lost}>{children}</FaceLostDoor.Provider>;
}

export function useFaceLost(): FaceLost {
  return useContext(FaceLostDoor);
}
