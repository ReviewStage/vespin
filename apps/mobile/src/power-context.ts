import { Schema } from "effect";

const ThermalStateSchema = Schema.Literals(["nominal", "fair", "serious", "critical"]);

export const PowerContextSchema = Schema.Struct({
  thermal_state: Schema.NullOr(ThermalStateSchema),
  low_power_mode: Schema.NullOr(Schema.Boolean),
});

export type PowerContext = typeof PowerContextSchema.Type;

export const NO_POWER_CONTEXT: PowerContext = { thermal_state: null, low_power_mode: null };

export interface NativePowerState {
  readonly thermalState?: string;
  readonly lowPowerMode: boolean;
}

export type PowerStateEvents = {
  onPowerStateChanged: (state: NativePowerState) => void;
};

interface PowerStateSource {
  powerState?(): NativePowerState;
  addListener(
    event: keyof PowerStateEvents,
    listener: PowerStateEvents["onPowerStateChanged"],
  ): { readonly remove: () => void };
}

const isThermalState = Schema.is(ThermalStateSchema);

function powerContext({ thermalState, lowPowerMode }: NativePowerState): PowerContext {
  return {
    thermal_state: isThermalState(thermalState) ? thermalState : null,
    low_power_mode: lowPowerMode,
  };
}

export function powerTags({ thermal_state, low_power_mode }: PowerContext) {
  return { thermal_state, low_power_mode: low_power_mode?.toString() ?? null };
}

export function onPowerContextChanged(
  native: PowerStateSource,
  changed: (context: PowerContext) => void,
): () => void {
  if (native.powerState === undefined) return () => {};

  let told = NO_POWER_CONTEXT;

  const tell = (state: NativePowerState) => {
    const context = powerContext(state);

    if (
      context.thermal_state === told.thermal_state &&
      context.low_power_mode === told.low_power_mode
    ) {
      return;
    }

    told = context;
    changed(context);
  };

  tell(native.powerState());
  const subscription = native.addListener("onPowerStateChanged", tell);

  return () => subscription.remove();
}
