import {
  BUTTON_SIZE,
  IconButton,
  IconPicker,
  IconPickerChoice,
  IconPickerGroup,
  IconPickerMenuPanel,
  MessageActions,
  MessageFrame,
  NOTE_LINE_LOOK,
  NoteLine,
  PopoverIconButton,
  ReactionChip,
  ReactionRow,
  Text,
} from "@repo/ui";
import { SmilePlusIcon } from "@repo/ui/icons";
import { type RefObject, useRef, useState } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const EMOJI = [
  { emoji: "👍", name: "Thumbs up" },
  { emoji: "👎", name: "Thumbs down" },
  { emoji: "🎉", name: "Party popper" },
  { emoji: "👀", name: "Eyes" },
  { emoji: "🚀", name: "Rocket" },
] as const;

function ReactionEmojiPicker({
  search,
  onEmoji,
}: {
  search?: RefObject<HTMLInputElement | null>;
  onEmoji: (emoji: string) => void;
}): React.JSX.Element {
  const [query, setQuery] = useState("");
  const words = query.trim().toLowerCase();
  const found = EMOJI.filter((one) => one.name.toLowerCase().includes(words));

  return (
    <IconPicker
      searchLabel="Search emoji"
      search={search}
      query={query}
      onQuery={setQuery}
      legend="Emoji"
    >
      {found.length === 0 ? (
        <NoteLine look={NOTE_LINE_LOOK.LIST}>No emoji match.</NoteLine>
      ) : (
        <IconPickerGroup name="Emoji">
          {found.map((one, at) => (
            <IconPickerChoice
              key={one.emoji}
              label={one.name}
              pressed={false}
              stop={at === 0}
              face={<span className="font-emoji">{one.emoji}</span>}
              onPress={() => onEmoji(one.emoji)}
            />
          ))}
        </IconPickerGroup>
      )}
    </IconPicker>
  );
}

interface Worn {
  readonly emoji: string;
  readonly count: number;
  readonly reacted: boolean;
}

const START: readonly Worn[] = [
  { emoji: "👍", count: 2, reacted: true },
  { emoji: "🎉", count: 1, reacted: false },
  { emoji: "👀", count: 1, reacted: false },
];

function pressed(worn: readonly Worn[], emoji: string): readonly Worn[] {
  const held = worn.find((one) => one.emoji === emoji);

  if (held === undefined) return [...worn, { emoji, count: 1, reacted: true }];
  const count = held.count + (held.reacted ? -1 : 1);

  return count === 0
    ? worn.filter((one) => one !== held)
    : worn.map((one) => (one === held ? { emoji, count, reacted: !held.reacted } : one));
}

function ReactionPickers(): React.JSX.Element {
  const [worn, setWorn] = useState(START);
  const [open, setOpen] = useState(false);
  const search = useRef<HTMLInputElement | null>(null);
  const react = (emoji: string) => setWorn((now) => pressed(now, emoji));
  const reacted = (emoji: string) => worn.some((one) => one.emoji === emoji && one.reacted);

  return (
    <>
      <CatalogSection
        id="reaction-picker-message"
        title="A message's actions, 👍 and 👎 then Add reaction, and the reactions it wears"
      >
        <div className="catalog-frame">
          <MessageFrame revealActionsOnTap>
            <Text>The invite flow shipped to staging.</Text>
            <MessageActions held={open}>
              {["👍", "👎"].map((emoji) => (
                <IconButton
                  key={emoji}
                  icon={<span aria-hidden="true">{emoji}</span>}
                  label={emoji === "👍" ? "Thumbs up" : "Thumbs down"}
                  size={BUTTON_SIZE.COMPACT}
                  pressed={reacted(emoji)}
                  onClick={() => react(emoji)}
                />
              ))}
              <PopoverIconButton
                icon={<SmilePlusIcon aria-hidden="true" />}
                label="Add reaction"
                title="Add reaction"
                hint="Add reaction"
                open={open}
                onOpenChange={(next) => setOpen(next)}
                size={BUTTON_SIZE.COMPACT}
                initialFocus={search}
              >
                <ReactionEmojiPicker
                  search={search}
                  onEmoji={(emoji) => {
                    react(emoji);
                    setOpen(false);
                  }}
                />
              </PopoverIconButton>
            </MessageActions>
            <ReactionRow>
              {worn.map((one) => (
                <ReactionChip
                  key={one.emoji}
                  emoji={one.emoji}
                  count={one.count}
                  label={`${one.count} reacted with ${one.emoji}`}
                  reacted={one.reacted}
                  onPress={() => react(one.emoji)}
                />
              ))}
            </ReactionRow>
          </MessageFrame>
        </div>
      </CatalogSection>
      <CatalogSection
        id="reaction-picker-alone"
        title="The picker, as a menu's Add reaction › opens it"
      >
        <IconPickerMenuPanel>
          <ReactionEmojiPicker onEmoji={react} />
        </IconPickerMenuPanel>
      </CatalogSection>
    </>
  );
}

export const REACTION_PICKER_EXAMPLE: Example = {
  id: "reaction-picker",
  title: "Reaction picker",
  Render: ReactionPickers,
};
