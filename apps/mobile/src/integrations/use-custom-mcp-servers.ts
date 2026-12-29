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
import { LIVE_READ } from "@repo/features/live-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { BUZZ } from "@repo/ui-native";
import { useCallback } from "react";
import { useHostActs } from "../host/host-provider.js";
import { useLiveFollow } from "../host/live-follow.js";
import { useHeld } from "../host/use-held.js";
import { logRefused } from "../log-refused.js";
import type { InPlace } from "../refusal-place.js";
import { useWrite } from "../use-write.js";
import type { SectionRead } from "../variables-section.js";
import { heldSectionRead } from "../workspace-variables.js";
import { useSignedInWorkspace } from "./signed-in-workspace.js";

const SAVED_NOT_OPENED =
  "Your browser could not be opened to sign in. Open the server, then choose Sign in.";

function useInWorkspace(): { readonly workspaceId: string } | undefined {
  const { workspaceId } = useSignedInWorkspace();

  return workspaceId === undefined ? undefined : { workspaceId };
}

export function useCustomMcpServers(): SectionRead<CustomMcpServersAnswer> {
  const acts = useHostActs();
  const { workspaceId } = useSignedInWorkspace();

  useLiveFollow(workspaceId, (id) => acts[ACT_KIND.CUSTOM_MCP_SERVERS_FOLLOW]({ workspaceId: id }));

  const held = useHeld(
    useCallback(
      (state: AppStateSnapshot) =>
        workspaceId === undefined ? undefined : state[LIVE_READ.CUSTOM_MCP_SERVERS][workspaceId],
      [workspaceId],
    ),
  );

  return heldSectionRead(held, () => {
    if (workspaceId === undefined) return;
    acts[ACT_KIND.CUSTOM_MCP_SERVERS_RETRY]({ workspaceId }).catch(
      logRefused("Reading your MCP servers again"),
    );
  });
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
  const inWorkspace = useInWorkspace();

  const left = ({ release, leave }: PageExit) => {
    release();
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
        send().then((answer) => {
          if ("servers" in answer || notOpened(answer)) left(exit);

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
    write(() => acts[ACT_KIND.CUSTOM_MCP_SERVERS_SIGN_IN]({ name, ...inWorkspace }), {
      refused: (answer) => {
        if (notOpened(answer)) return INTEGRATION_ROW_WORDS.NOT_OPENED;

        if ("failure" in answer) return CUSTOM_MCP_WORDS.SIGN_IN_UNANSWERED;

        return answer.started ? undefined : signInRefusal(answer.reason);
      },
      unanswered: CUSTOM_MCP_WORDS.SIGN_IN_UNANSWERED,
      inPlace,
    });

  const remove = (name: string, exit: PageExit, inPlace: InPlace) =>
    write(
      () =>
        acts[ACT_KIND.CUSTOM_MCP_SERVERS_REMOVE]({ name, ...inWorkspace }).then((answer) => {
          if (!("failure" in answer)) left(exit);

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
