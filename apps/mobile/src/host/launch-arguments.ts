import { RUN_PROFILE, type RunProfile } from "@repo/host/app-state";
import { Option, Predicate, Schema } from "effect";
import Constants from "expo-constants";
import { Settings } from "react-native";

const LAUNCH_ARGUMENT = {
  FIXTURE: "fixture",
  AUTH_SERVER: "authServer",
  AGENT: "agent",
  PULL_REQUEST: "pullRequest",
  CONNECT: "connect",
  LIVE_ACTIVITY: "liveActivity",
  MACHINE_ASK: "machineAsk",
  SETUP_OWED: "setupOwed",
  INBOX_STORED: "inboxStored",
  INBOX_LATE: "inboxLate",
  UNSENT_SENDS: "unsentSends",
  DUE_REMINDER: "dueReminder",
  LAND_MANAGER_CHAT: "landManagerChat",
  MANAGER_CHAT_LATE: "managerChatLate",
  LONG_LISTS: "longLists",
  LAND_ROWS: "landRows",
  FLIP_MARKS: "flipMarks",
  HOLD_TASKS_READ: "holdTasksRead",
  RESET_CREDITS: "resetCredits",
  PROVIDER_ACCOUNTS: "providerAccounts",
  MODEL_FALLBACK: "modelFallback",
  DESCRIPTION_DIAGRAM: "descriptionDiagram",
  PULL_REQUEST_CHIPS: "pullRequestChips",
  MACHINE_CHIPS: "machineChips",
  EMPTY_TASKS: "emptyTasks",
  NO_CHIEF_OF_STAFF: "noChiefOfStaff",
  ARRANGED_SIDEBAR: "arrangedSidebar",
  UPDATE_NEEDED: "updateNeeded",
  REFUSE_WRITES: "refuseWrites",
  OFFLINE: "offline",
  BUSY_ACCOUNT: "busyAccount",
  BUSY_ACCOUNT_ORIGIN: "busyAccountOrigin",
  BUSY_RENDER: "busyRender",
  PILL_FIELD: "pillField",
  SWIPE_CARD: "swipeCard",
  CATCH_UP: "catchUp",
  QUEUED_ANSWERS: "queuedAnswers",
  STREAM_TURN: "streamTurn",
  DICTATION_POWER: "dictationPower",
  SHARE_PAGE: "sharePage",
  SHARE_TO: "shareTo",
  SENTRY_TEST: "sentryTest",
  MEDIA_ORIGIN: "mediaOrigin",
  MEDIA_COMMENTS: "mediaComments",
  FLAG: "flag",
  MANAGER_PHOTO: "managerPhoto",
  MANAGER_PHOTO_ORIGINAL: "managerPhotoOriginal",
} as const;

type LaunchArgument = (typeof LAUNCH_ARGUMENT)[keyof typeof LAUNCH_ARGUMENT];

const LaunchValueSchema = Schema.Union([Schema.String, Schema.Number, Schema.Boolean]);

type LaunchValue = typeof LaunchValueSchema.Type;

type LaunchValues = Partial<Record<LaunchArgument, LaunchValue>>;

const decodeLaunchValue = Schema.decodeUnknownOption(LaunchValueSchema);

const decodeKeptLaunch = Schema.decodeUnknownOption(
  Schema.Record(Schema.String, LaunchValueSchema),
);

const KEPT_FIXTURE_LAUNCH = "keptFixtureLaunch";

const BuildSchema = Schema.Struct({ released: Schema.Boolean });

const decodeBuild = Schema.decodeUnknownOption(BuildSchema);

export const LAUNCH_SENTRY_TEST = {
  JS: "js",
  NATIVE: "native",
} as const;

export const LAUNCH_LIVE_ACTIVITY = {
  WORKING: "working",
  ONE: "one",
  DONE: "done",
} as const;

export type LaunchLiveActivity = (typeof LAUNCH_LIVE_ACTIVITY)[keyof typeof LAUNCH_LIVE_ACTIVITY];

export type LaunchSentryTest = (typeof LAUNCH_SENTRY_TEST)[keyof typeof LAUNCH_SENTRY_TEST];

export interface FixtureScenario {
  readonly updateNeeded: boolean;
  readonly machineAsk: boolean;
  readonly setupOwed: boolean;
  readonly emptyTasks: boolean;
  readonly noChiefOfStaff: boolean;
  readonly arrangedSidebar: boolean;
  readonly dueReminder: boolean;
  readonly pullRequestChips: boolean;
  readonly machineChips: boolean;
  readonly landManagerChat: boolean;
  readonly managerChatLate: boolean;
  readonly longLists: boolean;
  readonly landRows: boolean;
  readonly flipMarks: boolean;
  readonly inboxStored: boolean;
  readonly inboxLate: boolean;
  readonly queuedAnswers: boolean;
  readonly unsentSends: boolean;
  readonly holdTasksRead: boolean;
  readonly resetCredits: boolean;
  readonly providerAccounts: boolean;
  readonly modelFallback: boolean;
  readonly descriptionDiagram: boolean;
  readonly refusesWrites: boolean;
  readonly offline: boolean;
  readonly mediaOrigin: string | undefined;
  readonly streamTurn: number | undefined;
  readonly managerPhoto: boolean;
  readonly managerPhotoOriginal: boolean;
}

const STUB_AUTH_SERVER = "stub";

function buildReleased(): boolean {
  return Option.match(decodeBuild(Constants.expoConfig?.extra?.sentry), {
    onNone: () => true,
    onSome: (build) => build.released,
  });
}

function namesFixture(values: LaunchValues): boolean {
  return Object.values(RUN_PROFILE).some((profile) => profile === values[LAUNCH_ARGUMENT.FIXTURE]);
}

function passedLaunch(): LaunchValues {
  const passed: LaunchValues = {};

  for (const name of Object.values(LAUNCH_ARGUMENT)) {
    const value = decodeLaunchValue(Settings.get(name));

    if (Option.isSome(value)) passed[name] = value.value;
  }

  return passed;
}

function launchValues(): LaunchValues {
  const passed = passedLaunch();

  if (buildReleased()) return passed;

  if (Object.keys(passed).length > 0) {
    Settings.set({ [KEPT_FIXTURE_LAUNCH]: namesFixture(passed) ? passed : null });

    return passed;
  }

  const kept: LaunchValues = Option.getOrElse(
    decodeKeptLaunch(Settings.get(KEPT_FIXTURE_LAUNCH)),
    () => ({}),
  );

  Settings.set({ [KEPT_FIXTURE_LAUNCH]: null });

  return namesFixture(kept) ? kept : passed;
}

const LAUNCH = launchValues();

export function launchFixtureProfile(): RunProfile | undefined {
  const named: unknown = LAUNCH[LAUNCH_ARGUMENT.FIXTURE];

  return Object.values(RUN_PROFILE).find((profile) => profile === named);
}

export function launchStubsAuthServer(): boolean {
  return LAUNCH[LAUNCH_ARGUMENT.AUTH_SERVER] === STUB_AUTH_SERVER;
}

export function launchAgent(): string | undefined {
  const named: unknown = LAUNCH[LAUNCH_ARGUMENT.AGENT];

  return Predicate.isString(named) && named !== "" ? named : undefined;
}

export function launchPullRequest(): number | undefined {
  const named: unknown = LAUNCH[LAUNCH_ARGUMENT.PULL_REQUEST];
  const number = Predicate.isNumber(named) ? named : Number(named);

  return Number.isInteger(number) && number > 0 ? number : undefined;
}

export function launchHostConnect(): string | undefined {
  if (launchFixtureProfile() === undefined) return undefined;
  const named: unknown = LAUNCH[LAUNCH_ARGUMENT.CONNECT];

  return Predicate.isString(named) && named !== "" ? named : undefined;
}

function launchSaysTrue(name: LaunchArgument): boolean {
  const named: unknown = LAUNCH[name];

  return named === true || named === "true" || named === 1;
}

export function launchFlagOn(flag: string): boolean {
  return launchFixtureProfile() !== undefined && LAUNCH[LAUNCH_ARGUMENT.FLAG] === flag;
}

export function launchLiveActivity(): LaunchLiveActivity | undefined {
  const named: unknown = LAUNCH[LAUNCH_ARGUMENT.LIVE_ACTIVITY];

  if (named === LAUNCH_LIVE_ACTIVITY.ONE || named === LAUNCH_LIVE_ACTIVITY.DONE) return named;

  return launchSaysTrue(LAUNCH_ARGUMENT.LIVE_ACTIVITY) ? LAUNCH_LIVE_ACTIVITY.WORKING : undefined;
}

export function launchHoldsTasksRead(): boolean {
  return launchFixtureProfile() !== undefined && launchSaysTrue(LAUNCH_ARGUMENT.HOLD_TASKS_READ);
}

export function launchOffline(): boolean {
  return launchFixtureProfile() !== undefined && launchSaysTrue(LAUNCH_ARGUMENT.OFFLINE);
}

export function launchBusyAccount(): boolean {
  return launchSaysTrue(LAUNCH_ARGUMENT.BUSY_ACCOUNT);
}

export function launchBusyRender(): number | undefined {
  const named: unknown = LAUNCH[LAUNCH_ARGUMENT.BUSY_RENDER];
  const ms = Predicate.isNumber(named) ? named : Number(named);

  return launchFixtureProfile() !== undefined && Number.isInteger(ms) && ms > 0 ? ms : undefined;
}

export function launchMediaComments(): number | undefined {
  if (launchFixtureProfile() === undefined) return undefined;
  const named: unknown = LAUNCH[LAUNCH_ARGUMENT.MEDIA_COMMENTS];
  const count = Predicate.isString(named) && named !== "" ? Number(named) : named;

  return Predicate.isNumber(count) && Number.isInteger(count) && count >= 0 ? count : undefined;
}

export function launchPillField(): boolean {
  return launchFixtureProfile() !== undefined && launchSaysTrue(LAUNCH_ARGUMENT.PILL_FIELD);
}

export function launchSwipeCard(): boolean {
  return launchFixtureProfile() !== undefined && launchSaysTrue(LAUNCH_ARGUMENT.SWIPE_CARD);
}

export function launchCatchUp(): boolean {
  return launchFixtureProfile() !== undefined && launchSaysTrue(LAUNCH_ARGUMENT.CATCH_UP);
}

export function launchStreamTurn(): number | undefined {
  if (launchFixtureProfile() === undefined) return undefined;
  const named: unknown = LAUNCH[LAUNCH_ARGUMENT.STREAM_TURN];
  const ms = Predicate.isNumber(named) ? named : Number(named);

  return Number.isFinite(ms) && ms > 0 ? ms : undefined;
}

const CANNED_DICTATION_POWER = "canned";

export function launchCannedDictationPower(): boolean {
  return (
    launchFixtureProfile() !== undefined &&
    LAUNCH[LAUNCH_ARGUMENT.DICTATION_POWER] === CANNED_DICTATION_POWER
  );
}

export function launchSharePage(): boolean {
  return launchFixtureProfile() !== undefined && launchSaysTrue(LAUNCH_ARGUMENT.SHARE_PAGE);
}

export function launchShareTo(): string | undefined {
  const named: unknown = LAUNCH[LAUNCH_ARGUMENT.SHARE_TO];

  return Predicate.isString(named) && named !== "" ? named : undefined;
}

function launchLoopbackOrigin(name: LaunchArgument): string | undefined {
  const named: unknown = LAUNCH[name];

  if (!Predicate.isString(named) || !URL.canParse(named)) return undefined;
  const url = new URL(named);
  const loopback = url.hostname === "127.0.0.1" || url.hostname === "localhost";

  return loopback && url.protocol === "http:" ? url.origin : undefined;
}

export function launchBusyAccountOrigin(): string | undefined {
  return launchLoopbackOrigin(LAUNCH_ARGUMENT.BUSY_ACCOUNT_ORIGIN);
}

export function launchFixtureScenario(): FixtureScenario {
  const onFixture = launchFixtureProfile() !== undefined;
  const inboxLate = onFixture && launchSaysTrue(LAUNCH_ARGUMENT.INBOX_LATE);

  return {
    updateNeeded: launchSaysTrue(LAUNCH_ARGUMENT.UPDATE_NEEDED),
    machineAsk: launchSaysTrue(LAUNCH_ARGUMENT.MACHINE_ASK),
    setupOwed: launchSaysTrue(LAUNCH_ARGUMENT.SETUP_OWED),
    emptyTasks: launchSaysTrue(LAUNCH_ARGUMENT.EMPTY_TASKS),
    noChiefOfStaff: launchSaysTrue(LAUNCH_ARGUMENT.NO_CHIEF_OF_STAFF),
    arrangedSidebar: launchSaysTrue(LAUNCH_ARGUMENT.ARRANGED_SIDEBAR),
    dueReminder: launchSaysTrue(LAUNCH_ARGUMENT.DUE_REMINDER),
    pullRequestChips: launchSaysTrue(LAUNCH_ARGUMENT.PULL_REQUEST_CHIPS),
    machineChips: launchSaysTrue(LAUNCH_ARGUMENT.MACHINE_CHIPS),
    landManagerChat: launchSaysTrue(LAUNCH_ARGUMENT.LAND_MANAGER_CHAT),
    managerChatLate: onFixture && launchSaysTrue(LAUNCH_ARGUMENT.MANAGER_CHAT_LATE),
    longLists: launchSaysTrue(LAUNCH_ARGUMENT.LONG_LISTS),
    landRows: launchSaysTrue(LAUNCH_ARGUMENT.LAND_ROWS),
    flipMarks: launchSaysTrue(LAUNCH_ARGUMENT.FLIP_MARKS),
    inboxStored: inboxLate || (onFixture && launchSaysTrue(LAUNCH_ARGUMENT.INBOX_STORED)),
    inboxLate,
    queuedAnswers: onFixture && launchSaysTrue(LAUNCH_ARGUMENT.QUEUED_ANSWERS),
    unsentSends: onFixture && launchSaysTrue(LAUNCH_ARGUMENT.UNSENT_SENDS),
    holdTasksRead: launchHoldsTasksRead(),
    resetCredits: launchSaysTrue(LAUNCH_ARGUMENT.RESET_CREDITS),
    providerAccounts: launchSaysTrue(LAUNCH_ARGUMENT.PROVIDER_ACCOUNTS),
    modelFallback: launchSaysTrue(LAUNCH_ARGUMENT.MODEL_FALLBACK),
    descriptionDiagram: launchSaysTrue(LAUNCH_ARGUMENT.DESCRIPTION_DIAGRAM),
    refusesWrites: launchSaysTrue(LAUNCH_ARGUMENT.REFUSE_WRITES),
    offline: launchSaysTrue(LAUNCH_ARGUMENT.OFFLINE),
    mediaOrigin: launchLoopbackOrigin(LAUNCH_ARGUMENT.MEDIA_ORIGIN),
    streamTurn: launchStreamTurn(),
    managerPhoto: launchSaysTrue(LAUNCH_ARGUMENT.MANAGER_PHOTO),
    managerPhotoOriginal: launchSaysTrue(LAUNCH_ARGUMENT.MANAGER_PHOTO_ORIGINAL),
  };
}

export function launchSentryTest(): LaunchSentryTest | undefined {
  const named: unknown = LAUNCH[LAUNCH_ARGUMENT.SENTRY_TEST];

  return Object.values(LAUNCH_SENTRY_TEST).find((test) => test === named);
}
