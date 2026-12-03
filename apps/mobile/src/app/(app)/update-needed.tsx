import { BUILD_TOO_OLD_WORDS } from "@repo/features/words";
import { EmptyState, GLYPH, Screen } from "@repo/ui-native";
import { openURL } from "expo-linking";
import { buildWords } from "../../build-words.js";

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

export default function UpdateNeededScreen() {
  return (
    <Screen>
      <EmptyState
        title={BUILD_TOO_OLD_WORDS}
        symbol={GLYPH.UPDATE}
        description={descriptionWords()}
        action={{ label: UPDATE_WORDS.UPDATE, onPress: openTestFlight }}
      />
    </Screen>
  );
}
