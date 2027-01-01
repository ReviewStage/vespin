import {
  PRODUCT_SURFACE_EVENT,
  PRODUCT_UPDATE_GATE_STEP,
  type ProductUpdateGateStep,
} from "@repo/features/analytics";
import { BUILD_TOO_OLD_WORDS } from "@repo/features/words";
import { EmptyState, GLYPH, Screen } from "@repo/ui-native";
import { openURL } from "expo-linking";
import { useCallback, useEffect } from "react";
import { buildWords } from "../../build-words.js";
import { keepUpdateGateStep } from "../../crash-reports.js";
import { useHostCount } from "../../host/host-provider.js";
import { APP_BUILD } from "../../installed-build.js";

export { ScreenBoundary as ErrorBoundary } from "../../screen-boundary.js";

const TESTFLIGHT_ADDRESS = {
  APP: "itms-beta://",
  STORE: "https://apps.apple.com/app/testflight/id899247664",
} as const;

const UPDATE_WORDS = {
  DESCRIPTION: "Install the latest build from TestFlight.",
  UPDATE: "Update",
} as const;

function descriptionWords(): string {
  const build = buildWords();

  return build === "" ? UPDATE_WORDS.DESCRIPTION : `${UPDATE_WORDS.DESCRIPTION} This is ${build}.`;
}

function openTestFlight(): void {
  openURL(TESTFLIGHT_ADDRESS.APP)
    .catch(() => openURL(TESTFLIGHT_ADDRESS.STORE))
    .catch((cause: unknown) => console.error("TestFlight did not open.", cause));
}

function useUpdateGateStep(): (step: ProductUpdateGateStep) => void {
  const count = useHostCount();

  return useCallback(
    (step) => {
      keepUpdateGateStep(step);
      count(PRODUCT_SURFACE_EVENT.UPDATE_GATE_STEP, { update_gate_step: step, ...APP_BUILD });
    },
    [count],
  );
}

export default function UpdateNeededScreen() {
  const noteStep = useUpdateGateStep();

  useEffect(() => noteStep(PRODUCT_UPDATE_GATE_STEP.SHOWN), [noteStep]);

  const pressUpdate = () => {
    noteStep(PRODUCT_UPDATE_GATE_STEP.UPDATE_PRESSED);
    openTestFlight();
  };

  return (
    <Screen>
      <EmptyState
        title={BUILD_TOO_OLD_WORDS}
        symbol={GLYPH.UPDATE}
        description={descriptionWords()}
        action={{ label: UPDATE_WORDS.UPDATE, onPress: pressUpdate }}
      />
    </Screen>
  );
}
