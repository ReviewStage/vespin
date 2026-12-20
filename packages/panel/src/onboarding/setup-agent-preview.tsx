import { SETUP_WORDS } from "@repo/settings";
import { AuthPage, AuthStepFoot, ProductMark } from "@repo/ui";
import { ReplayUnmask } from "@repo/ui/session-replay-marks";
import { useState } from "react";
import { SETUP_LOOK, type SetupLook, SetupLookSection } from "../settings/agent-auth-section.js";

export function setupLookAsked(): SetupLook | undefined {
  const asked = new URLSearchParams(window.location.search).get("setupLook");

  return Object.values(SETUP_LOOK).find((look) => look === asked);
}

export function SetupAgentPreview({ look }: { look: SetupLook }): React.JSX.Element {
  const [agent, setAgent] = useState(false);

  return (
    <ReplayUnmask>
      <AuthPage
        mark={<ProductMark />}
        exit={{ label: "Sign out", onPress: () => undefined }}
        title={SETUP_WORDS.AGENT}
        description={SETUP_WORDS.AGENT_DETAIL}
        foot={
          <AuthStepFoot
            at={3}
            total={4}
            onBack={() => undefined}
            next={{ label: "Continue", onPress: () => undefined, disabled: !agent }}
          />
        }
      >
        <SetupLookSection look={look} onConnected={setAgent} />
      </AuthPage>
    </ReplayUnmask>
  );
}
