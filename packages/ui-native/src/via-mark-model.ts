import { MODEL_PROVIDER, type ModelProvider } from "@repo/features/models-wire";
import { FIRST_PARTY_OAUTH_CLIENT_ID } from "@repo/features/oauth-client-ids";
import {
  CONNECT_AGENT,
  type ConnectAgent,
  connectAgentOf,
  WRITE_VIA_WORDS,
  type WriteVia,
  writeViaApp,
} from "@repo/features/write-via";
import { GLYPH, type Glyph } from "./glyph.js";
import { HARNESS_MARK_ASSET, HARNESS_MARK_TEMPLATE } from "./mark-look.js";
import { FILE_TYPE_ICONS_FOLDER, type FileType } from "./tokens/file-type-icons.js";

export const VIA_MARK = {
  ASSET: "asset",
  GLYPH: "glyph",
} as const;

export type ViaAppMark =
  | { readonly kind: typeof VIA_MARK.ASSET; readonly asset: string; readonly inked: boolean }
  | { readonly kind: typeof VIA_MARK.GLYPH; readonly glyph: Glyph };

export interface ViaLook {
  readonly app: string;
  readonly mark: ViaAppMark;
  readonly heard: string;
}

const harnessMark = (harness: ModelProvider): ViaAppMark => ({
  kind: VIA_MARK.ASSET,
  asset: HARNESS_MARK_ASSET[harness],
  inked: HARNESS_MARK_TEMPLATE[harness],
});

const VS_CODE_FILE_TYPE: FileType = "vscode";

export const APP_MARK: Readonly<Record<ConnectAgent, ViaAppMark>> = {
  [CONNECT_AGENT.CLAUDE_CODE]: harnessMark(MODEL_PROVIDER.ANTHROPIC),
  [CONNECT_AGENT.CODEX]: harnessMark(MODEL_PROVIDER.OPENAI),
  [CONNECT_AGENT.CURSOR]: harnessMark(MODEL_PROVIDER.CURSOR),
  [CONNECT_AGENT.CLAUDE]: harnessMark(MODEL_PROVIDER.ANTHROPIC),
  [CONNECT_AGENT.CHATGPT]: harnessMark(MODEL_PROVIDER.OPENAI),
  [CONNECT_AGENT.VS_CODE]: {
    kind: VIA_MARK.ASSET,
    asset: `${FILE_TYPE_ICONS_FOLDER}/${VS_CODE_FILE_TYPE}`,
    inked: false,
  },
  [CONNECT_AGENT.OTHER]: { kind: VIA_MARK.GLYPH, glyph: GLYPH.AGENT },
};

const CLI_MARK: ViaAppMark = { kind: VIA_MARK.GLYPH, glyph: GLYPH.TERMINAL };

function appMarkOf(name: string | undefined): ViaAppMark {
  return APP_MARK[connectAgentOf(name) ?? CONNECT_AGENT.OTHER];
}

export function viaLookOf(via: WriteVia): ViaLook {
  const app = writeViaApp(via);
  const cli = via.clientId === FIRST_PARTY_OAUTH_CLIENT_ID.CLI;

  return {
    app,
    mark: cli ? CLI_MARK : appMarkOf(via.name),
    heard: `${WRITE_VIA_WORDS.VIA} ${app}`,
  };
}
