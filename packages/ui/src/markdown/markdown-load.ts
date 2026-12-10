import type * as Drawn from "./markdown-drawn.js";

let landed: typeof Drawn | undefined;
let landing: Promise<typeof Drawn> | undefined;

export function landDrawn(): Promise<typeof Drawn> {
  landing ??= import("./markdown-drawn.js").then(
    (drawn) => {
      landed = drawn;

      return drawn;
    },
    (cause: unknown) => {
      landing = undefined;

      throw cause;
    },
  );

  return landing;
}

export const landedDrawn = (): typeof Drawn | undefined => landed;

export const markdownLoaded = (): boolean => landed !== undefined;

export function loadMarkdown(): Promise<void> {
  return landDrawn().then(
    () => undefined,
    () => undefined,
  );
}
