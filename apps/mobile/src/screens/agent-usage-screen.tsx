import { USAGE_WORDS } from "@repo/features/agent-usage-model";
import { loadingWords, readFailedWords } from "@repo/features/words";
import {
  ContextRows,
  FORM_SPACING,
  ListSection,
  LoadingRow,
  ModelCostRow,
  NO_GROUND,
  ReadFailedSection,
  ROW_GROUND,
  Screen,
  SettingsForm,
  useMinute,
  ValueRow,
} from "@repo/ui-native";
import { useState } from "react";
import { useHandedAgent } from "../agents/handed-agent.js";
import {
  UsageCredentialSections,
  useFreshKeys,
  useOpenPlansAndKeys,
} from "../agents/model-plan.js";
import { useAgentTranscript, useShownAgent, useTranscriptRetry } from "../agents/use-agent.js";
import { useAgentModelPick } from "../agents/use-agent-model.js";
import { useAgentUsage } from "../agents/use-agent-usage.js";
import { useCloseSheet } from "../close-sheet.js";
import { SheetBar } from "../sheet-bar.js";
import { useSheetAtHalf } from "../sheet-stack.js";

const READING = "this Manager's usage";

export function ManagerUsageScreen({ agentId }: { readonly agentId: string }) {
  const [contextOpen, setContextOpen] = useState(false);
  const half = useSheetAtHalf();
  const leave = useCloseSheet();
  const now = useMinute();
  const handed = useHandedAgent(agentId);
  const agent = useShownAgent(agentId) ?? handed;
  const connect = useOpenPlansAndKeys(agent?.workspaceId);
  const read = useAgentTranscript(agentId);
  const retry = useTranscriptRetry(agentId);
  const unread = read?.rows?.word === undefined;
  const { context, cost } = useAgentUsage(agentId, agent) ?? {};
  const { paying, models } = useAgentModelPick(agentId, agent);
  useFreshKeys(paying.own, agent?.workspaceId);

  return (
    <>
      <SheetBar title={USAGE_WORDS.USAGE} ground={half ? NO_GROUND : undefined} onCancel={leave} />
      <Screen clear={half}>
        <SettingsForm clear={half} spacing={FORM_SPACING.COMPACT} unfolded={contextOpen}>
          {!unread ? null : read?.failed === true ? (
            <ReadFailedSection words={readFailedWords(READING)} onRetry={retry} />
          ) : (
            <ListSection>
              <LoadingRow words={loadingWords(READING)} />
            </ListSection>
          )}
          {context === undefined ? null : (
            <ListSection>
              <ContextRows
                context={context}
                brief={agent?.brief}
                now={now}
                open={contextOpen}
                onToggle={() => setContextOpen(!contextOpen)}
              />
            </ListSection>
          )}
          {cost === undefined ? null : (
            <ListSection>
              <ValueRow ground={ROW_GROUND.SYSTEM} label={USAGE_WORDS.COST} value={cost.total} />
              {cost.models.map(({ key, ...line }) => (
                <ModelCostRow key={key} {...line} />
              ))}
            </ListSection>
          )}
          <UsageCredentialSections
            workspaceId={agent?.workspaceId}
            paying={paying}
            models={models}
            onConnect={connect}
          />
        </SettingsForm>
      </Screen>
    </>
  );
}
