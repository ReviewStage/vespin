import { eslintCompatPlugin } from "@oxlint/plugins";

import { accountEndLoadedRule } from "./rules/account-end-loaded.ts";
import { agentBoxReadsAgentRule } from "./rules/agent-box-reads-agent.ts";
import { appStateThroughSliceRule } from "./rules/app-state-through-slice.ts";
import { archiveThroughAgentChangeRule } from "./rules/archive-through-agent-change.ts";
import { askBesideScreenRule } from "./rules/ask-beside-screen.ts";
import { asyncPressNeedsBusyRule } from "./rules/async-press-needs-busy.ts";
import { barItemTitledRule } from "./rules/bar-item-titled.ts";
import { endAnchoredRunInConversationRule } from "./rules/end-anchored-run-in-conversation.ts";
import { enforceDeleteWithWhereRule } from "./rules/enforce-delete-with-where.ts";
import { enforceUpdateWithWhereRule } from "./rules/enforce-update-with-where.ts";
import { entityChoiceThroughHelperRule } from "./rules/entity-choice-through-helper.ts";
import { githubThroughModuleRule } from "./rules/github-through-module.ts";
import { importBoundaryRule } from "./rules/import-boundary.ts";
import { liveQueryThroughWindowRule } from "./rules/live-query-through-window.ts";
import { nativeSizeOnScaleRule } from "./rules/native-size-on-scale.ts";
import { noArrayIsArrayRule } from "./rules/no-array-is-array.ts";
import { noAwaitBeforeNavRule } from "./rules/no-await-before-nav.ts";
import { noBrowserFormValidationRule } from "./rules/no-browser-form-validation.ts";
import { noCommentsRule } from "./rules/no-comments.ts";
import { noDirectViewStorageRule } from "./rules/no-direct-view-storage.ts";
import { noDocumentPressListenerRule } from "./rules/no-document-press-listener.ts";
import { noFocusedOrSkippedTestRule } from "./rules/no-focused-or-skipped-test.ts";
import { noFollowOutsideHostReadRule } from "./rules/no-follow-outside-host-read.ts";
import { noHandWrittenArrowKeysRule } from "./rules/no-hand-written-arrow-keys.ts";
import { noHandWrittenLiveRegionRule } from "./rules/no-hand-written-live-region.ts";
import { noHarnessNameRule } from "./rules/no-harness-name.ts";
import { noInlineHostInListRule } from "./rules/no-inline-host-in-list.ts";
import { noLucideOutsideDoorRule } from "./rules/no-lucide-outside-door.ts";
import { noNativeListBridgeRule } from "./rules/no-native-list-bridge.ts";
import { noNodeTestRule } from "./rules/no-node-test.ts";
import { noObjectKeysCastRule } from "./rules/no-object-keys-cast.ts";
import { noOpenPageFromButtonRule } from "./rules/no-open-page-from-button.ts";
import { noPlaceholderEllipsisRule } from "./rules/no-placeholder-ellipsis.ts";
import { noPositionalScopeRule } from "./rules/no-positional-scope.ts";
import { noProductNameRule } from "./rules/no-product-name.ts";
import { noQueryStatusGateRule } from "./rules/no-query-status-gate.ts";
import { noRawHeadingOutsideUiRule } from "./rules/no-raw-heading-outside-ui.ts";
import { noRawPressOutsideUiRule } from "./rules/no-raw-press-outside-ui.ts";
import { noRawPressOutsideUiNativeRule } from "./rules/no-raw-press-outside-ui-native.ts";
import { noReachHelperInLiveRule } from "./rules/no-reach-helper-in-live.ts";
import { noReducedMotionQueryRule } from "./rules/no-reduced-motion-query.ts";
import { noShadcnFocusRingRule } from "./rules/no-shadcn-focus-ring.ts";
import { noShortcutFlagRule } from "./rules/no-shortcut-flag.ts";
import { noSourceReadInTestRule } from "./rules/no-source-read-in-test.ts";
import { noUiOverlayOrDraftRule } from "./rules/no-ui-overlay-or-draft.ts";
import { noUnseededDetailReadRule } from "./rules/no-unseeded-detail-read.ts";
import { noWholeOnMoveRule } from "./rules/no-whole-on-move.ts";
import { oneMessageBodyRule } from "./rules/one-message-body.ts";
import { oneMessageBoxRule } from "./rules/one-message-box.ts";
import { overlayThroughHelperRule } from "./rules/overlay-through-helper.ts";
import { packageLayersRule } from "./rules/package-layers.ts";
import { providersFromOneListRule } from "./rules/providers-from-one-list.ts";
import { retiredRule } from "./rules/retired.ts";
import { rowBehaviorInRowRule } from "./rules/row-behavior-in-row.ts";
import { sandboxDeleteInOnePlaceRule } from "./rules/sandbox-delete-in-one-place.ts";
import { scrollNamesBarRule } from "./rules/scroll-names-bar.ts";
import { settingsRowEndRule } from "./rules/settings-row-end.ts";
import { settingsSectionDeclaredRule } from "./rules/settings-section-declared.ts";
import { skeletonThroughComponentsRule } from "./rules/skeleton-through-components.ts";
import { storeFailureLoggedRule } from "./rules/store-failure-logged.ts";
import { subscriptionSaysStartRule } from "./rules/subscription-says-start.ts";
import { uiDataThroughHostRule } from "./rules/ui-data-through-host.ts";
import { writeThroughMutationRule } from "./rules/write-through-mutation.ts";

const antiSlopPlugin = eslintCompatPlugin({
  meta: { name: "vespin" },
  rules: {
    "account-end-loaded": accountEndLoadedRule,
    "agent-box-reads-agent": agentBoxReadsAgentRule,
    "archive-through-agent-change": archiveThroughAgentChangeRule,
    "ask-beside-screen": askBesideScreenRule,
    "async-press-needs-busy": asyncPressNeedsBusyRule,
    "bar-item-titled": barItemTitledRule,
    "end-anchored-run-in-conversation": endAnchoredRunInConversationRule,
    "enforce-delete-with-where": enforceDeleteWithWhereRule,
    "entity-choice-through-helper": entityChoiceThroughHelperRule,
    "enforce-update-with-where": enforceUpdateWithWhereRule,
    "github-through-module": githubThroughModuleRule,
    "app-state-through-slice": appStateThroughSliceRule,
    "import-boundary": importBoundaryRule,
    "live-query-through-window": liveQueryThroughWindowRule,
    "native-size-on-scale": nativeSizeOnScaleRule,
    "no-array-is-array": noArrayIsArrayRule,
    "no-await-before-nav": noAwaitBeforeNavRule,
    "no-browser-form-validation": noBrowserFormValidationRule,
    "no-comments": noCommentsRule,
    "no-direct-view-storage": noDirectViewStorageRule,
    "no-document-press-listener": noDocumentPressListenerRule,
    "no-focused-or-skipped-test": noFocusedOrSkippedTestRule,
    "no-follow-outside-host-read": noFollowOutsideHostReadRule,
    "no-hand-written-arrow-keys": noHandWrittenArrowKeysRule,
    "no-hand-written-live-region": noHandWrittenLiveRegionRule,
    "no-harness-name": noHarnessNameRule,
    "no-inline-host-in-list": noInlineHostInListRule,
    "no-lucide-outside-door": noLucideOutsideDoorRule,
    "no-native-list-bridge": noNativeListBridgeRule,
    "no-node-test": noNodeTestRule,
    "no-object-keys-cast": noObjectKeysCastRule,
    "no-open-page-from-button": noOpenPageFromButtonRule,
    "no-placeholder-ellipsis": noPlaceholderEllipsisRule,
    "no-positional-scope": noPositionalScopeRule,
    "no-product-name": noProductNameRule,
    "no-raw-heading-outside-ui": noRawHeadingOutsideUiRule,
    "no-raw-press-outside-ui": noRawPressOutsideUiRule,
    "no-raw-press-outside-ui-native": noRawPressOutsideUiNativeRule,
    "no-reach-helper-in-live": noReachHelperInLiveRule,
    "no-reduced-motion-query": noReducedMotionQueryRule,
    "no-shadcn-focus-ring": noShadcnFocusRingRule,
    "no-shortcut-flag": noShortcutFlagRule,
    "no-source-read-in-test": noSourceReadInTestRule,
    "no-ui-overlay-or-draft": noUiOverlayOrDraftRule,
    "no-unseeded-detail-read": noUnseededDetailReadRule,
    "no-whole-on-move": noWholeOnMoveRule,
    "one-message-body": oneMessageBodyRule,
    "one-message-box": oneMessageBoxRule,
    retired: retiredRule,
    "no-query-status-gate": noQueryStatusGateRule,
    "overlay-through-helper": overlayThroughHelperRule,
    "package-layers": packageLayersRule,
    "providers-from-one-list": providersFromOneListRule,
    "row-behavior-in-row": rowBehaviorInRowRule,
    "sandbox-delete-in-one-place": sandboxDeleteInOnePlaceRule,
    "scroll-names-bar": scrollNamesBarRule,
    "settings-row-end": settingsRowEndRule,
    "settings-section-declared": settingsSectionDeclaredRule,
    "skeleton-through-components": skeletonThroughComponentsRule,
    "store-failure-logged": storeFailureLoggedRule,
    "subscription-says-start": subscriptionSaysStartRule,
    "ui-data-through-host": uiDataThroughHostRule,
    "write-through-mutation": writeThroughMutationRule,
  },
});

export default antiSlopPlugin;
