import { type ReactNode, useEffect, useId, useState } from "react";
import { type MarkProvider, ProviderMark } from "../../marks/provider-mark.js";
import { heldStill } from "./landing-paint.js";

export type AgentTeamMember = {
  role: string;
  avatar: ReactNode;
  tools?: readonly MarkProvider[];
};

export type AgentTeamProps = {
  prompt?: string;
  members: [AgentTeamMember, AgentTeamMember, AgentTeamMember];
  className?: string;
  label?: string;
};

const TYPE = 22;
const SEND = 420;
const SPREAD = 700;
const STAGGER = 160;
const HOLD = 2600;
const RESET = 600;

type Phase = "typing" | "sent" | "team" | "reset";

export function AgentTeam({
  prompt = "Build a team to work my inbound pipeline",
  members,
  className,
  label,
}: AgentTeamProps) {
  const id = `ui-atm${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const [typed, setTyped] = useState(0);
  const [phase, setPhase] = useState<Phase>("typing");

  useEffect(() => {
    const timers: number[] = [];
    const later = (fn: () => void, ms: number) => timers.push(window.setTimeout(fn, ms));

    const run = () => {
      setPhase("typing");
      setTyped(0);

      for (let i = 1; i <= prompt.length; i++) later(() => setTyped(i), 500 + i * TYPE);
      const typedAt = 500 + prompt.length * TYPE;
      later(() => setPhase("sent"), typedAt + SEND);
      later(() => setPhase("team"), typedAt + SEND + SPREAD * 0.55);
      const doneAt = typedAt + SEND + SPREAD + STAGGER * 3 + 500;
      later(() => setPhase("reset"), doneAt + HOLD);
      later(run, doneAt + HOLD + RESET);
    };

    const finish = () => {
      setTyped(prompt.length);
      setPhase("team");
    };

    later(heldStill() ? finish : run, 0);

    return () => {
      for (const t of timers) window.clearTimeout(t);
    };
  }, [prompt]);

  const lines = [
    "M300 110C300 162 102 152 102 196",
    "M300 110V196",
    "M300 110C300 162 498 152 498 196",
  ];

  return (
    <div
      className={["ui-atm", className].filter(Boolean).join(" ")}
      data-phase={phase}
      role="img"
      aria-label={
        label ??
        `A prompt – “${prompt}” – builds a team of three agents: ${members.map((m) => m.role).join(", ")}`
      }
    >
      <svg className="ui-atm-lines" viewBox="0 0 600 400" aria-hidden="true">
        <defs>
          {lines.map((d, i) => (
            <mask
              key={i}
              id={`${id}-reveal-${i}`}
              maskUnits="userSpaceOnUse"
              x="0"
              y="0"
              width="600"
              height="400"
            >
              <path className="ui-atm-reveal" d={d} pathLength={1} />
            </mask>
          ))}
        </defs>
        {lines.map((d, i) => (
          <path key={i} className="ui-atm-line" d={d} mask={`url(#${id}-reveal-${i})`} />
        ))}
      </svg>
      <div className="ui-atm-halo" aria-hidden="true" />
      <div className="ui-atm-prompt" aria-hidden="true">
        <span className="ui-atm-text">
          <bdi className="ui-atm-typed">
            {prompt.slice(0, typed)}
            <span className="ui-atm-caret" />
          </bdi>
        </span>
        <span className="ui-atm-send">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 18.5v-13M6.5 11 12 5.5l5.5 5.5" />
          </svg>
        </span>
      </div>

      {members.map((m, i) => (
        <div key={i} className="ui-atm-agent" data-place={i} aria-hidden="true">
          <div className="ui-atm-node">
            <span className="ui-atm-face">{m.avatar}</span>
            <span className="ui-atm-dot" />
          </div>
          <div className="ui-atm-role" data-bare={m.tools?.length ? undefined : ""}>
            {m.tools && m.tools.length > 0 && (
              <span className="ui-atm-tools">
                {m.tools.slice(0, 2).map((t) => (
                  <span key={t} className="ui-atm-tool">
                    <ProviderMark provider={t} />
                  </span>
                ))}
              </span>
            )}
            <span>{m.role}</span>
          </div>
        </div>
      ))}
    </div>
  );
}
