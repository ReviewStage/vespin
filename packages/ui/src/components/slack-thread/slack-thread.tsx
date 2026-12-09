import { CHAT_THREAD_WORDS } from "@repo/features/manager-chat-view";
import type { MouseEvent } from "react";
import { MARK_PROVIDER, PROVIDER_MARK_SIZE, ProviderMark } from "../../marks/provider-mark.js";
import { ReplayUnmask } from "../../session-replay-marks.js";
import { Badge } from "../badge/badge.js";
import { TextLink } from "../text-link/text-link.js";
import { Tooltip } from "../tooltip/hint.js";

export function SlackThreadMark({
  href,
  onOpen,
}: {
  href?: string | undefined;
  onOpen?: ((href: string) => void) | undefined;
}): React.JSX.Element {
  const mark = (
    <Badge icon={<ProviderMark provider={MARK_PROVIDER.SLACK} size={PROVIDER_MARK_SIZE.CAPTION} />}>
      <ReplayUnmask>{CHAT_THREAD_WORDS.SLACK}</ReplayUnmask>
    </Badge>
  );

  if (href === undefined) return mark;

  const press =
    onOpen === undefined
      ? undefined
      : (event: MouseEvent<HTMLAnchorElement>) => {
          event.preventDefault();
          onOpen(href);
        };

  return (
    <TextLink href={href} newTab onClick={press}>
      {mark}
    </TextLink>
  );
}

export function SlackWrittenMark(): React.JSX.Element {
  return (
    <Tooltip label={CHAT_THREAD_WORDS.WRITTEN_IN_SLACK}>
      <span
        role="img"
        aria-label={CHAT_THREAD_WORDS.WRITTEN_IN_SLACK}
        className="ui-slack-written-mark inline-flex"
      >
        <ProviderMark provider={MARK_PROVIDER.SLACK} size={PROVIDER_MARK_SIZE.CAPTION} />
      </span>
    </Tooltip>
  );
}
