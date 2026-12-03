// key-heard.ts -- what the app is told each time a key typed in a field reaches JavaScript, so it can count how far the JS thread stood behind the keyboard; never the key or the words.

import type { ProductKeySurface } from "@repo/features/analytics";
import { createContext } from "react";

/**
 * Told each time a key typed in a `PillField` reaches JavaScript, with when
 * the keyboard typed it, on the performance clock (`performance.now()`), so
 * the app reads its own clock against it, and which composer the field
 * stands in, where the composer that owns it names one (`ComposerPills`'
 * `keySurface`). None where nothing listens, or for a build whose field tells
 * no such time.
 */
export const KeyHeardContext = createContext<
  ((typedAt: number, surface: ProductKeySurface | undefined) => void) | undefined
>(undefined);
