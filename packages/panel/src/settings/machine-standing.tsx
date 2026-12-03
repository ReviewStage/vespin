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

/**
 * machine-standing.tsx -- how Settings › Machines leads each machine's row: its platform's glyph wearing its standing's dot, as Runs on draws it, and what it is.
 *
 * Online and offline are the dot on the glyph alone, as the composer's
 * Runs on menu says them, its words on a rest and to a reader, so the line
 * under the name says what the machine is, whether it can run agents, and what it lets agents do, each a
 * fact of its own, led by its glyph where it has one, apart by room rather
 * than dots (`SettingsFacts`). A machine setting up or failed says so in
 * words first, the second tinted, since each asks something of the member;
 * one whose standing cannot be told yet wears no dot.
 */

/** The standings said in words before what a machine is, each with its tint. */
const STANDING_SAID = {
  [DEVICE_STANDING.SETTING_UP]: SETTINGS_ROW_STATE.PLAIN,
  [DEVICE_STANDING.FAILED]: SETTINGS_ROW_STATE.ATTENTION,
} as const;

/** What a machine lets agents do, as its row says it: how its terminal commands run, and its computer use where the reader has it on. */
export interface MachineAgentFacts {
  readonly commands: string;
  readonly apps?: string | undefined;
}

/** A fact led by its glyph. */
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

/** A machine's mark, by its platform, as Runs on draws it, wearing its standing's dot where that can be told. */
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

/** A machine's line under its name: a standing that asks something of the member first, then what it is, then what it lets agents do. */
export function MachineStandingLine({
  standing,
  platform,
  runsAgents = false,
  facts,
}: {
  standing: HostStanding | undefined;
  platform: DevicePlatform | undefined;
  /** Whether its host stands, so a start may pick it to run an agent. */
  runsAgents?: boolean | undefined;
  facts?: MachineAgentFacts | undefined;
}): React.JSX.Element {
  const said = standing === DEVICE_STANDING.SETTING_UP || standing === DEVICE_STANDING.FAILED;

  return (
    <SettingsFacts>
      {said ? (
        <SettingsRowStateLine state={STANDING_SAID[standing]}>
          {MACHINE_STANDING_WORDS[standing]}
        </SettingsRowStateLine>
      ) : null}
      <span>{DEVICE_PLATFORM_NAME[devicePlatformOf({ platform })]}</span>
      {runsAgents ? (
        <GlyphFact glyph={<RunAgentsIcon />}>{MACHINE_SETTINGS_WORDS.RUNS_AGENTS}</GlyphFact>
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
