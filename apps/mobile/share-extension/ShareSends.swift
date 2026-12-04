// ShareSends.swift -- the share sheet's sends: each place ticked sent the write its own composer makes in the app (`@repo/features/ios-share-send`), through the service's own routes, under the access token read as the share is sent.
//
// A Manager is sent a chat message, an agent a message, an Inbox thread a
// reply, a task an agent started on it, and New task a task with its agent.
// Each place's write goes under a key minted once for it while the words
// stand, and New task's under the task id minted with them, so a write sent
// again, here or by the app from the kept draft, is that same write and never
// a second. Every place's write goes at once; one that is refused, or gets no
// answer in its time, is a place not reached. Nothing of a request or its
// answer is logged, since a request carries the token.

import Foundation

/// A picture a share sends: its name as its marker names it, and its JPEG.
struct SharePicture {
  let name: String
  let jpeg: Data
}

/// The task New task made, for its notification: its id, and its agent's where one started.
struct ShareStarted {
  let taskId: String
  let agentId: String?
}

/// What a share's sends came to: the places not reached, and the task New task made.
struct ShareSent {
  let failed: [String]
  let started: ShareStarted?
}

/// Where New task starts: its task's id, its workspace, and the repository it starts in.
struct ShareNewTask {
  let taskId: String
  let workspaceId: String
  let repository: String?
}

enum ShareSends {
  /// New task's place id, as the app's page names it (`SHARE_NEW_TASK_ID`).
  static let newTaskId = "new-task"
  /// How long a write is waited on, and how much longer each picture it carries adds.
  private static let limit: Duration = .seconds(20)
  private static let limitPerPicture: Duration = .seconds(10)
  /// The answer the service gives a key it already took (`HOSTED_API_ERROR.ALREADY_WRITTEN`), which means the write landed.
  private static let alreadyWritten = 409
  private static let session = URLSession(configuration: .ephemeral)

  /// Sends `text` and `pictures` to each place in `to`, each under its key in `keys`, under `token`, at once; what they came to.
  static func send(
    _ to: [String], places: [SharePlace], text: String, pictures: [SharePicture],
    keys: [String: String], newTask: ShareNewTask, service: ShareService, token: String
  ) async -> ShareSent {
    let requests: [(String, URLRequest)] = to.compactMap { id -> (String, URLRequest)? in
      guard let key = keys[id] else { return nil }
      if id == newTaskId { return (id, newTaskRequest(newTask, text, pictures, key, service, token)) }
      guard let place = places.first(where: { $0.id == id }),
        let request = placeRequest(place, text, pictures, key, service, token)
      else { return nil }
      return (id, request)
    }
    let wait = limit + limitPerPicture * pictures.count
    let answers = await withTaskGroup(of: (String, Answer).self) { group in
      for (id, request) in requests { group.addTask { (id, await answer(request, within: wait)) } }
      var answers: [String: Answer] = [:]
      for await (id, answer) in group { answers[id] = answer }
      return answers
    }
    let missing = to.filter { answers[$0] == nil }
    let failed = to.filter { id in
      guard let answer = answers[id] else { return false }
      return id == newTaskId ? !newTaskWent(answer) : !answer.went
    }
    return ShareSent(
      failed: failed + missing, started: answers[newTaskId].flatMap(started))
  }

  private struct Answer {
    let status: Int
    let body: Data?

    var went: Bool { (200..<300).contains(status) || status == ShareSends.alreadyWritten }
  }

  private static func answer(_ request: URLRequest, within wait: Duration) async -> Answer {
    await withTaskGroup(of: Answer.self) { group in
      group.addTask {
        guard let (data, response) = try? await session.data(for: request, delegate: NoRedirects()),
          let status = (response as? HTTPURLResponse)?.statusCode
        else { return Answer(status: 0, body: nil) }
        return Answer(status: status, body: data)
      }
      group.addTask {
        try? await Task.sleep(for: wait)
        return Answer(status: 0, body: nil)
      }
      let first = await group.next() ?? Answer(status: 0, body: nil)
      group.cancelAll()
      return first
    }
  }

  /// Whether New task's write took the share: its task was made, and no agent refused it, since New task's words go only to its agent.
  private static func newTaskWent(_ answer: Answer) -> Bool {
    guard (200..<300).contains(answer.status), let read = taskAnswer(answer), read["task"] != nil
    else { return false }
    return read["agentRefusal"] == nil
  }

  /// The answer to New task's write (`taskStartAnswerSchema`): the task made, its agent where one started, and why not where it was refused; read loosely, so a field a newer service adds is ignored.
  private static func taskAnswer(_ answer: Answer) -> [String: Any]? {
    guard let body = answer.body else { return nil }
    return (try? JSONSerialization.jsonObject(with: body)) as? [String: Any]
  }

  private static func started(_ answer: Answer) -> ShareStarted? {
    guard (200..<300).contains(answer.status), let read = taskAnswer(answer),
      let taskId = (read["task"] as? [String: Any])?["id"] as? String
    else { return nil }
    return ShareStarted(taskId: taskId, agentId: (read["agent"] as? [String: Any])?["id"] as? String)
  }

  private static func attachments(_ pictures: [SharePicture]) -> [[String: String]] {
    pictures.map { ["name": $0.name, "mediaType": "image/jpeg", "data": $0.jpeg.base64EncodedString()] }
  }

  private static func newTaskRequest(
    _ newTask: ShareNewTask, _ text: String, _ pictures: [SharePicture], _ key: String,
    _ service: ShareService, _ token: String
  ) -> URLRequest {
    var agent: [String: Any] = ["idempotencyKey": key]
    if text.isEmpty { agent["blank"] = true } else { agent["prompt"] = text }
    if !pictures.isEmpty { agent["attachments"] = attachments(pictures) }
    var body: [String: Any] = [
      "id": newTask.taskId, "workspaceId": newTask.workspaceId, "planning": false, "agent": agent,
    ]
    if let repository = newTask.repository { body["repository"] = repository }
    return request("/api/tasks", body, service, token)
  }

  private static func placeRequest(
    _ place: SharePlace, _ text: String, _ pictures: [SharePicture], _ key: String,
    _ service: ShareService, _ token: String
  ) -> URLRequest? {
    var message: [String: Any] = ["text": text, "clientKey": key]
    if !pictures.isEmpty { message["attachments"] = attachments(pictures) }
    switch place.kind {
    case .manager:
      return request("/api/agents/\(escaped(place.id))/chat-messages", message, service, token)
    case .agent:
      return request("/api/agents/\(escaped(place.id))/messages", message, service, token)
    case .thread:
      return request("/api/inbox/\(escaped(place.id))/messages", message, service, token)
    case .task:
      var start: [String: Any] = ["idempotencyKey": key]
      if text.isEmpty { start["blank"] = true } else { start["prompt"] = text }
      if !pictures.isEmpty { start["attachments"] = attachments(pictures) }
      return request("/api/tasks/\(escaped(place.id))/agents", start, service, token)
    }
  }

  private static func escaped(_ id: String) -> String {
    id.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed.subtracting(CharacterSet(charactersIn: "/")))
      ?? id
  }

  private static func request(
    _ path: String, _ body: [String: Any], _ service: ShareService, _ token: String
  ) -> URLRequest {
    var request = URLRequest(url: URL(string: path, relativeTo: service.origin)?.absoluteURL ?? service.origin)
    request.httpMethod = "POST"
    request.httpBody = try? JSONSerialization.data(withJSONObject: body)
    for (name, value) in service.headers { request.setValue(value, forHTTPHeaderField: name) }
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
    return request
  }
}

/// Refuses every redirect, so the token goes to the service's own origin and nowhere a redirect names.
private final class NoRedirects: NSObject, URLSessionTaskDelegate {
  func urlSession(
    _ session: URLSession, task: URLSessionTask,
    willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest
  ) async -> URLRequest? {
    nil
  }
}
