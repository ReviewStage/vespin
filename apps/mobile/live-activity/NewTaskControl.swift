import AppIntents
import SwiftUI
import WidgetKit

struct NewTaskControl: ControlWidget {
  static let kind = "dev.vespin.new-task"

  var body: some ControlWidgetConfiguration {
    StaticControlConfiguration(kind: Self.kind) {
      ControlWidgetButton(action: StartTaskIntent()) {
        Label("New Task", image: "SquarePen")
      }
    }
    .displayName("New Task")
    .description("Opens New task in Vespin.")
  }
}
