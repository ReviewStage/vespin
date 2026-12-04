import { drawnDark, onDrawnThemeChange } from "@repo/ui/appearance";
import {
  DIAGRAM_APPEARANCE,
  DIAGRAM_DRAWING,
  type DiagramAppearance,
  type DiagramDrawing,
  type DiagramModule,
} from "@repo/ui/diagram-contract";
import { useQuery } from "@tanstack/react-query";
import { createStore, useSelector } from "@tanstack/react-store";
import { useEffect, useSyncExternalStore } from "react";
import { useSideBundles } from "./bundle-loader.js";

const HELD_PICTURES = 64;

const drawnStore = createStore<ReadonlyMap<DiagramAppearance, ReadonlyMap<string, DiagramDrawing>>>(
  new Map(),
);

const drawing = new Map<DiagramAppearance, Map<string, Promise<DiagramDrawing>>>();

function keep(appearance: DiagramAppearance, code: string, answer: DiagramDrawing): void {
  drawnStore.setState((now) => {
    const held = new Map(now.get(appearance));
    held.delete(code);
    held.set(code, answer);
    const oldest = held.keys().next();

    if (held.size > HELD_PICTURES && oldest.done !== true) held.delete(oldest.value);

    return new Map(now).set(appearance, held);
  });
}

function drawnBy(
  module: DiagramModule,
  appearance: DiagramAppearance,
  code: string,
): Promise<DiagramDrawing> {
  const running = drawing.get(appearance)?.get(code);

  if (running !== undefined) return running;
  const pending = drawing.get(appearance) ?? new Map<string, Promise<DiagramDrawing>>();
  drawing.set(appearance, pending);

  const answer = module.draw(code, appearance).then((settled) => {
    keep(appearance, code, settled);
    pending.delete(code);

    return settled;
  });

  pending.set(code, answer);

  return answer;
}

function appearanceNow(): DiagramAppearance {
  return drawnDark() ? DIAGRAM_APPEARANCE.DARK : DIAGRAM_APPEARANCE.LIGHT;
}

function onAppearance(changed: () => void): () => void {
  return onDrawnThemeChange(changed);
}

export function useAppearance(): DiagramAppearance {
  return useSyncExternalStore(onAppearance, appearanceNow, appearanceNow);
}

type UseDrawingResult = {
  readonly drawing: DiagramDrawing | undefined;
  readonly retry: (() => void) | undefined;
};

export function useDrawing(
  code: string | undefined,
  appearance: DiagramAppearance,
): UseDrawingResult {
  const { diagram } = useSideBundles();
  const bundle = useQuery({ ...diagram, enabled: code !== undefined });
  const retryBundle = () => void bundle.refetch();
  const module = bundle.data;

  const held = useSelector(drawnStore, (now) =>
    code === undefined ? undefined : now.get(appearance)?.get(code),
  );

  useEffect(() => {
    if (code === undefined || held !== undefined || module === undefined) return;
    void drawnBy(module, appearance, code);
  }, [held, module, appearance, code]);

  if (code === undefined) return { drawing: undefined, retry: undefined };

  if (held !== undefined) return { drawing: held, retry: undefined };

  return bundle.isError
    ? { drawing: { kind: DIAGRAM_DRAWING.REFUSED }, retry: retryBundle }
    : { drawing: undefined, retry: undefined };
}
