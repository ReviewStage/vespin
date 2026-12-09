import { CHAT_THREAD_WORDS } from "@repo/features/manager-chat-view";
import { MARK_PROVIDER, PROVIDER_MARK_SIZE, ProviderMark } from "../../marks/provider-mark.js";
import { ReplayUnmask } from "../../session-replay-marks.js";
import { Badge } from "../badge/badge.js";

export function SlackThreadMark(): React.JSX.Element {
  return (
    <Badge icon={<ProviderMark provider={MARK_PROVIDER.SLACK} size={PROVIDER_MARK_SIZE.CAPTION} />}>
      <ReplayUnmask>{CHAT_THREAD_WORDS.SLACK}</ReplayUnmask>
    </Badge>
  );
}
