// key-heard.ts -- what the app is told each time a key typed in a field reaches JavaScript, so it can count how far the JS thread stood behind the keyboard; never the key or the words.

import type { ProductKeySurface } from "@repo/features/analytics";
import { createContext } from "react";

/**
 * The mark a field tells with each of its keys: the same object for as long
 * as the field stands, so keys in two fields of one kind (two thread replies
 * in the Inbox) are told apart, and which composer it stands in, where the
 * composer that owns it names one (`ComposerPills`' `keySurface`).
 */
export interface KeyField {
  readonly surface: ProductKeySurface | undefined;
}

/**
 * Told each time a key typed in a `PillField` reaches JavaScript, with when
 * the keyboard typed it, on the performance clock (`performance.now()`), so
 * the app reads its own clock against it, and the field's mark (`KeyField`).
 * None where nothing listens, or for a build whose field tells no such time.
 */
export const KeyHeardContext = createContext<
  ((typedAt: number, field: KeyField) => void) | undefined
>(undefined);
