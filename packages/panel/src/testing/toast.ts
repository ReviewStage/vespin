const STANDING_TOAST = ".ui-ns__card:not([data-ending-style]):not([data-limited])";

export function standingToastWords(): string[] {
  return [...document.querySelectorAll(`${STANDING_TOAST} .ui-ns__title`)]
    .map((words) => words.textContent ?? "")
    .reverse();
}

function newestToast(): HTMLElement | undefined {
  return document.querySelector<HTMLElement>(STANDING_TOAST) ?? undefined;
}

export function newestToastSays(): string | undefined {
  const toast = newestToast();

  if (toast === undefined) return undefined;

  return [...toast.querySelectorAll(".ui-ns__title, .ui-ns__text, .ui-ns__btn")]
    .map((part) => part.textContent)
    .join("");
}

export function newestToastAction(): HTMLButtonElement | undefined {
  return newestToast()?.querySelector<HTMLButtonElement>("button.ui-ns__btn") ?? undefined;
}
