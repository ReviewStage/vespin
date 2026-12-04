const STANDING_TOAST = ".ui-toast:not([data-ending-style]):not([data-limited])";

export function standingToastWords(): string[] {
  return [...document.querySelectorAll(`${STANDING_TOAST} .ui-toast-words`)]
    .map((words) => words.textContent ?? "")
    .reverse();
}

function newestToast(): HTMLElement | undefined {
  return document.querySelector<HTMLElement>(STANDING_TOAST) ?? undefined;
}

export function newestToastSays(): string | undefined {
  return newestToast()?.textContent ?? undefined;
}

export function newestToastAction(): HTMLButtonElement | undefined {
  return newestToast()?.querySelector<HTMLButtonElement>("button") ?? undefined;
}
