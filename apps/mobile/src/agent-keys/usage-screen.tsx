import {
  CREDENTIAL_WORDS,
  type CredentialProvider,
  HARNESS_INFO,
  plansOf,
} from "@repo/features/agent-credentials-model";
import { planUsageMeters } from "@repo/features/plan-usage-model";
import {
  planNamesOf,
  readsPlanUsage,
  type SubscriptionKeySummary,
} from "@repo/features/provider-key-wire";
import { outOfRoomWords, planInUse } from "@repo/features/provider-room-model";
import {
  type StoredUsagePreferences,
  USAGE_DISPLAY_MODE_LABEL,
  USAGE_DISPLAY_MODE_LIST,
  type UsageDisplay,
  usageDisplay,
  usagePinToggled,
  usageProviderMoved,
} from "@repo/features/usage-display";
import { loadingWords, MOVE_WORDS } from "@repo/features/words";
import { ACT_KIND } from "@repo/host/acts";
import type { AppProviderKeyList, AppSending } from "@repo/host/app-state";
import { APP_SETTING_SCHEMA, type AppSettingField, settingLabel } from "@repo/settings";
import { PLANS_AND_KEYS_TITLE } from "@repo/settings/settings-views";
import {
  ConnectionRow,
  FORM_SPACING,
  footerToneOf,
  GLYPH,
  type Glyph,
  ListSection,
  LoadingRow,
  MenuPickRow,
  type MenuRowAct,
  PUSH_ROW_GOES,
  PushRow,
  rejectionWords,
  SCREEN_GROUND,
  Screen,
  SettingsForm,
  ToggleRow,
  useMinute,
} from "@repo/ui-native";
import { actionRefused } from "@repo/wire";
import { useRouter } from "expo-router";
import { useState } from "react";
import { useHostActs } from "../host/host-provider.js";
import { PlanMeterRows } from "../plan-meter-rows.js";
import { SETTINGS_ROUTE } from "../settings-button.js";
import { useStoredUsage, useUsageDisplayMode, useUsageOnHome } from "../usage-preferences.js";
import { refusalOf, useLatestWrites, useWrite, WRITE_SUBJECT } from "../use-write.js";
import { KeysRead, usePlanUsageRead } from "./agent-keys.js";
import { USAGE_SCREEN_WORDS } from "./usage-screen-words.js";

const FIELD = {
  ON_HOME: APP_SETTING_SCHEMA.usageInSidebar.field,
  MODE: APP_SETTING_SCHEMA.usageDisplayMode.field,
  PINS: APP_SETTING_SCHEMA.pinnedUsageWindows.field,
  ORDER: APP_SETTING_SCHEMA.usageProviderOrder.field,
} as const satisfies Record<string, AppSettingField>;

const PIN_WORDS = { PIN: "Pin", UNPIN: "Unpin" } as const;

const MODE_OPTIONS = USAGE_DISPLAY_MODE_LIST.map((mode) => ({
  id: mode,
  label: USAGE_DISPLAY_MODE_LABEL[mode],
}));

function DisplaySection() {
  const acts = useHostActs();
  const write = useWrite();
  const writes = useLatestWrites<string, string>(rejectionWords);
  const [round, setRound] = useState(0);
  const onHome = useUsageOnHome();
  const mode = useUsageDisplayMode();
  const refusal = writes.said.length === 0 ? undefined : writes.said.join(" ");

  const store = (field: typeof FIELD.ON_HOME | typeof FIELD.MODE, value: string | boolean) =>
    void writes
      .run(field, String(value), () =>
        refusalOf(write, () => acts[ACT_KIND.SETTING_UPDATE]({ field, value }), actionRefused),
      )
      .then((landed) => {
        if (!landed) setRound((was) => was + 1);
      });

  return (
    <ListSection footer={refusal} footerTone={footerToneOf(refusal)}>
      <ToggleRow
        key={`home-${round}`}
        label={USAGE_SCREEN_WORDS.SHOW_ON_HOME}
        on={onHome}
        onChange={(on) => store(FIELD.ON_HOME, on)}
        testId="usage-on-home"
      />
      <MenuPickRow
        key={`mode-${round}`}
        label={settingLabel(FIELD.MODE) ?? ""}
        options={MODE_OPTIONS}
        picked={mode}
        onPick={(picked) => {
          if (picked !== writes.newest(FIELD.MODE, mode)) store(FIELD.MODE, picked);
        }}
      />
    </ListSection>
  );
}

function PlanLimitsSection({
  provider,
  plan,
  name,
  windows,
  moves,
  onPin,
}: {
  readonly provider: CredentialProvider;
  readonly plan: AppSending<SubscriptionKeySummary>;
  readonly name: string;
  readonly windows: UsageDisplay["windows"];
  readonly moves: readonly MenuRowAct[];
  readonly onPin: (id: string) => void;
}) {
  const now = useMinute();
  const usage = usePlanUsageRead(plan);
  const status = outOfRoomWords(plan, now);

  const heard = usage.busy
    ? CREDENTIAL_WORDS.REFRESHING_USAGE
    : planUsageMeters(plan, now)?.updated;

  const refusal = usage.busy ? undefined : usage.refusal;

  const menu: readonly MenuRowAct[] = [
    ...(readsPlanUsage(plan.kind) && !usage.busy
      ? [{ label: CREDENTIAL_WORDS.REFRESH_USAGE, symbol: GLYPH.USAGE, onPress: usage.refresh }]
      : []),
    ...moves,
  ];

  return (
    <ListSection
      title={HARNESS_INFO[provider].name}
      footer={refusal}
      footerTone={footerToneOf(refusal)}
    >
      <ConnectionRow
        harness={provider}
        name={name}
        lines={[status, heard].flatMap((text) => (text === undefined ? [] : [{ text }]))}
        menu={menu}
      />
      {windows.length === 0 && usage.pending ? (
        <LoadingRow words={loadingWords("plan usage")} carded />
      ) : (
        <PlanMeterRows
          rows={windows.map(({ id, pinned, row }) => ({
            ...row,
            pin: {
              on: pinned,
              label: `${pinned ? PIN_WORDS.UNPIN : PIN_WORDS.PIN} ${row.label}`,
              onPress: () => onPin(id),
              testId: `usage-pin-${id}`,
            },
          }))}
          now={now}
        />
      )}
    </ListSection>
  );
}

function PlanLimitsSections({
  answer,
  stored,
}: {
  readonly answer: AppProviderKeyList;
  readonly stored: StoredUsagePreferences;
}) {
  const router = useRouter();
  const acts = useHostActs();
  const write = useWrite();
  const writes = useLatestWrites<true, string | undefined>(() => true);
  const now = useMinute();
  const display = usageDisplay(answer, stored, now);

  const shown = display.providers.flatMap((provider) => {
    const plan = planInUse(answer, provider, now);

    return plan === undefined ? [] : [{ provider, plan }];
  });

  const store = (field: typeof FIELD.PINS | typeof FIELD.ORDER, value: string | undefined) => {
    if (value === undefined) return;

    void writes.run(field, value, () =>
      write(() => acts[ACT_KIND.SETTING_UPDATE]({ field, value }), {
        refused: actionRefused,
        retry: true,
        subject: { kind: WRITE_SUBJECT.SETTING, id: field },
      }).then((landed) => (landed ? undefined : true)),
    );
  };

  const newestPins = () => writes.newest(FIELD.PINS, stored.pinnedUsageWindows);

  const newestDisplay = () =>
    usageDisplay(
      answer,
      { ...stored, usageProviderOrder: writes.newest(FIELD.ORDER, stored.usageProviderOrder) },
      now,
    );

  const moveAct = (
    provider: CredentialProvider,
    by: number,
    label: string,
    symbol: Glyph,
  ): MenuRowAct => ({
    label,
    symbol,
    onPress: () => {
      const newest = newestDisplay();
      const drawn = newest.providers.filter((each) => shown.some((one) => one.provider === each));
      const from = drawn.indexOf(provider);

      store(FIELD.ORDER, usageProviderMoved(newest, drawn, from, from + by));
    },
  });

  if (shown.length === 0) {
    return (
      <ListSection>
        <PushRow
          label={PLANS_AND_KEYS_TITLE}
          goes={PUSH_ROW_GOES.PAGE}
          onPress={() => router.push(SETTINGS_ROUTE.PLANS_AND_KEYS)}
        />
      </ListSection>
    );
  }

  return shown.map(({ provider, plan }, at) => (
    <PlanLimitsSection
      key={plan.id}
      provider={provider}
      plan={plan}
      name={
        planNamesOf(provider, plansOf(answer, provider)).get(plan.id) ?? HARNESS_INFO[provider].name
      }
      windows={display.windows.filter(({ planId }) => planId === plan.id)}
      moves={[
        ...(at === 0 ? [] : [moveAct(provider, -1, MOVE_WORDS.UP, GLYPH.MOVE_UP)]),
        ...(at === shown.length - 1
          ? []
          : [moveAct(provider, 1, MOVE_WORDS.DOWN, GLYPH.MOVE_DOWN)]),
      ]}
      onPin={(id) =>
        store(
          FIELD.PINS,
          usagePinToggled(display, { ...stored, pinnedUsageWindows: newestPins() }, id),
        )
      }
    />
  ));
}

export function UsageScreen() {
  const stored = useStoredUsage();

  return (
    <Screen ground={SCREEN_GROUND.GROUPED}>
      <SettingsForm spacing={FORM_SPACING.COMPACT}>
        {stored === undefined ? (
          <ListSection>
            <LoadingRow words={loadingWords("your settings")} />
          </ListSection>
        ) : (
          <>
            <DisplaySection />
            <KeysRead>
              {(answer) => <PlanLimitsSections answer={answer} stored={stored} />}
            </KeysRead>
          </>
        )}
      </SettingsForm>
    </Screen>
  );
}
