import Darwin

private enum DownloadExit: Int32 {
    case usage = 64
    case unopened = 66
    case refused = 70
    case unread = 74
}

@main
private struct DownloadFile {
    static func main() {
        guard CommandLine.arguments.count == 2 else { exit(DownloadExit.usage.rawValue) }

        guard
            setiopolicy_np(
                IOPOL_TYPE_VFS_MATERIALIZE_DATALESS_FILES,
                IOPOL_SCOPE_PROCESS,
                IOPOL_MATERIALIZE_DATALESS_FILES_ON
            ) == 0
        else { exit(DownloadExit.refused.rawValue) }

        let descriptor = open(CommandLine.arguments[1], O_RDONLY | O_NOFOLLOW)

        guard descriptor >= 0 else { exit(DownloadExit.unopened.rawValue) }
        defer { close(descriptor) }

        var status = stat()

        guard fstat(descriptor, &status) == 0, status.st_mode & S_IFMT == S_IFREG else {
            exit(DownloadExit.refused.rawValue)
        }

        var byte: UInt8 = 0

        guard read(descriptor, &byte, 1) >= 0 else { exit(DownloadExit.unread.rawValue) }
    }
}
