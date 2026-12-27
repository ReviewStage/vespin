#import <UIKit/UIKit.h>
#import <objc/runtime.h>

typedef void (*VespinDrawBackground)(NSLayoutManager *, SEL, NSRange, CGPoint);

static VespinDrawBackground drawBackgroundAsBuilt;

static NSString *const VespinCodeFamily = @"Geist Mono";
static const unichar VespinCodePad = 0x00A0;
static const unichar VespinMayBreak = 0x200B;
static const CGFloat VespinCodeAcross = 2;
static const CGFloat VespinCodeOver = 0.22;
static const CGFloat VespinCodeUnder = 0.25;
static const CGFloat VespinCodeCorner = 0.3;

static UIFont *VespinCodeFont(NSTextStorage *storage, NSUInteger at)
{
  UIFont *font = [storage attribute:NSFontAttributeName atIndex:at effectiveRange:nil];
  return [font.familyName isEqualToString:VespinCodeFamily] ? font : nil;
}

static BOOL VespinHoldsCode(NSTextStorage *storage, NSRange characters)
{
  __block BOOL holds = NO;
  [storage enumerateAttribute:NSBackgroundColorAttributeName
                      inRange:characters
                      options:0
                   usingBlock:^(UIColor *color, NSRange range, BOOL *stop) {
                     if (color != nil && VespinCodeFont(storage, range.location) != nil) {
                       holds = YES;
                       *stop = YES;
                     }
                   }];
  return holds;
}

static void VespinFillCode(
    NSLayoutManager *manager,
    NSTextStorage *storage,
    UIFont *font,
    UIColor *color,
    NSRange code,
    CGPoint origin)
{
  NSString *words = storage.string;
  NSRange codeGlyphs = [manager glyphRangeForCharacterRange:code actualCharacterRange:nil];

  [manager
      enumerateLineFragmentsForGlyphRange:codeGlyphs
                               usingBlock:^(
                                   CGRect line,
                                   __unused CGRect used,
                                   NSTextContainer *container,
                                   NSRange lineGlyphs,
                                   __unused BOOL *stop) {
                                 NSRange part = [manager
                                     characterRangeForGlyphRange:NSIntersectionRange(codeGlyphs, lineGlyphs)
                                                actualGlyphRange:nil];
                                 while (part.length > 0) {
                                   unichar last = [words characterAtIndex:NSMaxRange(part) - 1];
                                   if (last != ' ' && last != VespinMayBreak) {
                                     break;
                                   }
                                   part.length -= 1;
                                 }
                                 if (part.length == 0) {
                                   return;
                                 }

                                 NSRange glyphs = [manager glyphRangeForCharacterRange:part actualCharacterRange:nil];
                                 __block CGRect bounds = CGRectNull;
                                 [manager enumerateEnclosingRectsForGlyphRange:glyphs
                                                      withinSelectedGlyphRange:NSMakeRange(NSNotFound, 0)
                                                               inTextContainer:container
                                                                    usingBlock:^(CGRect rect, __unused BOOL *end) {
                                                                      bounds = CGRectUnion(bounds, rect);
                                                                    }];
                                 BOOL padsStart = [words characterAtIndex:part.location] == VespinCodePad;
                                 BOOL padsEnd = [words characterAtIndex:NSMaxRange(part) - 1] == VespinCodePad;
                                 CGFloat left = MAX(0, CGRectGetMinX(bounds) - (padsStart ? 0 : VespinCodeAcross));
                                 CGFloat right = MIN(
                                     container.size.width, CGRectGetMaxX(bounds) + (padsEnd ? 0 : VespinCodeAcross));
                                 CGFloat baseline =
                                     CGRectGetMinY(line) + [manager locationForGlyphAtIndex:glyphs.location].y;
                                 CGFloat top = baseline - font.capHeight - font.pointSize * VespinCodeOver;
                                 CGFloat bottom = baseline + font.pointSize * VespinCodeUnder;

                                 CGRect box = CGRectMake(origin.x + left, origin.y + top, right - left, bottom - top);
                                 [color setFill];
                                 [[UIBezierPath bezierPathWithRoundedRect:box
                                                             cornerRadius:font.pointSize * VespinCodeCorner] fill];
                               }];
}

static void VespinDrawBackgroundRoundingCode(NSLayoutManager *manager, SEL selector, NSRange glyphs, CGPoint origin)
{
  NSTextStorage *storage = manager.textStorage;
  NSRange characters = [manager characterRangeForGlyphRange:glyphs actualGlyphRange:nil];
  if (!VespinHoldsCode(storage, characters)) {
    drawBackgroundAsBuilt(manager, selector, glyphs, origin);
    return;
  }

  [storage enumerateAttribute:NSBackgroundColorAttributeName
                      inRange:characters
                      options:0
                   usingBlock:^(UIColor *color, NSRange range, __unused BOOL *stop) {
                     UIFont *font = [storage attribute:NSFontAttributeName atIndex:range.location effectiveRange:nil];
                     if (color != nil && font != nil) {
                       VespinFillCode(manager, storage, font, color, range, origin);
                     }
                   }];
}

@interface VespinInlineCode : NSObject
@end

@implementation VespinInlineCode

+ (void)load
{
  Method method = class_getInstanceMethod(NSLayoutManager.class, @selector(drawBackgroundForGlyphRange:atPoint:));
  drawBackgroundAsBuilt = (VespinDrawBackground)method_getImplementation(method);
  method_setImplementation(method, (IMP)VespinDrawBackgroundRoundingCode);
}

@end
