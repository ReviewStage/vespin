import { DEVICE_PLATFORM } from "@repo/features/device-agent-wire";
import { nextPictureName } from "@repo/features/file-marker";
import { MANAGER_FACE_CHARACTER, MANAGER_FACE_COLOR } from "@repo/features/manager-face";
import { fencedBlock } from "@repo/features/markdown-fence";
import { filePill, mentionPill } from "@repo/features/pill-words";
import { TASK_STATUS } from "@repo/features/task-wire";
import {
  BUTTON_LOOK,
  BUTTON_SIZE,
  Button,
  type CaretAtWord,
  type ChipMarkOf,
  ChipMarkProvider,
  chipMarkOf,
  DocumentField,
  type DocumentFieldHandle,
  InlineHost,
  Markdown,
  PillField,
  type PillFieldHandle,
  SPACE,
  SPACE_OFF_GRID,
  useColors,
} from "@repo/ui-native";
import { useRef, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { useOpenLink } from "../open-link.js";

const REPOSITORY = "stageinc/vespin";

const PICKED = {
  name: "Dean Stratakos",
  target: "https://vespin.dev/stage/person/u-dean",
} as const;

const LAID_IN = [
  "Ask [@Dean Stratakos](https://vespin.dev/stage/person/u-dean) and",
  "[@Fix the refresh](https://vespin.dev/stage/agent/a-refresh) about [@iOS app](https://vespin.dev/stage/task/t-ios),",
  "its [@Rollout plan](https://vespin.dev/stage/task/t-ios/page/p-plan), the thread",
  "[@Attachments in the composer](https://vespin.dev/stage/task/t-ios/inbox/i-attach),",
  "[@#42 Fix the refresh](https://github.com/stageinc/vespin/pull/42) by",
  "[@Studio](mention://machine/5c2e8a71-4b9d-4f36-a0e2-7d1b3c5e9f48),",
  "[@Nov 20, 2026](mention://date/2026-11-20). See [Picture 1] and [File: spec.pdf].",
  "Managers: [@iOS engineer](https://vespin.dev/stage/agent/m-glyph),",
  "[@Triage manager](https://vespin.dev/stage/agent/m-named),",
  "[@Docs manager](https://vespin.dev/stage/agent/m-emoji) and",
  "[@Release manager](https://vespin.dev/stage/agent/m-face).",
].join(" ");

const MANAGER_FACES = new Map([
  [
    "m-glyph",
    {
      character: MANAGER_FACE_CHARACTER.GHOST,
      color: MANAGER_FACE_COLOR.BLUE,
      glyph: "smartphone",
    },
  ],
  [
    "m-named",
    { character: MANAGER_FACE_CHARACTER.GHOST, color: MANAGER_FACE_COLOR.PURPLE, glyph: "bug" },
  ],
  [
    "m-emoji",
    { character: MANAGER_FACE_CHARACTER.MUG, color: MANAGER_FACE_COLOR.YELLOW, emoji: "📚" },
  ],
  ["m-face", { character: MANAGER_FACE_CHARACTER.PLANET, color: MANAGER_FACE_COLOR.BLUE }],
]);

const MARKS: ChipMarkOf = (entity) =>
  chipMarkOf(entity, {
    taskStatus: (taskId) => (taskId === "t-ios" ? TASK_STATUS.IN_PROGRESS : undefined),
    agentModel: (agentId) => (agentId === "a-refresh" ? "anthropic/claude-opus-5.5" : undefined),
    managerFace: (agentId) => {
      const face = MANAGER_FACES.get(agentId);

      return face === undefined ? undefined : { face, working: false };
    },
    member: (userId) =>
      userId === "u-dean" ? { name: "Dean Stratakos", picture: undefined } : undefined,
    workspace: () => undefined,
    machine: () => ({ platform: DEVICE_PLATFORM.DARWIN, online: true }),
    macAppIcon: () => undefined,
  });

const DESCRIPTION = [
  "# Teammate invitations",
  "",
  "Ask [@Dean Stratakos](https://vespin.dev/stage/person/u-dean) before an invite expires after **seven days**, or _never_; run `pnpm test`.",
  "",
  "- Withdraw a pending invite",
  "- Resend an expired one",
  "",
  "1. Model",
  "2. Screen",
  "",
  "- [x] Owners may withdraw",
  "- [ ] Admins may withdraw",
  "",
  "> The link stops working once it is used.",
  "",
  "```ts",
  "const days = 7;",
  "```",
  "",
  "---",
  "",
  "| Role | May withdraw |",
  "| - | - |",
  "| Owner | yes |",
  "",
  "```mermaid",
  "graph TD",
  "  Invite-->Accept",
  "```",
  "",
].join("\n");

const RECORDING = "Teammate invitation walkthrough on the phone.mov";

const RECORDING_STILLS: ReadonlyMap<string, string> = new Map([
  [
    RECORDING,
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  ],
]);

const WORDS = {
  PLACEHOLDER: "Message",
  MENTION: "Mention Dean",
  ATTACH: "Attach a picture",
  ATTACH_RECORDING: "Attach a recording",
  CLEAR: "Clear",
  CLEAR_DESCRIPTION: "Clear description",
  MENTION_IN_DESCRIPTION: "Mention Dean in the description",
} as const;

const styles = StyleSheet.create({
  page: { padding: SPACE.S4, gap: SPACE.S5 },
  field: {
    paddingHorizontal: SPACE.S3,
    paddingVertical: SPACE_OFF_GRID.S2_5,
    borderRadius: SPACE.S5,
    borderWidth: StyleSheet.hairlineWidth,
  },
  acts: { flexDirection: "row", flexWrap: "wrap", gap: SPACE_OFF_GRID.S2_5 },
  document: {
    height: 560,
    padding: SPACE_OFF_GRID.S2_5,
    borderRadius: SPACE.S5,
    borderWidth: StyleSheet.hairlineWidth,
  },
  fill: { flex: 1 },
});

export function PillFieldScreen() {
  const colors = useColors();
  const openLink = useOpenLink();
  const field = useRef<PillFieldHandle>(null);
  const documentField = useRef<DocumentFieldHandle>(null);
  const [documentAtWord, setDocumentAtWord] = useState<CaretAtWord | undefined>(undefined);
  const [value, setValue] = useState(LAID_IN);
  const [files, setFiles] = useState<ReadonlySet<string>>(() => new Set(["Picture 1", "spec.pdf"]));
  const [atWord, setAtWord] = useState<CaretAtWord | undefined>(undefined);
  const [description, setDescription] = useState(DESCRIPTION);

  const attach = (name: string) => {
    setFiles(new Set([...files, name]));
    field.current?.place([filePill(name)]);
  };

  return (
    <ScrollView
      style={{ backgroundColor: colors.GROUND }}
      contentContainerStyle={styles.page}
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
    >
      <View style={[styles.field, { borderColor: colors.CHIP_EDGE }]}>
        <ChipMarkProvider markOf={MARKS}>
          <PillField
            ref={field}
            value={value}
            onChange={setValue}
            files={files}
            thumbnails={RECORDING_STILLS}
            repository={REPOSITORY}
            placeholder={WORDS.PLACEHOLDER}
            onAtWord={setAtWord}
            testID="pill-field"
          />
        </ChipMarkProvider>
      </View>
      <View style={styles.acts}>
        <InlineHost matchContents>
          <Button
            label={atWord === undefined ? WORDS.MENTION : `${WORDS.MENTION} for @${atWord.query}`}
            look={BUTTON_LOOK.BORDERED}
            size={BUTTON_SIZE.SMALL}
            onPress={() => field.current?.pick(mentionPill(PICKED.name, PICKED.target))}
          />
        </InlineHost>
        <InlineHost matchContents>
          <Button
            label={WORDS.ATTACH}
            look={BUTTON_LOOK.BORDERED}
            size={BUTTON_SIZE.SMALL}
            onPress={() => attach(nextPictureName(files))}
          />
        </InlineHost>
        <InlineHost matchContents>
          <Button
            label={WORDS.ATTACH_RECORDING}
            look={BUTTON_LOOK.BORDERED}
            size={BUTTON_SIZE.SMALL}
            onPress={() => attach(RECORDING)}
          />
        </InlineHost>
        <InlineHost matchContents>
          <Button
            label={WORDS.CLEAR}
            look={BUTTON_LOOK.BORDERED}
            size={BUTTON_SIZE.SMALL}
            onPress={() => setValue("")}
          />
        </InlineHost>
      </View>
      <Markdown words={fencedBlock(value, "")} repository={REPOSITORY} onOpenLink={openLink} />
      <View style={styles.acts}>
        <InlineHost matchContents>
          <Button
            label={
              documentAtWord === undefined
                ? WORDS.MENTION_IN_DESCRIPTION
                : `${WORDS.MENTION_IN_DESCRIPTION} for @${documentAtWord.query}`
            }
            look={BUTTON_LOOK.BORDERED}
            size={BUTTON_SIZE.SMALL}
            onPress={() => documentField.current?.pick(mentionPill(PICKED.name, PICKED.target))}
          />
        </InlineHost>
        <InlineHost matchContents>
          <Button
            label={WORDS.CLEAR_DESCRIPTION}
            look={BUTTON_LOOK.BORDERED}
            size={BUTTON_SIZE.SMALL}
            onPress={() => setDescription("")}
          />
        </InlineHost>
      </View>
      <View style={[styles.document, { borderColor: colors.CHIP_EDGE }]}>
        <DocumentField
          ref={documentField}
          value={description}
          onChange={setDescription}
          repository={REPOSITORY}
          placeholder={WORDS.PLACEHOLDER}
          onAtWord={setDocumentAtWord}
          style={styles.fill}
          testID="document-field"
        />
      </View>
      <Markdown
        words={fencedBlock(description, "")}
        repository={REPOSITORY}
        onOpenLink={openLink}
      />
    </ScrollView>
  );
}
