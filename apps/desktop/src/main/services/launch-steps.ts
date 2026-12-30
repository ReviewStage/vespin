import type { DesktopService, EffectDesktopService } from "@repo/host/desktop-service";
import { layersInOrder } from "@repo/host/effect";
import { effectServiceLayer, serviceLayer } from "@repo/host/service-layer";
import { Effect, Layer } from "effect";
import type { HostLink } from "./desktop-host-link";

export interface LaunchParts {
  readonly registerIpc: () => void;
  readonly telemetry: EffectDesktopService;
  readonly native: DesktopService;
  readonly windows: DesktopService & { readonly openPanel: () => void };
  readonly host: Pick<HostLink, "stood" | "stop">;
  readonly postHog: Layer.Layer<never>;
  readonly updates: { readonly start: () => void };
  readonly appearance: Effect.Effect<void>;
  readonly report: (message: string) => void;
}

export const launchSteps = (parts: LaunchParts): Layer.Layer<never> => {
  const { telemetry, native, windows, host, updates, report } = parts;

  const telemetryStopsLast = effectServiceLayer({ ...telemetry, start: () => Effect.void }, report);

  return layersInOrder([
    Layer.effectDiscard(Effect.sync(parts.registerIpc)),
    telemetryStopsLast,
    Layer.effectDiscard(Effect.sync(() => windows.openPanel())),
    Layer.effectDiscard(
      Effect.andThen(
        host.stood,
        Effect.addFinalizer(() => host.stop),
      ),
    ),
    parts.postHog,
    Layer.effectDiscard(Effect.sync(() => updates.start())),
    serviceLayer(windows, report),
    Layer.effectDiscard(Effect.forkScoped(parts.appearance)),
    serviceLayer(native, report),
    Layer.effectDiscard(Effect.suspend(() => telemetry.start())),
  ]);
};
