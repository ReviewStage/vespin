import { escapeDismisses, KEY_LAYERS } from "@repo/ui/escape-dismisses";
import type React from "react";
import { useCallback, useEffect, useRef } from "react";

export const PANE_FLOAT = {
  CLOSED: "closed",
  PEEK: "peek",
  OPEN: "open",
} as const;

export type PaneFloat = (typeof PANE_FLOAT)[keyof typeof PANE_FLOAT];

const POPUP_OPEN = '[aria-haspopup]:not([aria-haspopup="false"])[aria-expanded="true"]';

function raisesPopup(pane: HTMLElement): boolean {
  return pane.querySelector(POPUP_OPEN) !== null;
}

export interface FloatState {
  readonly state: PaneFloat;
  readonly onState: (next: PaneFloat) => void;
}

export interface HoverPane {
  readonly ref: React.RefObject<HTMLElement | null>;
  readonly chosen: <A extends unknown[]>(go: (...args: A) => void) => (...args: A) => void;
  readonly onPointerLeave: (event: { readonly relatedTarget: EventTarget | null }) => void;
  readonly onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => void;
}

export function useHoverPane(
  float: FloatState,
  look: {
    readonly focusAt: (pane: HTMLElement) => HTMLElement | null;
    readonly stays: string;
  },
): HoverPane {
  const ref = useRef<HTMLElement | null>(null);
  const handBack = useRef<HTMLElement | null>(null);
  const returning = useRef(false);
  const { state, onState } = float;
  const was = useRef<PaneFloat>(PANE_FLOAT.CLOSED);
  const floating = state !== PANE_FLOAT.CLOSED;
  const { focusAt, stays } = look;
  const drawn = useRef(state);
  drawn.current = state;

  const close = useCallback(() => {
    drawn.current = PANE_FLOAT.CLOSED;
    onState(PANE_FLOAT.CLOSED);
  }, [onState]);

  useEffect(() => {
    const from = was.current;
    was.current = state;

    if (state === PANE_FLOAT.CLOSED && returning.current) {
      returning.current = false;
      handBack.current?.focus();
      handBack.current = null;

      return;
    }

    const held = ref.current;

    if (state !== PANE_FLOAT.OPEN || held === null) return;

    if (from !== PANE_FLOAT.CLOSED) return;
    handBack.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    focusAt(held)?.focus();
  }, [state, focusAt]);
  useEffect(() => () => onState(PANE_FLOAT.CLOSED), [onState]);
  useEffect(() => {
    const held = ref.current;

    if (state !== PANE_FLOAT.PEEK || held === null) return;
    let over = false;
    let raised = raisesPopup(held);

    const came = (event: PointerEvent) => {
      over = event.target instanceof Node && held.contains(event.target);
    };

    const left = (event: PointerEvent) => {
      if (event.relatedTarget === null) over = false;
    };

    const settle = () => {
      const was = raised;
      raised = raisesPopup(held);

      if (was && !raised && !over) onState(PANE_FLOAT.CLOSED);
    };

    const watch = new MutationObserver(settle);
    watch.observe(held, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["aria-expanded"],
    });
    document.addEventListener("pointerover", came);
    document.addEventListener("pointerout", left);

    return () => {
      watch.disconnect();
      document.removeEventListener("pointerover", came);
      document.removeEventListener("pointerout", left);
    };
  }, [state, onState]);
  useEffect(() => {
    const held = ref.current;

    if (state !== PANE_FLOAT.OPEN || held === null) return;
    let tabbing = false;

    const tab = (event: KeyboardEvent) => {
      tabbing = event.key === "Tab" && !event.defaultPrevented;
    };

    const hold = (event: FocusEvent) => {
      const walked = tabbing;
      tabbing = false;
      const to = event.target;

      if (!walked || drawn.current !== PANE_FLOAT.OPEN || !(to instanceof Element)) return;

      if (held.contains(to) || to.closest(KEY_LAYERS) !== null) return;

      focusAt(held)?.focus();
    };

    held.addEventListener("keydown", tab);
    document.addEventListener("focusin", hold);

    return () => {
      held.removeEventListener("keydown", tab);
      document.removeEventListener("focusin", hold);
    };
  }, [state, focusAt]);
  useEffect(() => {
    if (!floating) return;

    const putAway = (event: KeyboardEvent) => {
      if (!escapeDismisses(event)) return;

      if (event.target instanceof Node && ref.current?.contains(event.target) === true) return;
      event.preventDefault();
      close();
    };

    document.addEventListener("keydown", putAway);

    return () => document.removeEventListener("keydown", putAway);
  }, [floating, close]);

  return {
    ref,
    chosen:
      (go) =>
      (...args) => {
        if (floating) close();
        go(...args);
      },
    onPointerLeave: (event) => {
      if (state !== PANE_FLOAT.PEEK) return;
      const to = event.relatedTarget;

      if (to instanceof Element && (to.closest(stays) ?? to.closest(KEY_LAYERS)) !== null) return;
      const held = ref.current;

      if (held !== null && raisesPopup(held)) return;
      onState(PANE_FLOAT.CLOSED);
    },
    onKeyDown: (event) => {
      if (!floating || !escapeDismisses(event)) return;
      event.preventDefault();
      returning.current = true;
      close();
    },
  };
}

export function useFloatDismiss(float: FloatState): () => void {
  const within = useRef(false);
  const floating = float.state !== PANE_FLOAT.CLOSED;
  const { onState } = float;
  useEffect(() => {
    if (!floating) return;
    within.current = false;

    const press = () => {
      if (!within.current) onState(PANE_FLOAT.CLOSED);
      within.current = false;
    };

    document.addEventListener("pointerdown", press);

    return () => document.removeEventListener("pointerdown", press);
  }, [floating, onState]);

  return useCallback(() => {
    within.current = true;
  }, []);
}
