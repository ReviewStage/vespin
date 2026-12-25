import { createContext, useContext } from "react";
import { GLYPH, type Glyph } from "./glyph.js";

export const OFFLINE_READ = {
  title: "Offline",
  symbol: GLYPH.OFFLINE,
} as const;

export const ServiceReached = createContext(true);

export function useServiceReached(): boolean {
  return useContext(ServiceReached);
}

export interface EmptyStateWords {
  readonly title: string;
  readonly symbol: Glyph;
  readonly description: string | undefined;
  readonly acts: boolean;
}

export function emptyStateWords(
  own: {
    readonly title: string;
    readonly symbol: Glyph;
    readonly description?: string | undefined;
  },
  readFailed: boolean,
  reached: boolean,
): EmptyStateWords {
  if (readFailed && !reached) return { ...OFFLINE_READ, description: undefined, acts: false };

  return {
    title: own.title,
    symbol: own.symbol,
    description: own.description,
    acts: true,
  };
}
