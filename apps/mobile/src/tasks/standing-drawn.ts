import {
  PRODUCT_STANDING_FIELD,
  PRODUCT_SURFACE_EVENT,
  type ProductStandingField,
  productDrawnMilliseconds,
} from "@repo/features/analytics";
import type { TaskSummary } from "@repo/features/task-wire";
import { useEffect } from "react";
import { AppState } from "react-native";
import { useHostCount } from "../host/host-provider.js";

interface Pressed {
  readonly at: number;
  readonly value: string | null;
}

const pressed = new Map<string, Map<ProductStandingField, Pressed>>();

let inFront = 0;

let watching = false;

function letGoOnLeaving(): void {
  if (watching) return;
  watching = true;
  AppState.addEventListener("change", (state) => {
    if (state === "active") return;
    inFront += 1;
    pressed.clear();
  });
}

function standingOf(task: TaskSummary, field: ProductStandingField): string | null {
  if (field === PRODUCT_STANDING_FIELD.STATUS) return task.status ?? null;

  if (field === PRODUCT_STANDING_FIELD.PRIORITY) return task.priority ?? null;

  return task.assignee?.userId ?? null;
}

export function standingPressed(
  taskId: string,
  field: ProductStandingField,
  value: string | null,
): void {
  letGoOnLeaving();
  const chips = pressed.get(taskId) ?? new Map<ProductStandingField, Pressed>();
  chips.set(field, { at: performance.now(), value });
  pressed.set(taskId, chips);
}

export function useStandingDrawnCount(task: TaskSummary | undefined): void {
  const count = useHostCount();

  useEffect(() => {
    const chips = task === undefined ? undefined : pressed.get(task.id);

    if (task === undefined || chips === undefined) return;

    for (const [field, press] of chips) {
      if (standingOf(task, field) !== press.value) continue;
      chips.delete(field);
      const asked = inFront;
      requestAnimationFrame(() => {
        if (asked !== inFront || AppState.currentState !== "active") return;
        count(PRODUCT_SURFACE_EVENT.STANDING_DRAWN, {
          drawn_ms: productDrawnMilliseconds(performance.now() - press.at),
          standing_field: field,
        });
      });
    }

    if (chips.size === 0) pressed.delete(task.id);
  }, [count, task]);
}
