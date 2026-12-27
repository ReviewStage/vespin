import {
  CUSTOM_MCP_WORDS,
  type CustomMcpServer,
  serverState,
} from "@repo/features/custom-mcp-form";
import { CUSTOM_MCP_STATUS, type CustomMcpServersAnswer } from "@repo/features/custom-mcp-wire";
import { loadingWords } from "@repo/features/words";
import { ConnectionRow, GLYPH } from "@repo/ui-native";
import { useRouter } from "expo-router";
import { SETTINGS_ROUTE } from "../settings-button.js";
import { ReadSection, type SectionRead } from "../variables-section.js";

export const READING_SERVERS = loadingWords(CUSTOM_MCP_WORDS.READING);

function serverWords(server: CustomMcpServer) {
  const state = serverState(server);

  return server.status === CUSTOM_MCP_STATUS.EXPIRED
    ? { lines: [{ text: server.url }], warning: state }
    : { lines: [{ text: `${server.url} · ${state}` }] };
}

export function CustomMcpSection({ read }: { readonly read: SectionRead<CustomMcpServersAnswer> }) {
  const router = useRouter();

  const open = (server?: string) =>
    router.push({
      pathname: SETTINGS_ROUTE.CUSTOM_MCP_SERVER,
      params: server === undefined ? {} : { server },
    });

  return (
    <ReadSection
      title={CUSTOM_MCP_WORDS.SECTION}
      read={read}
      reading={READING_SERVERS}
      failed={CUSTOM_MCP_WORDS.READ_FAILED}
      footer={({ servers }) => (servers.length === 0 ? CUSTOM_MCP_WORDS.NONE : undefined)}
      add={{
        label: CUSTOM_MCP_WORDS.ADD,
        acts: [{ label: CUSTOM_MCP_WORDS.ADD, symbol: GLYPH.ADD, onPress: () => open() }],
      }}
      rows={({ servers }) =>
        servers.map((server) => (
          <ConnectionRow
            key={server.name}
            name={server.name}
            symbol={GLYPH.MCP_SERVER}
            {...serverWords(server)}
            onOpen={() => open(server.name)}
          />
        ))
      }
    />
  );
}
