import { Equal } from "effect";
import type { AgentAttachment } from "./agent-wire.js";
import type {
  ComposerDraftFileParams,
  ComposerDraftPutParams,
  ComposerDraftRemoveParams,
} from "./composer-draft-view.js";
import {
  COMPOSER_DRAFT_BOUNDS,
  COMPOSER_DRAFT_PLACE,
  type ComposerDraftFile,
  type ComposerDraftFilePut,
  type ComposerDraftPlace,
  type ComposerDraftRow,
  composerDraftPlaceKey,
  isKeptDraftFile,
} from "./composer-draft-wire.js";
import { fileMarker, writtenMarkers } from "./file-marker.js";
import { EMPTY_INBOX_DRAFT, type InboxDraft } from "./inbox-draft.js";

export const COMPOSER_DRAFT_DEBOUNCE_MS = 1_500;

export const COMPOSER_DRAFT_PUT_REFUSAL = {
  FILES_GONE: "files-gone",
} as const;

export type ComposerDraftPutRefusal =
  (typeof COMPOSER_DRAFT_PUT_REFUSAL)[keyof typeof COMPOSER_DRAFT_PUT_REFUSAL];

export interface ComposerDraftPutAnswer {
  readonly files: readonly ComposerDraftFile[];
  readonly updatedAt: number;
}

export type ComposerDraftPutOutcome = ComposerDraftPutAnswer | ComposerDraftPutRefusal | undefined;

function isPutAnswer(outcome: ComposerDraftPutOutcome): outcome is ComposerDraftPutAnswer {
  return outcome !== undefined && outcome !== COMPOSER_DRAFT_PUT_REFUSAL.FILES_GONE;
}

const CLOUD_DRAFT_DECISION = {
  IGNORE: "ignore",
  APPLY: "apply",
  CLEAR: "clear",
  STALE_REMOVE: "staleRemove",
} as const;

interface DraftSyncStamp {
  readonly updatedAt: number;
  readonly dirty: boolean;
  readonly hadRemote: boolean;
  readonly cleared?: boolean | undefined;
}

interface CloudFiles {
  readonly listed: readonly string[];
  readonly missing: ReadonlySet<string>;
  readonly boundAt: number;
  readonly held: ReadonlyMap<string, AgentAttachment>;
}

const NO_CLOUD_FILES: CloudFiles = { listed: [], missing: new Set(), boundAt: 0, held: new Map() };

type CloudDraftDecision =
  | { readonly kind: typeof CLOUD_DRAFT_DECISION.IGNORE }
  | {
      readonly kind: typeof CLOUD_DRAFT_DECISION.APPLY;
      readonly row: ComposerDraftRow;
      readonly stamp: DraftSyncStamp;
    }
  | {
      readonly kind: typeof CLOUD_DRAFT_DECISION.CLEAR;
      readonly stamp: DraftSyncStamp;
    }
  | {
      readonly kind: typeof CLOUD_DRAFT_DECISION.STALE_REMOVE;
      readonly row: ComposerDraftRow;
      readonly updatedAt: number;
    };

type InboxCloudContent = Pick<
  InboxDraft,
  "note" | "choices" | "values" | "steps" | "press" | "attachments"
>;

function inboxDraftHasCloudContent(draft: InboxCloudContent): boolean {
  return (
    draft.note !== "" ||
    draft.attachments.length > 0 ||
    draft.choices.length > 0 ||
    draft.values.length > 0 ||
    (draft.steps ?? []).length > 0 ||
    draft.press !== undefined
  );
}

export function sameInboxCloudContent(one: InboxCloudContent, other: InboxCloudContent): boolean {
  return (
    one.note === other.note &&
    one.attachments.length === other.attachments.length &&
    one.attachments.every((file, at) => file === other.attachments[at]) &&
    Equal.equals(one.choices, other.choices) &&
    Equal.equals(one.values, other.values) &&
    Equal.equals(one.steps ?? [], other.steps ?? []) &&
    one.press === other.press
  );
}

export function withLocalAttachmentMarkers(
  text: string,
  attachmentNames: readonly string[],
): string {
  if (attachmentNames.length === 0) return text;
  const present = new Set(writtenMarkers(text).map((marker) => marker.name));
  const missing = attachmentNames.flatMap((name) => (present.has(name) ? [] : [fileMarker(name)]));

  if (missing.length === 0) return text;
  const markers = missing.join(" ");

  return text.trim() === "" ? `${markers} ` : `${text.trimEnd()} ${markers} `;
}

export function inboxDraftFromCloud(
  row: ComposerDraftRow,
  attachments: readonly AgentAttachment[],
): InboxDraft {
  return {
    note: withLocalAttachmentMarkers(
      row.text,
      attachments.map((file) => file.name),
    ),
    choices: row.choices ?? [],
    values: row.values ?? [],
    ...(row.steps === null ? undefined : { steps: row.steps }),
    ...(row.press === null ? undefined : { press: row.press }),
    attachments,
  };
}

export function inboxDraftClearedFromCloud(attachments: readonly AgentAttachment[]): InboxDraft {
  return {
    ...EMPTY_INBOX_DRAFT,
    note: withLocalAttachmentMarkers(
      "",
      attachments.map((file) => file.name),
    ),
    attachments,
  };
}

function inboxDraftToPutParams(
  workspaceId: string,
  place: Extract<ComposerDraftPlace, { readonly kind: typeof COMPOSER_DRAFT_PLACE.INBOX }>,
  draft: Pick<InboxDraft, "note" | "choices" | "values" | "steps" | "press">,
  updatedAt: number,
  revision?: number | undefined,
): ComposerDraftPutParams {
  const steps = draft.steps ?? [];

  return {
    workspaceId,
    placeKey: composerDraftPlaceKey(place),
    place,
    text: draft.note.slice(0, COMPOSER_DRAFT_BOUNDS.MAX_TEXT_CHARS),
    choices:
      draft.choices.length === 0 ? null : draft.choices.slice(0, COMPOSER_DRAFT_BOUNDS.MAX_CHOICES),
    values:
      draft.values.length === 0 ? null : draft.values.slice(0, COMPOSER_DRAFT_BOUNDS.MAX_VALUES),
    steps: steps.length === 0 ? null : steps.slice(0, COMPOSER_DRAFT_BOUNDS.MAX_STEPS),
    press: draft.press ?? null,
    ...(revision === undefined ? undefined : { revision }),
    updatedAt,
  };
}

function agentDraftToPutParams(
  workspaceId: string,
  place: Extract<ComposerDraftPlace, { readonly kind: typeof COMPOSER_DRAFT_PLACE.AGENT }>,
  text: string,
  updatedAt: number,
): ComposerDraftPutParams {
  return {
    workspaceId,
    placeKey: composerDraftPlaceKey(place),
    place,
    text: text.slice(0, COMPOSER_DRAFT_BOUNDS.MAX_TEXT_CHARS),
    updatedAt,
  };
}

function agentPlaceKey(agentId: string, thread: string | undefined): string {
  return composerDraftPlaceKey({
    kind: COMPOSER_DRAFT_PLACE.AGENT,
    taskId: null,
    agentId,
    ...(thread === undefined ? undefined : { thread }),
  });
}

function nextLocalStamp(stamp: DraftSyncStamp | undefined, now: number): DraftSyncStamp {
  const updatedAt = stamp === undefined ? now : Math.max(now, stamp.updatedAt + 1);

  return { updatedAt, dirty: true, hadRemote: stamp?.hadRemote ?? false, cleared: false };
}

function sentLocalStamp(stamp: DraftSyncStamp | undefined, now: number): DraftSyncStamp {
  const updatedAt = stamp === undefined ? now : Math.max(now, stamp.updatedAt + 1);

  return { updatedAt, dirty: false, hadRemote: false, cleared: true };
}

function flushedLocalStamp(stamp: DraftSyncStamp, hasContent: boolean): DraftSyncStamp {
  return {
    updatedAt: stamp.updatedAt,
    dirty: false,
    hadRemote: hasContent,
    cleared: !hasContent,
  };
}

function reconcileCloudDraft(
  local: DraftSyncStamp | undefined,
  remote: ComposerDraftRow | undefined,
): CloudDraftDecision {
  if (remote !== undefined) {
    if (local !== undefined && remote.updatedAt <= local.updatedAt) {
      if (local.cleared === true && !local.dirty && !local.hadRemote) {
        return {
          kind: CLOUD_DRAFT_DECISION.STALE_REMOVE,
          row: remote,
          updatedAt: local.updatedAt,
        };
      }

      return { kind: CLOUD_DRAFT_DECISION.IGNORE };
    }

    return {
      kind: CLOUD_DRAFT_DECISION.APPLY,
      row: remote,
      stamp: { updatedAt: remote.updatedAt, dirty: false, hadRemote: true, cleared: false },
    };
  }

  if (local !== undefined && !local.dirty && local.hadRemote) {
    return {
      kind: CLOUD_DRAFT_DECISION.CLEAR,
      stamp: { updatedAt: local.updatedAt, dirty: false, hadRemote: false, cleared: false },
    };
  }

  return { kind: CLOUD_DRAFT_DECISION.IGNORE };
}

export type AgentDraftPlace = Extract<
  ComposerDraftPlace,
  { readonly kind: typeof COMPOSER_DRAFT_PLACE.AGENT }
>;

export type InboxDraftPlace = Extract<
  ComposerDraftPlace,
  { readonly kind: typeof COMPOSER_DRAFT_PLACE.INBOX }
>;

interface ComposerDraftTransport {
  readonly put: (params: ComposerDraftPutParams) => Promise<ComposerDraftPutOutcome>;
  readonly remove: (params: ComposerDraftRemoveParams) => Promise<void>;
  readonly file?:
    | ((params: ComposerDraftFileParams) => Promise<AgentAttachment | undefined>)
    | undefined;
}

export interface ComposerDraftSyncCallbacks {
  readonly onApplyAgent: (
    agentId: string,
    thread: string | undefined,
    text: string,
    files: readonly AgentAttachment[],
  ) => void;
  readonly onClearAgent: (agentId: string, thread: string | undefined) => void;
  readonly onApplyInbox: (
    itemId: string,
    row: ComposerDraftRow,
    files: readonly AgentAttachment[],
  ) => void;
  readonly onClearInbox: (itemId: string) => void;
  readonly now?: (() => number) | undefined;
  readonly debounceMs?: number | undefined;
  readonly schedule?: ((fn: () => void, ms: number) => () => void) | undefined;
}

export interface ComposerDraftSync {
  readonly setTransport: (transport: ComposerDraftTransport | undefined) => void;
  readonly noteAgentDraft: (
    workspaceId: string,
    place: AgentDraftPlace,
    text: string,
    files?: readonly AgentAttachment[],
  ) => void;
  readonly clearAgentDraftOnSend: (workspaceId: string, place: AgentDraftPlace) => void;
  readonly flushAgentDraft: (agentId: string, thread: string | undefined) => void;
  readonly noteInboxDraft: (
    workspaceId: string,
    place: InboxDraftPlace,
    draft: InboxDraft,
    revision?: number | undefined,
  ) => void;
  readonly clearInboxDraftOnSend: (workspaceId: string, place: InboxDraftPlace) => void;
  readonly flushInboxDraft: (itemId: string) => void;
  readonly reconcile: (rows: readonly ComposerDraftRow[]) => void;
  readonly flushAll: () => void;
  readonly reset: () => void;
}

interface PendingFlush {
  readonly cancel: () => void;
  readonly flush: () => void;
}

function defaultSchedule(fn: () => void, ms: number): () => void {
  const timer = setTimeout(fn, ms);

  return () => clearTimeout(timer);
}

export function createComposerDraftSync(callbacks: ComposerDraftSyncCallbacks): ComposerDraftSync {
  const now = callbacks.now ?? Date.now;
  const debounceMs = callbacks.debounceMs ?? COMPOSER_DRAFT_DEBOUNCE_MS;
  const schedule = callbacks.schedule ?? defaultSchedule;

  let transport: ComposerDraftTransport | undefined;
  let generation = 0;

  const agentStamps = new Map<string, DraftSyncStamp>();
  const threadStamps = new Map<string, Map<string, DraftSyncStamp>>();
  const inboxStamps = new Map<string, DraftSyncStamp>();

  const agentPending = new Map<string, PendingFlush>();
  const threadPending = new Map<string, Map<string, PendingFlush>>();
  const inboxPending = new Map<string, PendingFlush>();
  const inFlight = new Map<string, Promise<void>>();

  const fileIds = new WeakMap<AgentAttachment, string>();
  const cloudFiles = new Map<string, CloudFiles>();

  const cloudFilesAt = (placeKey: string): CloudFiles => cloudFiles.get(placeKey) ?? NO_CLOUD_FILES;

  const filesToPut = (
    placeKey: string,
    files: readonly AgentAttachment[],
  ): readonly ComposerDraftFilePut[] => {
    const held = files.map((file): ComposerDraftFilePut => {
      const id = fileIds.get(file);

      return id === undefined ? file : { id };
    });

    const named = new Set(files.flatMap((file) => [fileIds.get(file)]));
    const missing = [...cloudFilesAt(placeKey).missing].filter((id) => !named.has(id));

    return [...held, ...missing.map((id) => ({ id }))];
  };

  const noteFiles = (
    placeKey: string,
    sent: readonly ComposerDraftFilePut[],
    answer: ComposerDraftPutAnswer,
    updatedAt: number,
  ): void => {
    const was = cloudFilesAt(placeKey);

    if (answer.updatedAt !== updatedAt || updatedAt < was.boundAt) return;

    if (sent.length === answer.files.length) {
      for (const [at, file] of sent.entries()) {
        const id = answer.files[at]?.id;

        if (id !== undefined && !isKeptDraftFile(file)) fileIds.set(file, id);
      }
    }

    const listed = answer.files.map((file) => file.id);
    const kept = new Set(listed);

    const bound = new Map(
      sent.flatMap((file) => {
        if (isKeptDraftFile(file)) return [];
        const id = fileIds.get(file);

        return id === undefined ? [] : [[id, file] as const];
      }),
    );

    cloudFiles.set(placeKey, {
      listed,
      missing: new Set([...was.missing].filter((id) => kept.has(id))),
      boundAt: updatedAt,
      held: new Map(
        listed.flatMap((id) => {
          const file = bound.get(id) ?? was.held.get(id);

          return file === undefined ? [] : [[id, file] as const];
        }),
      ),
    });
  };

  const forgetFiles = (placeKey: string, files: readonly AgentAttachment[]): void => {
    for (const file of files) fileIds.delete(file);
    cloudFiles.delete(placeKey);
  };

  const putDraft = (
    params: ComposerDraftPutParams,
    files: readonly AgentAttachment[],
  ): Promise<void> | undefined => {
    const current = transport;

    if (current === undefined) return undefined;
    const sent = filesToPut(params.placeKey, files);

    return current.put({ ...params, files: sent }).then((outcome) => {
      if (outcome === COMPOSER_DRAFT_PUT_REFUSAL.FILES_GONE) {
        forgetFiles(params.placeKey, files);

        return current.put({ ...params, files }).then((again) => {
          if (isPutAnswer(again)) noteFiles(params.placeKey, files, again, params.updatedAt);
        });
      }

      if (isPutAnswer(outcome)) noteFiles(params.placeKey, sent, outcome, params.updatedAt);

      return undefined;
    });
  };

  const heldFiles = (placeKey: string): ReadonlyMap<string, AgentAttachment> =>
    cloudFilesAt(placeKey).held;

  const laidFiles = (row: ComposerDraftRow): readonly AgentAttachment[] => {
    const listed = (row.files ?? []).map((file) => file.id);
    const held = heldFiles(row.placeKey);

    cloudFiles.set(row.placeKey, {
      listed,
      missing: new Set(listed.filter((id) => !held.has(id))),
      boundAt: row.updatedAt,
      held,
    });

    return listed.flatMap((id) => {
      const file = held.get(id);

      return file === undefined ? [] : [file];
    });
  };

  const fetchMissingFiles = (
    row: ComposerDraftRow,
    stampOf: () => DraftSyncStamp | undefined,
    apply: (files: readonly AgentAttachment[]) => void,
  ): void => {
    const missing = [...cloudFilesAt(row.placeKey).missing];
    const read = transport?.file;

    if (missing.length === 0 || read === undefined) return;
    const gen = generation;

    void Promise.all(
      missing.map((fileId) =>
        read({ workspaceId: row.workspaceId, fileId }).catch(() => undefined),
      ),
    ).then((fetched) => {
      if (gen !== generation) return;
      const stamp = stampOf();

      if (stamp === undefined || stamp.dirty || stamp.updatedAt !== row.updatedAt) return;
      const files = cloudFilesAt(row.placeKey);
      const held = new Map(files.held);

      for (const [at, id] of missing.entries()) {
        const bytes = fetched[at];

        if (bytes === undefined || !files.missing.has(id)) continue;
        held.set(id, bytes);
        fileIds.set(bytes, id);
      }

      cloudFiles.set(row.placeKey, {
        ...files,
        missing: new Set([...files.missing].filter((id) => !held.has(id))),
        held,
      });

      apply(
        files.listed.flatMap((id) => {
          const bytes = held.get(id);

          return bytes === undefined ? [] : [bytes];
        }),
      );
    });
  };

  const enqueueWrite = (placeKey: string, run: () => Promise<void> | undefined): void => {
    const gen = generation;
    const prev = inFlight.get(placeKey);

    if (prev === undefined) {
      const current = run();

      if (current === undefined) return;

      const settled = current
        .catch(() => undefined)
        .finally(() => {
          if (gen === generation && inFlight.get(placeKey) === settled) inFlight.delete(placeKey);
        });

      inFlight.set(placeKey, settled);

      return;
    }

    const chained = prev
      .then(() => (gen === generation ? run() : undefined))
      .catch(() => undefined)
      .finally(() => {
        if (gen === generation && inFlight.get(placeKey) === chained) inFlight.delete(placeKey);
      });

    inFlight.set(placeKey, chained);
  };

  const removeStaleCloudRow = (row: ComposerDraftRow, updatedAt: number): void => {
    if (inFlight.has(row.placeKey)) return;

    enqueueWrite(row.placeKey, () =>
      transport?.remove({
        workspaceId: row.workspaceId,
        placeKey: row.placeKey,
        updatedAt,
      }),
    );
  };

  const agentStampOf = (agentId: string, thread: string | undefined): DraftSyncStamp | undefined =>
    thread === undefined ? agentStamps.get(agentId) : threadStamps.get(agentId)?.get(thread);

  const setAgentStamp = (
    agentId: string,
    thread: string | undefined,
    stamp: DraftSyncStamp,
  ): void => {
    if (thread === undefined) {
      agentStamps.set(agentId, stamp);

      return;
    }

    const byThread = threadStamps.get(agentId) ?? new Map<string, DraftSyncStamp>();
    byThread.set(thread, stamp);
    threadStamps.set(agentId, byThread);
  };

  const cancelAgentPending = (agentId: string, thread: string | undefined): void => {
    if (thread === undefined) {
      const held = agentPending.get(agentId);

      if (held === undefined) return;
      held.cancel();
      agentPending.delete(agentId);

      return;
    }

    const byThread = threadPending.get(agentId);
    const held = byThread?.get(thread);

    if (held === undefined || byThread === undefined) return;
    held.cancel();
    byThread.delete(thread);

    if (byThread.size === 0) threadPending.delete(agentId);
  };

  const setAgentPending = (
    agentId: string,
    thread: string | undefined,
    entry: PendingFlush,
  ): void => {
    if (thread === undefined) {
      agentPending.set(agentId, entry);

      return;
    }

    const byThread = threadPending.get(agentId) ?? new Map<string, PendingFlush>();
    byThread.set(thread, entry);
    threadPending.set(agentId, byThread);
  };

  const cancelInboxPending = (itemId: string): void => {
    const held = inboxPending.get(itemId);

    if (held === undefined) return;
    held.cancel();
    inboxPending.delete(itemId);
  };

  const noteAgentDraft = (
    workspaceId: string,
    place: AgentDraftPlace,
    text: string,
    files: readonly AgentAttachment[] = [],
  ): void => {
    const prev = agentStampOf(place.agentId, place.thread);
    const hasContent = text !== "" || files.length > 0;

    if (!hasContent && prev?.hadRemote !== true && prev?.dirty !== true) return;
    const stamp = nextLocalStamp(prev, now());
    setAgentStamp(place.agentId, place.thread, stamp);
    cancelAgentPending(place.agentId, place.thread);

    const flush = (): void => {
      cancelAgentPending(place.agentId, place.thread);
      const placeKey = composerDraftPlaceKey(place);
      setAgentStamp(place.agentId, place.thread, flushedLocalStamp(stamp, hasContent));

      if (hasContent) {
        enqueueWrite(placeKey, () =>
          putDraft(agentDraftToPutParams(workspaceId, place, text, stamp.updatedAt), files),
        );
      } else {
        enqueueWrite(placeKey, () =>
          transport?.remove({
            workspaceId,
            placeKey,
            updatedAt: stamp.updatedAt,
          }),
        );
      }
    };

    const cancelPending = schedule(flush, debounceMs);
    setAgentPending(place.agentId, place.thread, { cancel: cancelPending, flush });
  };

  const clearAgentDraftOnSend = (workspaceId: string, place: AgentDraftPlace): void => {
    const prev = agentStampOf(place.agentId, place.thread);
    cancelAgentPending(place.agentId, place.thread);
    const stamp = sentLocalStamp(prev, now());
    setAgentStamp(place.agentId, place.thread, stamp);

    if (prev?.hadRemote === true || prev?.dirty === true) {
      const placeKey = composerDraftPlaceKey(place);
      enqueueWrite(placeKey, () =>
        transport?.remove({
          workspaceId,
          placeKey,
          updatedAt: stamp.updatedAt,
        }),
      );
    }
  };

  const flushAgentDraft = (agentId: string, thread: string | undefined): void => {
    const held =
      thread === undefined ? agentPending.get(agentId) : threadPending.get(agentId)?.get(thread);

    held?.flush();
  };

  const noteInboxDraft = (
    workspaceId: string,
    place: InboxDraftPlace,
    draft: InboxDraft,
    revision?: number | undefined,
  ): void => {
    const hasContent = inboxDraftHasCloudContent(draft);
    const prev = inboxStamps.get(place.itemId);

    if (!hasContent && prev?.hadRemote !== true && prev?.dirty !== true) return;
    const stamp = nextLocalStamp(prev, now());
    inboxStamps.set(place.itemId, stamp);
    cancelInboxPending(place.itemId);

    const flush = (): void => {
      cancelInboxPending(place.itemId);
      const placeKey = composerDraftPlaceKey(place);
      inboxStamps.set(place.itemId, flushedLocalStamp(stamp, hasContent));

      if (hasContent) {
        enqueueWrite(placeKey, () =>
          putDraft(
            inboxDraftToPutParams(workspaceId, place, draft, stamp.updatedAt, revision),
            draft.attachments,
          ),
        );
      } else {
        enqueueWrite(placeKey, () =>
          transport?.remove({
            workspaceId,
            placeKey,
            updatedAt: stamp.updatedAt,
          }),
        );
      }
    };

    const cancelPending = schedule(flush, debounceMs);
    inboxPending.set(place.itemId, { cancel: cancelPending, flush });
  };

  const clearInboxDraftOnSend = (workspaceId: string, place: InboxDraftPlace): void => {
    const prev = inboxStamps.get(place.itemId);
    cancelInboxPending(place.itemId);
    const stamp = sentLocalStamp(prev, now());
    inboxStamps.set(place.itemId, stamp);

    if (prev?.hadRemote === true || prev?.dirty === true) {
      const placeKey = composerDraftPlaceKey(place);
      enqueueWrite(placeKey, () =>
        transport?.remove({
          workspaceId,
          placeKey,
          updatedAt: stamp.updatedAt,
        }),
      );
    }
  };

  const flushInboxDraft = (itemId: string): void => {
    inboxPending.get(itemId)?.flush();
  };

  const reconcile = (rows: readonly ComposerDraftRow[]): void => {
    const remoteAgents = new Map<string, ComposerDraftRow>();
    const remoteThreads = new Map<string, Map<string, ComposerDraftRow>>();
    const remoteInboxes = new Map<string, ComposerDraftRow>();

    for (const row of rows) {
      if (row.place.kind === COMPOSER_DRAFT_PLACE.AGENT) {
        const { agentId, thread } = row.place;

        if (thread === undefined) {
          const prev = remoteAgents.get(agentId);

          if (prev === undefined || row.updatedAt > prev.updatedAt) remoteAgents.set(agentId, row);
        } else {
          const byThread = remoteThreads.get(agentId) ?? new Map<string, ComposerDraftRow>();
          const prev = byThread.get(thread);

          if (prev === undefined || row.updatedAt > prev.updatedAt) byThread.set(thread, row);
          remoteThreads.set(agentId, byThread);
        }
      } else if (row.place.kind === COMPOSER_DRAFT_PLACE.INBOX) {
        const { itemId } = row.place;
        const prev = remoteInboxes.get(itemId);

        if (prev === undefined || row.updatedAt > prev.updatedAt) remoteInboxes.set(itemId, row);
      }
    }

    for (const [agentId, row] of remoteAgents) {
      const decision = reconcileCloudDraft(agentStamps.get(agentId), row);

      if (decision.kind === CLOUD_DRAFT_DECISION.APPLY) {
        cancelAgentPending(agentId, undefined);
        agentStamps.set(agentId, decision.stamp);
        callbacks.onApplyAgent(agentId, undefined, decision.row.text, laidFiles(decision.row));
        fetchMissingFiles(
          decision.row,
          () => agentStamps.get(agentId),
          (files) => callbacks.onApplyAgent(agentId, undefined, decision.row.text, files),
        );
      } else if (decision.kind === CLOUD_DRAFT_DECISION.STALE_REMOVE) {
        removeStaleCloudRow(decision.row, decision.updatedAt);
      }
    }

    for (const [agentId, stamp] of agentStamps) {
      if (remoteAgents.has(agentId)) continue;
      const decision = reconcileCloudDraft(stamp, undefined);

      if (decision.kind === CLOUD_DRAFT_DECISION.CLEAR) {
        agentStamps.set(agentId, decision.stamp);
        cloudFiles.delete(agentPlaceKey(agentId, undefined));
        callbacks.onClearAgent(agentId, undefined);
      }
    }

    for (const [agentId, byThread] of remoteThreads) {
      for (const [thread, row] of byThread) {
        const decision = reconcileCloudDraft(threadStamps.get(agentId)?.get(thread), row);

        if (decision.kind === CLOUD_DRAFT_DECISION.APPLY) {
          cancelAgentPending(agentId, thread);
          setAgentStamp(agentId, thread, decision.stamp);
          callbacks.onApplyAgent(agentId, thread, decision.row.text, laidFiles(decision.row));
          fetchMissingFiles(
            decision.row,
            () => threadStamps.get(agentId)?.get(thread),
            (files) => callbacks.onApplyAgent(agentId, thread, decision.row.text, files),
          );
        } else if (decision.kind === CLOUD_DRAFT_DECISION.STALE_REMOVE) {
          removeStaleCloudRow(decision.row, decision.updatedAt);
        }
      }
    }

    for (const [agentId, byThread] of threadStamps) {
      const remoteByThread = remoteThreads.get(agentId);

      for (const [thread, stamp] of byThread) {
        if (remoteByThread?.has(thread) === true) continue;
        const decision = reconcileCloudDraft(stamp, undefined);

        if (decision.kind === CLOUD_DRAFT_DECISION.CLEAR) {
          setAgentStamp(agentId, thread, decision.stamp);
          cloudFiles.delete(agentPlaceKey(agentId, thread));
          callbacks.onClearAgent(agentId, thread);
        }
      }
    }

    for (const [itemId, row] of remoteInboxes) {
      const decision = reconcileCloudDraft(inboxStamps.get(itemId), row);

      if (decision.kind === CLOUD_DRAFT_DECISION.APPLY) {
        cancelInboxPending(itemId);
        inboxStamps.set(itemId, decision.stamp);
        callbacks.onApplyInbox(itemId, decision.row, laidFiles(decision.row));
        fetchMissingFiles(
          decision.row,
          () => inboxStamps.get(itemId),
          (files) => callbacks.onApplyInbox(itemId, decision.row, files),
        );
      } else if (decision.kind === CLOUD_DRAFT_DECISION.STALE_REMOVE) {
        removeStaleCloudRow(decision.row, decision.updatedAt);
      }
    }

    for (const [itemId, stamp] of inboxStamps) {
      if (remoteInboxes.has(itemId)) continue;
      const decision = reconcileCloudDraft(stamp, undefined);

      if (decision.kind === CLOUD_DRAFT_DECISION.CLEAR) {
        inboxStamps.set(itemId, decision.stamp);
        cloudFiles.delete(
          composerDraftPlaceKey({
            kind: COMPOSER_DRAFT_PLACE.INBOX,
            taskId: null,
            agentId: "",
            itemId,
          }),
        );
        callbacks.onClearInbox(itemId);
      }
    }
  };

  const flushAll = (): void => {
    for (const entry of [...agentPending.values()]) entry.flush();

    for (const byThread of [...threadPending.values()]) {
      for (const entry of [...byThread.values()]) entry.flush();
    }

    for (const entry of [...inboxPending.values()]) entry.flush();
  };

  const reset = (): void => {
    generation += 1;

    for (const entry of agentPending.values()) entry.cancel();
    agentPending.clear();

    for (const byThread of threadPending.values()) {
      for (const entry of byThread.values()) entry.cancel();
    }

    threadPending.clear();

    for (const entry of inboxPending.values()) entry.cancel();
    inboxPending.clear();

    agentStamps.clear();
    threadStamps.clear();
    inboxStamps.clear();
    inFlight.clear();
    cloudFiles.clear();
  };

  return {
    setTransport: (next) => {
      transport = next;
    },
    noteAgentDraft,
    clearAgentDraftOnSend,
    flushAgentDraft,
    noteInboxDraft,
    clearInboxDraftOnSend,
    flushInboxDraft,
    reconcile,
    flushAll,
    reset,
  };
}
