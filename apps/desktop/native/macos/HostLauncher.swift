import Foundation

private let NODE = "Contents/Helpers/node"
private let DAEMON = "Contents/Resources/host/lib/vespin-host.mjs"

@main
private struct HostLauncher {
    static func main() {
        let bundle = Bundle.main.executableURL!.resolvingSymlinksInPath()
            .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
        let node = bundle.appendingPathComponent(NODE).path
        let daemon = bundle.appendingPathComponent(DAEMON).path
        let arguments = [node, daemon] + CommandLine.arguments.dropFirst()
        let argv = arguments.map { strdup($0) } + [nil]
        execv(node, argv)
        let reason = String(cString: strerror(errno))
        FileHandle.standardError.write(Data("vespin-host: could not start \(node): \(reason)\n".utf8))
        exit(EX_OSERR)
    }
}
