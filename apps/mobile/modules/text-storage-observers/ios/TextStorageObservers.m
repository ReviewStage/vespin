// TextStorageObservers.m -- removes each block observer of a text storage's edits as that storage is freed, so a text storage made later at its address never waits on a freed search field's main-queue observer.
//
// UIKit's search field observes its own text storage's
// `NSTextStorageDidProcessEditingNotification` on the main queue
// (`_UISearchBarTextFieldTokenCounter`, through
// `-addObserverForName:object:queue:usingBlock:`), filtered by that storage,
// and never removes the observer. NSNotificationCenter matches an
// observer's object by its address alone, so once the field and its
// storage are freed, a text storage made later at the same address matches
// it. React Native measures text on its JavaScript thread in a new text
// storage while it holds its text measure lock (`SimpleThreadSafeCache`),
// and a post from another thread that matches a main-queue observer waits
// until the main thread has run it (`-[NSOperation waitUntilFinished]`).
// Where the main thread is measuring text at that moment itself, in a
// synchronous commit such as react-native-screens' header makes as an iPad
// turns, it waits on that lock, and neither thread ever runs again: the app
// froze for good. See react/react-native#59613, and the screens fork that
// found UIKit's observer (pingdotgg/react-native-screens#3, `RNSSearchBar.mm`).
//
// An observer filtered on an object can never be meant for another object
// that comes to stand at its address, so each block observer of a text
// storage's edits is removed as that storage is freed, by an object the
// storage holds, which it releases before its memory can be reused. Every
// other registration passes straight through, untouched.
//
// Delete this module once React Native measures text outside its cache's
// lock (react/react-native#59614) in the version the app ships, or once
// UIKit removes its search field's observer with the field, whichever
// lands first.

#import <UIKit/UIKit.h>
#import <objc/runtime.h>

typedef id (*VespinAddObserver)(id, SEL, NSNotificationName, id, NSOperationQueue *, void (^)(NSNotification *));

/// NSNotificationCenter's own registration of a block observer, which the replacement registers through.
static VespinAddObserver addObserverAsBuilt;

/// Removes an observer from the default center as it is freed, along with the text storage that holds it.
@interface VespinTextStorageObserverRemover : NSObject
- (instancetype)initWithObserver:(id)observer;
@end

@implementation VespinTextStorageObserverRemover {
  // Note that the observer is held weakly and the storage not at all, so the remover keeps
  // nothing alive: the center holds the observer until it is removed, here or by its owner.
  __weak id _observer;
}

- (instancetype)initWithObserver:(id)observer
{
  if ((self = [super init])) {
    _observer = observer;
  }
  return self;
}

/// Note that this runs on whichever thread frees the storage, as removing an observer may.
- (void)dealloc
{
  id observer = _observer;
  if (observer != nil) {
    [NSNotificationCenter.defaultCenter removeObserver:observer];
  }
}

@end

/// Whether a block observer is one of a text storage's edits on the default center, which is the only center a text storage posts to.
static BOOL VespinObservesTextStorageEdits(NSNotificationCenter *center, NSNotificationName name, id object)
{
  // Note that the center is compared last, so a registration made while the default center is first being made never asks for it.
  return ([name isEqualToString:NSTextStorageDidProcessEditingNotification] ||
          [name isEqualToString:NSTextStorageWillProcessEditingNotification]) &&
      [object isKindOfClass:NSTextStorage.class] && center == NSNotificationCenter.defaultCenter;
}

/// Registers a block observer as NSNotificationCenter does, and has one of a text storage's edits removed as that storage is freed.
static id VespinAddObserverRemovedWithStorage(
    NSNotificationCenter *center,
    SEL selector,
    NSNotificationName name,
    id object,
    NSOperationQueue *queue,
    void (^block)(NSNotification *))
{
  id observer = addObserverAsBuilt(center, selector, name, object, queue, block);
  if (observer == nil || !VespinObservesTextStorageEdits(center, name, object)) {
    return observer;
  }
  VespinTextStorageObserverRemover *remover = [[VespinTextStorageObserverRemover alloc] initWithObserver:observer];
  // Note that each remover is its own key, so a storage observed more than once keeps a remover for each.
  objc_setAssociatedObject(object, (__bridge const void *)remover, remover, OBJC_ASSOCIATION_RETAIN_NONATOMIC);
  return observer;
}

/// Installs the replacement as the app's binary loads, before any search field is made.
@interface VespinTextStorageObservers : NSObject
@end

@implementation VespinTextStorageObservers

/// Note that NSNotificationCenter's own registration is kept before the replacement is installed, since another thread may register an observer as soon as the replacement stands.
+ (void)load
{
  Method method =
      class_getInstanceMethod(NSNotificationCenter.class, @selector(addObserverForName:object:queue:usingBlock:));
  addObserverAsBuilt = (VespinAddObserver)method_getImplementation(method);
  method_setImplementation(method, (IMP)VespinAddObserverRemovedWithStorage);
}

@end
