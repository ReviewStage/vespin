import {
  PRODUCT_READ_STATE,
  type PRODUCT_SURFACE_EVENT,
  PRODUCT_SWITCH_KIND,
  PRODUCT_SWITCH_OUTCOME,
  type ProductEventPropertiesFor,
  type ProductReadState,
  type ProductSwitchKind,
  type ProductSwitchOutcome,
  productDrawnMilliseconds,
} from "@repo/features/analytics";
import { AppState } from "react-native";

export const SWITCH_CAP_MS = 30_000;

export interface SwitchEnd {
  readonly startedAt: number;
  readonly endedAt: number;
  readonly properties: ProductEventPropertiesFor<typeof PRODUCT_SURFACE_EVENT.SWITCH_END>;
}

interface SwitchDrawn {
  readonly workspaceId: string | undefined;
  readonly reads: readonly ProductReadState[];
}

interface Switching {
  readonly kind: ProductSwitchKind;
  readonly workspaceId: string | undefined;
  readonly startedAt: number;
  readonly cap: ReturnType<typeof setTimeout>;
  framed: boolean;
}

export function switchWatch() {
  let hear: ((ended: SwitchEnd) => void) | undefined;
  let current: Switching | undefined;
  let accountId: string | undefined;
  let standing: string | undefined;

  const end = (outcome: ProductSwitchOutcome) => {
    if (current === undefined) return;
    const { kind, startedAt, cap } = current;
    current = undefined;
    clearTimeout(cap);
    const ms = performance.now() - startedAt;
    const endedAt = Date.now();

    hear?.({
      startedAt: endedAt - ms,
      endedAt,
      properties: {
        switch_kind: kind,
        switch_outcome: outcome,
        switch_ms: productDrawnMilliseconds(ms),
      },
    });
  };

  const cancel = () => end(PRODUCT_SWITCH_OUTCOME.CANCELED);

  const start = (kind: ProductSwitchKind, workspaceId?: string) => {
    if (hear === undefined) return;
    current = {
      kind,
      workspaceId,
      startedAt: performance.now(),
      cap: setTimeout(() => end(PRODUCT_SWITCH_OUTCOME.FAILED), SWITCH_CAP_MS),
      framed: false,
    };
  };

  return {
    workspacePressed: (id: string) => {
      cancel();

      if (standing !== undefined && standing !== id) start(PRODUCT_SWITCH_KIND.WORKSPACE, id);
    },
    accountHeard: (id: string | undefined) => {
      if (id === undefined) cancel();

      if (id === undefined || id === accountId) return;
      const left = accountId;
      accountId = id;
      cancel();

      if (left !== undefined) start(PRODUCT_SWITCH_KIND.ACCOUNT);
    },
    drawn: ({ workspaceId, reads }: SwitchDrawn) => {
      standing = workspaceId;
      const switching = current;

      if (switching === undefined || switching.framed) return;

      if (switching.workspaceId !== undefined && switching.workspaceId !== workspaceId) return;
      const failed = reads.includes(PRODUCT_READ_STATE.FAILED);

      if (!failed && reads.includes(PRODUCT_READ_STATE.OUT)) return;
      switching.framed = true;
      requestAnimationFrame(() => {
        if (current !== switching) return;
        end(failed ? PRODUCT_SWITCH_OUTCOME.FAILED : PRODUCT_SWITCH_OUTCOME.OK);
      });
    },
    watch: (heard: (ended: SwitchEnd) => void): (() => void) => {
      hear = heard;

      const away = AppState.addEventListener("change", (next) => {
        if (next === "background") cancel();
      });

      return () => {
        cancel();
        away.remove();
        hear = undefined;
      };
    },
  };
}

export const switches = switchWatch();
