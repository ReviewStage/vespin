import { createContext } from "react";

export interface ShownKeys {
  readonly glyphs: readonly string[];
  readonly worded: boolean;
}

export interface KeyPress {
  readonly key: string;
  readonly code: string;
  readonly altKey: boolean;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly shiftKey: boolean;
  getModifierState?(key: string): boolean;
}

export interface ShortcutKeys extends ShownKeys {
  readonly aria: string;
  readonly matches: (event: KeyPress) => boolean;
}

export const CloseKeysContext = createContext<ShortcutKeys | undefined>(undefined);
