import {
  BUTTON_VARIANT,
  Button,
  CodeIcon,
  DocumentIcon,
  GAP,
  ProgressTracker,
  Stack,
  StruckWords,
  Text,
  UserIcon,
} from "@repo/ui";
import { useState } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const STEPS = [
  { id: "agent", label: "Connect an agent", icon: <CodeIcon /> },
  { id: "teammate", label: "Invite a teammate", icon: <UserIcon /> },
  { id: "task", label: "Write the first task", icon: <DocumentIcon /> },
] as const;

function ProgressTrackers(): React.JSX.Element {
  const [done, setDone] = useState(1);
  const next = () => setDone((now) => (now === STEPS.length ? 0 : now + 1));

  return (
    <>
      <CatalogSection id="progress-tracker" title="Steps that check off as they finish">
        <Stack gap={GAP.CONTROL}>
          <ProgressTracker
            title="Get set up"
            steps={STEPS.map((step, at) => ({ ...step, done: at < done, onPress: next }))}
          />
          <Button variant={BUTTON_VARIANT.OUTLINE} onClick={next}>
            {done === STEPS.length ? "Start over" : "Finish the next step"}
          </Button>
        </Stack>
      </CatalogSection>
      <CatalogSection id="progress-tracker-struck" title="Struck words, over more than one line">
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

export const PROGRESS_TRACKER_EXAMPLE: Example = {
  id: "progress-tracker",
  title: "Progress tracker",
  Render: ProgressTrackers,
};
