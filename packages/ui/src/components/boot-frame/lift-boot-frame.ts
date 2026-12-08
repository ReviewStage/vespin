const BOOT_FRAME = { SELECTOR: ".ui-boot-frame", LIVE: "live", LEAVE: "boot-frame-leave" } as const;

function liftedLiveFrame(rootElement: HTMLElement): HTMLElement | undefined {
  const frame = rootElement.querySelector<HTMLElement>(BOOT_FRAME.SELECTOR);

  if (frame?.dataset.bootMark !== BOOT_FRAME.LIVE) return undefined;
  document.body.append(frame);

  return frame;
}

export function liftBootFrame(rootElement: HTMLElement): void {
  liftedLiveFrame(rootElement)?.dispatchEvent(new Event(BOOT_FRAME.LEAVE));
}

export function liftBootFrameOnFirstDraw(rootElement: HTMLElement): () => void {
  const frame = liftedLiveFrame(rootElement);

  if (frame === undefined) return () => undefined;

  const leave = () => {
    drawn.disconnect();
    frame.dispatchEvent(new Event(BOOT_FRAME.LEAVE));
  };

  const drawn = new MutationObserver(leave);
  drawn.observe(rootElement, { childList: true });

  return leave;
}
