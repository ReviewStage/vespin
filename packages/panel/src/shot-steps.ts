import { RUN_PROFILE } from "@repo/host/app-state";
import { useEffect } from "react";

function leafOf(text: string, exact = true): HTMLElement | undefined {
  return [...document.querySelectorAll<HTMLElement>("span, div, p, a, button")].find(
    (element) =>
      element.children.length === 0 &&
      (exact ? element.textContent?.trim() === text : element.textContent?.trim().startsWith(text)),
  );
}

function byText(text: string): HTMLElement | undefined {
  const leaf = leafOf(text);

  return leaf?.closest<HTMLElement>("a, button, [role]") ?? leaf;
}

function press(element: HTMLElement | null | undefined): void {
  element?.click();
}

function scrollChatDown(): void {
  for (const each of document.querySelectorAll<HTMLElement>("*")) {
    if (
      each.getBoundingClientRect().left > 330 &&
      each.scrollHeight > each.clientHeight + 40 &&
      getComputedStyle(each).overflowY !== "visible"
    ) {
      each.scrollTop = each.scrollHeight;
    }
  }
}

function openEditedHistory(): void {
  if (document.querySelector(".ui-edit-history") !== null) return;
  const button =
    document.querySelector<HTMLElement>(".ui-edited-mark button") ??
    [...document.querySelectorAll<HTMLElement>("button")].find(
      (each) => each.textContent?.trim() === "(edited)",
    );
  press(button);
}

const STEPS: Readonly<Record<string, readonly (() => void)[]>> = {
  [RUN_PROFILE.SHOT_QUOTE_CARD]: [
    () => press(byText("Release manager")),
    scrollChatDown,
    scrollChatDown,
  ],
  [RUN_PROFILE.SHOT_DRAFTS_AND_SENT]: [() => press(byText("Drafts & sent"))],
  [RUN_PROFILE.SHOT_PR_EDIT_HISTORY]: [openEditedHistory, openEditedHistory, openEditedHistory],
};

export function useShotSteps(profile: string | undefined): void {
  useEffect(() => {
    if (profile === undefined) return;
    const steps = STEPS[profile];

    if (steps === undefined) return;
    const timers = steps.map((step, index) => setTimeout(step, 1500 + index * 1200));

    return () => {
      for (const timer of timers) clearTimeout(timer);
    };
  }, [profile]);
}
