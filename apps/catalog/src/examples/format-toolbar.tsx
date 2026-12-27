import {
  APP_COMMAND,
  commandKeys,
  linkChoice,
  markChoices,
  turnIntoChoices,
  WRITING_BLOCK,
  WRITING_MARK,
  type WritingBlock,
  type WritingMark,
  writingChoice,
} from "@repo/settings/shortcuts";
import {
  BUTTON_VARIANT,
  Button,
  dropBelowStart,
  FormatToolbar,
  GAP,
  Stack,
  TurnIntoMenu,
  useMenu,
} from "@repo/ui";
import { useState } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const ignore = () => undefined;

function useMarks(initial: readonly WritingMark[]) {
  const [marks, setMarks] = useState<readonly WritingMark[]>(initial);

  const toggle = (mark: WritingMark) =>
    setMarks((was) => (was.includes(mark) ? was.filter((each) => each !== mark) : [...was, mark]));

  return [marks, toggle] as const;
}

function useQuote() {
  const [pressed, setPressed] = useState(false);

  return {
    choice: writingChoice(WRITING_BLOCK.QUOTE),
    pressed,
    onToggle: () => setPressed((was) => !was),
  };
}

function DescriptionToolbar(): React.JSX.Element {
  const [marks, toggle] = useMarks([WRITING_MARK.BOLD, WRITING_MARK.LINK]);
  const [block, setBlock] = useState<WritingBlock>(WRITING_BLOCK.HEADING_2);
  const quote = useQuote();

  return (
    <FormatToolbar
      choices={markChoices()}
      link={linkChoice()}
      marks={marks}
      onMark={toggle}
      quote={quote}
      turnInto={{ groups: turnIntoChoices(), current: block, onTurn: setBlock }}
      comment={{ keys: commandKeys(APP_COMMAND.COMMENT_ON_SELECTION), onComment: ignore }}
    />
  );
}

function SpanningToolbar(): React.JSX.Element {
  const [marks, toggle] = useMarks([WRITING_MARK.ITALIC]);
  const quote = useQuote();

  return (
    <FormatToolbar
      choices={markChoices()}
      link={linkChoice()}
      marks={marks}
      onMark={toggle}
      quote={quote}
      turnInto={{ groups: turnIntoChoices(), current: undefined, onTurn: ignore }}
      comment={{ keys: commandKeys(APP_COMMAND.COMMENT_ON_SELECTION), onComment: ignore }}
    />
  );
}

function ComposerToolbar(): React.JSX.Element {
  const [marks, toggle] = useMarks([WRITING_MARK.CODE]);
  const quote = useQuote();

  return (
    <FormatToolbar
      choices={markChoices()}
      link={linkChoice()}
      marks={marks}
      onMark={toggle}
      quote={quote}
    />
  );
}

function TurnInto(): React.JSX.Element {
  const menu = useMenu(true);
  const [block, setBlock] = useState<WritingBlock>(WRITING_BLOCK.TODO_LIST);

  return (
    <>
      <Button variant={BUTTON_VARIANT.OUTLINE} {...menu.trigger(dropBelowStart)}>
        Turn into
      </Button>
      {menu.drawn === undefined ? null : (
        <TurnIntoMenu
          menu={menu.drawn}
          groups={turnIntoChoices()}
          current={block}
          onTurn={setBlock}
          onClose={menu.close}
        />
      )}
    </>
  );
}

function FormatToolbarExample(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="format-toolbar-description" title="Over the description's words">
        <Stack gap={GAP.FIELD}>
          <DescriptionToolbar />
          <SpanningToolbar />
        </Stack>
      </CatalogSection>
      <CatalogSection id="format-toolbar-composer" title="Over a composer's words">
        <ComposerToolbar />
      </CatalogSection>
      <CatalogSection id="format-toolbar-turn-into" title="Turn into">
        <TurnInto />
      </CatalogSection>
    </>
  );
}

export const FORMAT_TOOLBAR_EXAMPLE: Example = {
  id: "format-toolbar",
  title: "Format toolbar",
  Render: FormatToolbarExample,
};
