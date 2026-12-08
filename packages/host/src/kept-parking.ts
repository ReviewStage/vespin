export interface Parking {
  readonly park: () => Promise<void>;
  readonly resume: () => Promise<void>;
}

export interface Parked<Database> extends Parking {
  readonly use: <A>(step: (database: Database) => Promise<A>) => Promise<A>;
  readonly close: () => Promise<void>;
}

class KeptStoreClosed extends Error {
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

  const use = async <A>(step: (database: Database) => Promise<A>): Promise<A> => {
    for (;;) {
      const database = await gate.opened;

      if (database !== current) continue;
      using += 1;

      try {
        return await step(database);
      } finally {
        letGo();
      }
    }
  };

  const park = () =>
    inTurn(async () => {
      const standing = current;

      if (standing === undefined) return;
      current = undefined;
      const waiting = gateOf<Database>();
      gate = waiting;

      try {
        await shut(standing);
      } catch {
        current = standing;
        waiting.open(standing);
      }
    });

  const resume = () =>
    inTurn(async () => {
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

  return { use, park, resume, close };
}
