import {
  INTEGRATION_NAME,
  INTEGRATION_PROVIDER,
  type IntegrationProvider,
} from "@repo/features/integration-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { useEffect, useRef, useState } from "react";
import { cssCustomProperties } from "../../css.js";
import { ProductMark } from "../../marks/product-mark.js";
import { ProviderMark } from "../../marks/provider-mark.js";

interface Bubble {
  readonly provider: IntegrationProvider;
  readonly x: number;
  readonly y: number;
  readonly size: number;
}

const BUBBLES: readonly Bubble[] = [
  { provider: INTEGRATION_PROVIDER.NOTION, x: -29, y: -97, size: 56 },
  { provider: INTEGRATION_PROVIDER.SUPABASE, x: 82, y: -67, size: 48 },
  { provider: INTEGRATION_PROVIDER.STRIPE, x: 96, y: -14, size: 72 },
  { provider: INTEGRATION_PROVIDER.GOOGLE_CALENDAR, x: 53, y: 86, size: 60 },
  { provider: INTEGRATION_PROVIDER.LINEAR, x: -63, y: 70, size: 42 },
  { provider: INTEGRATION_PROVIDER.GITHUB, x: -88, y: 64, size: 20 },
  { provider: INTEGRATION_PROVIDER.SLACK, x: -93, y: -1, size: 72 },
];

const NAMES = BUBBLES.map(({ provider }) => INTEGRATION_NAME[provider]).join(", ");

const SHOWN_SHARE = 0.35;

export function IntegrationsScene(): React.JSX.Element {
  const scene = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);
  const [inView, setInView] = useState(false);

  useEffect(() => {
    if (!scene.current) return undefined;

    const watch = new IntersectionObserver(
      ([entry]) => {
        const visible = entry?.isIntersecting ?? false;
        setInView(visible);

        if (visible) setShown(true);
      },
      { threshold: SHOWN_SHARE },
    );

    watch.observe(scene.current);

    return () => watch.disconnect();
  }, []);

  return (
    <div
      ref={scene}
      className="ui-landing-scene ui-landing-integrations"
      role="img"
      aria-label={`${PRODUCT_NAME}'s mark among those of ${NAMES}`}
      data-shown={shown || undefined}
      data-paused={!inView || undefined}
    >
      <div className="ui-landing-integrations-frame">
        <div className="ui-landing-integrations-ring">
          {BUBBLES.map(({ provider, x, y, size }, index) => (
            <span
              key={provider}
              className="ui-landing-integrations-bubble"
              style={cssCustomProperties({
                "--ui-landing-integrations-x": x,
                "--ui-landing-integrations-y": y,
                "--ui-landing-integrations-size": size,
                "--ui-landing-integrations-turn": index,
              })}
            >
              <span className="ui-landing-integrations-face">
                <ProviderMark provider={provider} />
              </span>
            </span>
          ))}
        </div>
        <span className="ui-landing-integrations-hub">
          <ProductMark inherit />
        </span>
      </div>
    </div>
  );
}
