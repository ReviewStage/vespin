import { createContext } from "react";

export interface FieldRow {
  readonly heard: (holds: boolean) => void;
  readonly letGo: boolean;
}

export const FieldRowContext = createContext<FieldRow | undefined>(undefined);
