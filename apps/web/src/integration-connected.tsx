import {
  INTEGRATION_LANDING,
  INTEGRATION_LANDING_STATUS,
  INTEGRATION_NAME,
  type IntegrationLanding,
  integrationLandingStatusFromWire,
  integrationProviderFromWire,
} from "@repo/features/integration-wire";
import {
  INTEGRATION_LANDING_OUTCOME,
  LANDING_TONE,
  landingWords,
} from "@repo/features/landing-outcome";
import { AuthMark } from "@repo/panel/auth-page/auth-mark";
import { AuthPage } from "@repo/ui";
import { useState } from "react";
import { startSiteAnalytics } from "./analytics";
import { landingDescription, useConnectReturn } from "./connect-return";
import "./styles.css";
import { mountPrerenderedPage } from "./mount-page";

function landingFromAddress(): IntegrationLanding {
  const query = new URLSearchParams(window.location.search);

  return {
    provider: integrationProviderFromWire(query.get(INTEGRATION_LANDING.PROVIDER_PARAM)),
    status:
      integrationLandingStatusFromWire(query.get(INTEGRATION_LANDING.STATUS_PARAM)) ??
      INTEGRATION_LANDING_STATUS.EXPIRED,
  };
}

function IntegrationConnected(): React.JSX.Element {
  const [landing] = useState(landingFromAddress);

  const words = landingWords(
    INTEGRATION_LANDING_OUTCOME[landing.status],
    landing.provider === undefined ? undefined : INTEGRATION_NAME[landing.provider],
  );

  const { back, open } = useConnectReturn({
    landed: true,
    settled: words.tone === LANDING_TONE.COMPLETE,
  });

  return (
    <AuthPage
      mark={<AuthMark provider={landing.provider} tone={words.tone} />}
      title={words.title}
      description={landingDescription(words, back)}
      action={open}
    />
  );
}

startSiteAnalytics();

mountPrerenderedPage(<IntegrationConnected />);
