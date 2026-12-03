import { GAP, MARK_PROVIDER, ProviderButton, Stack } from "@repo/ui";
import { useState } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";

/**
 * provider-buttons.tsx -- a sign-in's provider choices: at rest with the
 * way in taken last filled and wearing its pill, and pending, the pressed
 * one named for its wait while the other stands back. A press begins the
 * wait and a second press of the waited one is refused, so the example is
 * pressed through as a sign-in is; the waited one offers Cancel at its
 * trailing edge, which takes the wait back. Setup's GitHub step names its
 * own act, "Install on GitHub", in place of "Continue with GitHub".
 */

const WAYS_IN = [
  { provider: MARK_PROVIDER.GOOGLE, name: "Google" },
  { provider: MARK_PROVIDER.GITHUB, name: "GitHub" },
] as const;

type WayIn = (typeof WAYS_IN)[number]["provider"];

/** Both choices, GitHub used last, pending on `initial` until another is pressed. */
function Choices({ initial }: { initial?: WayIn }): React.JSX.Element {
  const [pending, setPending] = useState<WayIn | undefined>(initial);

  return (
    <div className="catalog-column">
      <Stack gap={GAP.CONTROL}>
        {WAYS_IN.map(({ provider, name }) => (
          <ProviderButton
            key={provider}
            provider={provider}
            name={name}
            primary={provider === MARK_PROVIDER.GITHUB}
            lastUsed={provider === MARK_PROVIDER.GITHUB}
            busy={pending === provider}
            busyLabel="Waiting for browser"
            disabled={pending !== undefined && pending !== provider}
            cancel={{ label: "Cancel", onPress: () => setPending(undefined) }}
            onPress={() => setPending(provider)}
          />
        ))}
      </Stack>
    </div>
  );
}

function ProviderButtons(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="provider-button-gate" title="At rest">
        <Choices />
      </CatalogSection>
      <CatalogSection id="provider-button-gate-pending" title="Waiting on GitHub">
        <Choices initial={MARK_PROVIDER.GITHUB} />
      </CatalogSection>
      <CatalogSection id="provider-button-words" title="Naming its own act">
        <div className="catalog-column">
          <ProviderButton
            provider={MARK_PROVIDER.GITHUB}
            name="GitHub"
            words="Install on GitHub"
            primary
            onPress={() => undefined}
          />
        </div>
      </CatalogSection>
    </>
  );
}

export const PROVIDER_BUTTONS_EXAMPLE: Example = {
  id: "provider-buttons",
  title: "Provider buttons",
  Render: ProviderButtons,
};
