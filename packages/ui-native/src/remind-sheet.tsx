import {
  BottomSheet,
  DatePicker,
  Form,
  Group,
  Host,
  NavigationStack,
  Button as SwiftUIButton,
  Toolbar,
  ToolbarItem,
} from "@expo/ui/swift-ui";
import {
  background,
  datePickerStyle,
  listRowBackground,
  navigationBarTitleDisplayMode,
  navigationTitle,
  presentationBackground,
  presentationDetents,
  presentationDragIndicator,
  scrollContentBackground,
  tint,
} from "@expo/ui/swift-ui/modifiers";
import { REMIND_WORDS } from "@repo/features/inbox-remind-times";
import { useEffect, useState } from "react";
import { useColors } from "./tokens/colors.js";

const PICK_WORDS = { CANCEL: "Cancel", DONE: "Done" } as const;

type RemindPickSheetProps = {
  readonly presented: boolean;
  readonly pick: { readonly opensAt: number; readonly earliest: number };
  readonly onPick: (at: number) => void;
  readonly onDismiss: () => void;
};

export function RemindPickSheet({ presented, pick, onPick, onDismiss }: RemindPickSheetProps) {
  const colors = useColors(true);
  const [picked, setPicked] = useState(() => new Date(pick.opensAt));

  useEffect(() => {
    if (presented) setPicked(new Date(pick.opensAt));
  }, [presented, pick.opensAt]);

  return (
    <Host matchContents style={{ position: "absolute" }}>
      <BottomSheet
        isPresented={presented}
        onIsPresentedChange={(shown) => {
          if (!shown) onDismiss();
        }}
      >
        <Group
          modifiers={[
            presentationDetents(["large"]),
            presentationDragIndicator("visible"),
            presentationBackground(colors.GROUPED),
          ]}
        >
          <NavigationStack modifiers={[tint(colors.TEXT)]}>
            <Toolbar>
              <Form
                modifiers={[
                  scrollContentBackground("hidden"),
                  background(colors.GROUPED),
                  navigationTitle(REMIND_WORDS.REMIND_ME),
                  navigationBarTitleDisplayMode("inline"),
                ]}
              >
                <DatePicker
                  selection={picked}
                  range={{ start: new Date(pick.earliest) }}
                  displayedComponents={["date", "hourAndMinute"]}
                  onDateChange={setPicked}
                  modifiers={[
                    datePickerStyle("graphical"),
                    tint(colors.ACCENT),
                    listRowBackground(colors.RAISED),
                  ]}
                />
              </Form>
              <Toolbar.Content>
                <ToolbarItem placement="cancellationAction">
                  <SwiftUIButton label={PICK_WORDS.CANCEL} onPress={onDismiss} />
                </ToolbarItem>
                <ToolbarItem placement="confirmationAction">
                  <SwiftUIButton label={PICK_WORDS.DONE} onPress={() => onPick(picked.getTime())} />
                </ToolbarItem>
              </Toolbar.Content>
            </Toolbar>
          </NavigationStack>
        </Group>
      </BottomSheet>
    </Host>
  );
}
