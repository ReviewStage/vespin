import {
  CODE_LANGUAGE_CHOICES,
  codeLanguage,
  codeLanguageChoice,
  fenceTitle,
  suggests,
} from "@repo/features/code-fence";
import { ROW_SEARCH } from "@repo/features/search-score";
import {
  CodeBlockActions,
  CodeBlockCopyButton,
  CodeBlockFilename,
  CodeBlockGlyph,
  CodeBlockHeader,
  CodeBlockLabel,
  CodeBlockLanguageSelector,
  CodeBlockTitle,
  type MenuRow,
  POPOVER_ALIGN,
  POPOVER_SIDE,
  POPOVER_WIDTH,
  SearchableMenu,
} from "@repo/ui";
import { useDisclosure } from "@repo/ui/use-disclosure";
import { type ReactNode, useId, useRef, useState } from "react";
import { copyThroughShell } from "../copy-feedback.js";
import type { EditorCodeBlock } from "../description-editor/contract.js";
import { FileTypeIcon } from "./file-type-icon.js";

const LANGUAGE_MENU = {
  LABEL: "Language",
  PLACEHOLDER: "Search languages",
  NO_MATCH: "No language matches",
} as const;

export function FenceTitle({ language }: { language: string }): ReactNode {
  const title = fenceTitle(language);

  if (suggests(language)) return <CodeBlockLabel>{title}</CodeBlockLabel>;
  const { extension, name } = codeLanguage(language);

  if (name === undefined) return <CodeBlockFilename>{title}</CodeBlockFilename>;

  return (
    <>
      <CodeBlockGlyph>
        <FileTypeIcon name={`code.${extension}`} />
      </CodeBlockGlyph>
      <CodeBlockLabel>{title}</CodeBlockLabel>
    </>
  );
}

const LANGUAGE_ROWS: readonly MenuRow[] = CODE_LANGUAGE_CHOICES.map(({ id, name }) =>
  id === ""
    ? { id, label: name }
    : { id, label: name, icon: <FileTypeIcon name={`code.${id}`} />, terms: [id] },
);

export function EditorCodeHeader({ block }: { block: EditorCodeBlock }): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const drawn = useDisclosure(open);
  const menuId = useId();
  const held = useRef<HTMLSpanElement>(null);

  const close = () => {
    setOpen(false);
    held.current?.querySelector("button")?.focus();
  };

  return (
    <span ref={held} className="contents">
      <CodeBlockHeader>
        <CodeBlockTitle>
          <CodeBlockLanguageSelector
            label={`${LANGUAGE_MENU.LABEL}: ${fenceTitle(block.language)}`}
            open={open}
            menuId={menuId}
            onPress={() => setOpen(!open)}
            menu={
              drawn.mounted ? (
                <SearchableMenu
                  search={ROW_SEARCH}
                  leaving={drawn.leaving}
                  ref={drawn.ref}
                  id={menuId}
                  label={LANGUAGE_MENU.LABEL}
                  placeholder={LANGUAGE_MENU.PLACEHOLDER}
                  rows={LANGUAGE_ROWS}
                  value={codeLanguageChoice(block.language)?.id}
                  noMatch={LANGUAGE_MENU.NO_MATCH}
                  align={POPOVER_ALIGN.START}
                  side={POPOVER_SIDE.BELOW}
                  width={POPOVER_WIDTH.NARROW}
                  replayUnmasked
                  onPick={(id) => {
                    setOpen(false);
                    block.setLanguage(id);
                  }}
                  onClose={close}
                  onLeave={(left) => {
                    if (!(left instanceof Node && held.current?.contains(left))) setOpen(false);
                  }}
                />
              ) : null
            }
          >
            <FenceTitle language={block.language} />
          </CodeBlockLanguageSelector>
        </CodeBlockTitle>
        <CodeBlockActions>
          <CodeBlockCopyButton text={block.code} copy={copyThroughShell} />
        </CodeBlockActions>
      </CodeBlockHeader>
    </span>
  );
}
