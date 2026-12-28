import type { InstalledSkillContent } from "@repo/features/installed-skill-route-wire";
import { formatBytes } from "@repo/features/number-format";
import { readSkillFile, SKILL_KEY } from "@repo/features/skill-file";
import { fencedSkillFile, SKILLS_LINE } from "@repo/features/skills-settings-words";
import { loadingWords } from "@repo/features/words";
import { ACT_KIND } from "@repo/host/acts";
import { EmptyState, GLYPH, MarkdownPage, SCREEN_GROUND, Screen, useColors } from "@repo/ui-native";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useFocusEffect } from "expo-router/react-navigation";
import { useCallback, useState } from "react";
import { useHostActs } from "../../../host/host-provider.js";
import { LINK_OPENS, useOpenLink } from "../../../open-link.js";
import { EDITABLE, SETTINGS_ROUTE } from "../../../settings-button.js";

export { ScreenBoundary as ErrorBoundary } from "../../../screen-boundary.js";

const SKILL_READ = {
  READING: "reading",
  READ: "read",
  FAILED: "failed",
} as const;

type SkillRead =
  | { readonly kind: typeof SKILL_READ.READING }
  | { readonly kind: typeof SKILL_READ.READ; readonly content: InstalledSkillContent }
  | { readonly kind: typeof SKILL_READ.FAILED };

function inlineCode(value: string): string {
  const line = value.replace(/\s*\n\s*/gu, " ").trim();

  if (line.length === 0) return "";

  const longest = Math.max(0, ...(line.match(/`+/gu) ?? []).map((run) => run.length));
  const fence = "`".repeat(longest + 1);
  const pad = line.startsWith("`") || line.endsWith("`") ? " " : "";

  return `${fence}${pad}${line}${pad}${fence}`;
}

function skillWords(content: InstalledSkillContent): string {
  const files = content.files.map((file) => `- \`${file.path}\` · ${formatBytes(file.bytes)}`);
  const read = readSkillFile(content.skillFile);
  const body = read?.body.trim() ?? "";

  const keys = [...(read?.keys ?? [])]
    .flatMap(([key, value]) =>
      key === SKILL_KEY.NAME ? [] : [`- \`${key}\`: ${inlineCode(value)}`],
    )
    .join("\n");

  const words =
    read === undefined || body.length === 0
      ? [fencedSkillFile(content.skillFile)]
      : [...(keys.length === 0 ? [] : [keys]), body];

  return [...words, `**${SKILLS_LINE.FILES}**`, ...files].join("\n\n");
}

const READING_UNNAMED = loadingWords("the skill");

const NO_BAR_TITLE = "";

export default function SkillScreen() {
  const {
    skill = "",
    name = "",
    editable,
  } = useLocalSearchParams<{ skill: string; name: string; editable?: string }>();

  const colors = useColors();
  const router = useRouter();
  const acts = useHostActs();
  const openLink = useOpenLink(undefined, LINK_OPENS.OUT_OF_SHEET);
  const [read, setRead] = useState<SkillRead>({ kind: SKILL_READ.READING });
  const [round, setRound] = useState(0);

  useFocusEffect(
    useCallback(() => {
      let held = true;
      acts[ACT_KIND.INSTALLED_SKILLS_READ]({ skillId: skill })
        .then((answer) => {
          if (held)
            setRead(
              "failure" in answer
                ? { kind: SKILL_READ.FAILED }
                : { kind: SKILL_READ.READ, content: answer },
            );
        })
        .catch((cause: unknown) => {
          console.error("The skill was not read.", cause);

          if (held) setRead({ kind: SKILL_READ.FAILED });
        });

      return () => {
        held = false;
      };
    }, [acts, skill, round]),
  );

  const shownName =
    read.kind === SKILL_READ.READ
      ? readSkillFile(read.content.skillFile)?.keys.get(SKILL_KEY.NAME)?.trim() || name
      : name;

  return (
    <>
      <Stack.Screen options={{ title: NO_BAR_TITLE }} />
      {editable === EDITABLE ? (
        <Stack.Toolbar placement="right">
          <Stack.Toolbar.Button
            tintColor={colors.TEXT}
            onPress={() => router.push({ pathname: SETTINGS_ROUTE.SKILL_EDIT, params: { skill } })}
          >
            {SKILLS_LINE.EDIT}
          </Stack.Toolbar.Button>
        </Stack.Toolbar>
      ) : null}
      <Screen ground={SCREEN_GROUND.GROUPED}>
        {read.kind === SKILL_READ.READ ? (
          <MarkdownPage title={shownName} words={skillWords(read.content)} onOpenLink={openLink} />
        ) : read.kind === SKILL_READ.FAILED ? (
          <EmptyState
            title={SKILLS_LINE.VIEW_FAILED}
            symbol={GLYPH.FAILED}
            readFailed
            retry={() => {
              setRead({ kind: SKILL_READ.READING });
              setRound((each) => each + 1);
            }}
          />
        ) : (
          <EmptyState
            title={name.length === 0 ? READING_UNNAMED : loadingWords(name)}
            symbol={GLYPH.SKILL}
            loading
          />
        )}
      </Screen>
    </>
  );
}
