import { DEVICE_STANDING } from "@repo/features/agent-wire";
import type { DevicePlatform } from "@repo/features/device-agent-wire";
import { DEVICE_PLATFORM_NAME, devicePlatformOf } from "@repo/features/device-platform";
import {
  type HostStanding,
  MACHINE_SETTINGS_WORDS,
  MACHINE_STANDING_WORDS,
} from "@repo/features/machines-settings-words";
import {
  ComputerUseIcon,
  GAP,
  Inline,
  RunAgentsIcon,
  SETTINGS_ROW_STATE,
  SettingsFacts,
  SettingsRowMark,
  SettingsRowStateLine,
  TerminalIcon,
} from "@repo/ui";
import { DeviceGlyph, DeviceStandingGlyph } from "../tasks/runs-on.js";

const STANDING_SAID = {
  [DEVICE_STANDING.SETTING_UP]: SETTINGS_ROW_STATE.PLAIN,
  [DEVICE_STANDING.SETUP_INTERRUPTED]: SETTINGS_ROW_STATE.ATTENTION,
  [DEVICE_STANDING.FAILED]: SETTINGS_ROW_STATE.ATTENTION,
} as const;

export interface MachineAgentFacts {
  readonly commands: string;
  readonly apps?: string | undefined;
}

function GlyphFact({
  glyph,
  children,
}: {
  glyph: React.JSX.Element;
  children: string;
}): React.JSX.Element {
  return (
    <Inline gap={GAP.ICON} wrap={false}>
      {glyph}
      {children}
    </Inline>
  );
}

export function MachineMark({
  platform,
  standing,
}: {
  platform: DevicePlatform | undefined;
  standing?: HostStanding | undefined;
}): React.JSX.Element {
  const device = { platform: devicePlatformOf({ platform }) };

  return (
    <SettingsRowMark>
      {standing === undefined ? (
        <DeviceGlyph device={device} />
      ) : (
        <DeviceStandingGlyph device={device} standing={standing} />
      )}
    </SettingsRowMark>
  );
}

export function MachineStandingLine({
  standing,
  platform,
  runsAgents = false,
  agentsPaused = false,
  facts,
}: {
  standing: HostStanding | undefined;
  platform: DevicePlatform | undefined;
  runsAgents?: boolean | undefined;
  agentsPaused?: boolean | undefined;
  facts?: MachineAgentFacts | undefined;
}): React.JSX.Element {
  const said =
    standing === DEVICE_STANDING.SETTING_UP ||
    standing === DEVICE_STANDING.SETUP_INTERRUPTED ||
    standing === DEVICE_STANDING.FAILED;

  return (
    <SettingsFacts>
      {said ? (
        <SettingsRowStateLine state={STANDING_SAID[standing]}>
          {MACHINE_STANDING_WORDS[standing]}
        </SettingsRowStateLine>
      ) : null}
      <span>{DEVICE_PLATFORM_NAME[devicePlatformOf({ platform })]}</span>
      {runsAgents ? (
        <GlyphFact glyph={<RunAgentsIcon />}>
          {agentsPaused ? MACHINE_SETTINGS_WORDS.AGENTS_PAUSED : MACHINE_SETTINGS_WORDS.RUNS_AGENTS}
        </GlyphFact>
      ) : null}
      {facts === undefined ? null : (
        <GlyphFact glyph={<TerminalIcon />}>{facts.commands}</GlyphFact>
      )}
      {facts?.apps === undefined ? null : (
        <GlyphFact glyph={<ComputerUseIcon />}>{facts.apps}</GlyphFact>
      )}
    </SettingsFacts>
  );
}
