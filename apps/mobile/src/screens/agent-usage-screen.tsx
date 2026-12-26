import { PAYER_MARK } from "@repo/features/agent-payer-model";
import { contextFullLine, contextTotalLine, USAGE_WORDS } from "@repo/features/agent-usage-model";
import { percentWords, planUsageMeters } from "@repo/features/plan-usage-model";
import { untilText } from "@repo/features/time-format";
import { loadingWords, readFailedWords } from "@repo/features/words";
import {
  GLYPH,
  ListSection,
  LoadingRow,
  MeterRow,
  NO_GROUND,
  NoteRow,
  ReadFailedSection,
  Screen,
  SettingsForm,
  useMinute,
  ValueRow,
} from "@repo/ui-native";
import { useHandedAgent } from "../agents/handed-agent.js";
import { useAgentTranscript, useShownAgent, useTranscriptRetry } from "../agents/use-agent.js";
import { useAgentUsage } from "../agents/use-agent-usage.js";
import { useCloseSheet } from "../close-sheet.js";
import { SheetBar } from "../sheet-bar.js";
import { useSheetAtHalf } from "../sheet-stack.js";

const READING = "this Manager's usage";

export function ManagerUsageScreen({ agentId }: { readonly agentId: string }) {
  const half = useSheetAtHalf();
  const leave = useCloseSheet();
  const now = useMinute();
  const handed = useHandedAgent(agentId);
  const agent = useShownAgent(agentId) ?? handed;
  const read = useAgentTranscript(agentId);
  const retry = useTranscriptRetry(agentId);
  const unread = read?.rows?.word === undefined;
  const { payer, provider, plan, context } = useAgentUsage(agentId, agent) ?? {};
  const meters = plan === undefined ? undefined : planUsageMeters(plan, now);

  return (
    <>
      <SheetBar title={USAGE_WORDS.USAGE} ground={half ? NO_GROUND : undefined} onCancel={leave} />
      <Screen clear={half}>
        <SettingsForm privateContent clear={half}>
          {payer === undefined ? null : (
            <ListSection footer={meters?.heard}>
              <NoteRow
                harness={payer.mark === PAYER_MARK.PLAN ? provider : undefined}
                symbol={payer.mark === PAYER_MARK.MAC ? GLYPH.MAC : GLYPH.KEY}
                words={payer.whose}
              />
              {meters?.rows.map((row) => (
                <MeterRow
                  key={row.label}
                  label={row.label}
                  value={percentWords(row.usedPercent)}
                  share={row.usedPercent / 100}
                  full={row.full === true}
                  line={
                    row.resetsAt === undefined
                      ? undefined
                      : `Resets ${untilText(row.resetsAt, now)}`
                  }
                />
              ))}
            </ListSection>
          )}
          {!unread ? null : read?.failed === true ? (
            <ReadFailedSection words={readFailedWords(READING)} onRetry={retry} />
          ) : (
            <ListSection>
              <LoadingRow words={loadingWords(READING)} />
            </ListSection>
          )}
          {payer?.cost === undefined && context === undefined ? null : (
            <ListSection>
              {payer?.cost === undefined ? null : (
                <ValueRow label={USAGE_WORDS.MANAGER_COST} value={payer.cost} />
              )}
              {context === undefined ? null : (
                <ValueRow label={contextFullLine(context)} value={contextTotalLine(context)} />
              )}
            </ListSection>
          )}
        </SettingsForm>
      </Screen>
    </>
  );
}
