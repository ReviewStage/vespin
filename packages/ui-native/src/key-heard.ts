import type { ProductKeySurface } from "@repo/features/analytics";
import { createContext } from "react";

export interface KeyField {
  readonly surface: ProductKeySurface | undefined;
}

export const KeyHeardContext = createContext<
  ((typedAt: number, field: KeyField) => void) | undefined
>(undefined);

export const FocusHeardContext = createContext<
  ((focused: boolean, at: number, field: KeyField) => void) | undefined
>(undefined);
