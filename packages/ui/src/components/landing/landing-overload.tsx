import { PULL_REQUEST_STATE } from "@repo/features/agent-wire";
import { type ReactNode, useRef } from "react";
import { cssCustomProperties } from "../../css.js";
import { GLYPH } from "../../icons/icons.js";
import { PULL_REQUEST_GLYPH } from "../../marks/pull-request-glyph.js";
import { AVATAR_SIZE, Avatar } from "../avatar/avatar.js";
import { TEXT_ELEMENT, TEXT_FONT, TEXT_TONE, Text } from "../text/text.js";
import { TEXT_VARIANT } from "../text/text-role.js";
import { type LandingPerson, useLandingCast } from "./landing-desktop.js";
import { useFit } from "./landing-devices.js";
import { useTimeline } from "./landing-story.js";

const OVERLOAD_BEAT = { SCATTERED: 0, GATHERED: 1 } as const;

const OVERLOAD_BEATS: readonly number[] = [4200, 5800];

const WORKSPACE_WIDTH = 860;

const LOOSE_WINDOW = {
  LOGS: "logs",
  CHECKS: "checks",
  DIRECT: "direct",
  PULL_REQUESTS: "pull-requests",
  CHANNEL: "channel",
  AGENT: "agent",
} as const;

type LooseWindowId = (typeof LOOSE_WINDOW)[keyof typeof LOOSE_WINDOW];

const AGENT_LINES = [
  "$ git switch saml-sign-in",
  "$ pnpm test auth",
  "212 passed, 1 failed",
  "Edit src/auth/saml.ts? (y/n)",
] as const;

const LOG_LINES = [
  "$ pnpm dev",
  "ready on localhost:3000",
  "GET /invites 200 in 41ms",
  "GET /billing 500 in 9ms",
  "GET /invites 200 in 38ms",
] as const;

const PULL_REQUEST_TABS = ["#218", "#221", "#224", "#225", "#229"] as const;

const OPEN_TAB = "#224";

const PullRequestGlyph = PULL_REQUEST_GLYPH[PULL_REQUEST_STATE.OPEN];

function LooseWindow({
  id,
  place,
  bar,
  children,
}: {
  id: LooseWindowId;
  place: number;
  bar: ReactNode;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <div
      className="ui-landing-loose"
      data-window={id}
      style={cssCustomProperties({ "--ui-landing-loose-place": place })}
    >
      <div className="ui-landing-loose-window">
        <div className="ui-landing-loose-bar">
          <span className="ui-landing-loose-lights">
            <i />
            <i />
            <i />
          </span>
          {bar}
        </div>
        <div className="ui-landing-loose-body">{children}</div>
      </div>
    </div>
  );
}

function GlyphLine({ glyph, children }: { glyph: ReactNode; children: string }): React.JSX.Element {
  return (
    <span className="ui-landing-loose-name">
      {glyph}
      <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
        {children}
      </Text>
    </span>
  );
}

function TerminalLines({ lines }: { lines: readonly string[] }): React.JSX.Element {
  return (
    <>
      {lines.map((line) => (
        <Text
          key={line}
          variant={TEXT_VARIANT.CAPTION}
          font={TEXT_FONT.MONO}
          tone={line.startsWith("$") ? TEXT_TONE.DEFAULT : TEXT_TONE.MUTED}
        >
          {line}
        </Text>
      ))}
    </>
  );
}

function ChatLine({
  from,
  children,
}: {
  from: LandingPerson;
  children: string;
}): React.JSX.Element {
  return (
    <div className="ui-landing-loose-line">
      <Avatar name={from.name} src={from.picture} size={AVATAR_SIZE.ROW} decorative />
      <div>
        <Text variant={TEXT_VARIANT.LABEL}>{from.name}</Text>
        <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
          {children}
        </Text>
      </div>
    </div>
  );
}

function PullRequestTabs(): React.JSX.Element {
  return (
    <span className="ui-landing-loose-tabs">
      {PULL_REQUEST_TABS.map((tab) => (
        <span
          key={tab}
          className="ui-landing-loose-tab"
          data-open={tab === OPEN_TAB ? "true" : undefined}
        >
          <PullRequestGlyph />
          <Text
            as={TEXT_ELEMENT.SPAN}
            variant={TEXT_VARIANT.CAPTION}
            tone={tab === OPEN_TAB ? TEXT_TONE.DEFAULT : TEXT_TONE.MUTED}
          >
            {tab}
          </Text>
        </span>
      ))}
    </span>
  );
}

function LooseWindows(): React.JSX.Element {
  const { member, teammate } = useLandingCast();

  return (
    <>
      <LooseWindow
        id={LOOSE_WINDOW.LOGS}
        place={0}
        bar={<GlyphLine glyph={<GLYPH.TERMINAL />}>dev server</GlyphLine>}
      >
        <TerminalLines lines={LOG_LINES} />
      </LooseWindow>
      <LooseWindow
        id={LOOSE_WINDOW.CHECKS}
        place={1}
        bar={<GlyphLine glyph={<GLYPH.CHECKS />}>#221 checks</GlyphLine>}
      >
        <GlyphLine glyph={<GLYPH.RESOLVED />}>typecheck</GlyphLine>
        <GlyphLine glyph={<GLYPH.RESOLVED />}>lint</GlyphLine>
        <GlyphLine glyph={<GLYPH.FAILED />}>billing export test</GlyphLine>
      </LooseWindow>
      <LooseWindow
        id={LOOSE_WINDOW.DIRECT}
        place={2}
        bar={<GlyphLine glyph={<GLYPH.COMMENT />}>{teammate.name}</GlyphLine>}
      >
        <ChatLine from={teammate}>Can you look at #221 today?</ChatLine>
      </LooseWindow>
      <LooseWindow id={LOOSE_WINDOW.PULL_REQUESTS} place={3} bar={<PullRequestTabs />}>
        <Text variant={TEXT_VARIANT.SECTION}>feat(auth): SAML sign-in</Text>
        <GlyphLine glyph={<GLYPH.BRANCH />}>saml-sign-in</GlyphLine>
        <GlyphLine glyph={<GLYPH.FAILED />}>Changes requested</GlyphLine>
        <GlyphLine glyph={<GLYPH.COMMENT />}>6 unresolved comments</GlyphLine>
      </LooseWindow>
      <LooseWindow
        id={LOOSE_WINDOW.CHANNEL}
        place={4}
        bar={<GlyphLine glyph={<GLYPH.CHANNEL />}>eng</GlyphLine>}
      >
        <ChatLine from={teammate}>Which terminal has the SAML agent?</ChatLine>
        <ChatLine from={member}>Checking. I have nine open.</ChatLine>
      </LooseWindow>
      <LooseWindow
        id={LOOSE_WINDOW.AGENT}
        place={5}
        bar={<GlyphLine glyph={<GLYPH.TERMINAL />}>saml-sign-in</GlyphLine>}
      >
        <TerminalLines lines={AGENT_LINES} />
      </LooseWindow>
    </>
  );
}

export function LandingOverload({
  label,
  workspace,
}: {
  label: string;
  workspace: ReactNode;
}): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null);
  const beat = useTimeline(ref, OVERLOAD_BEATS);
  const fit = useFit(WORKSPACE_WIDTH);

  return (
    <div
      ref={ref}
      className="ui-landing-scene ui-landing-overload"
      role="img"
      aria-label={label}
      data-gathered={beat === OVERLOAD_BEAT.GATHERED ? "true" : undefined}
    >
      <div className="ui-landing-overload-stage" inert>
        <LooseWindows />
        <div className="ui-landing-overload-workspace">
          <div ref={fit.ref} className="ui-landing-window-fit" style={fit.style}>
            <div className="ui-landing-overload-screen">{workspace}</div>
          </div>
        </div>
      </div>
    </div>
  );
}
