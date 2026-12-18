import Foundation

private let ENGINES = "engine"
private let SERVE_ENGINE = "serve-engine"
private let BINARY = "smolvm-bin"
private let LIB = "lib"
private let STATE_FOLDER = ".local/state/vespin-host"
private let STATE_FOLDER_VARIABLE = "APP_HOST_STATE_FOLDER"
private let SMOLVM = "smolvm"
private let SOCKET = "run/serve.sock"
private let MACHINES = "machines"
private let ROOTFS = "agent-rootfs"
private let DOCKER = "docker"
private let CACHE_DISKS = "cache-disks"
private let VM_FOLDER = "vm-folder"
private let VM_FOLDER_END = "\n"
private let VM_FOLDER_CHECK = "check-vm-folder"
private let VM_FOLDER_VOLUMES: Set<String> = ["apfs"]
private let VM_FOLDER_MISSING = "missing"
private let VM_FOLDER_VOLUME = "volume"
private let VM_FOLDER_UNREADABLE = "unreadable"
private let REFUSED_PAUSE: UInt32 = 30
private let LOG_FOLDER = "Library/Logs/Vespin Host"
private let LOG_FOLDER_VARIABLE = "APP_HOST_LOG_FOLDER"
private let GUEST_ROLLOUT_PORT_VARIABLE = "SMOLVM_GUEST_ROLLOUT_HOST_PORT"
private let IMAGE_SEED_MAX_BYTES = "8589934592"
private let LOG = "smolvm-serve.log"
private let SERVE_PATH = "/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
private let OWNER_ONLY: mode_t = 0o700
private let LOG_MODE: mode_t = 0o600

private func failed(_ words: String) -> Never {
    FileHandle.standardError.write(Data("vespin-host-smolvm: \(words): \(String(cString: strerror(errno)))\n".utf8))
    exit(EX_OSERR)
}

private func refused(_ words: String) -> Never {
    FileHandle.standardError.write(Data("vespin-host-smolvm: \(words)\n".utf8))
    exit(EX_CONFIG)
}

private func chosenVmFolder(_ state: String) -> String? {
    let record = (state as NSString).appendingPathComponent(VM_FOLDER)
    guard FileManager.default.fileExists(atPath: record) else { return nil }
    guard let kept = try? String(contentsOfFile: record, encoding: .utf8) else {
        standingRefused("cannot read \(record)")
    }
    let folder = kept.hasSuffix(VM_FOLDER_END) ? String(kept.dropLast(VM_FOLDER_END.count)) : kept
    return folder.hasPrefix("/") ? folder : nil
}

private func volumeType(_ folder: String) -> String? {
    var volume = statfs()
    guard statfs(folder, &volume) == 0 else { return nil }
    return withUnsafeBytes(of: &volume.f_fstypename) { bytes in
        String(decoding: bytes.prefix { $0 != 0 }, as: UTF8.self)
    }
}

private func vmFolderRefusal(_ folder: String) -> [String]? {
    var directory: ObjCBool = false
    guard FileManager.default.fileExists(atPath: folder, isDirectory: &directory), directory.boolValue else {
        return [VM_FOLDER_MISSING]
    }
    guard let type = volumeType(folder), access(folder, R_OK | W_OK | X_OK) == 0 else {
        return [VM_FOLDER_UNREADABLE]
    }
    return VM_FOLDER_VOLUMES.contains(type) ? nil : [VM_FOLDER_VOLUME, type]
}

private func vmFolderChecked(_ folder: String) -> Never {
    guard let refusal = vmFolderRefusal(folder) else { exit(EXIT_SUCCESS) }
    FileHandle.standardError.write(Data("\(refusal.joined(separator: " "))\n".utf8))
    exit(EX_CONFIG)
}

private func standingRefused(_ words: String) -> Never {
    FileHandle.standardError.write(Data("vespin-host-smolvm: \(words)\n".utf8))
    sleep(REFUSED_PAUSE)
    exit(EX_CONFIG)
}

private func vmFolderStanding(_ folder: String) {
    guard let refusal = vmFolderRefusal(folder) else { return }
    standingRefused("will not keep VM files in \(folder): \(refusal.joined(separator: " "))")
}

private func servedEngine(_ state: String) -> String {
    let pointer = (state as NSString).appendingPathComponent(SERVE_ENGINE)
    guard let kept = try? String(contentsOfFile: pointer, encoding: .utf8) else {
        refused("\(pointer) names no copy of smolVM yet; Vespin writes it as it registers this service")
    }
    let version = kept.trimmingCharacters(in: .whitespacesAndNewlines)
    if version.isEmpty || version.contains("/") || version.hasPrefix(".") {
        refused("\(pointer) names no copy of smolVM: \(version)")
    }
    return ((state as NSString).appendingPathComponent(ENGINES) as NSString).appendingPathComponent(version)
}

private func ownerOnly(_ folder: String) {
    do {
        try FileManager.default.createDirectory(
            atPath: folder, withIntermediateDirectories: true,
            attributes: [.posixPermissions: NSNumber(value: OWNER_ONLY)])
    } catch {
        failed("could not make \(folder)")
    }
    if chmod(folder, OWNER_ONLY) != 0 { failed("could not restrict \(folder)") }
}

private func excludedFromBackup(_ folder: String) {
    var url = URL(fileURLWithPath: folder, isDirectory: true)
    var values = URLResourceValues()
    values.isExcludedFromBackup = true
    do {
        try url.setResourceValues(values)
    } catch {
        FileHandle.standardError.write(
            Data("vespin-host-smolvm: Time Machine may back up \(folder): \(error.localizedDescription)\n".utf8))
    }
}

private func loggedTo(_ folder: String) {
    do {
        try FileManager.default.createDirectory(atPath: folder, withIntermediateDirectories: true)
    } catch {
        failed("could not make \(folder)")
    }
    let log = open((folder as NSString).appendingPathComponent(LOG), O_WRONLY | O_CREAT | O_APPEND, LOG_MODE)
    if log < 0 { failed("could not open its log") }
    dup2(log, STDOUT_FILENO)
    dup2(log, STDERR_FILENO)
    close(log)
}

@main
private struct SmolvmLauncher {
    static func main() {
        let command = CommandLine.arguments
        if command.count == 3 && command[1] == VM_FOLDER_CHECK { vmFolderChecked(command[2]) }
        let home = NSHomeDirectory()
        let given = ProcessInfo.processInfo.environment
        let stateFolder = (home as NSString).appendingPathComponent(given[STATE_FOLDER_VARIABLE] ?? STATE_FOLDER)
        let state = (stateFolder as NSString).appendingPathComponent(SMOLVM)
        let docker = (state as NSString).appendingPathComponent(DOCKER)
        let socket = (state as NSString).appendingPathComponent(SOCKET)
        ownerOnly(state)
        ownerOnly((socket as NSString).deletingLastPathComponent)
        ownerOnly(docker)
        loggedTo((home as NSString).appendingPathComponent(given[LOG_FOLDER_VARIABLE] ?? LOG_FOLDER))
        excludedFromBackup(state)
        var vmFiles = state
        if let chosen = chosenVmFolder(state) {
            vmFolderStanding(chosen)
            vmFiles = (chosen as NSString).appendingPathComponent((stateFolder as NSString).lastPathComponent)
            ownerOnly(vmFiles)
            excludedFromBackup(vmFiles)
        }
        let cacheDisks = (vmFiles as NSString).appendingPathComponent(CACHE_DISKS)
        ownerOnly(cacheDisks)
        let engine = servedEngine(state)
        let binary = (engine as NSString).appendingPathComponent(BINARY)
        let arguments = [
            binary, "serve", "start", "--listen", "unix://\(socket)",
            "--state-dir", (vmFiles as NSString).appendingPathComponent(MACHINES),
            "--cache-disk-dir", cacheDisks,
        ]
        var environment = [
            "HOME=\(home)",
            "PATH=\(SERVE_PATH)",
            "SMOLVM_LIB_DIR=\((engine as NSString).appendingPathComponent(LIB))",
            "SMOLVM_AGENT_ROOTFS=\((state as NSString).appendingPathComponent(ROOTFS))",
            "DOCKER_CONFIG=\(docker)",
            "SMOLVM_ALLOW_HOST_LOOPBACK=0",
            "SMOLVM_IMAGE_SEED_MAX_BYTES=\(IMAGE_SEED_MAX_BYTES)",
        ]
        if let port = given[GUEST_ROLLOUT_PORT_VARIABLE] {
            environment.append("\(GUEST_ROLLOUT_PORT_VARIABLE)=\(port)")
        }
        let argv = arguments.map { strdup($0) } + [nil]
        let envp = environment.map { strdup($0) } + [nil]
        execve(binary, argv, envp)
        failed("could not start \(binary)")
    }
}
