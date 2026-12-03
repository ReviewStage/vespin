const ROW_PRESS_SELECTOR = ".ui-list-row-main";

export function listenRowPresses(heard: (timeStamp: number) => void): () => void {
  const pressed = (event: Event) => {
    const { target } = event;

    if (!(target instanceof Element) || target.closest(ROW_PRESS_SELECTOR) === null) return;
    heard(event.timeStamp);
  };

  document.addEventListener("click", pressed, { capture: true, passive: true });

  return () => document.removeEventListener("click", pressed, { capture: true });
}
