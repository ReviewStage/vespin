import { useRef } from "react";
import { cssCustomProperties } from "../../css.js";
import { ArrowUpIcon } from "../../icons/lucide-glyphs.js";
import { MARK_PROVIDER, type MarkProvider, ProviderMark } from "../../marks/provider-mark.js";
import { MANAGER_FACE_SIZE } from "../manager-face/manager-face.js";
import { MANAGER, type ManagerId, ManagerMark, TEAM } from "./landing-desktop.js";
import { useTimeline, useTyping } from "./landing-story.js";

const PHASE = {
  RESET: "reset",
  EMPTY: "empty",
  TYPING: "typing",
  TYPED: "typed",
  SENT: "sent",
  TEAM: "team",
} as const;

const PHASES = Object.values(PHASE);

const BEATS: readonly number[] = [600, 500, 1800, 420, 385, 3900];

const PROMPT = "Build a team to ship invite links";

type Teammate = {
  readonly manager: ManagerId;
  readonly tools: readonly MarkProvider[];
};

const TEAMMATES: readonly Teammate[] = [
  { manager: MANAGER.BACKEND, tools: [MARK_PROVIDER.GITHUB, MARK_PROVIDER.NEON] },
  { manager: MANAGER.FRONTEND, tools: [MARK_PROVIDER.LINEAR, MARK_PROVIDER.VERCEL] },
  { manager: MANAGER.QA, tools: [MARK_PROVIDER.SLACK, MARK_PROVIDER.GITHUB] },
];

const LINES = ["M198 0C198 52 0 42 0 86", "M198 0V86", "M198 0C198 52 396 42 396 86"] as const;

const LABEL = `The prompt “${PROMPT}” brings up a team of three: ${TEAMMATES.map(
  ({ manager }) => TEAM[manager].name,
).join(", ")}`;

function TeammateNode({
  teammate: { manager, tools },
  place,
}: {
  teammate: Teammate;
  place: number;
}): React.JSX.Element {
  return (
    <div
      className="ui-landing-delegation-agent"
      style={cssCustomProperties({ "--ui-landing-delegation-place": String(place) })}
    >
      <div className="ui-landing-delegation-node">
        <ManagerMark manager={manager} size={MANAGER_FACE_SIZE.FILL} />
        <span className="ui-landing-delegation-dot" />
      </div>
      <div className="ui-landing-delegation-role">
        <span className="ui-landing-delegation-tools">
          {tools.map((tool) => (
            <span key={tool} className="ui-landing-delegation-tool">
              <ProviderMark provider={tool} />
            </span>
          ))}
        </span>
        <span className="ui-landing-delegation-name">{TEAM[manager].name}</span>
      </div>
    </div>
  );
}

export function LandingDelegation(): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null);
  const phase = PHASES[useTimeline(ref, BEATS)] ?? PHASE.RESET;
  const typed = useTyping(PROMPT, phase === PHASE.TYPING, phase !== PHASE.EMPTY);

  return (
    <div className="ui-landing-delegation">
      <div
        ref={ref}
        className="ui-landing-delegation-scene"
        data-phase={phase}
        role="img"
        aria-label={LABEL}
      >
        <svg
          className="ui-landing-delegation-lines"
          viewBox="0 0 396 86"
          preserveAspectRatio="none"
          aria-hidden="true"
          focusable="false"
        >
          {LINES.map((line) => (
            <path key={line} d={line} />
          ))}
        </svg>
        <div className="ui-landing-delegation-halo" />
        <div className="ui-landing-delegation-prompt">
          <span className="ui-landing-delegation-text">
            {typed}
            <span className="ui-landing-caret" />
          </span>
          <span className="ui-landing-delegation-send">
            <ArrowUpIcon />
          </span>
        </div>
        {TEAMMATES.map((teammate, place) => (
          <TeammateNode key={teammate.manager} teammate={teammate} place={place} />
        ))}
      </div>
    </div>
  );
}
