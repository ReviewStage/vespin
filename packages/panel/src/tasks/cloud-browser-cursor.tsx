import type { AgentBrowserTabCursor } from "@repo/features/agent-browser-tab-wire";
import { AGENT_POINTER_GROUND, AgentPointer, forkEffect } from "@repo/ui";
import { useCreateStore, useSelector } from "@tanstack/react-store";
import { Clock, Duration, Effect } from "effect";
import { useEffect } from "react";

const CLOUD_BROWSER_CURSOR_IDLE = Duration.seconds(4);

interface CloudBrowserCursorFrame {
  readonly width: number;
  readonly height: number;
}

export function cursorPlacement(
  cursor: AgentBrowserTabCursor,
  frame: CloudBrowserCursorFrame,
): { readonly x: number; readonly y: number } | undefined {
  const { width, height } = cursor.viewport;

  if (width < 1 || height < 1 || frame.width < 1 || frame.height < 1) return undefined;
  const clamp = (value: number, most: number) => Math.max(0, Math.min(most, value));

  return {
    x: clamp((cursor.x / width) * frame.width, frame.width),
    y: clamp((cursor.y / height) * frame.height, frame.height),
  };
}

function idleSince(activeAt: number): Effect.Effect<void> {
  return Effect.gen(function* () {
    const now = yield* Clock.currentTimeMillis;
    const left = activeAt + Duration.toMillis(CLOUD_BROWSER_CURSOR_IDLE) - now;

    if (left > 0) yield* Effect.sleep(Duration.millis(left));
  });
}

function useIdle(activeAt: number): boolean {
  const idleFor = useCreateStore<number | undefined>(undefined);
  useEffect(
    () =>
      forkEffect(
        Effect.andThen(
          idleSince(activeAt),
          Effect.sync(() => idleFor.setState(() => activeAt)),
        ),
      ),
    [activeAt, idleFor],
  );

  return useSelector(idleFor) === activeAt;
}

export function CloudBrowserCursor({
  cursor,
  lastActedAt,
  hidden,
  onDarkPage,
}: {
  cursor: AgentBrowserTabCursor | undefined;
  lastActedAt: number;
  hidden: boolean;
  onDarkPage: boolean;
}): React.JSX.Element | null {
  const idle = useIdle(Math.max(lastActedAt, cursor?.at ?? 0));

  if (cursor === undefined) return null;
  const { width, height } = cursor.viewport;

  if (width < 1 || height < 1) return null;

  return (
    <AgentPointer
      x={cursor.x / width}
      y={cursor.y / height}
      kind={cursor.kind}
      move={cursor.at}
      shown={!hidden && !idle}
      ground={onDarkPage ? AGENT_POINTER_GROUND.DARK : AGENT_POINTER_GROUND.LIGHT}
    />
  );
}
