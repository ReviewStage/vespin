#import <UIKit/UIKit.h>
#import <objc/runtime.h>

typedef id (*VespinAddObserver)(id, SEL, NSNotificationName, id, NSOperationQueue *, void (^)(NSNotification *));

static VespinAddObserver addObserverAsBuilt;

@interface VespinTextStorageObserverRemover : NSObject
- (instancetype)initWithObserver:(id)observer;
@end

@implementation VespinTextStorageObserverRemover {
  __weak id _observer;
}

- (instancetype)initWithObserver:(id)observer
{
  if ((self = [super init])) {
    _observer = observer;
  }
  return self;
}

- (void)dealloc
{
  id observer = _observer;
  if (observer != nil) {
    [NSNotificationCenter.defaultCenter removeObserver:observer];
  }
}

@end

static BOOL VespinObservesTextStorageEdits(NSNotificationCenter *center, NSNotificationName name, id object)
{
  return ([name isEqualToString:NSTextStorageDidProcessEditingNotification] ||
          [name isEqualToString:NSTextStorageWillProcessEditingNotification]) &&
      [object isKindOfClass:NSTextStorage.class] && center == NSNotificationCenter.defaultCenter;
}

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
  objc_setAssociatedObject(object, (__bridge const void *)remover, remover, OBJC_ASSOCIATION_RETAIN_NONATOMIC);
  return observer;
}

@interface VespinTextStorageObservers : NSObject
@end

@implementation VespinTextStorageObservers

+ (void)load
{
  Method method =
      class_getInstanceMethod(NSNotificationCenter.class, @selector(addObserverForName:object:queue:usingBlock:));
  addObserverAsBuilt = (VespinAddObserver)method_getImplementation(method);
  method_setImplementation(method, (IMP)VespinAddObserverRemovedWithStorage);
}

@end
