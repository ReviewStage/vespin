import {
  BoldIcon,
  BulletedListIcon,
  CodeBlockIcon,
  DividerIcon,
  Heading1Icon,
  Heading2Icon,
  Heading3Icon,
  InlineCodeIcon,
  ItalicIcon,
  LinkIcon,
  NumberedListIcon,
  QuoteIcon,
  StrikethroughIcon,
  TextBlockIcon,
  TodoListIcon,
} from "../../icons/lucide-glyphs.js";
import type { ShortcutKeys } from "../../shortcut-keys.js";

const WRITING_GLYPH = {
  "writing-bold": BoldIcon,
  "writing-italic": ItalicIcon,
  "writing-strike": StrikethroughIcon,
  "writing-code": InlineCodeIcon,
  "writing-link": LinkIcon,
  "writing-text": TextBlockIcon,
  "writing-heading-1": Heading1Icon,
  "writing-heading-2": Heading2Icon,
  "writing-heading-3": Heading3Icon,
  "writing-bulleted-list": BulletedListIcon,
  "writing-numbered-list": NumberedListIcon,
  "writing-todo-list": TodoListIcon,
  "writing-quote": QuoteIcon,
  "writing-code-block": CodeBlockIcon,
  "writing-divider": DividerIcon,
} as const;

export type WritingGlyphName = keyof typeof WRITING_GLYPH;

export interface WritingChoice<Name extends WritingGlyphName = WritingGlyphName> {
  readonly action: Name;
  readonly label: string;
  readonly keys?: ShortcutKeys | undefined;
}

export function WritingGlyph({ action }: { action: WritingGlyphName }): React.JSX.Element {
  const Glyph = WRITING_GLYPH[action];

  return <Glyph />;
}
