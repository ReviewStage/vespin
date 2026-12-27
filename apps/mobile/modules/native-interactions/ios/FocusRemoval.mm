#import "FocusRemoval.h"

#import <React/RCTComponentViewFactory.h>
#import <React/RCTMountingTransactionObserving.h>
#import <React/RCTViewComponentView.h>
#import <react/renderer/components/view/ConcreteViewShadowNode.h>
#import <react/renderer/components/view/ViewEventEmitter.h>
#import <react/renderer/components/view/ViewProps.h>
#import <react/renderer/core/ConcreteComponentDescriptor.h>

#include <unordered_set>

using namespace facebook::react;

extern const char VespinFocusRemovalComponentName[] = "FocusRemoval";

class VespinFocusRemovalShadowNode final
    : public ConcreteViewShadowNode<VespinFocusRemovalComponentName, ViewProps, ViewEventEmitter> {
 public:
  using ConcreteViewShadowNode::ConcreteViewShadowNode;
};

static __weak UIView *focusedField;

// A focused field React removes resigns as it leaves, and the keyboard's hide lays out the window at
// once. A SwiftUI `List` already told to delete the field's row then finds the field still first
// responder, and UIKit throws. So the field lets go before React's changes, while its row stands.
//
// React tells only a mounted view of its own what it is about to change, so the app's root mounts one.
@interface VespinFocusRemovalView : RCTViewComponentView <RCTMountingTransactionObserving>
@end

@implementation VespinFocusRemovalView

+ (ComponentDescriptorProvider)componentDescriptorProvider
{
  return concreteComponentDescriptorProvider<ConcreteComponentDescriptor<VespinFocusRemovalShadowNode>>();
}

- (void)mountingTransactionWillMount:(const MountingTransaction &)transaction
                withSurfaceTelemetry:(const SurfaceTelemetry &)surfaceTelemetry
{
  UIView *field = focusedField;
  if (!field.isFirstResponder) return;

  std::unordered_set<Tag> holding;
  for (UIView *view = field; view != nil; view = view.superview) {
    if (view.tag != 0) holding.insert(static_cast<Tag>(view.tag));
  }

  for (const auto &mutation : transaction.getMutations()) {
    if (mutation.type == ShadowViewMutation::Remove && holding.contains(mutation.oldChildShadowView.tag)) {
      [field resignFirstResponder];
      return;
    }
  }
}

@end

@implementation VespinFocusRemoval

+ (void)start
{
  static dispatch_once_t once;
  dispatch_once(&once, ^{
    [[RCTComponentViewFactory currentComponentViewFactory] registerComponentViewClass:VespinFocusRemovalView.class];

    for (NSNotificationName began in
         @[ UITextFieldTextDidBeginEditingNotification, UITextViewTextDidBeginEditingNotification ]) {
      [NSNotificationCenter.defaultCenter addObserverForName:began
                                                      object:nil
                                                       queue:nil
                                                  usingBlock:^(NSNotification *note) {
                                                    focusedField = note.object;
                                                  }];
    }
  });
}

@end
