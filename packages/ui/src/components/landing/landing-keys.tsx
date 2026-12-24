import { harnessNameOf } from "@repo/features/agent-runtime-models";
import { MODEL_PROVIDERS, type ModelProvider } from "@repo/features/models-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { type RefObject, useEffect, useRef, useState } from "react";
import { HarnessMark } from "../../marks/harness-mark.js";
import { ProductMark } from "../../marks/product-mark.js";
import { Tooltip } from "../tooltip/hint.js";

const BEAM_PATH = "M0 25C50 25 50 50 100 50";

function useOnScreen(ref: RefObject<HTMLElement | null>): boolean {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const scene = ref.current;

    if (!scene) return undefined;

    const watch = new IntersectionObserver((entries) => {
      setShown(entries.at(-1)?.isIntersecting ?? false);
    });

    watch.observe(scene);

    return () => watch.disconnect();
  }, [ref]);

  return shown;
}

function BeamLine({ className }: { className: string }): React.JSX.Element {
  return (
    <svg
      className={`ui-landing-beam-art ${className}`}
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      aria-hidden="true"
      focusable="false"
    >
      <path d={BEAM_PATH} />
    </svg>
  );
}

function ProviderBeam({ provider }: { provider: ModelProvider }): React.JSX.Element {
  const [paused, setPaused] = useState(false);
  const label = `${paused ? "Resume" : "Pause"} ${harnessNameOf(provider)}`;

  return (
    <div className="ui-landing-beam" data-paused={paused || undefined}>
      <Tooltip label={label} fixedCopy>
        <button
          type="button"
          className="ui-landing-beam-tile"
          aria-label={label}
          onClick={() => setPaused(!paused)}
        >
          <HarnessMark provider={provider} />
        </button>
      </Tooltip>
      <BeamLine className="ui-landing-beam-line" />
      <BeamLine className="ui-landing-beam-pulse" />
    </div>
  );
}

export function KeysScene(): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null);
  const shown = useOnScreen(ref);

  return (
    // biome-ignore lint/a11y/useSemanticElements: the scene holds beams and their pause presses, not a form's fields, so it is no `<fieldset>`.
    <div
      ref={ref}
      role="group"
      className="ui-landing-scene ui-landing-keys"
      aria-label={`${MODEL_PROVIDERS.map(harnessNameOf).join(", ")} connected to ${PRODUCT_NAME}`}
      data-running={shown || undefined}
    >
      {MODEL_PROVIDERS.map((provider) => (
        <ProviderBeam key={provider} provider={provider} />
      ))}
      <span className="ui-landing-beam-hub">
        <ProductMark inherit />
      </span>
    </div>
  );
}
