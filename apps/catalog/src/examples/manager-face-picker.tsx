import {
  MANAGER_FACE_CHARACTER,
  MANAGER_FACE_COLOR,
  type ManagerFace,
} from "@repo/features/manager-face";
import { BUTTON_SIZE, FormField, ICON_PICKER_HEIGHT } from "@repo/ui";
import {
  ManagerFacePicker,
  type ManagerFaceRecent,
  ManagerFaceWell,
} from "@repo/ui/manager-face-picker";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const START: ManagerFace = {
  character: MANAGER_FACE_CHARACTER.CAT,
  color: MANAGER_FACE_COLOR.BLUE,
};

function pageRecent(): ManagerFaceRecent {
  let faces: readonly ManagerFace[] = [
    { character: MANAGER_FACE_CHARACTER.GHOST, color: MANAGER_FACE_COLOR.PURPLE },
    { character: MANAGER_FACE_CHARACTER.CAT, color: MANAGER_FACE_COLOR.ORANGE, emoji: "🦊" },
    { character: MANAGER_FACE_CHARACTER.MUG, color: MANAGER_FACE_COLOR.TEAL, glyph: "rocket" },
  ];

  return {
    read: () => faces,
    write: (next) => {
      faces = next;
    },
  };
}

const RECENT = pageRecent();

const QUERIES = new QueryClient();

function ManagerFacePickers(): React.JSX.Element {
  const [face, setFace] = useState<ManagerFace>(START);
  const [picked, setPicked] = useState<ManagerFace | undefined>(undefined);
  const [open, setOpen] = useState(false);
  const [openNone, setOpenNone] = useState(false);
  const [openCompact, setOpenCompact] = useState(false);

  return (
    <QueryClientProvider client={QUERIES}>
      <CatalogSection id="manager-face-picker" title="Picker">
        <ManagerFacePicker face={face} recent={RECENT} onChange={setFace} />
      </CatalogSection>
      <CatalogSection id="manager-face-picker-hug" title="Inline, hugging its faces">
        <ManagerFacePicker
          face={face}
          recent={RECENT}
          height={ICON_PICKER_HEIGHT.HUG}
          onChange={setFace}
        />
      </CatalogSection>
      <CatalogSection id="manager-face-well" title="In a card's Face field">
        <FormField label="Face">
          {() => (
            <ManagerFaceWell
              face={face}
              recent={RECENT}
              open={open}
              onOpenChange={setOpen}
              onChange={setFace}
            />
          )}
        </FormField>
      </CatalogSection>
      <CatalogSection id="manager-face-well-compact" title="In an editor">
        <ManagerFaceWell
          face={face}
          recent={RECENT}
          open={openCompact}
          onOpenChange={setOpenCompact}
          onChange={setFace}
          size={BUTTON_SIZE.COMPACT}
        />
      </CatalogSection>
      <CatalogSection id="manager-face-well-none" title="None picked yet">
        <FormField label="Face">
          {() => (
            <ManagerFaceWell
              face={picked}
              recent={RECENT}
              open={openNone}
              onOpenChange={setOpenNone}
              onChange={setPicked}
            />
          )}
        </FormField>
      </CatalogSection>
      <CatalogSection id="manager-face-well-disabled" title="While saving">
        <FormField label="Face">
          {() => (
            <ManagerFaceWell
              face={START}
              recent={RECENT}
              open={false}
              onOpenChange={() => {}}
              onChange={() => {}}
              disabled
            />
          )}
        </FormField>
      </CatalogSection>
    </QueryClientProvider>
  );
}

export const MANAGER_FACE_PICKER_EXAMPLE: Example = {
  id: "manager-face-picker",
  title: "Manager face picker",
  Render: ManagerFacePickers,
};
