import { SwitchRow } from "./switch-row.js";

export const USAGE_OF = { MANAGER: "manager", MANAGERS: "managers" } as const;

type UsageOf = (typeof USAGE_OF)[keyof typeof USAGE_OF];

const LABEL = "Include agents";

const COUNTED = {
  [USAGE_OF.MANAGER]: {
    WITH_AGENTS: "Counts this manager's chat and the agents it started.",
    CHAT_ONLY: "Counts this manager's chat only.",
  },
  [USAGE_OF.MANAGERS]: {
    WITH_AGENTS: "Counts each manager's chat and the agents it started.",
    CHAT_ONLY: "Counts each manager's chat only.",
  },
} as const satisfies Record<UsageOf, Record<"WITH_AGENTS" | "CHAT_ONLY", string>>;

export function IncludeAgentsRow({
  of,
  included,
  onChange,
}: {
  of: UsageOf;
  included: boolean;
  onChange: (included: boolean) => void;
}): React.JSX.Element {
  const counted = COUNTED[of];

  return (
    <SwitchRow
      label={LABEL}
      detail={included ? counted.WITH_AGENTS : counted.CHAT_ONLY}
      checked={included}
      onChange={onChange}
    />
  );
}
