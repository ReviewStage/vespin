import {
  INTEGRATION_NAME,
  INTEGRATION_PROVIDER,
  type IntegrationProvider,
} from "@repo/features/integration-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { useEffect, useState } from "react";
import { cssCustomProperties } from "../../css.js";
import { ProductMark } from "../../marks/product-mark.js";
import { ProviderMark } from "../../marks/provider-mark.js";

type Slot = readonly [provider: IntegrationProvider, x: number, y: number, size: number];

const SLOTS: readonly Slot[] = [
  [INTEGRATION_PROVIDER.NOTION, -29, -97, 56],
  [INTEGRATION_PROVIDER.SUPABASE, 82, -67, 48],
  [INTEGRATION_PROVIDER.STRIPE, 96, -14, 72],
  [INTEGRATION_PROVIDER.GOOGLE_CALENDAR, 53, 86, 60],
  [INTEGRATION_PROVIDER.LINEAR, -63, 70, 42],
  [INTEGRATION_PROVIDER.GITHUB, -88, 64, 20],
  [INTEGRATION_PROVIDER.SLACK, -93, -1, 72],
];

const NAMES = SLOTS.map(([provider]) => INTEGRATION_NAME[provider]).join(", ");

export function LogoCluster(): React.JSX.Element {
  const [shown, setShown] = useState(false);
  const [root, setRoot] = useState<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!root) return undefined;

    const io = new IntersectionObserver(
      ([entry]) => {
        const visible = entry?.isIntersecting ?? false;
        root.toggleAttribute("data-paused", !visible);

        if (visible) setShown(true);
      },
      { threshold: 0.35 },
    );

    io.observe(root);

    return () => io.disconnect();
  }, [root]);

  return (
    <div
      ref={setRoot}
      className="ui-landing-scene ui-lc"
      data-shown={shown || undefined}
      role="img"
      aria-label={`${PRODUCT_NAME}'s mark with the logos of ${NAMES} around it`}
    >
      <div className="ui-lc-frame" aria-hidden="true">
        <div className="ui-lc-orbit">
          {SLOTS.map(([provider, x, y, size], i) => (
            <span
              key={provider}
              className="ui-lc-bubble"
              style={cssCustomProperties({
                "--x": x,
                "--y": y,
                "--s": size,
                "--delay": `${0.18 + i * 0.045}s`,
              })}
              data-provider={provider}
            >
              <span className="ui-lc-face">
                <ProviderMark provider={provider} />
              </span>
            </span>
          ))}
        </div>
        <span className="ui-lc-mid">
          <ProductMark inherit />
        </span>
      </div>
    </div>
  );
}
