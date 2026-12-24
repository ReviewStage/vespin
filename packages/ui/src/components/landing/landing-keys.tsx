import { harnessNameOf } from "@repo/features/agent-runtime-models";
import { MODEL_PROVIDERS, type ModelProvider } from "@repo/features/models-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { type RefObject, useEffect, useRef, useState } from "react";
import { HarnessMark } from "../../marks/harness-mark.js";
import { ProductMark } from "../../marks/product-mark.js";
import { Text } from "../text/text.js";
import { TEXT_VARIANT } from "../text/text-role.js";

const BEAM_PATH = "M0 0C50 0 50 100 100 100";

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

function BeamCurve({ className }: { className?: string }): React.JSX.Element {
  return (
    <svg
      className={className}
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      aria-hidden="true"
      focusable="false"
    >
      <path d={BEAM_PATH} />
    </svg>
  );
}

function BeamPulse(): React.JSX.Element {
  return (
    <span className="ui-landing-beam-pulse">
      <BeamCurve />
    </span>
  );
}

function ProviderBeam({
  provider,
  paused,
  forward,
  onPress,
  onForward,
}: {
  provider: ModelProvider;
  paused: boolean;
  forward: boolean;
  onPress: () => void;
  onForward: (forward: boolean) => void;
}): React.JSX.Element {
  const name = harnessNameOf(provider);

  return (
    <div
      className="ui-landing-beam"
      data-paused={paused || undefined}
      data-forward={forward || undefined}
    >
      <span className="ui-landing-beam-art" aria-hidden="true">
        <BeamCurve className="ui-landing-beam-line" />
        <span className="ui-landing-beam-glow">
          <BeamPulse />
        </span>
        <BeamPulse />
        <span className="ui-landing-beam-ring" />
      </span>
      <button
        type="button"
        className="ui-landing-beam-tile"
        aria-label={`${paused ? "Resume" : "Pause"} ${name}`}
        onClick={onPress}
        onPointerEnter={(event) => onForward(event.pointerType === "mouse")}
        onPointerLeave={() => onForward(false)}
        onFocus={(event) => onForward(event.currentTarget.matches(":focus-visible"))}
        onBlur={() => onForward(false)}
      >
        <HarnessMark provider={provider} />
        <span className="ui-landing-beam-name" aria-hidden="true">
          <Text variant={TEXT_VARIANT.CAPTION}>{paused ? `${name} · Paused` : name}</Text>
        </span>
      </button>
    </div>
  );
}

function HubStatus({ connected }: { connected: number }): React.JSX.Element {
  return (
    <span className="ui-landing-beam-status" data-idle={connected === 0 || undefined}>
      <span className="ui-landing-beam-count">
        <Text variant={TEXT_VARIANT.CAPTION}>
          {connected === 0 ? "All paused" : `${connected} connected`}
        </Text>
      </span>
      <span className="ui-landing-beam-working" aria-hidden="true">
        <Text variant={TEXT_VARIANT.CAPTION}>Working…</Text>
      </span>
    </span>
  );
}

export function KeysScene(): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null);
  const shown = useOnScreen(ref);
  const [paused, setPaused] = useState<readonly ModelProvider[]>([]);
  const [forward, setForward] = useState<ModelProvider>();

  return (
    // biome-ignore lint/a11y/useSemanticElements: the scene holds beams and their pause presses, not a form's fields, so it is no `<fieldset>`.
    <div
      ref={ref}
      role="group"
      className="ui-landing-scene ui-landing-keys"
      aria-label={`${MODEL_PROVIDERS.map(harnessNameOf).join(", ")} connected to ${PRODUCT_NAME}`}
      data-running={shown || undefined}
      data-forward={forward !== undefined || undefined}
    >
      {MODEL_PROVIDERS.map((provider) => (
        <ProviderBeam
          key={provider}
          provider={provider}
          paused={paused.includes(provider)}
          forward={forward === provider}
          onPress={() =>
            setPaused(
              paused.includes(provider)
                ? paused.filter((other) => other !== provider)
                : [...paused, provider],
            )
          }
          onForward={(isForward) => setForward(isForward ? provider : undefined)}
        />
      ))}
      <span className="ui-landing-beam-hub">
        <ProductMark inherit />
        <HubStatus connected={MODEL_PROVIDERS.length - paused.length} />
      </span>
    </div>
  );
}
