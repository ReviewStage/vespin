import { MODEL_PROVIDER, type ModelProvider } from "@repo/features/models-wire";
import { THEME } from "@repo/settings";
import { HarnessMark } from "../../marks/harness-mark.js";
import { PROFILE, surfaceAttributes } from "../../tokens/surface.js";

type WheelModel = { readonly name: string; readonly provider: ModelProvider };

const WHEEL_MODELS: readonly WheelModel[] = [
  { name: "Opus 5.6", provider: MODEL_PROVIDER.ANTHROPIC },
  { name: "GPT-6.2 Sol", provider: MODEL_PROVIDER.OPENAI },
  { name: "Gemini 4 Neon", provider: MODEL_PROVIDER.GOOGLE },
  { name: "Composer 2.5", provider: MODEL_PROVIDER.CURSOR },
  { name: "Fable 5.2", provider: MODEL_PROVIDER.ANTHROPIC },
  { name: "GPT-6.3 Astra", provider: MODEL_PROVIDER.OPENAI },
];

const OPPOSITE_FACES = WHEEL_MODELS;

const WHEEL_FACES = [...WHEEL_MODELS, ...OPPOSITE_FACES].map((model, face) => ({ ...model, face }));

const TICKS = [0, 1, 2, 3, 4] as const;

function WheelDrum(): React.JSX.Element {
  return (
    <div className="ui-landing-wheel-drum">
      {WHEEL_FACES.map(({ face, name, provider }) => (
        <div key={face} className="ui-landing-wheel-spoke">
          <div className="ui-landing-wheel-face">
            <HarnessMark provider={provider} />
            {name}
          </div>
          {TICKS.map((tick) => (
            <i key={tick} className="ui-landing-wheel-tick" />
          ))}
        </div>
      ))}
    </div>
  );
}

export function WheelScene(): React.JSX.Element {
  return (
    <div
      className="ui-landing-scene ui-landing-wheel"
      role="img"
      aria-label={`A wheel of models turning through a slot: ${WHEEL_MODELS.map((model) => model.name).join(", ")}`}
      {...surfaceAttributes(PROFILE.DESKTOP, THEME.DARK)}
    >
      <div className="ui-landing-wheel-view" inert>
        <WheelDrum />
      </div>
      <div className="ui-landing-wheel-view ui-landing-wheel-slot" inert>
        <WheelDrum />
      </div>
    </div>
  );
}
