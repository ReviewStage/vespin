import { PRODUCT_NAME } from "@repo/features/product-name";
import {
  APP_COMMAND,
  acceleratorKeys,
  commandKeys,
  SHORTCUT_KEY,
  shortcutKeys,
} from "@repo/settings/shortcuts";
import { GAP, Inline, Shortcut, Stack, Text } from "@repo/ui";
import type { Example } from "../example";
import { CatalogSection } from "../section";

function Shortcuts(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="shortcut-hints" title="Beside words">
        <Stack gap={GAP.CONTROL}>
          <Inline gap={GAP.CONTROL}>
            <Text>New task</Text>
            <Shortcut keys={commandKeys(APP_COMMAND.NEW_TASK)} />
          </Inline>
          <Inline gap={GAP.CONTROL}>
            <Text>Close</Text>
            <Shortcut keys={shortcutKeys({ key: SHORTCUT_KEY.ESCAPE, bare: true })} />
          </Inline>
          <Inline gap={GAP.CONTROL}>
            <Text>Talk to {PRODUCT_NAME}</Text>
            <Shortcut keys={acceleratorKeys("Alt+Space")} />
          </Inline>
        </Stack>
      </CatalogSection>
      <CatalogSection id="shortcut-values" title="A row's value">
        <Inline gap={GAP.CONTROL}>
          <Text>Command palette</Text>
          <Shortcut keys={commandKeys(APP_COMMAND.COMMAND_PALETTE)} value spoken />
        </Inline>
      </CatalogSection>
    </>
  );
}

export const SHORTCUTS_EXAMPLE: Example = {
  id: "shortcuts",
  title: "Shortcuts",
  Render: Shortcuts,
};
