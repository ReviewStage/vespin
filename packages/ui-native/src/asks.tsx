import {
  Alert,
  ConfirmationDialog,
  Host,
  Button as SwiftUIButton,
  TextField,
  useNativeState,
} from "@expo/ui/swift-ui";
import {
  autocorrectionDisabled,
  disabled,
  frame,
  keyboardType,
  textInputAutocapitalization,
} from "@expo/ui/swift-ui/modifiers";
import {
  type ReactElement,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { ActionSheetIOS, type ActionSheetIOSOptions, Alert as SystemAlert } from "react-native";
import { replayPrivate } from "./replay-private.js";
import { WORDS_KIND, type WordsKind } from "./system-asks.js";
import { Text } from "./text.js";
import { useWindowSizeClass } from "./use-window-size-class.js";
import { WINDOW_SIZE_CLASS } from "./window-size-class.js";

const CANCEL = { LABEL: "Cancel", ROLE: "cancel" } as const;

const DESTRUCTIVE_ROLE = "destructive";

const NO_SIZE = { position: "absolute" } as const;

const SHEET_BUTTON = { ACT: 0 } as const;

type ConfirmAskProps = {
  readonly title?: string | undefined;
  readonly message?: string | undefined;
  readonly act: string;
  readonly destructive?: boolean | undefined;
  readonly gate?: string | undefined;
  readonly gateKind?: WordsKind | undefined;
  readonly presented: boolean;
  readonly onAct: () => void;
  readonly onDismiss: () => void;
};

function HiddenTrigger(): ReactNode {
  return <Text modifiers={[frame({ width: 0, height: 0 })]}>{""}</Text>;
}

function GatedConfirm({
  title,
  message,
  act,
  destructive = false,
  gate,
  gateKind = WORDS_KIND.NAME,
  presented,
  onAct,
  onDismiss,
}: ConfirmAskProps) {
  const typed = useNativeState("");
  const [words, setWords] = useState("");
  useEffect(() => {
    if (!presented) return;
    typed.value = "";
    setWords("");
  }, [presented, typed]);
  const shut = gate !== undefined && words !== gate;

  return (
    <Host matchContents style={NO_SIZE}>
      <Alert
        title={title ?? ""}
        isPresented={presented}
        onIsPresentedChange={(shown) => {
          if (!shown) onDismiss();
        }}
      >
        <Alert.Trigger>
          <HiddenTrigger />
        </Alert.Trigger>
        <Alert.Actions>
          {gate === undefined ? null : (
            <TextField
              text={typed}
              placeholder={gate}
              onTextChange={setWords}
              modifiers={[
                replayPrivate(),
                ...(gateKind === WORDS_KIND.EMAIL ? [keyboardType("email-address")] : []),
                autocorrectionDisabled(),
                textInputAutocapitalization("never"),
              ]}
            />
          )}
          <SwiftUIButton label={CANCEL.LABEL} role={CANCEL.ROLE} onPress={onDismiss} />
          <SwiftUIButton
            label={act}
            role={destructive ? "destructive" : "default"}
            onPress={onAct}
            modifiers={[disabled(shut)]}
          />
        </Alert.Actions>
        {message === undefined ? null : (
          <Alert.Message>
            <Text>{message}</Text>
          </Alert.Message>
        )}
      </Alert>
    </Host>
  );
}

function SystemConfirm({
  title,
  message,
  act,
  destructive = false,
  presented,
  onAct,
  onDismiss,
  compact,
}: ConfirmAskProps & { readonly compact: boolean }) {
  const live = useRef({ onAct, onDismiss });
  useEffect(() => {
    live.current = { onAct, onDismiss };
  });
  const standing = useRef<symbol | undefined>(undefined);

  useLayoutEffect(() => {
    if (!presented) standing.current = undefined;

    return () => {
      standing.current = undefined;
    };
  }, [presented]);

  useEffect(() => {
    if (!presented || standing.current !== undefined) return;

    const raise = Symbol("raise");
    standing.current = raise;

    const answer = (picked: number | undefined) => {
      if (standing.current !== raise) return;

      const now = live.current;

      if (picked === SHEET_BUTTON.ACT) now.onAct();

      now.onDismiss();
    };

    if (compact) {
      const sheet: ActionSheetIOSOptions = {
        title,
        message,
        options: [act, CANCEL.LABEL],
        cancelButtonIndex: SHEET_BUTTON.ACT + 1,
        destructiveButtonIndex: destructive ? SHEET_BUTTON.ACT : [],
      };

      ActionSheetIOS.showActionSheetWithOptions(sheet, answer);

      return;
    }

    SystemAlert.alert(title ?? "", message, [
      { text: CANCEL.LABEL, style: CANCEL.ROLE, onPress: () => answer(undefined) },
      {
        text: act,
        style: destructive ? DESTRUCTIVE_ROLE : "default",
        isPreferred: true,
        onPress: () => answer(SHEET_BUTTON.ACT),
      },
    ]);
  }, [presented, compact, title, message, act, destructive]);

  return null;
}

export function ConfirmAsk(props: ConfirmAskProps) {
  const compact = useWindowSizeClass() === WINDOW_SIZE_CLASS.COMPACT;

  return props.gate === undefined ? (
    <SystemConfirm {...props} compact={compact} />
  ) : (
    <AskedGatedConfirm {...props} />
  );
}

function AskedGatedConfirm(props: ConfirmAskProps) {
  const [asked, setAsked] = useState(props.presented);

  if (props.presented && !asked) setAsked(true);

  return asked ? <GatedConfirm {...props} /> : null;
}

export interface RowQuestion {
  readonly title: string;
  readonly message?: string | undefined;
  readonly act: string;
  readonly destructive?: boolean | undefined;
  readonly presented: boolean;
  readonly onAct: () => void;
  readonly onDismiss: () => void;
}

export const QUIET_ROW_QUESTION: RowQuestion = {
  title: "",
  act: "",
  presented: false,
  onAct: () => undefined,
  onDismiss: () => undefined,
};

export interface RowAsker {
  readonly row: symbol;
}

export function useRowAsker(): RowAsker {
  const [asker] = useState<RowAsker>(() => ({ row: Symbol("row") }));

  return asker;
}

export function RowAsking({
  question,
  children,
}: {
  readonly question: RowQuestion;
  readonly children: ReactElement;
}): ReactElement {
  return (
    <ConfirmationDialog
      title={question.title}
      titleVisibility="visible"
      isPresented={question.presented}
      onIsPresentedChange={(shown) => {
        if (!shown) question.onDismiss();
      }}
    >
      <ConfirmationDialog.Trigger>{children}</ConfirmationDialog.Trigger>
      <ConfirmationDialog.Actions>
        <SwiftUIButton
          label={question.act}
          role={question.destructive === false ? "default" : DESTRUCTIVE_ROLE}
          onPress={question.onAct}
        />
        <SwiftUIButton label={CANCEL.LABEL} role={CANCEL.ROLE} onPress={question.onDismiss} />
      </ConfirmationDialog.Actions>
      {question.message === undefined ? null : (
        <ConfirmationDialog.Message>
          <Text>{question.message}</Text>
        </ConfirmationDialog.Message>
      )}
    </ConfirmationDialog>
  );
}
