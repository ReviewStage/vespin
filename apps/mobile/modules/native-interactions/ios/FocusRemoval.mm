#import <ExpoModulesCore/ExpoFabricViewObjC.h>
#import <React/RCTMountingTransactionObserving.h>

using namespace facebook::react;

// A focused field React removes resigns as it leaves, and the keyboard's hide lays out the window at
// once. A SwiftUI `List` already told to delete the field's row then finds the field still first
// responder, and UIKit throws. So the field lets go before React's changes, while its row stands.
//
// React asks the class it registers for a view whether to call this. For an Expo view that is one
// Expo makes at runtime from `ExpoFabricView`, never the view's own class, so the base class observes.
@interface ExpoFabricViewObjC (VespinFocusRemoval) <RCTMountingTransactionObserving>
@end

static __weak UIView *focusedField;

@implementation ExpoFabricViewObjC (VespinFocusRemoval)

+ (void)load
{
  for (NSNotificationName began in @[ UITextFieldTextDidBeginEditingNotification, UITextViewTextDidBeginEditingNotification ]) {
    [NSNotificationCenter.defaultCenter addObserverForName:began
                                                    object:nil
                                                     queue:nil
                                                usingBlock:^(NSNotification *note) {
                                                  focusedField = note.object;
                                                }];
  }
}

- (void)mountingTransactionWillMount:(const MountingTransaction &)transaction
                withSurfaceTelemetry:(const SurfaceTelemetry &)surfaceTelemetry
{
  UIView *field = focusedField;
  if (!field.isFirstResponder || ![field isDescendantOfView:self]) return;

  for (const auto &mutation : transaction.getMutations()) {
    if (mutation.type == ShadowViewMutation::Remove && mutation.oldChildShadowView.tag == self.tag) {
      [field resignFirstResponder];
      return;
    }
  }
}

@end
