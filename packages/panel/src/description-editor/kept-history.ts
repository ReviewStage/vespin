import type { JSONContent } from "@tiptap/core";
import { closeHistory, history, redo, redoDepth, undo, undoDepth } from "@tiptap/pm/history";
import type { Fragment, Node as PmNode, Schema } from "@tiptap/pm/model";
import type { EditorState, SelectionBookmark } from "@tiptap/pm/state";
import { ReplaceAroundStep, ReplaceStep, Step, type StepMap } from "@tiptap/pm/transform";
import type { EditorView } from "@tiptap/pm/view";
import { Predicate } from "effect";
import { commentAnchorMark } from "./comment-anchors.js";
import { type EditorHistory, HISTORY_STEP, type OpenedHistory } from "./contract.js";

const HISTORY_KEY = history().spec.key;

interface HistoryItem {
  readonly map: StepMap;
  readonly step: Step | undefined;
  readonly selection: SelectionBookmark | undefined;
  readonly mirrorOffset: number | undefined;
}

interface HistoryItems {
  readonly slice: (from: number, to: number) => HistoryItems;
  readonly append: (items: readonly HistoryItem[]) => HistoryItems;
  readonly map: <A>(each: (item: HistoryItem) => A) => A[];
}

interface HistoryBranch {
  readonly items: HistoryItems;
  readonly eventCount: number;
}

interface HistoryState {
  readonly done: HistoryBranch;
  readonly undone: HistoryBranch;
  readonly prevRanges: readonly number[] | null;
  readonly prevTime: number;
  readonly prevComposition: number;
}

interface HeldHistory {
  readonly doc: string;
  readonly state: HistoryState;
  readonly sources: ReadonlyMap<PmNode, string>;
}

const held = new WeakMap<EditorHistory, HeldHistory>();

function joinedWords(content: readonly JSONContent[]): JSONContent[] {
  const joined: JSONContent[] = [];

  for (const node of content) {
    const last = joined.at(-1);

    if (
      last?.text !== undefined &&
      node.text !== undefined &&
      JSON.stringify(last.marks) === JSON.stringify(node.marks)
    ) {
      joined[joined.length - 1] = { ...last, text: last.text + node.text };
    } else {
      joined.push(node);
    }
  }

  return joined;
}

function withoutThreads(node: JSONContent): JSONContent {
  const { marks, content, ...rest } = node;
  const kept = marks?.filter((mark) => mark.type !== commentAnchorMark.name) ?? [];

  return {
    ...rest,
    ...(kept.length > 0 && { marks: kept }),
    ...(content !== undefined && { content: joinedWords(content.map(withoutThreads)) }),
  };
}

function documentWords(doc: PmNode): string {
  return JSON.stringify(withoutThreads(doc.toJSON()));
}

function isBranch(branch: unknown): branch is HistoryBranch {
  return (
    Predicate.hasProperty(branch, "eventCount") &&
    Predicate.hasProperty(branch, "items") &&
    Predicate.hasProperty(branch.items, "append") &&
    Predicate.isFunction(branch.items.append)
  );
}

function isHistoryState(state: unknown): state is HistoryState {
  return (
    Predicate.hasProperty(state, "done") &&
    Predicate.hasProperty(state, "undone") &&
    isBranch(state.done) &&
    isBranch(state.undone)
  );
}

function madeLike<A extends object>(like: A, fields: readonly unknown[]): A {
  const made: A = Reflect.construct(like.constructor, fields);

  return made;
}

function sourcesCopied(
  from: Fragment,
  to: Fragment,
  sources: ReadonlyMap<PmNode, string>,
  copied: Map<PmNode, string>,
): void {
  from.forEach((node, _offset, index) => {
    const source = sources.get(node);

    if (source !== undefined && index < to.childCount) copied.set(to.child(index), source);
  });
}

function stepOn(
  schema: Schema,
  step: Step,
  sources: ReadonlyMap<PmNode, string>,
  copied: Map<PmNode, string>,
): Step {
  const made = Step.fromJSON(schema, step.toJSON());
  const laid = step instanceof ReplaceStep || step instanceof ReplaceAroundStep;
  const laysAgain = made instanceof ReplaceStep || made instanceof ReplaceAroundStep;

  if (laid && laysAgain) sourcesCopied(step.slice.content, made.slice.content, sources, copied);

  return made;
}

function branchOn(
  schema: Schema,
  branch: HistoryBranch,
  sources: ReadonlyMap<PmNode, string>,
  copied: Map<PmNode, string>,
): HistoryBranch {
  const items = branch.items.map((item) =>
    madeLike(item, [
      item.map,
      item.step === undefined ? undefined : stepOn(schema, item.step, sources, copied),
      item.selection,
      item.mirrorOffset,
    ]),
  );

  return madeLike(branch, [branch.items.slice(0, 0).append(items), branch.eventCount]);
}

export function historyOf(
  state: EditorState,
  markdown: string,
  sources: ReadonlyMap<PmNode, string>,
): EditorHistory {
  const kept = { markdown, undoes: undoDepth(state) > 0, redoes: redoDepth(state) > 0 };
  const plugin: unknown = HISTORY_KEY?.getState(state);

  if (isHistoryState(plugin)) {
    held.set(kept, { doc: documentWords(state.doc), state: plugin, sources });
  }

  return kept;
}

export function historyTakenUp(
  view: EditorView,
  opened: OpenedHistory | undefined,
): ReadonlyMap<PmNode, string> | undefined {
  const kept = opened === undefined ? undefined : held.get(opened.kept);
  const { doc, schema } = view.state;

  if (kept === undefined || HISTORY_KEY === undefined || kept.doc !== documentWords(doc))
    return undefined;
  const copied = new Map<PmNode, string>();
  const { state } = kept;

  const historyState = madeLike(state, [
    branchOn(schema, state.done, kept.sources, copied),
    branchOn(schema, state.undone, kept.sources, copied),
    state.prevRanges,
    state.prevTime,
    state.prevComposition,
  ]);

  view.dispatch(
    view.state.tr
      .setMeta(HISTORY_KEY, { redo: false, historyState })
      .setMeta("addToHistory", false),
  );
  view.dispatch(closeHistory(view.state.tr));

  return copied;
}

const STEP_COMMANDS = { [HISTORY_STEP.UNDO]: undo, [HISTORY_STEP.REDO]: redo } as const;

export function historyStepped(view: EditorView, opened: OpenedHistory | undefined): void {
  if (opened?.step === undefined) return;
  const command = STEP_COMMANDS[opened.step];
  command(view.state, (step) => {
    const before = step.selection.map(view.state.doc, step.mapping.invert());
    view.dispatch(view.state.tr.setSelection(before));
  });
  command(view.state, view.dispatch);
}
