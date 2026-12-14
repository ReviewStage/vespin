import { CHIEF_WELCOME } from "@repo/features/chief-welcome";
import { BANNER_LOOK, NoticeCard, RunAgentsIcon, STATUS_TONE } from "@repo/ui";
import { ReplayUnmask } from "@repo/ui/session-replay-marks";

export function ChiefWelcome(): React.JSX.Element {
  return (
    <div className="chief-welcome flex min-w-0 flex-col pb-page-section-gap">
      <NoticeCard
        look={BANNER_LOOK.CARD}
        tone={STATUS_TONE.WORKING}
        glyph={<RunAgentsIcon />}
        title={<ReplayUnmask>{CHIEF_WELCOME.TITLE}</ReplayUnmask>}
        line={<ReplayUnmask>{CHIEF_WELCOME.BODY}</ReplayUnmask>}
      />
    </div>
  );
}
