import { ENTITY_KIND } from "@repo/features/entity-kind";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import {
  APP_SETTING_SCHEMA,
  INTRO,
  type Intro,
  introsSeenFrom,
  introsSeenWith,
} from "@repo/settings";
import { IntroCard } from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { actMutation } from "./act-mutations.js";
import { EntityGlyph } from "./entities/entity-glyph.js";
import { TAB_KIND, tabLook } from "./tasks/tab-look.js";
import { appStateQuery, selectAppSettingsView } from "./use-app-state.js";

const INTRO_PAGE: Record<Intro, { glyph: () => ReactNode; words: string }> = {
  [INTRO.AUTOMATIONS]: {
    glyph: () => <EntityGlyph kind={ENTITY_KIND.AUTOMATIONS} />,
    words:
      "Automations start agents on a schedule, or when GitHub, Sentry, or a webhook says something happened.",
  },
  [INTRO.INBOX]: {
    glyph: () => <EntityGlyph kind={ENTITY_KIND.INBOX} />,
    words:
      "Agents post here when they need your decision, a to-do done, or your review, and your answer goes straight back to them.",
  },
  [INTRO.TASK_OVERVIEW]: {
    glyph: () => tabLook({ kind: TAB_KIND.OVERVIEW }).icon,
    words:
      "You and the task's agents keep this description current: edit it, or comment and mention an agent to steer them.",
  },
  [INTRO.BROWSER]: {
    glyph: () => tabLook({ kind: TAB_KIND.BROWSER, title: undefined }).icon,
    words: "This is the agent's own browser: watch it work, or take over to sign in for it.",
  },
};

function selectIntros(state: AppStateSnapshot) {
  const settings = selectAppSettingsView(state);

  return { read: settings?.accountRead === true, seen: settings?.introsSeen };
}

function useIntro(intro: Intro) {
  const intros = useQuery({ ...appStateQuery, select: selectIntros }).data;
  const { mutate: updateSetting } = useMutation(actMutation(ACT_KIND.SETTING_UPDATE));
  const [dismissed, setDismissed] = useState(false);
  const seen = introsSeenFrom(intros?.seen).includes(intro);

  const dismiss = () => {
    setDismissed(true);
    updateSetting(
      { field: APP_SETTING_SCHEMA.introsSeen.field, value: introsSeenWith(intros?.seen, intro) },
      { onError: () => setDismissed(false) },
    );
  };

  return { shown: intros?.read === true && !seen && !dismissed, dismiss };
}

export function PageIntro({ intro }: { intro: Intro }): React.JSX.Element {
  const { shown, dismiss } = useIntro(intro);
  const page = INTRO_PAGE[intro];

  return (
    <IntroCard shown={shown} glyph={page.glyph()} onDismiss={dismiss}>
      {page.words}
    </IntroCard>
  );
}
