const BOOT_FRAME = { SELECTOR: ".ui-boot-frame", LIVE: "live", LEAVE: "boot-frame-leave" } as const;

export function liftBootFrame(rootElement: HTMLElement): void {
  const frame = rootElement.querySelector<HTMLElement>(BOOT_FRAME.SELECTOR);

  if (frame?.dataset.bootMark !== BOOT_FRAME.LIVE) return;
  document.body.append(frame);
  frame.dispatchEvent(new Event(BOOT_FRAME.LEAVE));
}
