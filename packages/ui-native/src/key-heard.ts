// key-heard.ts -- what the app is told each time a key typed in a field reaches JavaScript, so it can count how far the JS thread stood behind the keyboard; never the key or the words.

import { createContext } from "react";

/**
 * Told each time a key typed in a `PillField` reaches JavaScript, with when
 * the keyboard typed it, on the performance clock (`performance.now()`), so
 * the app reads its own clock against it. None where nothing listens, or for
 * a build whose field tells no such time.
 */
export const KeyHeardContext = createContext<((typedAt: number) => void) | undefined>(undefined);
