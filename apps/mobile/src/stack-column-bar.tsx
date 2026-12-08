import {
  BAR_TITLE,
  type BarAction,
  type BarFootItem,
  BarScopes,
  type ColumnBar,
  glyphSymbol,
  isBarMenu,
  type ListScopes,
  PATH_PART,
  StackBarMenu,
  useColors,
} from "@repo/ui-native";
import { Stack } from "expo-router";
import type { ReactElement } from "react";

export function stackAct(act: BarAction, tint: string): ReactElement {
  return (
    <Stack.Toolbar.Button
      key={act.label}
      {...(act.symbol === undefined ? {} : { icon: glyphSymbol(act.symbol) })}
      tintColor={tint}
      accessibilityLabel={act.label}
      disabled={act.disabled === true}
      onPress={act.onPress}
    >
      {act.label}
    </Stack.Toolbar.Button>
  );
}

function stackItem(item: BarFootItem, tint: string): ReactElement {
  return isBarMenu(item) ? (
    <Stack.Toolbar.View key={item.label}>
      <StackBarMenu menu={item} />
    </Stack.Toolbar.View>
  ) : (
    stackAct(item, tint)
  );
}

export function StackBarLead({ lead }: { readonly lead: readonly BarAction[] }) {
  const colors = useColors();

  if (lead.length === 0) return null;

  return (
    <Stack.Toolbar placement="left">{lead.map((act) => stackAct(act, colors.TEXT))}</Stack.Toolbar>
  );
}

export function StackColumnBar({
  bar,
  scopes,
}: {
  readonly bar: ColumnBar;
  readonly scopes?: ListScopes | undefined;
}) {
  const colors = useColors();
  const title = bar.path?.path.join(PATH_PART) ?? bar.title ?? "";
  const trailing = [...(bar.acts ?? [])].reverse();

  return (
    <>
      <Stack.Screen
        options={{
          headerShown: true,
          headerLargeTitleEnabled: false,
          title,
          headerTitleStyle:
            bar.path === undefined
              ? { ...BAR_TITLE.SCREEN, color: colors.TEXT }
              : { ...BAR_TITLE.PATH, color: colors.TEXT_MUTED },
        }}
      />
      <StackBarLead lead={bar.lead ?? []} />
      <Stack.Toolbar placement="right">
        {bar.menu === undefined ? null : (
          <Stack.Toolbar.View>
            <StackBarMenu menu={bar.menu} />
          </Stack.Toolbar.View>
        )}
        {bar.action === undefined ? null : stackAct(bar.action, colors.TEXT)}
        {trailing.map((item) => stackItem(item, colors.TEXT))}
        {scopes === undefined ? null : (
          <Stack.Toolbar.View hidesSharedBackground>
            <BarScopes label={scopes.label} scopes={scopes.scopes} />
          </Stack.Toolbar.View>
        )}
      </Stack.Toolbar>
    </>
  );
}
