import type { BillingTokensAnswer } from "@repo/features/billing-wire";
import {
  BUTTON_SIZE,
  BUTTON_VARIANT,
  Button,
  CARD_PADDING,
  Card,
  GAP,
  Inline,
  SettingsSection,
  Stack,
  TEXT_ELEMENT,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
} from "@repo/ui";
import { CopyIcon, ImageIcon } from "@repo/ui/icons";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import { useRef } from "react";
import { copyImageThroughShell, useCopyToast, useMenuCopy } from "../copy-feedback.js";
import { drawPlanSavingsCard, savingsInksOf } from "./plan-savings-image.js";
import { planSavingsLines, type SavingsScope } from "./plan-savings-model.js";
import { SECTION, settingsSectionHead } from "./settings-sections.js";

const WORDS = {
  COPY_IMAGE: "Copy image",
  COPY_TEXT: "Copy text",
  IMAGE_COPIED: "Image copied",
  TEXT_COPIED: "Text copied",
  ESTIMATE: "Estimated from public API list prices. Not billed.",
} as const;

export function UsagePlanSavings({
  answer,
  member,
  scope,
}: {
  answer: BillingTokensAnswer | undefined;
  member: string | undefined;
  scope: SavingsScope;
}): React.JSX.Element | null {
  const copyText = useCopyToast();
  const copied = useMenuCopy();
  const card = useRef<HTMLDivElement>(null);
  const headline = useRef<HTMLElement>(null);
  const period = useRef<HTMLElement>(null);
  const lines = answer === undefined ? undefined : planSavingsLines(answer, member, scope);

  if (lines === undefined) return null;

  const pressImage = () => {
    const [drawn, said, dated] = [card.current, headline.current, period.current];

    if (drawn === null || said === null || dated === null) return;

    copied(async () => {
      const inks = savingsInksOf({ card: drawn, headline: said, period: dated });

      return copyImageThroughShell(drawPlanSavingsCard(lines, inks));
    }, WORDS.IMAGE_COPIED);
  };

  return (
    <SettingsSection
      {...settingsSectionHead(SECTION.USAGE_SAVINGS)}
      action={
        <Inline gap={GAP.CONTROL}>
          <Button
            variant={BUTTON_VARIANT.OUTLINE}
            size={BUTTON_SIZE.COMPACT}
            icon={<ImageIcon />}
            onClick={pressImage}
          >
            {WORDS.COPY_IMAGE}
          </Button>
          <Button
            variant={BUTTON_VARIANT.OUTLINE}
            size={BUTTON_SIZE.COMPACT}
            icon={<CopyIcon />}
            onClick={() => copyText(lines.share, WORDS.TEXT_COPIED)}
          >
            {WORDS.COPY_TEXT}
          </Button>
        </Inline>
      }
    >
      <ReplayMask>
        <Card padding={CARD_PADDING.REGULAR}>
          <div ref={card}>
            <Stack gap={GAP.ITEM}>
              <Text as={TEXT_ELEMENT.DIV} variant={TEXT_VARIANT.TITLE}>
                {lines.figure}
              </Text>
              <Text ref={headline} as={TEXT_ELEMENT.P} variant={TEXT_VARIANT.BODY}>
                {lines.headline}
              </Text>
              <Text
                ref={period}
                as={TEXT_ELEMENT.P}
                variant={TEXT_VARIANT.CAPTION}
                tone={TEXT_TONE.MUTED}
              >
                {lines.period}
              </Text>
              <Text as={TEXT_ELEMENT.P} variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
                {lines.unpriced === undefined
                  ? WORDS.ESTIMATE
                  : `${WORDS.ESTIMATE} ${lines.unpriced}`}
              </Text>
            </Stack>
          </div>
        </Card>
      </ReplayMask>
    </SettingsSection>
  );
}
