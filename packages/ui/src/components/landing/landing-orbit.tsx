import { MODEL_PROVIDERS } from "@repo/features/models-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { HarnessMark } from "../../marks/harness-mark.js";
import { ProductMark } from "../../marks/product-mark.js";

const INNER_BODIES = 2;

const ORBITS = [
  { ring: "outer", providers: MODEL_PROVIDERS.slice(INNER_BODIES) },
  { ring: "inner", providers: MODEL_PROVIDERS.slice(0, INNER_BODIES) },
] as const;

export function OrbitScene(): React.JSX.Element {
  return (
    <div
      className="ui-landing-scene ui-landing-orbit"
      role="img"
      aria-label={`The marks of Claude, OpenAI, Gemini, and Cursor in orbit around ${PRODUCT_NAME}'s mark`}
    >
      <div className="ui-landing-orbit-system" inert>
        <svg className="ui-landing-orbit-dial" viewBox="0 0 100 100" aria-hidden="true">
          <circle cx="50" cy="50" r="48" pathLength="360" />
        </svg>
        {ORBITS.map(({ ring, providers }) => (
          <div key={ring} className="ui-landing-orbit-path" data-ring={ring}>
            <div className="ui-landing-orbit-turn">
              {providers.map((provider) => (
                <span key={provider} className="ui-landing-orbit-body">
                  <HarnessMark provider={provider} />
                </span>
              ))}
            </div>
          </div>
        ))}
        <span className="ui-landing-orbit-hub">
          <ProductMark />
        </span>
      </div>
    </div>
  );
}
