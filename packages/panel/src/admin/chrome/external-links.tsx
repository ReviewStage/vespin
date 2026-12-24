import {
  GAP,
  Inline,
  type MarkProvider,
  PROVIDER_MARK_SIZE,
  ProviderMark,
  TEXT_VARIANT,
  TextLink,
} from "@repo/ui";
import { ReplayWords } from "@repo/ui/session-replay-marks";
import type { MouseEvent } from "react";
import { useAdminDoorsIfAny } from "../admin-doors.js";

export interface ExternalPlace {
  provider: MarkProvider;
  label: string;
  labelReplayMasked?: boolean | undefined;
  href: string;
}

type ExternalPress = (href: string) => ((event: MouseEvent<HTMLAnchorElement>) => void) | undefined;

export function useExternalPress(): ExternalPress {
  const openLink = useAdminDoorsIfAny()?.openLink;

  return (href) =>
    openLink === undefined
      ? undefined
      : (event) => {
          event.preventDefault();
          openLink(href);
        };
}

export function ExternalLink({ place }: { place: ExternalPlace }): React.JSX.Element {
  const pressOf = useExternalPress();

  return (
    <TextLink
      href={place.href}
      variant={TEXT_VARIANT.CAPTION}
      lead={<ProviderMark provider={place.provider} size={PROVIDER_MARK_SIZE.CAPTION} />}
      external
      newTab
      onClick={pressOf(place.href)}
    >
      <ReplayWords masked={place.labelReplayMasked}>{place.label}</ReplayWords>
    </TextLink>
  );
}

export function ExternalLinks({
  places,
}: {
  places: readonly ExternalPlace[];
}): React.JSX.Element | null {
  if (places.length === 0) return null;

  return (
    <Inline gap={GAP.FIELD}>
      {places.map((place) => (
        <ExternalLink key={place.href} place={place} />
      ))}
    </Inline>
  );
}
