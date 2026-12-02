import { Effect, Layer } from "effect";
import { type ProbeTarget, ProviderProbe, Unreachable } from "../reconnect.js";

interface ProbeRecord {
  readonly targets: ProbeTarget[];
}

export function fakeProbe(refusals = 0) {
  const record: ProbeRecord = { targets: [] };

  const layer = Layer.succeed(ProviderProbe, {
    reach: (target) =>
      Effect.suspend(() => {
        record.targets.push(target);

        return record.targets.length > refusals
          ? Effect.void
          : Effect.fail(new Unreachable({ target }));
      }),
  });

  return { layer, record };
}
