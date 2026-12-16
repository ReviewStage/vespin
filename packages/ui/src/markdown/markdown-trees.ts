import { Array as Arr } from "effect";
import type { ElementContent, Properties, Root, RootContent } from "hast";
import type { StreamdownProps } from "streamdown";

const KEPT_CHARACTERS = 500_000;

type MarkdownStep = NonNullable<StreamdownProps["rehypePlugins"]>[number];

type MarkdownProcessor = ThisParameterType<Extract<MarkdownStep, (...values: never[]) => void>>;

interface Reading {
  readonly words: string;
  readonly held: Root | undefined;
}

const kept = new Map<string, Map<MarkdownProcessor, Root>>();

let keptCharacters = 0;

function copiedProperties(properties: Properties): Properties {
  const copy: Properties = {};

  for (const [name, value] of Object.entries(properties)) {
    copy[name] = Arr.isArray(value) ? [...value] : value;
  }

  return copy;
}

function copiedContent(node: ElementContent): ElementContent {
  if (node.type !== "element") return { ...node };

  return {
    ...node,
    properties: copiedProperties(node.properties),
    children: node.children.map(copiedContent),
  };
}

function copied(tree: Root): Root {
  return {
    ...tree,
    children: tree.children.map(
      (node): RootContent => (node.type === "doctype" ? { ...node } : copiedContent(node)),
    ),
  };
}

function treeOf(processor: MarkdownProcessor, words: string): Root | undefined {
  const trees = kept.get(words);
  const tree = trees?.get(processor);

  if (trees === undefined || tree === undefined) return undefined;
  kept.delete(words);
  kept.set(words, trees);

  return tree;
}

function keep(processor: MarkdownProcessor, words: string, tree: Root): void {
  const trees = kept.get(words) ?? new Map<MarkdownProcessor, Root>();
  trees.set(processor, tree);
  kept.delete(words);
  kept.set(words, trees);
  keptCharacters += words.length;

  for (const [oldest, gone] of kept) {
    if (keptCharacters <= KEPT_CHARACTERS) break;
    kept.delete(oldest);
    keptCharacters -= oldest.length * gone.size;
  }
}

export function keepMarkdownTrees(this: MarkdownProcessor) {
  const parse = this.parser;
  let reading: Reading | undefined;

  if (parse !== undefined) {
    this.parser = (document, file) => {
      const held = treeOf(this, document);
      reading = { words: document, held };

      return held === undefined ? parse(document, file) : { type: "root", children: [] };
    };
  }

  return (tree: Root): Root => {
    const read = reading;
    reading = undefined;

    if (read === undefined) return tree;

    if (read.held !== undefined) return copied(read.held);
    keep(this, read.words, copied(tree));

    return tree;
  };
}

export function forgetMarkdownTrees(): void {
  kept.clear();
  keptCharacters = 0;
}
