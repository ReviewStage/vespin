import { isWireString } from "@repo/wire";
import type { Element, ElementContent, ElementData, Root } from "hast";
import { Fragment } from "react";
import type { Components } from "streamdown";
import { Checkbox } from "../components/checkbox/checkbox.js";
import { MARKDOWN_CLASS } from "./markdown-class.js";

const TASK_BOX_CLASS = MARKDOWN_CLASS.TASK_BOX;

interface CountedBoxes {
  boxes: number;
}

interface TaskItem {
  readonly at: number | undefined;
  readonly index: number;
  readonly counted: CountedBoxes;
  readonly label: string;
}

export interface TaskWrite {
  readonly run: (ticked: boolean) => void;
  readonly asked: boolean | undefined;
}

export interface TaskBoxItem {
  readonly at: number;
  readonly label: string;
  readonly checked: boolean;
}

export interface TaskBoxOrdinal {
  readonly index: number;
  readonly count: number;
  readonly label: string;
  readonly checked: boolean;
}

export type MarkdownTaskTick = (item: TaskBoxOrdinal) => React.ReactNode;

export type MarkdownTaskBox = (item: TaskBoxItem) => React.ReactNode;

declare module "hast" {
  interface ElementData {
    taskItem?: TaskItem | undefined;
  }
}

function itemWords(node: ElementContent): string {
  if (node.type === "text") return node.value;

  if (node.type !== "element" || node.tagName === "ul" || node.tagName === "ol") return "";

  if (node.tagName === "img") return isWireString(node.properties.alt) ? node.properties.alt : "";

  return node.children.map(itemWords).join("");
}

function placeTasks(
  parent: Root | Element,
  item: Element | undefined,
  counted: CountedBoxes,
): void {
  for (const child of parent.children) {
    if (child.type !== "element") continue;
    const own = child.tagName === "li" ? child : item;
    const at = own?.position?.start.offset;

    if (child.tagName === "input" && child.properties.type === "checkbox" && own) {
      const label = own.children.map(itemWords).join("").trim();
      const taskItem = { at, index: counted.boxes, counted, label };

      // SAFETY: the `position` hast-util-from-parse5 declares on an element's data is written only by a verbose HTML parse, which no Markdown here takes.
      child.data ??= {} as ElementData;
      child.data.taskItem = taskItem;
      counted.boxes += 1;
    }

    placeTasks(child, own, counted);
  }
}

export const placeTaskItems = () => (tree: Root) => placeTasks(tree, undefined, { boxes: 0 });

export function TaskBox({
  label,
  checked,
  write,
}: {
  label: string;
  checked: boolean;
  write: TaskWrite;
}): React.JSX.Element {
  return (
    <span className={TASK_BOX_CLASS}>
      <Checkbox
        aria-label={label}
        checked={write.asked ?? checked}
        onChange={(event) => write.run(event.target.checked)}
      />
    </span>
  );
}

function readTaskBox({
  node,
  ...props
}: React.InputHTMLAttributes<HTMLInputElement> & {
  node?: Element | undefined;
}): React.JSX.Element {
  const item = node?.data?.taskItem;

  if (props.type !== "checkbox") return <input {...props} />;

  return (
    <span className={TASK_BOX_CLASS}>
      <Checkbox
        aria-label={item?.label ?? "Task"}
        checked={props.checked === true}
        readOnly
        onChange={() => undefined}
      />
    </span>
  );
}

export const readTaskInput: NonNullable<Components["input"]> = readTaskBox;

export function taskInput(drawBox: MarkdownTaskBox): NonNullable<Components["input"]> {
  return ({ node, ...props }) => {
    const item = node?.data?.taskItem;
    const at = item?.at;

    return item === undefined || at === undefined ? (
      <Checkbox
        aria-label="Task"
        checked={props.checked === true}
        disabled
        onChange={() => undefined}
      />
    ) : (
      <Fragment key={String(props.checked === true)}>
        {drawBox({ at, label: item.label, checked: props.checked === true })}
      </Fragment>
    );
  };
}

export function orderedTaskInput(drawBox: MarkdownTaskTick): NonNullable<Components["input"]> {
  return ({ node, ...props }) => {
    const item = node?.data?.taskItem;
    const checked = props.checked === true;

    if (props.type !== "checkbox" || item === undefined) return readTaskBox({ node, ...props });

    return (
      <Fragment key={String(checked)}>
        {drawBox({ index: item.index, count: item.counted.boxes, label: item.label, checked })}
      </Fragment>
    );
  };
}
