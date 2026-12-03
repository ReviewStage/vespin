/**
 * lift-boot-frame.ts -- sends the loading frame (`boot-frame.tsx`) away as the panel draws, the one step every root that draws the panel takes.
 */

/**
 * The frame as its markup, `boot/boot-mark.js`, and this module name it: the
 * frame, the mark it says is drawing, and the event that sends it away.
 */
const BOOT_FRAME = { SELECTOR: ".ui-boot-frame", LIVE: "live", LEAVE: "boot-frame-leave" } as const;

/**
 * Lifts the loading frame out of `rootElement`, over the panel about to draw
 * there, and sends it away, where its mark is drawing as moving dots; a frame
 * with no such mark is left for the root's first render to replace. Note that
 * the frame takes itself down once it has faded.
 */
export function liftBootFrame(rootElement: HTMLElement): void {
  const frame = rootElement.querySelector<HTMLElement>(BOOT_FRAME.SELECTOR);

  if (frame?.dataset.bootMark !== BOOT_FRAME.LIVE) return;
  document.body.append(frame);
  frame.dispatchEvent(new Event(BOOT_FRAME.LEAVE));
}
