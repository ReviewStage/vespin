import type { List, Nodes, PhrasingContent, RootContent } from "mdast";
import { markdownTree } from "./markdown-tree.js";

const BULLET = "• ";

const CLIP_TRAIL = /[\s.,;:!?…]+$/u;

function phrasingWords(node: PhrasingContent): string {
  switch (node.type) {
    case "text":
      return node.value.replaceAll("\n", " ");
    case "inlineCode":
      return node.value;
    case "break":
      return "\n";
    case "image":
    case "imageReference":
      return node.alt ?? "";
    case "html":
    case "footnoteReference":
      return "";
    default:
      return "children" in node ? node.children.map(phrasingWords).join("") : "";
  }
}

function wordLines(words: string): readonly string[] {
  return words
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");
}

function listItemLines(item: Nodes, mark: string): readonly string[] {
  const lines = "children" in item ? item.children.flatMap((child) => blockLines(child)) : [];
  const [first, ...rest] = lines;

  return first === undefined ? [] : [`${mark}${first}`, ...rest];
}

function listLines(list: List): readonly string[] {
  const start = list.start ?? 1;

  return list.children.flatMap((item, index) =>
    listItemLines(item, list.ordered === true ? `${start + index}. ` : BULLET),
  );
}

function blockLines(node: RootContent | Nodes): readonly string[] {
  switch (node.type) {
    case "paragraph":
    case "heading":
      return wordLines(node.children.map(phrasingWords).join(""));
    case "blockquote":
      return node.children.flatMap((child) => blockLines(child));
    case "list":
      return listLines(node);
    case "code":
      return wordLines(node.value).slice(0, 1);
    case "table":
    case "thematicBreak":
    case "definition":
    case "footnoteDefinition":
    case "html":
      return [];
    default:
      return "children" in node ? node.children.flatMap((child) => blockLines(child)) : [];
  }
}

export function markdownPlainText(text: string): string {
  return markdownTree(text)
    .children.flatMap((node) => blockLines(node))
    .join("\n");
}

export function clippedWords(words: string, bound: number): string {
  if (words.length <= bound) return words;
  const cut = words.slice(0, bound - 1);
  const whole = /\s/u.test(words.charAt(bound - 1)) ? cut : cut.replace(/\s+\S*$/u, "");
  const kept = (whole.trim() === "" ? cut : whole).replace(CLIP_TRAIL, "");

  return `${kept}…`;
}
