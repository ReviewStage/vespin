import type { WebContents } from "electron";

export const CALL_WINDOW_BOUNDS = { WIDTH: 264, HEIGHT: 92, INSET: 8 } as const;

export interface CallWindowPoint {
  readonly x: number;
  readonly y: number;
}

export interface CallWindowArea extends CallWindowPoint {
  readonly width: number;
  readonly height: number;
}

export interface CallWindowSurface {
  show(): void;
  hide(): void;
}

function holds(area: CallWindowArea, point: CallWindowPoint): boolean {
  return (
    point.x >= area.x &&
    point.y >= area.y &&
    point.x + CALL_WINDOW_BOUNDS.WIDTH <= area.x + area.width &&
    point.y + CALL_WINDOW_BOUNDS.HEIGHT <= area.y + area.height
  );
}

export function callWindowPosition(input: {
  saved: CallWindowPoint | undefined;
  workAreas: readonly CallWindowArea[];
  primary: CallWindowArea;
}): CallWindowPoint {
  const { saved, workAreas, primary } = input;

  if (saved !== undefined && workAreas.some((area) => holds(area, saved))) return saved;

  return {
    x: primary.x + CALL_WINDOW_BOUNDS.INSET,
    y: primary.y + primary.height - CALL_WINDOW_BOUNDS.HEIGHT - CALL_WINDOW_BOUNDS.INSET,
  };
}

export class CallWindowPresence {
  readonly #surface: CallWindowSurface;
  #calling = false;
  #focused: WebContents | undefined;
  #standing = false;

  constructor(surface: CallWindowSurface) {
    this.#surface = surface;
  }

  callChanged(calling: boolean): void {
    this.#calling = calling;
    this.#decide();
  }

  panelFocused(panel: WebContents): void {
    this.#focused = panel;
    this.#decide();
  }

  panelBlurred(panel: WebContents): void {
    if (this.#focused === panel) this.#focused = undefined;
    this.#decide();
  }

  #decide(): void {
    const wanted = this.#calling && this.#focused === undefined;

    if (wanted === this.#standing) return;
    this.#standing = wanted;

    if (wanted) this.#surface.show();
    else this.#surface.hide();
  }
}
