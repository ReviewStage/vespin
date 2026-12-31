import { createContext } from "react";
import type { HostInstance } from "react-native";

export interface TypedFieldHolder {
  readonly onPressIn: () => void;
  readonly onFocus: (field: HostInstance | null) => void;
  readonly onBlur: () => void;
}

export const TypedFieldContext = createContext<TypedFieldHolder | undefined>(undefined);
