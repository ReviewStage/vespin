import {
  ALIGN,
  BUTTON_VARIANT,
  Button,
  COPY_FIELD_WIDTH,
  CopyField,
  ErrorLine,
  GAP,
  Inline,
  OutsideLink,
  OutsideSteps,
  STEP_STATE,
  Stack,
  Step,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  TextPopover,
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
    <OutsideSteps waiting="Waiting for the other site">
      <Step number={1} title="Sign in and enter the code:" state={STEP_STATE.CURRENT}>
        <CopyField
          label="Code"
          value="225Q-1343X"
          what="code"
          copy={copyToClipboard}
          width={COPY_FIELD_WIDTH.HUG}
        />
        <Inline gap={GAP.FIELD} align={ALIGN.BASELINE}>
          <OutsideLink href={VERIFICATION_URL} open={() => undefined}>
            Open the verification page
          </OutsideLink>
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
      </Step>
    </OutsideSteps>
  );
}

function DeviceCodeSteps(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="device-code-waiting" title="The steps, and the wait under them">
        <CodeSteps />
      </CatalogSection>
      <CatalogSection id="device-code-failed" title="Ended, with Try again">
        <Stack gap={GAP.CONTROL}>
          <ErrorLine error={EXPIRED} />
          <Inline>
            <Button variant={BUTTON_VARIANT.PRIMARY}>Try again</Button>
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
