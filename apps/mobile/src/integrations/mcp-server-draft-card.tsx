import { draftedServerCard } from "@repo/features/custom-mcp-form";
import type { DraftedMcpServer } from "@repo/features/tool-call-model";
import { GLYPH, SetupCard } from "@repo/ui-native";
import { useRouter } from "expo-router";
import type { ReactNode } from "react";
import { SETTINGS_ROUTE } from "../settings-button.js";
import { useCustomMcpServers } from "./use-custom-mcp-servers.js";

function McpServerDraftCard({ draft }: { readonly draft: DraftedMcpServer }) {
  const router = useRouter();
  const read = useCustomMcpServers({ readOnMount: true });
  const card = draftedServerCard(draft, { servers: read.data?.servers, failed: read.failed });

  return (
    <SetupCard
      mark={{ glyph: GLYPH.MCP_SERVER }}
      title={card.title}
      lines={[{ text: card.detail }]}
      settled={card.settled}
      act={
        card.act === undefined
          ? undefined
          : {
              label: card.act,
              primary: true,
              onPress: () =>
                router.push({
                  pathname: SETTINGS_ROUTE.CUSTOM_MCP_SERVER,
                  params: { server: draft.name },
                }),
            }
      }
    />
  );
}

export function drawMcpServerDraft(draft: DraftedMcpServer): ReactNode {
  return <McpServerDraftCard draft={draft} />;
}
