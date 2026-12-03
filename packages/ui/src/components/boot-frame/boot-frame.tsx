/**
 * boot-frame.tsx -- the loading frame a window or a tab shows until the panel draws: the product's mark alone, and how it is sent away.
 *
 * The frame draws before any script of the app has run, so it is never
 * mounted by React: `scripts/boot-frame.ts` renders `BootFrame` to markup
 * and writes it into the root element of each document that loads the panel
 * (`apps/web/app.html`, the desktop's `src/renderer/index.html`), and its
 * `--check` fails the repository check where either has drifted from it. The
 * one script beside it (`boot/boot-mark.js`, served with the panel's static
 * files) draws the mark as copper dots, and `boot-frame.css` styles it. The
 * root's first render replaces it, unless its mark is drawing as dots, when
 * `lift-boot-frame.ts` lifts it over the panel and sends it away to fade.
 */

import React from "react";
import { ProductMark } from "../../marks/product-mark.js";

// `tsx` executes imported workspace-package JSX with the classic runtime.
void React;

/**
 * The loading frame: the product's mark, filling its seat, in the middle of
 * the screen. Note that it is `hidden` until `boot-frame.css` shows it,
 * because a development server sends the stylesheet only once the module
 * graph loads, and the mark drew unstyled, as wide as the window, until then.
 */
export function BootFrame(): React.JSX.Element {
  return (
    <div className="ui-boot-frame" aria-hidden="true" hidden>
      <span className="ui-boot-frame-mark">
        <ProductMark fill />
      </span>
    </div>
  );
}
