import { type CSSProperties, useRef } from "react";
import { cssCustomProperties } from "../../css.js";
import { LANDING_SOLID, LandingSolid, type LandingSolidForm } from "./landing-solid.js";
import { useTimeline } from "./landing-story.js";

const BEAT = {
  REST: 0,
  BRIEF: 1,
  WORK: 2,
  FIRST_DONE: 3,
  SECOND_DONE: 4,
  THIRD_DONE: 5,
  LAST_DONE: 6,
  READY: 7,
} as const;

const BEATS: readonly number[] = [900, 1000, 1800, 700, 900, 700, 1000, 3600];

type Specialist = {
  readonly name: string;
  readonly task: string;
  readonly form: LandingSolidForm;
  readonly doneAt: number;
};

const SPECIALISTS: readonly Specialist[] = [
  {
    name: "Database",
    task: "Add the invites table",
    form: LANDING_SOLID.CYLINDER,
    doneAt: BEAT.FIRST_DONE,
  },
  {
    name: "API",
    task: "Create and revoke links",
    form: LANDING_SOLID.RING,
    doneAt: BEAT.THIRD_DONE,
  },
  {
    name: "Interface",
    task: "Build the invite dialog",
    form: LANDING_SOLID.CUBE,
    doneAt: BEAT.SECOND_DONE,
  },
  {
    name: "Tests",
    task: "Cover expired links",
    form: LANDING_SOLID.GEM,
    doneAt: BEAT.LAST_DONE,
  },
];

const FAN = { OUT: "out", IN: "in" } as const;

type Fan = (typeof FAN)[keyof typeof FAN];

const TRACK_PATH = "M0 50H100";

function wirePath(fan: Fan, place: number): string {
  const lane = ((place + 0.5) / SPECIALISTS.length) * 100;

  return fan === FAN.OUT
    ? `M0 50C55 50 45 ${lane} 100 ${lane}`
    : `M0 ${lane}C55 ${lane} 45 50 100 50`;
}

function runOf(doneAt: number): CSSProperties {
  const seconds = BEATS.slice(BEAT.WORK, doneAt).reduce((sum, beat) => sum + beat, 0) / 1000;

  return cssCustomProperties({
    "--ui-landing-delegation-run": `calc(var(--ui-duration-showcase) * ${seconds})`,
  });
}

function Wire({ path }: { path: string }): React.JSX.Element {
  return (
    <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <path d={path} />
    </svg>
  );
}

function Wires({ fan, beat }: { fan: Fan; beat: number }): React.JSX.Element {
  return (
    <div className="ui-landing-delegation-wires">
      {SPECIALISTS.map(({ name, doneAt }, place) => {
        const path = wirePath(fan, place);
        const lit = beat >= (fan === FAN.OUT ? BEAT.BRIEF : doneAt);

        return (
          <div key={name} className="ui-landing-delegation-wire">
            <Wire path={path} />
            <div className="ui-landing-delegation-lit" data-lit={lit || undefined}>
              <Wire path={path} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

function SpecialistLane({
  specialist: { name, task, form, doneAt },
  beat,
}: {
  specialist: Specialist;
  beat: number;
}): React.JSX.Element {
  const briefed = beat >= BEAT.WORK;

  return (
    <div className="ui-landing-delegation-lane" data-on={briefed || undefined}>
      <LandingSolid form={form} turning={briefed && beat < doneAt} />
      <div className="ui-landing-delegation-words">
        <span className="ui-landing-delegation-name">{name}</span>
        <span>{task}</span>
      </div>
      <div className="ui-landing-delegation-wire ui-landing-delegation-track">
        <Wire path={TRACK_PATH} />
        <div
          className="ui-landing-delegation-lit"
          data-lit={briefed || undefined}
          style={briefed ? runOf(doneAt) : undefined}
        >
          <Wire path={TRACK_PATH} />
        </div>
      </div>
    </div>
  );
}

export function LandingDelegation(): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null);
  const beat = useTimeline(ref, BEATS);

  return (
    <div
      ref={ref}
      className="ui-landing-delegation"
      role="img"
      aria-label="A Manager splits invite links into four tasks, four agents work on them at the same time, and the finished work comes back ready for review"
    >
      <div className="ui-landing-delegation-end" data-on>
        <LandingSolid form={LANDING_SOLID.SPHERE} turning={beat === BEAT.BRIEF} />
        <div className="ui-landing-delegation-words">
          <span className="ui-landing-delegation-name">Manager</span>
          <span>Ship invite links</span>
        </div>
      </div>
      <Wires fan={FAN.OUT} beat={beat} />
      <div className="ui-landing-delegation-lanes">
        {SPECIALISTS.map((specialist) => (
          <SpecialistLane key={specialist.name} specialist={specialist} beat={beat} />
        ))}
      </div>
      <Wires fan={FAN.IN} beat={beat} />
      <div className="ui-landing-delegation-end" data-on={beat >= BEAT.READY || undefined}>
        <div className="ui-landing-delegation-words">
          <span className="ui-landing-delegation-name">Invite links</span>
          <span>Ready for review</span>
        </div>
      </div>
    </div>
  );
}
