const SHOT = new URLSearchParams(globalThis.location?.search ?? "").get("shot") ?? "";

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

function menuItem(text: string): HTMLElement | undefined {
  return [...document.querySelectorAll<HTMLElement>("[role=menuitem]")].find(
    (each) => each.textContent?.trim() === text,
  );
}

function typeInto(label: string, value: string): void {
  const leaf = leafOf(label);
  let box: HTMLElement | null | undefined = leaf;

  while (box && box.querySelector("input") === null) box = box.parentElement;
  const input = [...(box?.querySelectorAll<HTMLInputElement>("input") ?? [])].find(
    (each) =>
      leaf !== undefined &&
      (leaf.compareDocumentPosition(each) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
  );

  if (input === undefined) return;
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

function firstButton(text: string): HTMLElement | undefined {
  return [...document.querySelectorAll<HTMLElement>("button")].find(
    (each) => each.textContent?.trim() === text,
  );
}

const STEPS: Record<string, readonly (() => void)[]> = {
  machines: [() => press(byText("Workspace machines"))],
  gateway: [
    () => press(firstButton("Add")),
    () => press(menuItem("API key")),
    () => typeInto("Custom base URL", "https://llm.acme.dev/anthropic"),
    () => typeInto("Auth token", "acme-gw-7f3c9e1b5d2a8f4c6e0b"),
    () => {
      const focused = document.activeElement;
      if (focused instanceof HTMLElement) focused.blur();
    },
  ],
  setup: [() => press(byText("Chief of Staff"))],
};

const steps = STEPS[SHOT] ?? [];
steps.forEach((step, index) => setTimeout(step, 2500 + index * 1500));
