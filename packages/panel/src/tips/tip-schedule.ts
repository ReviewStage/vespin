import { Schema } from "effect";

export const TIP = {
  COMMAND_PALETTE: "command-palette",
  CHIEF_OF_STAFF: "chief-of-staff",
  INBOX_KEYS: "inbox-keys",
  MENTIONS: "mentions",
  WORKING_STYLE: "working-style",
  AUTOMATIONS: "automations",
  SLACK_MANAGERS: "slack-managers",
  IPHONE: "iphone",
} as const;

export type Tip = (typeof TIP)[keyof typeof TIP];

export const TIP_AUDIENCE = {
  NEW: "new",
  POWER: "power",
} as const;

export type TipAudience = (typeof TIP_AUDIENCE)[keyof typeof TIP_AUDIENCE];

export const TIP_ORDER: readonly Tip[] = [
  TIP.COMMAND_PALETTE,
  TIP.CHIEF_OF_STAFF,
  TIP.INBOX_KEYS,
  TIP.MENTIONS,
  TIP.WORKING_STYLE,
  TIP.AUTOMATIONS,
  TIP.SLACK_MANAGERS,
  TIP.IPHONE,
];

export const TIP_AUDIENCE_OF: Readonly<Record<Tip, TipAudience>> = {
  [TIP.COMMAND_PALETTE]: TIP_AUDIENCE.NEW,
  [TIP.CHIEF_OF_STAFF]: TIP_AUDIENCE.NEW,
  [TIP.INBOX_KEYS]: TIP_AUDIENCE.POWER,
  [TIP.MENTIONS]: TIP_AUDIENCE.NEW,
  [TIP.WORKING_STYLE]: TIP_AUDIENCE.POWER,
  [TIP.AUTOMATIONS]: TIP_AUDIENCE.POWER,
  [TIP.SLACK_MANAGERS]: TIP_AUDIENCE.POWER,
  [TIP.IPHONE]: TIP_AUDIENCE.NEW,
};

const DAY_MS = 24 * 60 * 60 * 1000;

export const TIP_PACE = {
  ACCOUNT_SETTLED_MS: DAY_MS,
  ACCOUNT_NEW_MS: 14 * DAY_MS,
  SLOW_MS: 7 * DAY_MS,
  QUIET_BEFORE_SLOW: 3,
} as const;

export const tipScheduleSchema = Schema.Struct({
  tip: Schema.optionalKey(Schema.Literals(TIP_ORDER)),
  day: Schema.optionalKey(Schema.String),
  chosenAt: Schema.optionalKey(Schema.Number),
  passed: Schema.Array(Schema.Literals(TIP_ORDER)),
  quiet: Schema.Number,
});

export type TipSchedule = typeof tipScheduleSchema.Type;

export const NO_TIP_SCHEDULE: TipSchedule = { passed: [], quiet: 0 };

export interface TipWorld {
  readonly experiment: boolean;
  readonly showTips: boolean;
  readonly staged: boolean;
  readonly firstAgentAt: number | undefined;
  readonly seen: readonly string[];
  readonly used: ReadonlySet<Tip>;
  readonly now: number;
}

export function tipDay(at: number): string {
  return new Date(at).toDateString();
}

function accountSettled(world: TipWorld): boolean {
  return (
    world.firstAgentAt !== undefined &&
    world.now - world.firstAgentAt >= TIP_PACE.ACCOUNT_SETTLED_MS
  );
}

export function tipsOn(world: TipWorld): boolean {
  return world.experiment && world.showTips && (world.staged || accountSettled(world));
}

export function tipsOpen(world: TipWorld): readonly Tip[] {
  const open = TIP_ORDER.filter((tip) => !world.seen.includes(tip) && !world.used.has(tip));

  const young =
    world.firstAgentAt !== undefined && world.now - world.firstAgentAt < TIP_PACE.ACCOUNT_NEW_MS;

  if (!young) return open;

  return [
    ...open.filter((tip) => TIP_AUDIENCE_OF[tip] === TIP_AUDIENCE.NEW),
    ...open.filter((tip) => TIP_AUDIENCE_OF[tip] === TIP_AUDIENCE.POWER),
  ];
}

export function standingTip(world: TipWorld, schedule: TipSchedule): Tip | undefined {
  const { tip } = schedule;

  if (tip === undefined || !tipsOn(world)) return undefined;

  if (!world.staged && schedule.day !== tipDay(world.now)) return undefined;

  return tipsOpen(world).includes(tip) ? tip : undefined;
}

function paceAllows(world: TipWorld, schedule: TipSchedule): boolean {
  if (world.staged) return true;

  if (schedule.day === tipDay(world.now)) return false;

  if (schedule.quiet < TIP_PACE.QUIET_BEFORE_SLOW || schedule.chosenAt === undefined) return true;

  return world.now - schedule.chosenAt >= TIP_PACE.SLOW_MS;
}

function firstOpen(open: readonly Tip[], passed: readonly Tip[], after: Tip | undefined) {
  const others = open.filter((tip) => tip !== after);
  const fresh = others.find((tip) => !passed.includes(tip));

  if (fresh !== undefined) return { tip: fresh, passed };

  const again = others[0];

  return { tip: again, passed: again === undefined ? passed : [] };
}

export function tipDue(world: TipWorld, schedule: TipSchedule): boolean {
  return (
    tipsOn(world) &&
    standingTip(world, schedule) === undefined &&
    paceAllows(world, schedule) &&
    tipsOpen(world).length > 0
  );
}

export function tipChosen(world: TipWorld, schedule: TipSchedule): TipSchedule {
  if (!tipDue(world, schedule)) return schedule;
  const left = schedule.tip;

  const passed =
    left === undefined || world.seen.includes(left) || schedule.passed.includes(left)
      ? schedule.passed
      : [...schedule.passed, left];

  const chosen = firstOpen(tipsOpen(world), passed, undefined);

  if (chosen.tip === undefined) return schedule;

  return {
    ...schedule,
    tip: chosen.tip,
    day: tipDay(world.now),
    chosenAt: world.now,
    passed: chosen.passed,
  };
}

export function nextTipOffered(world: TipWorld, schedule: TipSchedule): boolean {
  const standing = standingTip(world, schedule);

  return standing !== undefined && tipsOpen(world).some((tip) => tip !== standing);
}

export function tipPassed(world: TipWorld, schedule: TipSchedule): TipSchedule {
  const standing = standingTip(world, schedule);

  if (standing === undefined) return schedule;

  const passed = schedule.passed.includes(standing)
    ? schedule.passed
    : [...schedule.passed, standing];

  const chosen = firstOpen(tipsOpen(world), passed, standing);

  if (chosen.tip === undefined) {
    const { tip: _tip, ...rest } = schedule;

    return { ...rest, passed };
  }

  return { ...schedule, tip: chosen.tip, passed: chosen.passed };
}

export function tipDismissed(schedule: TipSchedule): TipSchedule {
  const { tip: _tip, ...rest } = schedule;

  return { ...rest, quiet: schedule.quiet + 1 };
}

export function tipTried(schedule: TipSchedule): TipSchedule {
  const { tip: _tip, ...rest } = schedule;

  return { ...rest, quiet: 0 };
}
