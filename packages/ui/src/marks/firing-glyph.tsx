import { FIRING_MARK, type FiringMark, firingMark } from "@repo/features/automation-firing-mark";
import type { AutomationFiring, AutomationTrigger } from "@repo/features/automation-wire";
import React from "react";
import { ClockIcon, PlayIcon, WebhookIcon } from "../icons/icons.js";
import { ProviderMark } from "./provider-mark.js";

void React;

export function FiringGlyph(
  props: { readonly of: AutomationFiring | AutomationTrigger } | { readonly mark: FiringMark },
): React.JSX.Element {
  const mark = "mark" in props ? props.mark : firingMark(props.of);

  switch (mark.kind) {
    case FIRING_MARK.PROVIDER:
      return <ProviderMark provider={mark.provider} />;
    case FIRING_MARK.WEBHOOK:
      return <WebhookIcon />;
    case FIRING_MARK.MANUAL:
      return <PlayIcon />;
    case FIRING_MARK.SCHEDULE:
      return <ClockIcon />;
  }
}
