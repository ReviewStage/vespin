import {
  BUTTON_VARIANT,
  Button,
  ErrorLine,
  GAP,
  Inline,
  JUSTIFY,
  OutsideLink,
  Snippet,
  SnippetAddon,
  SnippetCopyButton,
  SnippetInput,
  Stack,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  TextPopover,
  WaitingLine,
} from "@repo/ui";
import { CATALOG_FAILURE } from "../catalog-failure";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const copyToClipboard = (text: string): Promise<void> => navigator.clipboard.writeText(text);

const VERIFICATION_URL = "https://example.com/device";
const SECURITY_URL = "https://example.com/settings/security";

const EXPIRED = {
  words: "The code expired before it was entered. Try again.",
  failure: CATALOG_FAILURE,
};

function CodeSteps(): React.JSX.Element {
  return (
    <Stack gap={GAP.CONTROL}>
      <Snippet code="225Q-1343X">
        <SnippetInput label="Code" />
        <SnippetAddon>
          <SnippetCopyButton what="code" copy={copyToClipboard} />
        </SnippetAddon>
      </Snippet>
      <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
        Enter it on{" "}
        <OutsideLink href={VERIFICATION_URL} open={() => undefined}>
          the other site's sign-in page
        </OutsideLink>
      </Text>
      <Inline justify={JUSTIFY.BETWEEN}>
        <WaitingLine quiet>Waiting for the other site</WaitingLine>
        <TextPopover label="Not working?">
          <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
            Turn on device code authorization in{" "}
            <OutsideLink href={SECURITY_URL} open={() => undefined}>
              Account Settings → Security
            </OutsideLink>
            .
          </Text>
          <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
            If you don't see this option, ask your workspace admin to turn it on.
          </Text>
        </TextPopover>
      </Inline>
    </Stack>
  );
}

function DeviceCodeSteps(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="device-code-waiting" title="The code, where it goes, and the wait">
        <CodeSteps />
      </CatalogSection>
      <CatalogSection id="device-code-failed" title="Ended, with Try again">
        <Stack gap={GAP.CONTROL}>
          <ErrorLine error={EXPIRED} />
          <Inline>
            <Button variant={BUTTON_VARIANT.OUTLINE}>Try again</Button>
          </Inline>
        </Stack>
      </CatalogSection>
    </>
  );
}

export const DEVICE_CODE_STEPS_EXAMPLE: Example = {
  id: "device-code-steps",
  title: "Device code steps",
  Render: DeviceCodeSteps,
};
