import {
  addRefusal,
  CUSTOM_MCP_FIELD,
  CUSTOM_MCP_WORDS,
  type CustomMcpField,
  type CustomMcpForm,
  type CustomMcpServer,
  customMcpAddRequest,
  customMcpUpdateRequest,
  removeRefused,
  signInRefusal,
} from "@repo/features/custom-mcp-form";
import { CUSTOM_MCP_CALL_FAILURE } from "@repo/features/custom-mcp-view";
import type { CustomMcpAddFailure, CustomMcpServersAnswer } from "@repo/features/custom-mcp-wire";
import { INTEGRATION_ROW_WORDS } from "@repo/features/integration-settings-words";
import { ACT_KIND } from "@repo/host/acts";
import { BUZZ } from "@repo/ui-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useHostActs } from "../host/host-provider.js";
import type { InPlace } from "../refusal-place.js";
import { useWrite } from "../use-write.js";
import type { SectionRead } from "../variables-section.js";
import { useSignedInWorkspace } from "./signed-in-workspace.js";

const QUERY_ROOT = "custom-mcp-servers";

const SAVED_NOT_OPENED =
  "Your browser could not be opened to sign in. Open the server, then choose Sign in.";

class ServersUnread extends Error {}

function useServersKey() {
  const { accountId, workspaceId } = useSignedInWorkspace();

  return {
    inWorkspace: workspaceId === undefined ? undefined : { workspaceId },
    queryKey: [QUERY_ROOT, accountId, workspaceId] as const,
  };
}

export function useCustomMcpServers({
  readOnMount = false,
}: {
  readonly readOnMount?: boolean | undefined;
} = {}): SectionRead<CustomMcpServersAnswer> {
  const acts = useHostActs();
  const { inWorkspace, queryKey } = useServersKey();

  const read = useQuery({
    queryKey,
    queryFn: async () => {
      const answer = await acts[ACT_KIND.CUSTOM_MCP_SERVERS_READ]({ ...inWorkspace });

      if ("failure" in answer) throw new ServersUnread(answer.failure);

      return answer;
    },
    enabled: inWorkspace !== undefined,
    retry: false,
    refetchOnMount: readOnMount ? "always" : true,
    refetchOnWindowFocus: "always",
  });

  return {
    data: read.data,
    failed: read.data === undefined && read.isError && !read.isFetching,
    retry: () => void read.refetch(),
  };
}

type SaveAnswer =
  | { readonly servers: CustomMcpServersAnswer["servers"] }
  | { readonly reason: CustomMcpAddFailure }
  | { readonly failure: string };

type Answered = SaveAnswer | { readonly started: boolean };

function notOpened(answer: Answered | undefined): boolean {
  return (
    answer !== undefined &&
    "failure" in answer &&
    answer.failure === CUSTOM_MCP_CALL_FAILURE.NOT_OPENED
  );
}

interface PageExit {
  readonly release: () => void;
  readonly leave: () => void;
}

interface SaveSaying {
  readonly exit: PageExit;
  readonly refused: (
    field: CustomMcpField,
    ...said: Parameters<InPlace<SaveAnswer>>
  ) => ReturnType<InPlace>;
}

export function useCustomMcpWrites() {
  const acts = useHostActs();
  const write = useWrite();
  const client = useQueryClient();
  const { inWorkspace, queryKey } = useServersKey();
  const readAgain = () => client.invalidateQueries({ queryKey });

  const readThenLeave = async ({ release, leave }: PageExit) => {
    release();
    await readAgain();
    leave();
  };

  const saveOf = (form: CustomMcpForm, edited: CustomMcpServer | undefined) => {
    if (edited === undefined) {
      const request = customMcpAddRequest(form);

      return (
        request &&
        ((): Promise<SaveAnswer> =>
          acts[ACT_KIND.CUSTOM_MCP_SERVERS_ADD]({ ...request, ...inWorkspace }))
      );
    }

    const request = customMcpUpdateRequest(form, edited);

    return (
      request &&
      ((): Promise<SaveAnswer> =>
        acts[ACT_KIND.CUSTOM_MCP_SERVERS_UPDATE]({ ...request, ...inWorkspace }))
    );
  };

  const save = (
    form: CustomMcpForm,
    edited: CustomMcpServer | undefined,
    { exit, refused }: SaveSaying,
  ): Promise<boolean> | undefined => {
    const send = saveOf(form, edited);

    if (send === undefined) return undefined;

    const unanswered =
      edited === undefined ? CUSTOM_MCP_WORDS.UNANSWERED : CUSTOM_MCP_WORDS.EDIT_UNANSWERED;

    return write(
      () =>
        send().then(async (answer) => {
          if ("servers" in answer || notOpened(answer)) await readThenLeave(exit);

          return answer;
        }),
      {
        refused: (answer) => {
          if ("servers" in answer) return undefined;

          if ("reason" in answer) return addRefusal(answer.reason, form.auth).words;

          return notOpened(answer) ? SAVED_NOT_OPENED : unanswered;
        },
        unanswered,
        went: BUZZ.SUCCESS,
        inPlace: (words, noticed, failure) => {
          const { answer } = failure;

          if (notOpened(answer)) return false;

          const field =
            answer !== undefined && "reason" in answer
              ? addRefusal(answer.reason, form.auth).field
              : CUSTOM_MCP_FIELD.FORM;

          return refused(field, words, noticed, failure);
        },
      },
    );
  };

  const signIn = (name: string, inPlace: InPlace) =>
    write(
      () => acts[ACT_KIND.CUSTOM_MCP_SERVERS_SIGN_IN]({ name, ...inWorkspace }).finally(readAgain),
      {
        refused: (answer) => {
          if (notOpened(answer)) return INTEGRATION_ROW_WORDS.NOT_OPENED;

          if ("failure" in answer) return CUSTOM_MCP_WORDS.SIGN_IN_UNANSWERED;

          return answer.started ? undefined : signInRefusal(answer.reason);
        },
        unanswered: CUSTOM_MCP_WORDS.SIGN_IN_UNANSWERED,
        inPlace,
      },
    );

  const remove = (name: string, exit: PageExit, inPlace: InPlace) =>
    write(
      () =>
        acts[ACT_KIND.CUSTOM_MCP_SERVERS_REMOVE]({ name, ...inWorkspace }).then(async (answer) => {
          if (!("failure" in answer)) await readThenLeave(exit);

          return answer;
        }),
      {
        refused: (answer) => ("failure" in answer ? removeRefused(name) : undefined),
        unanswered: removeRefused(name),
        went: BUZZ.SUCCESS,
        inPlace,
      },
    );

  return {
    ready: (form: CustomMcpForm, edited: CustomMcpServer | undefined) =>
      saveOf(form, edited) !== undefined,
    save,
    signIn,
    remove,
  };
}
