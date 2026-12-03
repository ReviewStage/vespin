import type { CodeLines, CodeToken } from "@repo/features/tasks-view";
import type { Node as PmNode } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";
import type { CodeColorer } from "./contract.js";

const CODE_BLOCK = "codeBlock";

const COLORING = new PluginKey<DecorationSet>("codeColoring");

interface CodeBlock {
  readonly node: PmNode;
  readonly start: number;
  readonly language: string;
}

interface Landed {
  readonly language: string;
  readonly code: string;
}

function runStyle({ color, lightColor }: CodeToken): string | undefined {
  const colors = [
    ...(color === undefined ? [] : [`--ui-code-run-dark: ${color}`]),
    ...(lightColor === undefined ? [] : [`--ui-code-run-light: ${lightColor}`]),
  ];

  return colors.length === 0 ? undefined : colors.join("; ");
}

function runsOf(start: number, code: string, lines: CodeLines): Decoration[] {
  const runs: Decoration[] = [];
  let lineStart = start;

  code.split("\n").forEach((line, index) => {
    const tokens = lines[index] ?? [];

    if (tokens.map((token) => token.text).join("") === line) {
      let from = lineStart;

      for (const token of tokens) {
        const style = runStyle(token);
        const to = from + token.text.length;

        if (style !== undefined && to > from) runs.push(Decoration.inline(from, to, { style }));
        from = to;
      }
    }

    lineStart += line.length + 1;
  });

  return runs;
}

function blocksOf(doc: PmNode): CodeBlock[] {
  const blocks: CodeBlock[] = [];

  doc.descendants((node, pos) => {
    if (node.type.name !== CODE_BLOCK) return !node.isTextblock;
    blocks.push({ node, start: pos + 1, language: String(node.attrs.language ?? "") });

    return false;
  });

  return blocks;
}

export function codeColoring(colorCode: CodeColorer): Plugin<DecorationSet> {
  const answers = new Map<string, Map<string, CodeLines | null | undefined>>();
  const colored = new WeakSet<PmNode>();
  const answerOf = (language: string, code: string) => answers.get(language)?.get(code);
  let shown: EditorView | undefined;

  const laid = (set: DecorationSet, doc: PmNode, blocks: readonly CodeBlock[]) =>
    blocks.reduce((each, { node, start, language }) => {
      const lines = answerOf(language, node.textContent);

      if (lines === undefined) return each;
      colored.add(node);
      const old = each.find(start, start + node.content.size);

      return each
        .remove(old)
        .add(doc, lines === null ? [] : runsOf(start, node.textContent, lines));
    }, set);

  return new Plugin<DecorationSet>({
    key: COLORING,
    state: {
      init: () => DecorationSet.empty,
      apply: (tr, set) => {
        const landed: Landed | undefined = tr.getMeta(COLORING);
        const mapped = set.map(tr.mapping, tr.doc);

        if (landed === undefined && !tr.docChanged) return mapped;

        const blocks = blocksOf(tr.doc).filter((block) =>
          landed === undefined
            ? !colored.has(block.node)
            : block.language === landed.language && block.node.textContent === landed.code,
        );

        return laid(mapped, tr.doc, blocks);
      },
    },
    props: { decorations: (state) => COLORING.getState(state) },
    view: (view) => {
      shown = view;

      const ask = (doc: PmNode) => {
        for (const { node, language } of blocksOf(doc)) {
          const code = node.textContent;
          const held = answers.get(language) ?? new Map<string, CodeLines | null | undefined>();
          answers.set(language, held);

          if (held.has(code)) continue;
          held.set(code, undefined);
          void colorCode(language, code).then((lines) => {
            held.set(code, lines);
            const landed: Landed = { language, code };
            shown?.dispatch(
              shown.state.tr.setMeta(COLORING, landed).setMeta("addToHistory", false),
            );
          });
        }
      };

      ask(view.state.doc);

      return {
        update: (next, before) => {
          if (!next.state.doc.eq(before.doc)) ask(next.state.doc);
        },
        destroy: () => {
          if (shown === view) shown = undefined;
        },
      };
    },
  });
}
