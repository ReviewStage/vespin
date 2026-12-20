#import <Foundation/Foundation.h>
#import <ReactAppDependencyProvider/RCTAppDependencyProvider.h>

static NSString *const FabricComponentsKey = @"VespinFabricComponents";

@interface ShareDependencyProvider : RCTAppDependencyProvider
@end

@implementation ShareDependencyProvider

- (NSDictionary<NSString *, Class<RCTComponentViewProtocol>> *)thirdPartyFabricComponents
{
  static NSDictionary<NSString *, Class<RCTComponentViewProtocol>> *components = nil;
  static dispatch_once_t once;

  dispatch_once(&once, ^{
    NSDictionary *named = [NSBundle.mainBundle objectForInfoDictionaryKey:FabricComponentsKey];
    NSMutableDictionary<NSString *, Class<RCTComponentViewProtocol>> *found = [NSMutableDictionary new];

    if ([named isKindOfClass:NSDictionary.class]) {
      for (NSString *component in named) {
        id className = named[component];
        Class view = [className isKindOfClass:NSString.class] ? NSClassFromString(className) : nil;

        if (view != nil) found[component] = view;
      }
    }

    components = found;
  });

  return components;
}

@end
