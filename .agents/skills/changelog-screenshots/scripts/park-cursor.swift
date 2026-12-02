import CoreGraphics

let bounds = CGDisplayBounds(CGMainDisplayID())
let spot = CGPoint(x: bounds.midX, y: bounds.minY + 1)
CGWarpMouseCursorPosition(spot)
CGEvent(mouseEventSource: nil, mouseType: .mouseMoved, mouseCursorPosition: spot, mouseButton: .left)?.post(tap: .cghidEventTap)
