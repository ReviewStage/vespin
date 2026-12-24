import {
  BUTTON_VARIANT,
  Button,
  CodeIcon,
  DocumentIcon,
  GAP,
  Stack,
  StepChecklist,
  StepRow,
  StruckWords,
  Text,
  UserIcon,
} from "@repo/ui";
import { useState } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const STEPS = [
  { title: "Connect an agent", icon: <CodeIcon /> },
  { title: "Invite a teammate", icon: <UserIcon /> },
  { title: "Write the first task", icon: <DocumentIcon /> },
] as const;

function StepChecklists(): React.JSX.Element {
  const [done, setDone] = useState(1);
  const [moved, setMoved] = useState(false);

  return (
    <>
      <CatalogSection id="step-checklist" title="Steps that check off as they finish">
        <Stack gap={GAP.CONTROL}>
          <div className="catalog-narrow">
            <StepChecklist title="Get set up" done={done} total={STEPS.length}>
              {STEPS.map(({ title, icon }, at) => (
                <StepRow
                  key={title}
                  title={title}
                  icon={icon}
                  done={at < done}
                  arrived={moved && at === done - 1}
                />
              ))}
            </StepChecklist>
          </div>
          <Button
            variant={BUTTON_VARIANT.OUTLINE}
            onClick={() => {
              setMoved(true);
              setDone((now) => (now === STEPS.length ? 0 : now + 1));
            }}
          >
            {done === STEPS.length ? "Start over" : "Finish the next step"}
          </Button>
        </Stack>
      </CatalogSection>
      <CatalogSection id="step-checklist-struck" title="Struck words, over more than one line">
        <div className="catalog-narrow">
          <Text>
            <StruckWords struck arrived={false}>
              Fold every copy of the 16px icon box into one seat the design system owns
            </StruckWords>
          </Text>
        </div>
      </CatalogSection>
    </>
  );
}

export const STEP_CHECKLIST_EXAMPLE: Example = {
  id: "step-checklist",
  title: "Step checklist",
  Render: StepChecklists,
};
