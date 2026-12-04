import AppIntents
import SwiftUI
import WidgetKit

struct MessageChiefControl: ControlWidget {
  static let kind = "dev.vespin.new-task"

  var body: some ControlWidgetConfiguration {
    StaticControlConfiguration(kind: Self.kind) {
      ControlWidgetButton(action: MessageChiefIntent()) {
        Label("Message Chief of Staff", image: "SquarePen")
      }
    }
    .displayName("Message Chief of Staff")
    .description("Opens your Chief of Staff's chat in Vespin.")
  }
}
