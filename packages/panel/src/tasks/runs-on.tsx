import {
  AGENT_MACHINE,
  type AgentRunsOnRequest,
  type AgentSummary,
  DEVICE_STANDING,
  type DeviceStanding,
} from "@repo/features/agent-wire";
import { DEVICE_PLATFORM, type DevicePlatform } from "@repo/features/device-agent-wire";
import { devicePlatformOf } from "@repo/features/device-platform";
import { machineName, type ThisMac } from "@repo/features/machine-name";
import type { MacOffer } from "@repo/features/models-wire";
import { agentRunsOnWords, RUNS_ON_WORDS } from "@repo/features/task-agents-model";
import type { TaskRunsOnRequest } from "@repo/features/task-wire";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import {
  CHIP_LOOK,
  CHIP_WIDTH,
  type ChipWidth,
  GAP,
  GlyphSlot,
  Inline,
  MENU_ROW_WHY,
  type MenuRow,
  POPOVER_ALIGN,
  POPOVER_WIDTH,
  STATUS_TONE,
  StatusGlyph,
  type StatusTone,
  useSecond,
} from "@repo/ui";
import { GLYPH, ICON_SIZE } from "@repo/ui/icons";
import { ReplayWords } from "@repo/ui/session-replay-marks";
import {
  hashKey,
  type QueryClient,
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useCallback, useState } from "react";
import { useAccountKey } from "../account-choices.js";
import { type PresenceBook, presenceStanding, useDevicePresence } from "../device-presence.js";
import {
  accountPreferencesQuery,
  accountPreferencesRetryMutation,
  useHeld,
} from "../live-reads.js";
import { useThisMac } from "../machine-name.js";
import { QUERY_ROOT } from "../query-keys.js";
import { Picker } from "../settings/picker-row.js";
import { MODELS_READ, type ModelsRead } from "./use-agents.js";

const CLOUD_ROW = "cloud";

const RUNS_ON_CLOUD: TaskRunsOnRequest = { machine: AGENT_MACHINE.VERCEL };

export function DeviceGlyph({
  device,
}: {
  device: { readonly platform?: DevicePlatform } | undefined;
}): React.JSX.Element {
  return devicePlatformOf(device ?? {}) === DEVICE_PLATFORM.LINUX ? (
    <GLYPH.HOST />
  ) : (
    <GLYPH.DESKTOP />
  );
}

function offerStanding(device: MacOffer, book: PresenceBook): DeviceStanding {
  // Note that a teammate's Mac is in no presence book of the reader's, and the service lists it only while it is online.
  if (device.owner !== undefined) return DEVICE_STANDING.ONLINE;

  return (
    presenceStanding(book, device.deviceId) ??
    (device.seenAt === undefined ? DEVICE_STANDING.ONLINE : DEVICE_STANDING.OFFLINE)
  );
}

export const STANDING_WORDS = {
  [DEVICE_STANDING.ONLINE]: RUNS_ON_WORDS.ONLINE,
  [DEVICE_STANDING.OFFLINE]: RUNS_ON_WORDS.OFFLINE,
  [DEVICE_STANDING.UNKNOWN]: RUNS_ON_WORDS.UNKNOWN,
  [DEVICE_STANDING.CHECKING]: RUNS_ON_WORDS.CHECKING,
  [DEVICE_STANDING.SETTING_UP]: RUNS_ON_WORDS.SETTING_UP,
  [DEVICE_STANDING.FAILED]: RUNS_ON_WORDS.FAILED,
} as const satisfies Record<DeviceStanding, string>;

const STANDING_TONE = {
  [DEVICE_STANDING.ONLINE]: STATUS_TONE.COMPLETE,
  [DEVICE_STANDING.OFFLINE]: STATUS_TONE.NEUTRAL,
  [DEVICE_STANDING.UNKNOWN]: STATUS_TONE.ATTENTION,
  [DEVICE_STANDING.CHECKING]: STATUS_TONE.NEUTRAL,
  [DEVICE_STANDING.SETTING_UP]: STATUS_TONE.WORKING,
  [DEVICE_STANDING.FAILED]: STATUS_TONE.DANGER,
} as const satisfies Record<DeviceStanding, StatusTone>;

const TAKES_NO_AGENT: ReadonlySet<DeviceStanding> = new Set([
  DEVICE_STANDING.OFFLINE,
  DEVICE_STANDING.SETTING_UP,
  DEVICE_STANDING.FAILED,
]);

function offerUnready(device: MacOffer, book: PresenceBook): string | undefined {
  const standing = offerStanding(device, book);

  return TAKES_NO_AGENT.has(standing) ? STANDING_WORDS[standing] : undefined;
}

export function DeviceStandingGlyph({
  device,
  standing,
  hinted = true,
}: {
  device: { readonly platform?: DevicePlatform } | undefined;
  standing: DeviceStanding;
  hinted?: boolean;
}): React.JSX.Element {
  return (
    <StatusGlyph tone={STANDING_TONE[standing]} label={STANDING_WORDS[standing]} hinted={hinted}>
      <DeviceGlyph device={device} />
    </StatusGlyph>
  );
}

type DeviceMarkResult = { readonly icon: React.JSX.Element; readonly unready: string | undefined };

function deviceMark(device: MacOffer, book: PresenceBook): DeviceMarkResult {
  const icon = <DeviceStandingGlyph device={device} standing={offerStanding(device, book)} />;

  return { icon, unready: offerUnready(device, book) };
}

function offerMarks(
  device: MacOffer,
  book: PresenceBook,
): Pick<MenuRow, "icon" | "disabled" | "why"> {
  const { icon, unready } = deviceMark(device, book);
  const refused = device.commandsOff === true ? RUNS_ON_WORDS.COMMANDS_OFF : unready;

  return refused === undefined ? { icon } : { icon, disabled: refused, why: MENU_ROW_WHY.MARK };
}

function runsOnRows(
  devices: readonly MacOffer[],
  book: PresenceBook,
  thisMac: ThisMac,
): readonly MenuRow[] {
  return [
    { id: CLOUD_ROW, label: RUNS_ON_WORDS.CLOUD, icon: <GLYPH.CLOUD /> },
    ...devices.map(
      (device): MenuRow => ({
        id: device.deviceId,
        label: machineName(device, devices, thisMac),
        ...offerMarks(device, book),
      }),
    ),
  ];
}

interface WindowPick {
  readonly over: string;
  readonly row: string;
}

const windowPickQuery = queryOptions({
  queryKey: [QUERY_ROOT.RUNS_ON_PICK],
  queryFn: (): WindowPick | null => null,
  staleTime: Infinity,
  gcTime: Infinity,
});

function requestRow(runsOn: AgentRunsOnRequest): string {
  return runsOn.machine === AGENT_MACHINE.DEVICE ? runsOn.deviceId : CLOUD_ROW;
}

function accountRow(stored: AgentRunsOnRequest | undefined): string {
  return stored === undefined ? CLOUD_ROW : requestRow(stored);
}

function expireOnMove(
  queries: QueryClient,
  preferences: ReturnType<typeof accountPreferencesQuery>,
  pick: WindowPick,
): void {
  const hash = hashKey(preferences.queryKey);

  const stop = queries.getQueryCache().subscribe((event) => {
    if (event.type !== "updated" || event.query.queryHash !== hash) return;
    const read = queries.getQueryData(preferences.queryKey);

    if (read === undefined) return;
    const moved = accountRow(read.runsOn);

    if (moved === pick.over) return;
    stop();
    const standing = queries.getQueryData(windowPickQuery.queryKey);

    if (standing !== undefined && standing !== null && standing.over !== moved) {
      queries.setQueryData(windowPickQuery.queryKey, null);
    }
  });
}

interface LastPick {
  readonly row: string;
  readonly choose: (row: string) => void;
  readonly unread: boolean;
  readonly failed: boolean;
  readonly retry: () => void;
}

function useLastPick(): LastPick {
  const preferencesRead = accountPreferencesQuery(useAccountKey());
  const preferences = useHeld(preferencesRead);
  const account = accountRow(heldValue(preferences)?.runsOn);
  const queries = useQueryClient();
  const mine = useQuery(windowPickQuery).data;
  const { mutate: retry } = useMutation(accountPreferencesRetryMutation());

  const choose = useCallback(
    (row: string) => {
      const pick: WindowPick = { over: account, row };
      queries.setQueryData(windowPickQuery.queryKey, pick);
      expireOnMove(queries, preferencesRead, pick);
    },
    [queries, account, preferencesRead],
  );

  const failed = preferences.standing === HELD_STANDING.NEVER_FAILED;

  return {
    row: mine?.over === account ? mine.row : account,
    choose,
    unread: preferences.standing === HELD_STANDING.NEVER || failed,
    failed,
    retry: () => retry(),
  };
}

export interface NewTaskRunsOn {
  readonly device: MacOffer | undefined;
  readonly choose: (deviceId: string | undefined) => void;
  readonly onDevice: boolean;
  readonly unread: boolean;
  readonly failed: boolean;
  readonly retry: () => void;
}

export function useNewTaskRunsOn(devices: readonly MacOffer[]): NewTaskRunsOn {
  const last = useLastPick();

  return {
    device: devices.find((each) => each.deviceId === last.row && each.commandsOff !== true),
    choose: (deviceId: string | undefined) => last.choose(deviceId ?? CLOUD_ROW),
    onDevice: last.row !== CLOUD_ROW,
    unread: last.unread,
    failed: last.failed,
    retry: last.retry,
  };
}

function placeRow(agent: Pick<AgentSummary, "machine" | "mac">): string | undefined {
  return agent.machine === AGENT_MACHINE.DEVICE ? agent.mac?.deviceId : CLOUD_ROW;
}

function rowRequest(row: string): AgentRunsOnRequest {
  return row === CLOUD_ROW ? RUNS_ON_CLOUD : { machine: AGENT_MACHINE.DEVICE, deviceId: row };
}

interface StartPlaceSeed {
  readonly source: Pick<AgentSummary, "machine" | "mac"> | undefined;
  readonly agents: readonly Pick<AgentSummary, "machine" | "mac" | "createdAt" | "startedBy">[];
  readonly me: string | undefined;
}

export function useStartRunsOn(
  devices: readonly MacOffer[],
  picked: AgentRunsOnRequest | undefined,
  seed: StartPlaceSeed,
  onPick: (runsOn: AgentRunsOnRequest) => void,
): readonly [
  MacOffer | undefined,
  (deviceId: string | undefined) => void,
  AgentRunsOnRequest | undefined,
] {
  const last = useLastPick();

  const newest = seed.agents
    .filter((agent) => seed.me !== undefined && agent.startedBy?.userId === seed.me)
    .reduce<(typeof seed.agents)[number] | undefined>(
      (was, agent) => (was === undefined || agent.createdAt > was.createdAt ? agent : was),
      undefined,
    );

  const seeded = seed.source ?? newest;

  const row =
    picked === undefined
      ? ((seeded === undefined ? undefined : placeRow(seeded)) ?? last.row)
      : requestRow(picked);

  const unlisted =
    picked === undefined && seeded?.mac?.deviceId !== undefined && seeded.mac.deviceId === row
      ? { deviceId: row, name: seeded.mac.name, providers: [] }
      : undefined;

  const listed = devices.find((each) => each.deviceId === row);

  // Note that a teammate's Mac picked before it left the list, or turned its commands to Never, takes no agent.
  const gone =
    picked?.machine === AGENT_MACHINE.DEVICE && listed === undefined && devices.length > 0;

  const refused = listed?.paused === true || listed?.commandsOff === true || gone;

  return [
    refused ? undefined : (listed ?? unlisted),
    (deviceId: string | undefined) => {
      const chosen = deviceId ?? CLOUD_ROW;
      last.choose(chosen);
      onPick(rowRequest(chosen));
    },
    refused ? RUNS_ON_CLOUD : picked,
  ];
}

function offerStateWords(device: MacOffer, book: PresenceBook, name: string): string {
  const unready = offerUnready(device, book);

  if (unready !== undefined) return `${name} · ${unready}`;
  const standing = offerStanding(device, book);

  return standing === DEVICE_STANDING.ONLINE ? name : `${name} · ${STANDING_WORDS[standing]}`;
}

interface DevicesRead {
  readonly unread: boolean;
  readonly failed: boolean;
}

export function useDevicesRead(
  modelsRead: ModelsRead,
  held: boolean,
  openedOn?: number,
): DevicesRead {
  const [mountedOn] = useState(modelsRead.generation);
  const [landedFor, setLandedFor] = useState<number | undefined>(undefined);
  const since = openedOn ?? mountedOn;
  const readSince = modelsRead.generation > since;
  const landed = landedFor === since || (readSince && modelsRead.state === MODELS_READ.READ);

  if (landed && landedFor !== since) setLandedFor(since);
  const unread = held && !landed;

  return { unread, failed: unread && readSince && modelsRead.state === MODELS_READ.FAILED };
}

export function newTaskRunsOn(device: MacOffer | undefined): TaskRunsOnRequest {
  return device === undefined
    ? RUNS_ON_CLOUD
    : { machine: AGENT_MACHINE.DEVICE, deviceId: device.deviceId };
}

export function NewTaskRunsOnChip({
  devices,
  device,
  disabled,
  narrow,
  look = CHIP_LOOK.TOOLBAR,
  width = CHIP_WIDTH.AUTO,
  onChoose,
}: {
  devices: readonly MacOffer[];
  device: MacOffer | undefined;
  disabled: boolean;
  look?: typeof CHIP_LOOK.FIELD | typeof CHIP_LOOK.TOOLBAR;
  width?: ChipWidth;
  narrow: boolean;
  onChoose: (deviceId: string | undefined) => void;
}): React.JSX.Element {
  useSecond();
  const book = useDevicePresence(devices.length > 0);
  const thisMac = useThisMac();

  return (
    <Picker
      label={RUNS_ON_WORDS.LABEL}
      value={device?.deviceId ?? CLOUD_ROW}
      valueLabel={
        device === undefined
          ? RUNS_ON_WORDS.CLOUD
          : offerStateWords(device, book, machineName(device, devices, thisMac))
      }
      valueIcon={device === undefined ? <GLYPH.CLOUD /> : <DeviceGlyph device={device} />}
      iconOnly={narrow}
      rows={runsOnRows(devices, book, thisMac)}
      noMatch={RUNS_ON_WORDS.NO_MATCH}
      align={POPOVER_ALIGN.START}
      width={width}
      look={look}
      chevron
      menuWidth={POPOVER_WIDTH.REGULAR}
      disabled={disabled}
      onPick={(id) => onChoose(id === CLOUD_ROW ? undefined : id)}
    />
  );
}

export function RunsOnPlace({
  agent,
  devices,
}: {
  agent: Pick<AgentSummary, "machine" | "mac">;
  devices: readonly MacOffer[] | undefined;
}): React.JSX.Element {
  const thisMac = useThisMac();
  const { mac } = agent;
  const cloud = agent.machine !== AGENT_MACHINE.DEVICE;

  const words = agentRunsOnWords(agent, (named) =>
    machineName({ deviceId: named.deviceId, name: named.name }, [], thisMac),
  );

  const device = devices?.find(
    (each) => mac?.deviceId !== undefined && each.deviceId === mac.deviceId,
  );

  return (
    <Inline gap={GAP.ICON} wrap={false}>
      <GlyphSlot size={ICON_SIZE.SMALL}>
        {cloud ? <GLYPH.CLOUD /> : <DeviceGlyph device={device} />}
      </GlyphSlot>
      <span>
        <ReplayWords unmasked={cloud || mac === undefined}>{words}</ReplayWords>
      </span>
    </Inline>
  );
}
