import { fileMarker, fileMarkers, unescapedMarkers } from "@repo/features/file-marker";
import { markdownTooDeep } from "@repo/features/markdown-nesting";
import { markdownTree } from "@repo/features/markdown-tree";
import { isBareLink, mayNameChip, mentionName } from "@repo/features/mention-link";
import { escapeHtml } from "@repo/features/text-escape";
import type { List, ListItem, Nodes, Root } from "mdast";
import { COPIED_CHIP, COPIED_MESSAGE, SAFE_LINK } from "./clipboard-flavor.js";
import type { CopiedFile, CopiedWords } from "./description-editor/contract.js";
import { dataAddress } from "./description-editor/copied-files.js";

const NEWLINE = "\n";
const BLOCK_GAP = "\n\n";
const CELL_GAP = "\t";
const BULLET = "• ";

const TASK_BOX = { DONE: "☑ ", OPEN: "☐ " } as const;

const HTML_BREAK = /^<br\s*\/?>$/iu;
const HTML_COMMENT = /^<!--[\s\S]*-->$/u;

const LINKED_TO = /^\((?:https?:\/\/|mailto:)/iu;

const FILE_SLOT = /\uE000(\d+)\uE001/gu;

interface Slotted {
  readonly words: string;
  readonly names: readonly string[];
}

function slotted(words: string): Slotted {
  const names: string[] = [];
  let kept = "";
  let at = 0;

  for (const marker of fileMarkers(words)) {
    if (LINKED_TO.test(words.slice(marker.end))) continue;
    kept += `${words.slice(at, marker.start)}\uE000${String(names.length)}\uE001`;
    names.push(marker.name);
    at = marker.end;
  }

  return { words: kept + words.slice(at), names };
}

function filled(text: string, names: readonly string[], file: (name: string) => string): string {
  return text.replace(FILE_SLOT, (slot, index: string) => {
    const name = names[Number(index)];

    return name === undefined ? slot : file(name);
  });
}

function readAddresses(node: Nodes, addresses: Map<string, string>): void {
  if (node.type === "definition" && !addresses.has(node.identifier)) {
    addresses.set(node.identifier, node.url);
  }

  if ("children" in node) for (const child of node.children) readAddresses(child, addresses);
}

function writeAddresses(
  node: Nodes,
  addresses: ReadonlyMap<string, string>,
  names: readonly string[],
): void {
  if (node.type === "linkReference" || node.type === "imageReference") {
    const type = node.type === "linkReference" ? "link" : "image";
    Object.assign(node, { type, url: addresses.get(node.identifier) ?? "" });
  }

  if ("url" in node) node.url = filled(node.url, names, fileMarker);

  if ("children" in node) {
    for (const child of node.children) writeAddresses(child, addresses, names);
  }
}

function treeOf({ words, names }: Slotted): Root {
  if (markdownTooDeep(words)) {
    const paragraph = {
      type: "paragraph" as const,
      children: [{ type: "text" as const, value: words }],
    };

    return { type: "root", children: [paragraph] };
  }

  const tree = markdownTree(words);

  const addresses = new Map<string, string>();
  readAddresses(tree, addresses);
  writeAddresses(tree, addresses, names);

  return tree;
}

function taskBox(item: ListItem): string {
  if (item.checked === null || item.checked === undefined) return "";

  return item.checked ? TASK_BOX.DONE : TASK_BOX.OPEN;
}

function rawHtml(source: string, lineBreak: string): string | undefined {
  if (HTML_BREAK.test(source)) return lineBreak;

  return HTML_COMMENT.test(source) ? "" : undefined;
}

function joined(nodes: readonly Nodes[], gap: string): string {
  return nodes
    .flatMap((node) => {
      const words = plainOf(node);

      return words === "" ? [] : [words];
    })
    .join(gap);
}

function plainItem(item: ListItem, mark: string): string {
  const words = `${taskBox(item)}${joined(item.children, item.spread === true ? BLOCK_GAP : NEWLINE)}`;
  const indent = " ".repeat(mark.length);

  return `${mark}${words.replace(/\n(?!\n|$)/gu, `${NEWLINE}${indent}`)}`;
}

function plainList(list: List): string {
  const start = list.start ?? 1;
  const loose = list.children.some((item) => item.spread === true);

  return list.children
    .map((item, at) => plainItem(item, list.ordered === true ? `${String(start + at)}. ` : BULLET))
    .join(loose ? BLOCK_GAP : NEWLINE);
}

function plainOf(node: Nodes): string {
  switch (node.type) {
    case "text":
    case "inlineCode":
    case "code":
      return node.value;
    case "html":
      return rawHtml(node.value, NEWLINE) ?? node.value;
    case "break":
      return NEWLINE;
    case "image":
    case "imageReference":
      return node.alt ?? "";
    case "footnoteReference":
      return `[${node.identifier}]`;
    case "footnoteDefinition":
      return `[${node.identifier}] ${joined(node.children, BLOCK_GAP)}`;
    case "list":
      return plainList(node);
    case "table":
      return node.children.map(plainOf).join(NEWLINE);
    case "tableRow":
      return node.children.map(plainOf).join(CELL_GAP);
    case "root":
    case "blockquote":
      return joined(node.children, BLOCK_GAP);
    case "link": {
      const label = node.children.map(plainOf).join("");

      return isBareLink(label, node.url) ? label : mentionName(label);
    }

    default:
      return "children" in node ? node.children.map(plainOf).join("") : "";
  }
}

function insideOf(nodes: readonly Nodes[]): string {
  return nodes.map(htmlOf).join("");
}

function tag(name: string, inside: string): string {
  return `<${name}>${inside}</${name}>`;
}

function htmlItem(item: ListItem): string {
  const box = taskBox(item);
  const [first, ...rest] = item.children;

  if (first?.type !== "paragraph") return tag("li", box + insideOf(item.children));
  const lead = box + insideOf(first.children);

  return tag("li", (item.spread === true ? tag("p", lead) : lead) + insideOf(rest));
}

function htmlLink(label: string, inside: string, href: string): string {
  const name = escapeHtml(mentionName(label));
  const chip = `${COPIED_CHIP.ATTRIBUTE}="${COPIED_CHIP.MENTION}"`;

  if (!SAFE_LINK.test(href)) {
    return mayNameChip(href)
      ? `<span ${chip} ${COPIED_CHIP.TARGET}="${escapeHtml(href)}">${name}</span>`
      : name;
  }

  const address = `href="${escapeHtml(href)}"`;

  if (isBareLink(label, href)) return `<a ${address}>${inside}</a>`;

  if (mentionName(label) === label && !mayNameChip(href)) return `<a ${address}>${inside}</a>`;

  return `<a ${address} ${chip}>${name}</a>`;
}

function htmlOf(node: Nodes): string {
  switch (node.type) {
    case "text":
      return escapeHtml(node.value).replaceAll(NEWLINE, "<br>");
    case "html":
      return rawHtml(node.value, "<br>") ?? escapeHtml(node.value);
    case "inlineCode":
      return tag("code", escapeHtml(node.value));
    case "code":
      return tag("pre", tag("code", escapeHtml(node.value)));
    case "break":
      return "<br>";
    case "thematicBreak":
      return "<hr>";
    case "image":
      return htmlLink(node.alt ?? "", escapeHtml(node.alt ?? ""), node.url);
    case "imageReference":
      return escapeHtml(node.alt ?? "");
    case "strong":
      return tag("strong", insideOf(node.children));
    case "emphasis":
      return tag("em", insideOf(node.children));
    case "delete":
      return tag("s", insideOf(node.children));
    case "link":
      return htmlLink(node.children.map(plainOf).join(""), insideOf(node.children), node.url);
    case "paragraph":
      return tag("p", insideOf(node.children));
    case "heading":
      return tag(`h${String(node.depth)}`, insideOf(node.children));
    case "blockquote":
      return tag("blockquote", insideOf(node.children));
    case "list": {
      const start = node.start ?? 1;
      const items = node.children.map(htmlItem).join("");

      if (node.ordered !== true) return tag("ul", items);

      return start === 1 ? tag("ol", items) : `<ol start="${String(start)}">${items}</ol>`;
    }

    case "table": {
      const [head, ...rows] = node.children.map((row, at) =>
        tag(
          "tr",
          row.children.map((cell) => tag(at === 0 ? "th" : "td", insideOf(cell.children))).join(""),
        ),
      );

      return tag("table", tag("thead", head ?? "") + tag("tbody", rows.join("")));
    }

    case "footnoteReference":
      return tag("sup", escapeHtml(node.identifier));
    case "footnoteDefinition":
      return tag("p", tag("sup", escapeHtml(node.identifier))) + insideOf(node.children);
    default:
      return "children" in node ? insideOf(node.children) : "";
  }
}

function fileHtml(name: string, file: CopiedFile | undefined): string {
  const marker = escapeHtml(fileMarker(name));

  if (file === undefined) return marker;
  const address = escapeHtml(dataAddress(file));
  const chip = `${COPIED_CHIP.ATTRIBUTE}="${COPIED_CHIP.FILE}"`;

  return file.mediaType.startsWith("image/")
    ? `<img ${chip} alt="${marker}" src="${address}">`
    : `<span ${chip} data-file="${address}">${marker}</span>`;
}

export function messagePlainText(words: string): string {
  const held = slotted(words);

  return filled(plainOf(treeOf(held)), held.names, fileMarker);
}

export function messageMarkdown(words: string): string {
  return unescapedMarkers(words);
}

export function messageFormatted(
  words: string,
  files: ReadonlyMap<string, CopiedFile>,
): CopiedWords {
  const held = slotted(words);

  const inside = filled(htmlOf(treeOf(held)), held.names, (name) =>
    fileHtml(name, files.get(name)),
  );

  return {
    html: `<div ${COPIED_MESSAGE}="${escapeHtml(words)}">${inside}</div>`,
    text: messagePlainText(words),
  };
}
