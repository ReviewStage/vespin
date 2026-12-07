import { createContext } from "react";

export const FieldRowContext = createContext<((holds: boolean) => void) | undefined>(undefined);
