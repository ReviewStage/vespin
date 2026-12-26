import {
  COPY_CHIP_LOOK,
  COPY_LOOK,
  CopyButton,
  GAP,
  GlyphSlot,
  Inline,
  SettingsRowValue,
  SettingsSection,
  Stack,
  Switch,
  TEXT_FONT,
  TEXT_TONE,
  Text,
  Tooltip,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import {
  type ComponentProps,
  createContext,
  type ReactNode,
  useContext,
  useMemo,
  useState,
} from "react";
import { copyThroughShell } from "../copy-feedback.js";
import { MenuRow } from "../settings/menu-row.js";

const SHOW_VALUES = "Show values";

const MASKED_VALUE = "••••••••";

interface ValuesShown {
  readonly showValues: boolean;
  readonly setShowValues: (show: boolean) => void;
}

const ValuesShownContext = createContext<ValuesShown>({
  showValues: false,
  setShowValues: () => undefined,
});

export function EnvironmentVariables({ children }: { children: ReactNode }): ReactNode {
  const [showValues, setShowValues] = useState(false);
  const shown = useMemo(() => ({ showValues, setShowValues }), [showValues]);

  return (
    <ValuesShownContext.Provider value={shown}>
      <Stack gap={GAP.CONTROL}>{children}</Stack>
    </ValuesShownContext.Provider>
  );
}

export function EnvironmentVariablesToggle(): ReactNode {
  const { showValues, setShowValues } = useContext(ValuesShownContext);

  return (
    <Inline gap={GAP.ICON} wrap={false}>
      <GlyphSlot>{showValues ? <GLYPH.SHOW /> : <GLYPH.HIDE />}</GlyphSlot>
      <Tooltip label={SHOW_VALUES} fixedCopy>
        <Switch label={SHOW_VALUES} checked={showValues} onChange={setShowValues} />
      </Tooltip>
    </Inline>
  );
}

export type EnvironmentVariablesContentProps = Pick<
  ComponentProps<typeof SettingsSection>,
  "empty" | "children"
>;

export function EnvironmentVariablesContent(props: EnvironmentVariablesContentProps): ReactNode {
  return <SettingsSection {...props} />;
}

function EnvironmentVariableName({ name }: { name: string }): ReactNode {
  return (
    <ReplayPrivate>
      <CopyButton
        look={COPY_LOOK.CHIP}
        face={COPY_CHIP_LOOK.TOOLBAR}
        flush
        lead={GLYPH.VARIABLE}
        text={name}
        what={`name ${name}`}
        copy={copyThroughShell}
      />
    </ReplayPrivate>
  );
}

function EnvironmentVariableValue({ value }: { value: string }): ReactNode {
  const { showValues } = useContext(ValuesShownContext);

  return (
    <SettingsRowValue>
      <ReplayPrivate>
        <Text
          as="span"
          font={TEXT_FONT.MONO}
          tone={showValues ? TEXT_TONE.DEFAULT : TEXT_TONE.MUTED}
        >
          {showValues ? value : MASKED_VALUE}
        </Text>
      </ReplayPrivate>
    </SettingsRowValue>
  );
}

export interface EnvironmentVariableProps {
  name: string;
  value: string | undefined;
  actions: ComponentProps<typeof MenuRow>["actions"];
  adornment?: ReactNode;
  description: ReactNode;
  landed: boolean;
}

export function EnvironmentVariable({
  name,
  value,
  actions,
  ...row
}: EnvironmentVariableProps): ReactNode {
  return (
    <MenuRow
      thing={name}
      actions={actions}
      row={{
        ...row,
        label: <EnvironmentVariableName name={name} />,
        control: value === undefined ? undefined : <EnvironmentVariableValue value={value} />,
      }}
    />
  );
}
