export interface Parking {
  readonly park: () => Promise<void>;
  readonly resume: () => Promise<void>;
}

export interface Parked<Database> extends Parking {
  readonly use: <A>(step: (database: Database) => Promise<A>) => Promise<A>;
  readonly usedAway: <A>(step: (database: Database) => Promise<A>) => Promise<A>;
  readonly now: () => Database | undefined;
  readonly close: () => Promise<void>;
}

export class KeptStoreClosed extends Error {
  constructor() {
    super("the kept store closed");
  }
}

interface Gate<Database> {
  readonly opened: Promise<Database>;
  readonly open: (database: Database) => void;
  readonly refuse: (cause: unknown) => void;
}

function gateOf<Database>(): Gate<Database> {
  let open: (database: Database) => void = () => undefined;
  let refuse: (cause: unknown) => void = () => undefined;

  const opened = new Promise<Database>((resolve, reject) => {
    open = resolve;
    refuse = reject;
  });

  opened.catch(() => undefined);

  return { opened, open, refuse };
}

function openGate<Database>(database: Database): Gate<Database> {
  const gate = gateOf<Database>();
  gate.open(database);

  return gate;
}

function refusedGate<Database>(): Gate<Database> {
  const gate = gateOf<Database>();
  gate.refuse(new KeptStoreClosed());

  return gate;
}

export function parked<Database>(
  opened: Database,
  reopen: () => Promise<Database>,
  closed: (database: Database) => Promise<void>,
): Parked<Database> {
  let current: Database | undefined = opened;
  let gate = openGate(opened);
  let ended = false;
  let draining: Database | undefined;
  let away = false;
  let refused = false;
  let using = 0;
  let idle: (() => void) | undefined;
  let turns: Promise<void> = Promise.resolve();

  const inTurn = (step: () => Promise<void>) => {
    const next = turns.then(step);
    turns = next.catch(() => undefined);

    return turns;
  };

  const drained = () =>
    using === 0
      ? Promise.resolve()
      : new Promise<void>((done) => {
          idle = done;
        });

  const letGo = () => {
    using -= 1;

    if (using > 0 || idle === undefined) return;
    const waiting = idle;
    idle = undefined;
    waiting();
  };

  const shut = async (database: Database) => {
    await drained();
    await closed(database);
  };

  const parkNow = async () => {
    const standing = current;

    if (standing === undefined || !away) return;
    current = undefined;
    draining = standing;
    const waiting = gateOf<Database>();
    gate = waiting;
    await drained();

    if (draining === undefined) return;
    draining = undefined;

    try {
      await closed(standing);
    } catch {
      current = standing;
      waiting.open(standing);
    }
  };

  const keptOpen = () => {
    if (draining === undefined) return;
    current = draining;
    draining = undefined;
    gate.open(current);
    idle?.();
    idle = undefined;
  };

  const use = async <A>(step: (database: Database) => Promise<A>): Promise<A> => {
    const database = await gate.opened;

    if (database !== current) return use(step);
    using += 1;

    try {
      return await step(database);
    } finally {
      letGo();
    }
  };

  const usedAway = async <A>(step: (database: Database) => Promise<A>): Promise<A> => {
    const standing = current;

    if (standing !== undefined) {
      using += 1;

      try {
        return await step(standing);
      } finally {
        letGo();
      }
    }

    const turn = turns.then(async () => {
      if (current !== undefined) return usedAway(step);

      if (ended) throw new KeptStoreClosed();
      const briefly = await reopen();

      try {
        return await step(briefly);
      } finally {
        await closed(briefly);
      }
    });

    turns = turn.then(
      () => undefined,
      () => undefined,
    );

    return turn;
  };

  const park = () => {
    away = true;

    return inTurn(parkNow);
  };

  const resume = () => {
    away = false;
    keptOpen();

    return inTurn(async () => {
      if (ended || current !== undefined) return;

      if (refused) {
        refused = false;
        gate = gateOf();
      }

      const waiting = gate;

      try {
        const reopened = await reopen();
        current = reopened;
        waiting.open(reopened);
      } catch (cause) {
        refused = true;
        waiting.refuse(cause);
      }
    });
  };

  const close = () =>
    inTurn(async () => {
      if (ended) return;
      ended = true;
      const standing = current;
      current = undefined;
      const waiting = gate;
      gate = refusedGate();
      waiting.refuse(new KeptStoreClosed());

      if (standing !== undefined) await shut(standing).catch(() => undefined);
    });

  return { use, usedAway, now: () => current, park, resume, close };
}
