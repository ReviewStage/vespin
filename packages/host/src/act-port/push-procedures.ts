import { MemoryPublisher } from "@orpc/publisher/memory";
import { TASKS_READ, type TaskListParts } from "@repo/features/tasks-view";
import {
  type AppStateSnapshot,
  appStateDelivery,
  pagedTaskListDelivery,
  type TaskListPaged,
  type TaskListRowsWanted,
} from "../app-state.js";
import {
  type EventPushName,
  PUSH,
  PUSH_PROCEDURE,
  type PushEvent,
  type PushPayload,
} from "../contract/index.js";
import { type TaskListPages, taskListPages } from "../task-list-pages.js";
import { actPort } from "./base.js";

const PUSHED = "pushed";

const UNBOUNDED = Number.POSITIVE_INFINITY;

const LATEST_STATE = Object.freeze({ latest: PUSH.APP_STATE });

type EventPush = Exclude<PushEvent, { readonly push: typeof PUSH.APP_STATE }>;

type Queued = PushEvent | typeof LATEST_STATE;

interface Handed {
  readonly document: AppStateSnapshot;
  readonly taskList: TaskListParts;
}

interface WindowStream {
  readonly publisher: MemoryPublisher<{ [PUSHED]: Queued }>;
  readonly pages: () => TaskListPages;
  unsent: Handed | undefined;
  sent: Handed | undefined;
  shown: TaskListPaged | undefined;
  marked: boolean;
  held: boolean;
}

function mark(stream: WindowStream): void {
  if (stream.unsent === undefined || stream.marked) return;
  stream.marked = true;
  void stream.publisher.publish(PUSHED, LATEST_STATE);
}

function takeUnsent(stream: WindowStream): PushEvent | undefined {
  const latest = stream.unsent;
  stream.unsent = undefined;

  if (latest === undefined) return undefined;
  const { document, taskList } = latest;
  const shown = stream.pages().shown(taskList, listLoaded(document));
  const rows = pagedTaskListDelivery(stream.shown, shown, document.version);
  const delivery = appStateDelivery(stream.sent?.document, document, rows);
  stream.sent = latest;
  stream.shown = shown;

  return delivery === undefined ? undefined : { push: PUSH.APP_STATE, payload: delivery };
}

function offerEvent(stream: WindowStream, event: EventPush): void {
  const latest = stream.held ? takeUnsent(stream) : undefined;

  if (latest !== undefined) void stream.publisher.publish(PUSHED, latest);
  void stream.publisher.publish(PUSHED, event);
}

function listLoaded(document: AppStateSnapshot): boolean {
  return document.tasks.listStatus === TASKS_READ.READY;
}

function offerAgain(stream: WindowStream): void {
  stream.unsent ??= stream.sent;

  if (!stream.held) mark(stream);
}

function takeRead(stream: WindowStream, read: Handed, shown: TaskListPaged): void {
  stream.sent = read;
  stream.shown = shown;

  if (stream.unsent !== undefined && stream.unsent.document.version <= read.document.version) {
    stream.unsent = undefined;
  }
}

function offerDocument(stream: WindowStream, document: Handed): void {
  stream.unsent = document;

  if (!stream.held) mark(stream);
}

export class WindowPushes<Sender = unknown> {
  readonly #windows = new Map<Sender, Set<WindowStream>>();
  readonly #held = new Set<Sender>();
  readonly #pages = new Map<Sender, TaskListPages>();

  #pagesOf(sender: Sender): TaskListPages {
    const held = this.#pages.get(sender);

    if (held !== undefined) return held;
    const pages = taskListPages();
    this.#pages.set(sender, pages);

    return pages;
  }

  push<Name extends EventPushName>(
    sender: Sender,
    push: Name,
    payload: PushPayload<Name>,
  ): boolean {
    const streams = this.#windows.get(sender);

    if (streams === undefined) return false;
    // SAFETY: `push` and `payload` are paired by this method's own signature, which is the pairing PushEvent names.
    const event = { push, payload } as EventPush;

    for (const stream of streams) offerEvent(stream, event);

    return true;
  }

  pushState(sender: Sender, document: AppStateSnapshot, taskList: TaskListParts): boolean {
    const streams = this.#windows.get(sender);

    if (streams === undefined) return false;

    for (const stream of streams) offerDocument(stream, { document, taskList });

    return true;
  }

  readWhole(sender: Sender, document: AppStateSnapshot, taskList: TaskListParts): TaskListPaged {
    const shown = this.#pagesOf(sender).shown(taskList, listLoaded(document));
    const newest = [...(this.#windows.get(sender) ?? [])].at(-1);

    if (newest !== undefined) takeRead(newest, { document, taskList }, shown);

    return shown;
  }

  askPage(sender: Sender, ask: number): void {
    this.#pagesOf(sender).askPage(ask);

    for (const stream of this.#windows.get(sender) ?? []) offerAgain(stream);
  }

  wantRows(sender: Sender, ask: number, wanted: TaskListRowsWanted): void {
    this.#pagesOf(sender).want(ask, wanted);

    for (const stream of this.#windows.get(sender) ?? []) offerAgain(stream);
  }

  holdState(sender: Sender, held: boolean): void {
    if (held) this.#held.add(sender);
    else if (!this.#held.delete(sender)) return;

    for (const stream of this.#windows.get(sender) ?? []) {
      stream.held = held;

      if (!held) mark(stream);
    }
  }

  listening(sender: Sender): boolean {
    return this.#windows.has(sender);
  }

  stream(sender: Sender, signal: AbortSignal | undefined): AsyncIteratorObject<PushEvent> {
    const stream: WindowStream = {
      pages: () => this.#pagesOf(sender),
      publisher: new MemoryPublisher<{ [PUSHED]: Queued }>({ maxBufferedEvents: UNBOUNDED }),
      unsent: undefined,
      sent: undefined,
      shown: undefined,
      marked: false,
      held: this.#held.has(sender),
    };

    const streams = this.#windows.get(sender) ?? new Set<WindowStream>();
    this.#windows.set(sender, streams);
    streams.add(stream);

    const close = () => {
      if (!streams.delete(stream)) return;

      if (streams.size > 0 || this.#windows.get(sender) !== streams) return;
      this.#windows.delete(sender);
      this.#pages.delete(sender);
    };

    signal?.addEventListener("abort", close, { once: true });

    return untilClosed(stream, stream.publisher.subscribe(PUSHED, { signal }), close);
  }
}

async function* untilClosed(
  stream: WindowStream,
  subscription: AsyncIteratorObject<Queued>,
  close: () => void,
): AsyncGenerator<PushEvent> {
  try {
    for await (const queued of subscription) {
      if ("push" in queued) {
        yield queued;
        continue;
      }

      stream.marked = false;

      if (stream.held) continue;
      const latest = takeUnsent(stream);

      if (latest !== undefined) yield latest;
    }
  } finally {
    close();
  }
}

export function pushProcedures(pushes: WindowPushes) {
  return {
    [PUSH_PROCEDURE]: actPort[PUSH_PROCEDURE].handler(({ context, signal }) =>
      pushes.stream(context.actor.sender, signal),
    ),
  };
}
