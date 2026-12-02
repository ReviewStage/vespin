// skill.tsx -- one installed skill's page under Settings' Skills, as the panel's Open shows it: its SKILL.md's frontmatter keys, then its body as Markdown, and the files beside it, read each time the page comes into view, with Edit in the bar where the reader may change it.

import type { InstalledSkillContent } from "@repo/features/installed-skill-route-wire";
import { formatBytes } from "@repo/features/number-format";
import { readSkillFile, SKILL_KEY } from "@repo/features/skill-file";
import { fencedSkillFile, SKILLS_LINE } from "@repo/features/skills-settings-words";
import { readingWords } from "@repo/features/words";
import { ACT_KIND } from "@repo/host/acts";
import { EmptyState, GLYPH, MarkdownPage, SCREEN_GROUND, Screen, useColors } from "@repo/ui-native";
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { useHostActs } from "../../../host/host-provider.js";
import { LINK_OPENS, useOpenLink } from "../../../open-link.js";
import { EDITABLE, SETTINGS_ROUTE } from "../../../settings-button.js";

export { ScreenBoundary as ErrorBoundary } from "../../../screen-boundary.js";

/** Where the read of the skill stands: out, answered, or not read. */
const SKILL_READ = {
  READING: "reading",
  READ: "read",
  FAILED: "failed",
} as const;

type SkillRead =
  | { readonly kind: typeof SKILL_READ.READING }
  | { readonly kind: typeof SKILL_READ.READ; readonly content: InstalledSkillContent }
  | { readonly kind: typeof SKILL_READ.FAILED };

/**
 * A frontmatter value as one span of inline code: its lines folded to one,
 * and fenced by more backticks than any run inside it, so a block scalar's
 * blank line, a `#`, a `-`, or a fence it holds stays words in its list item
 * rather than breaking out into a heading or a paragraph of its own.
 */
function inlineCode(value: string): string {
  const line = value.replace(/\s*\n\s*/gu, " ").trim();

  if (line.length === 0) return "";

  const longest = Math.max(0, ...(line.match(/`+/gu) ?? []).map((run) => run.length));
  const fence = "`".repeat(longest + 1);
  const pad = line.startsWith("`") || line.endsWith("`") ? " " : "";

  return `${fence}${pad}${line}${pad}${fence}`;
}

/**
 * The skill's words, then its files by path and size, as the panel's Open
 * lists them. Note that the frontmatter's keys stand as a list, each key in
 * code beside its value in code, then the body under them as the Markdown it is, so
 * both wrap to the phone's width rather than standing as one block of code
 * a reader scrolls sideways through. The name is left out, since the page's
 * heading says it. A file with no frontmatter to read, or none but its
 * frontmatter, stands as written.
 */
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

/** What the page says while it reads a skill it was opened on with no name. */
const READING_UNNAMED = readingWords("the skill");

/** The bar's title over a skill's page: none, since the page's own heading names the skill. */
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

  // Note that the page reads the skill each time it comes into view, so one saved from its Edit draws as saved on the way back, and again on Try again.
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

  // Note that the page is headed by the name its file says, so a skill renamed from Edit is headed by its new one.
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
            title={name.length === 0 ? READING_UNNAMED : readingWords(name)}
            symbol={GLYPH.SKILL}
            loading
          />
        )}
      </Screen>
    </>
  );
}
