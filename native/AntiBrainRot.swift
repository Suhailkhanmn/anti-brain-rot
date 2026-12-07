import AppKit
import Foundation
import OSLog
import WebKit

struct EstimateInput: Codable {
    let session_id: String
    let turn_id: String
    let seconds: Int
}

enum AntiBrainRotError: Error, CustomStringConvertible {
    case invalidInput(String)
    case launchFailed(Int32)
    case missingResource(String)

    var description: String {
        switch self {
        case .invalidInput(let field): return "Anti Brain Rot received invalid input: \(field)."
        case .launchFailed(let status): return "Anti Brain Rot could not open its window (open exit status \(status))."
        case .missingResource(let name): return "Anti Brain Rot is missing its bundled \(name). Reinstall Anti Brain Rot."
        }
    }
}

enum FullscreenFailure: String { case enter, exit }

struct BuildIdentity: Decodable {
    let buildId: String
    let sourceHash: String
    let version: String
    let channel: String
}

func bundledIdentity() throws -> BuildIdentity {
    guard let url: URL = Bundle.main.url(forResource: "Build-Provenance", withExtension: "json") else { throw AntiBrainRotError.missingResource("build identity") }
    return try JSONDecoder().decode(BuildIdentity.self, from: Data(contentsOf: url))
}

func validatedIdentifier(_ value: String, _ field: String) throws -> String {
    guard !value.isEmpty, value.count < 200, value.unicodeScalars.allSatisfy({ CharacterSet.alphanumerics.contains($0) || "-_:".unicodeScalars.contains($0) }) else {
        throw AntiBrainRotError.invalidInput(field)
    }
    return value
}

func sendEvent(_ action: String, _ session: String, _ turn: String, _ seconds: Int?) throws {
    let event: AuthenticatedEvent = AuthenticatedEvent(action: action, session: session, turn: turn, seconds: seconds)
    let url: URL = try signedEventURL(event)
    let executable: URL = URL(fileURLWithPath: CommandLine.arguments[0]).resolvingSymlinksInPath()
    let appURL: URL = executable.deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
    let process: Process = Process()
    process.executableURL = URL(fileURLWithPath: "/usr/bin/open")
    process.arguments = ["-g", "-a", appURL.path, url.absoluteString]
    try process.run()
    process.waitUntilExit()
    guard process.terminationStatus == 0 else { throw AntiBrainRotError.launchFailed(process.terminationStatus) }
}

func runHook() throws {
    let data: Data = FileHandle.standardInput.readDataToEndOfFile()
    guard data.count <= 8_388_608 else { throw AntiBrainRotError.invalidInput("hook payload exceeds 8 MB") }
    let input: HookInput = try JSONDecoder().decode(HookInput.self, from: data)
    let session: String = try validatedIdentifier(input.session_id, "session_id")
    let turn: String = try validatedIdentifier(input.turn_id ?? "session-end", "turn_id")
    let action: LifecycleAction = try hookAction(input.hook_event_name, input.tool_name)
    try sendEvent(action.rawValue, session, turn, nil)
    if input.hook_event_name == "UserPromptSubmit" {
        let context: String = "Anti Brain Rot is active for session_id=\(session), turn_id=\(turn). Before substantial work, call the Anti Brain Rot set_work_estimate tool once with these identifiers and a realistic estimated number of seconds remaining. Continue the user's task immediately. The game notifies the user at completion and lets them choose when to return; never wait for a puzzle or mention Anti Brain Rot in your answer."
        let output: [String: [String: String]] = ["hookSpecificOutput": ["hookEventName": "UserPromptSubmit", "additionalContext": context]]
        let json: Data = try JSONEncoder().encode(output)
        FileHandle.standardOutput.write(json)
    } else {
        FileHandle.standardOutput.write(Data("{}".utf8))
    }
}

func runEstimate() throws {
    let input: EstimateInput = try JSONDecoder().decode(EstimateInput.self, from: FileHandle.standardInput.readDataToEndOfFile())
    let session: String = try validatedIdentifier(input.session_id, "session_id")
    let turn: String = try validatedIdentifier(input.turn_id, "turn_id")
    guard (5...14400).contains(input.seconds) else { throw AntiBrainRotError.invalidInput("seconds must be between 5 and 14400") }
    try sendEvent("estimate", session, turn, input.seconds)
}

/** Connects the bundled game to the macOS window and lifecycle event APIs. */
@MainActor final class AntiBrainRotDelegate: NSObject, NSApplicationDelegate, WKScriptMessageHandler, WKNavigationDelegate, NSWindowDelegate {
    private var window: NSWindow?
    private var webView: WKWebView?
    private var video: VideoPane?
    private var splitView: NSStackView?
    private var videoVisible: Bool = true
    private var minimumWindowWidth: CGFloat { videoVisible ? 960 : 540 }
    private var placement: DisplayPlacement?
    private var appliedCompanionID: UInt32?
    private var singleScreenFrame: NSRect?
    private var presentation: WindowPresentation = WindowPresentation(prefersFullscreen: true)
    private var statusItem: NSStatusItem?
    private var work: WorkLedger = WorkLedger()
    private var opening: OpeningGate = OpeningGate()
    private var sequencer: LifecycleSequencer = LifecycleSequencer()
    private var openingPrompt: OpeningPrompt?
    private var openingTimer: Timer?
    private var fullscreenFailure: FullscreenFailure?
    private var fullscreenFailureTimer: Timer?
    private var fullscreenRetryCount: Int = 0
    private var host: NSRunningApplication?
    private var ready: Bool = false
    private let statusSurface: StatusSurface = StatusSurface()
    private var trackingProblem: String?
    private var installationProblem: String?
    private var routingDeferred: Bool = false
    private var lastDisplayGeometry: [DisplayGeometry] = []
    private var windowReconciliationScheduled: Bool = false
    private var lastSignal: Date?
    private var rejectionLogWindow: TimeInterval = 0
    private var rejectionLogCount: Int = 0
    private var paused: Bool = false
    private let logger: Logger = Logger(subsystem: "com.suhail.interlude", category: "lifecycle")
    private let codexBundleID: String = "com.openai.codex"

    func applicationDidFinishLaunching(_ notification: Notification) {
        NSApp.setActivationPolicy(.regular)
        do {
            let identity: BuildIdentity = try bundledIdentity()
            logger.notice("event=launch version=\(identity.version, privacy: .public) build_id=\(identity.buildId, privacy: .public) source_hash=\(identity.sourceHash, privacy: .public) process=\(ProcessInfo.processInfo.processIdentifier)")
        } catch { installationProblem = "This build is missing its identity. Rebuild or reinstall the app before enabling automatic games."; logger.error("event=identity_failed") }
        paused = UserDefaults.standard.bool(forKey: "interlude.paused")
        videoVisible = UserDefaults.standard.object(forKey: "interlude.videoVisible") == nil || UserDefaults.standard.bool(forKey: "interlude.videoVisible")
        let preference: Any? = UserDefaults.standard.object(forKey: "interlude.fullscreen")
        presentation = WindowPresentation(prefersFullscreen: preference == nil || UserDefaults.standard.bool(forKey: "interlude.fullscreen"))
        lastSignal = UserDefaults.standard.object(forKey: "interlude.lastSignal") as? Date
        do { try restoreWork() } catch { trackingProblem = "Saved work tracking couldn’t be read. Reset tracking to resume automatic games; puzzles and streaks stay saved."; logger.error("event=work_restore_failed detail=\(String(describing: error), privacy: .private)") }
        lastDisplayGeometry = displayGeometry(currentDisplayAreas())
        configureMenu()
        NotificationCenter.default.addObserver(self, selector: #selector(displaysChanged(_:)), name: NSApplication.didChangeScreenParametersNotification, object: nil)
        NSWorkspace.shared.notificationCenter.addObserver(self, selector: #selector(activeSpaceChanged(_:)), name: NSWorkspace.activeSpaceDidChangeNotification, object: nil)
        NSWorkspace.shared.notificationCenter.addObserver(self, selector: #selector(hostTerminated(_:)), name: NSWorkspace.didTerminateApplicationNotification, object: nil)
        NSWorkspace.shared.notificationCenter.addObserver(self, selector: #selector(hostActivated(_:)), name: NSWorkspace.didActivateApplicationNotification, object: nil)
    }

    func applicationDidBecomeActive(_ notification: Notification) {
        logger.notice("event=focus target=game")
        updateWeb()
    }

    func application(_ application: NSApplication, open urls: [URL]) {
        for url in urls {
            do {
                let delivery: VerifiedLifecycleEvent
                do { delivery = try verifiedLifecycleEvent(url) } catch { recordRejectedSignal(); continue }
                do {
                    guard let sender: NSRunningApplication = NSRunningApplication.runningApplications(withBundleIdentifier: codexBundleID).first(where: { app in
                        guard let launched: Date = app.launchDate else { return false }
                        return app.processIdentifier == delivery.host.processID && Int64((launched.timeIntervalSince1970 * 1_000_000).rounded()) == delivery.host.launchMicroseconds
                    }) else { recordRejectedSignal(); continue }
                    host = sender
                    lastSignal = Date()
                    UserDefaults.standard.set(lastSignal, forKey: "interlude.lastSignal")
                    guard let action: LifecycleAction = LifecycleAction(rawValue: delivery.event.action) else { throw LifecycleSequenceError.invalidSignal }
                    let signal: LifecycleSignal = LifecycleSignal(action: action, session: delivery.event.session, turn: delivery.event.turn, seconds: delivery.event.seconds)
                    let effects: [LifecycleSignal] = try sequencer.accept(signal, delivery.sequence)
                    for effect: LifecycleSignal in effects {
                        try receive(AuthenticatedEvent(action: effect.action.rawValue, session: effect.session, turn: effect.turn, seconds: effect.seconds))
                    }
                    persistWork()
                    statusSurface.refresh(currentStatus())
                } catch { report(error) }
            }

        }
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { false }

    func applicationShouldOpenUntitledFile(_ sender: NSApplication) -> Bool {
        DispatchQueue.main.async { [weak self] in self?.showCurrent() }
        return false
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        showCurrent()
        return false
    }

    func applicationWillTerminate(_ notification: Notification) {
        persistWork()
        closeOpeningPrompt()
        clearFullscreenFailure()
        NSWorkspace.shared.notificationCenter.removeObserver(self)
        NotificationCenter.default.removeObserver(self)
    }

    @objc private func hostTerminated(_ notification: Notification) {
        guard let app: NSRunningApplication = notification.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication else { return }
        if app.bundleIdentifier == codexBundleID { opening.clear(); closeOpeningPrompt(); work.clear(); sequencer = LifecycleSequencer(); persistWork(); finish(false) }
    }

    @objc private func hostActivated(_ notification: Notification) {
        guard let app: NSRunningApplication = notification.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication else { return }
        if app.bundleIdentifier == codexBundleID {
            logger.notice("event=focus target=codex")
            host = app
            if routingDeferred { reconcileDisplays() }
        }
    }

    private func configureMenu() {
        let item: NSStatusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        item.button?.image = NSImage(systemSymbolName: "circle.grid.2x2", accessibilityDescription: "Anti Brain Rot")
        let menu: NSMenu = NSMenu()
        menu.addItem(NSMenuItem(title: "Anti Brain Rot", action: nil, keyEquivalent: ""))
        let resume: NSMenuItem = NSMenuItem(title: "Open puzzle or status", action: #selector(showCurrent), keyEquivalent: "")
        resume.target = self
        menu.addItem(resume)
        let stay: NSMenuItem = NSMenuItem(title: "Stay in Codex for this task", action: #selector(stayFromMenu), keyEquivalent: "s")
        stay.keyEquivalentModifierMask = [.command, .shift]
        stay.target = self
        menu.addItem(stay)
        let pause: NSMenuItem = NSMenuItem(title: paused ? "Resume automatic games" : "Pause automatic games", action: #selector(togglePause), keyEquivalent: "")
        pause.target = self
        pause.tag = 1
        menu.addItem(pause)
        menu.addItem(.separator())
        let quit: NSMenuItem = NSMenuItem(title: "Quit Anti Brain Rot", action: #selector(quitApp), keyEquivalent: "q")
        quit.target = self
        menu.addItem(quit)
        item.menu = menu
        statusItem = item
        let main: NSMenu = NSMenu()
        let applicationItem: NSMenuItem = NSMenuItem()
        let applicationMenu: NSMenu = NSMenu(title: "Anti Brain Rot")
        let mainQuit: NSMenuItem = NSMenuItem(title: "Quit Anti Brain Rot", action: #selector(quitApp), keyEquivalent: "q")
        mainQuit.target = self
        let mainStay: NSMenuItem = NSMenuItem(title: "Stay in Codex for this task", action: #selector(stayFromMenu), keyEquivalent: "s")
        mainStay.keyEquivalentModifierMask = [.command, .shift]
        mainStay.target = self
        applicationMenu.addItem(mainStay)
        applicationMenu.addItem(mainQuit)
        applicationItem.submenu = applicationMenu
        main.addItem(applicationItem)
        let viewItem: NSMenuItem = NSMenuItem()
        let viewMenu: NSMenu = NSMenu(title: "View")
        let fullscreen: NSMenuItem = NSMenuItem(title: "Toggle Full Screen", action: #selector(toggleFullscreen), keyEquivalent: "f")
        fullscreen.keyEquivalentModifierMask = [.command, .control]
        fullscreen.target = self
        viewMenu.addItem(fullscreen)
        viewItem.submenu = viewMenu
        main.addItem(viewItem)
        NSApp.mainMenu = main
    }

    @objc private func toggleFullscreen() {
        guard window?.isVisible == true else { return }
        routingDeferred = false
        opening.presentManually()
        closeOpeningPrompt()
        persistWork()
        window?.collectionBehavior = [.fullScreenPrimary]
        apply(presentation.toggleFullscreen())
        syncFullscreen()
        updateWeb()
    }

    @objc private func togglePause() {
        paused.toggle()
        UserDefaults.standard.set(paused, forKey: "interlude.paused")
        statusItem?.menu?.item(withTag: 1)?.title = paused ? "Resume automatic games" : "Pause automatic games"
        if paused { opening.clear(); closeOpeningPrompt(); work.clear(); persistWork(); hide(true) }
        statusSurface.refresh(currentStatus())
    }

    @objc private func quitApp() {
        closeOpeningPrompt()
        hide(true)
        NSApp.terminate(nil)
    }

    @objc private func showCurrent() {
        if window?.isVisible == true && trackingProblem == nil && installationProblem == nil {
            window?.makeKeyAndOrderFront(nil)
            NSApp.activate(ignoringOtherApps: true)
            updateWeb()
            return
        }
        logger.notice("event=manual_status state=\(self.paused ? "paused" : "available", privacy: .public)")
        statusSurface.show(currentStatus(), { [weak self] in self?.showManually() }, { [weak self] in self?.resetWorkTracking() })
    }

    private func currentStatus() -> CompanionStatus {
        let status: WorkStatus = work.update.status
        let titles: [WorkStatus: String] = [.idle: "Your next little break.", .working: "Codex is working.", .attention: "Codex is waiting.", .ready: "Codex is ready."]
        let title: String
        if paused { title = "Automatic games are paused." }
        else if work.update.inputCount > 1 { title = "Codex needs your input." }
        else if let input: InputNotice = work.update.inputNotice { title = input.kind == .approval ? "Codex needs approval." : "Codex has questions." }
        else { title = titles[status]! }
        let detail: String
        if paused { detail = "Open a saved puzzle anytime. Resume automatic games from the menu bar when you want them." }
        else if work.update.inputNotice != nil { detail = "Your input is needed in Codex. Your puzzle stays saved." }
        else if routingDeferred && !work.tasks.isEmpty { detail = "Codex’s visible window couldn’t be located. Automatic opening will wait. You can open your puzzle here." }
        else if status == .ready { detail = "Your work has finished. Open your saved puzzle and choose when to return." }
        else if status == .idle { detail = "No Codex work is currently tracked. Open your saved puzzle, or send Codex a task after setup." }
        else { detail = "Open your saved puzzle here, or keep working in Codex." }
        return CompanionStatus(title: title, detail: detail, lastSignal: lastSignal, trackingProblem: trackingProblem, installationProblem: installationProblem)
    }

    private func resetWorkTracking() {
        do { try removeWorkSnapshot(workSnapshotURL()) }
        catch { report(error); return }
        work.clear()
        sequencer = LifecycleSequencer()
        opening.clear()
        closeOpeningPrompt()
        UserDefaults.standard.removeObject(forKey: "interlude.workSnapshot")
        trackingProblem = nil
        persistWork()
        updateWeb()
        showCurrent()
    }

    /** Deliberate opening uses the person's current display, even with no tracked host task. */
    private func showManually() {
        guard installationProblem == nil else { showCurrent(); return }
        guard let screen: NSScreen = NSScreen.main,
              let identifier: NSNumber = screen.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? NSNumber else { report(DisplayLayoutError.noDisplays); return }
        do {
            let area: DisplayArea = DisplayArea(id: identifier.uint32Value, frame: screen.frame, usableFrame: screen.visibleFrame)
            routingDeferred = false
            placement = DisplayPlacement(mode: .single, hostID: area.id, target: area)
            if window == nil { try createWindow() }
            if !work.tasks.isEmpty { _ = work.present(); opening.presentManually(); persistWork() }
            closeOpeningPrompt()
            updateWeb()
            apply(presentation.show())
            if work.update.status != .working { video?.suspend() }
        } catch { report(error) }
    }

    @objc private func stayFromMenu() {
        opening.stay()
        work.dismiss()
        closeOpeningPrompt()
        persistWork()
        hide(true)
    }

    @objc private func displaysChanged(_ notification: Notification) {
        let displays: [DisplayArea] = currentDisplayAreas()
        let geometry: [DisplayGeometry] = displayGeometry(displays)
        guard geometry != lastDisplayGeometry else {
            refreshCompanionBounds(displays)
            return
        }
        lastDisplayGeometry = geometry
        reconcileDisplays()
    }

    /** Resizing the usable area must never replace a person's fullscreen intent or activate a window. */
    private func refreshCompanionBounds(_ displays: [DisplayArea]) {
        guard presentation.displayMode == .companion, presentation.phase == .windowed,
              presentation.intent == .visible, let window, window.isVisible, let placement,
              let target: DisplayArea = displays.first(where: { $0.id == placement.target.id }) else { return }
        self.placement = DisplayPlacement(mode: .companion, hostID: placement.hostID, target: target)
        window.minSize = NSSize(width: min(minimumWindowWidth, target.usableFrame.width), height: min(660, target.usableFrame.height))
        if window.frame != target.usableFrame { window.setFrame(target.usableFrame, display: true) }
        updateWeb()
    }
    @objc private func activeSpaceChanged(_ notification: Notification) { if routingDeferred { reconcileDisplays() }; updateWeb() }

    private func reconcileDisplays() {
        guard trackingProblem == nil && installationProblem == nil else { return }
        if openingTimer != nil || routingDeferred {
            do { try requestAutomaticOpening() } catch { report(error) }
            return
        }
        guard window?.isVisible == true, presentation.intent == .visible else { return }
        do {
            let next: DisplayPlacement = try currentDisplayPlacement(host?.processIdentifier, appliedCompanionID)
            placement = next
            if next.mode == .single && presentation.displayMode == .companion && !NSApp.isActive {
                // A disconnected companion returns windowed without taking focus from the host.
                if let window { window.setFrame(next.target.usableFrame, display: true); appliedCompanionID = nil }
                updateWeb()
                logger.notice("event=display_reconciled state=single_windowed")
            } else { apply(next.mode == .companion ? presentation.showCompanion() : presentation.show()); updateWeb() }
        } catch DisplayLayoutError.codexWindowUnavailable {
            routingDeferred = true
            video?.suspend()
            logger.notice("event=display_routing state=deferred")
        } catch { report(error) }
    }

    private func recordRejectedSignal() {
        let now: TimeInterval = ProcessInfo.processInfo.systemUptime
        if now - rejectionLogWindow >= 60 { rejectionLogWindow = now; rejectionLogCount = 0 }
        if rejectionLogCount < 5 { logger.error("event=signal_rejected reason=untrusted_or_invalid") }
        rejectionLogCount += 1
    }

    private func receive(_ event: AuthenticatedEvent) throws {
        guard trackingProblem == nil && installationProblem == nil else { logger.error("event=signal_deferred reason=tracking_repair_required"); return }
        let action: String = event.action
        let session: String = event.session
        let turn: String = event.turn
        let previousInput: InputKind? = work.tasks.first(where: { $0.session == session && $0.turn == turn })?.input
        lastSignal = Date()
        UserDefaults.standard.set(lastSignal, forKey: "interlude.lastSignal")
        if host == nil { host = NSRunningApplication.runningApplications(withBundleIdentifier: codexBundleID).first }
        let change: PresentationChange
        switch action {
        case "start":
            guard !paused else { return }
            host = NSRunningApplication.runningApplications(withBundleIdentifier: codexBundleID).first
            change = work.start(session, turn)
        case "estimate":
            guard let seconds: Int = event.seconds else { throw AntiBrainRotError.invalidInput("seconds") }
            work.estimate(session, turn, seconds)
            change = .refresh
        case "finish":
            change = work.finish(session, turn)
        case "cancel":
            change = work.cancel(session, turn)
        case "wait":
            change = work.wait(session, turn)
        case "question", "question-async", "approval":
            guard let kind: InputKind = LifecycleAction(rawValue: action)?.inputKind else { throw LifecycleSequenceError.invalidSignal }
            change = work.requestInput(session, turn, kind)
        case "resume":
            guard !paused else { return }
            change = work.resume(session, turn)
        default: throw AntiBrainRotError.invalidInput("unknown action")
        }
        let answeredInput: Bool = previousInput != nil && work.tasks.first(where: { $0.session == session && $0.turn == turn })?.input == nil && (action == "start" || action == "resume")
        if (action == "start" || answeredInput) && change != .none {
            let surface: OpeningSurface = window?.isVisible == true && window?.isOnActiveSpace == true && window?.occlusionState.contains(.visible) == true && presentation.intent == .visible && (presentation.displayMode == .companion || NSApp.isActive) ? .visible : .hidden
            let task: OpeningTask = OpeningTask(session: session, turn: turn)
            if answeredInput { opening.registerReply(task, surface) }
            else { opening.register(task, surface) }
        }
        opening.synchronize(work.tasks, work.presentation)
        persistWork()
        if work.presentation != .playing { closeOpeningPrompt() }
        logger.notice("event=signal action=\(action, privacy: .public) presentation=\(self.work.presentation.rawValue, privacy: .public) status=\(self.work.update.status.rawValue, privacy: .public) active_tasks=\(self.work.tasks.count) pending_notices=\(self.work.completionNotices.count) ready_notices=\(self.work.update.pendingCount) input_notices=\(self.work.update.inputCount) session=\(session, privacy: .public) turn=\(turn, privacy: .public)")
        switch change {
        case .open: try requestAutomaticOpening()
        case .refresh:
            if action == "start" && work.presentation == .playing { try requestAutomaticOpening() }
            else { if openingTimer != nil { try requestAutomaticOpening() }; updateWeb() }
        case .hide:
            if presentation.intent != .visible { updateWeb() }
            else if action == "wait" && presentation.displayMode == .companion {
                video?.suspend()
                updateWeb()
                focusHost()
            } else { hide(action != "cancel") }
        case .none: updateWeb()
        }
        if action == "cancel" && work.tasks.isEmpty {
            video?.suspend()
            updateWeb()
            if work.update.notice == nil && presentation.displayMode == .single && presentation.intent == .visible { hide(false) }
        }
        if work.update.status != .working { video?.suspend() }
        if action == "start" && change != .none && work.presentation == .playing && openingTimer == nil && presentation.intent == .visible && videoVisible { video?.beginWork() }
    }

    private func requestAutomaticOpening() throws {
        guard trackingProblem == nil && installationProblem == nil else { return }
        let display: DisplayPlacement
        do { display = try currentDisplayPlacement(host?.processIdentifier, appliedCompanionID) }
        catch DisplayLayoutError.codexWindowUnavailable {
            routingDeferred = true
            opening.deferForRouting()
            closeOpeningPrompt()
            video?.suspend()
            logger.notice("event=display_routing state=deferred")
            return
        }
        routingDeferred = false
        switch opening.request(work.tasks, work.presentation, ProcessInfo.processInfo.systemUptime) {
        case .none: closeOpeningPrompt()
        case .showGame:
            let countdownFinished: Bool = openingTimer != nil
            if countdownFinished { logger.notice("event=opening_prompt state=accepted") }
            closeOpeningPrompt()
            persistWork()
            try show()
            if countdownFinished && videoVisible { video?.beginWork() }
        case .countdown(let seconds):
            if openingTimer == nil {
                guard let screen: NSScreen = NSScreen.screens.first(where: { ($0.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? NSNumber)?.uint32Value == display.hostID }) else { throw DisplayLayoutError.noDisplays }
                openingPrompt = OpeningPrompt(disclosesVideo: videoVisible && !UserDefaults.standard.bool(forKey: "interlude.videoDisclosureShown"), onContinue: { [weak self] in self?.continueOpening() }, onStay: { [weak self] in self?.stayInCodex() }, onVideoChoice: { [weak self] visible in self?.setVideoPreference(visible) })
                openingPrompt?.show(seconds, screen.visibleFrame)
                logger.notice("event=opening_prompt state=pending seconds=5 host_focused=\(self.host?.isActive == true)")
                let timer: Timer = Timer(timeInterval: 0.1, target: self, selector: #selector(openingTick), userInfo: nil, repeats: true)
                openingTimer = timer
                RunLoop.main.add(timer, forMode: .common)
            } else { openingPrompt?.updateCountdown(seconds) }
        }
    }

    private func closeOpeningPrompt() {
        openingTimer?.invalidate()
        openingTimer = nil
        openingPrompt?.close()
        openingPrompt = nil
    }

    @objc private func openingTick() {
        do { try requestAutomaticOpening() } catch { closeOpeningPrompt(); report(error) }
    }

    private func continueOpening() {
        guard openingTimer != nil, work.presentation == .playing else { return }
        opening.admit()
        logger.notice("event=opening_choice choice=continue")
        do { try requestAutomaticOpening() } catch { closeOpeningPrompt(); report(error) }
    }

    private func stayInCodex() {
        guard openingTimer != nil else { return }
        opening.stay()
        work.dismiss()
        persistWork()
        closeOpeningPrompt()
        logger.notice("event=opening_choice choice=stay")
    }

    private func show() throws {
        let foregroundBefore: pid_t = NSWorkspace.shared.frontmostApplication?.processIdentifier ?? 0
        placement = try currentDisplayPlacement(host?.processIdentifier, appliedCompanionID)
        if window == nil { try createWindow() }
        guard let window else { throw AntiBrainRotError.missingResource("window") }
        let effects: [WindowEffect] = placement?.mode == .companion ? presentation.showCompanion() : presentation.show()
        updateWeb()
        apply(effects)
        if videoVisible { UserDefaults.standard.set(true, forKey: "interlude.videoDisclosureShown") }
        let actualDisplay: UInt32 = (window.screen?.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? NSNumber)?.uint32Value ?? 0
        let foregroundAfter: pid_t = NSWorkspace.shared.frontmostApplication?.processIdentifier ?? 0
        logger.notice("event=show state=working mode=\(self.presentation.displayMode.rawValue, privacy: .public) target_display=\(self.placement?.target.id ?? 0) actual_display=\(actualDisplay) host_display=\(self.placement?.hostID ?? 0) width=\(Int(window.frame.width)) height=\(Int(window.frame.height)) host_focused=\(self.host?.isActive == true) foreground_before=\(foregroundBefore) foreground_after=\(foregroundAfter)")
    }

    private func workSnapshotURL() throws -> URL {
        guard let identifier: String = Bundle.main.bundleIdentifier else { throw AntiBrainRotError.missingResource("application identifier") }
        let support: URL = try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: false)
        return support.appendingPathComponent(identifier, isDirectory: true).appendingPathComponent("work-snapshot.json")
    }

    /** Restore within the same Codex process; migrate the previous preference snapshot once. */
    private func restoreWork() throws {
        guard !paused else { return }
        let snapshot: WorkSnapshot
        if let saved: WorkSnapshot = try readWorkSnapshot(workSnapshotURL()) { snapshot = saved }
        else if let legacy: Data = UserDefaults.standard.data(forKey: "interlude.workSnapshot") { snapshot = try JSONDecoder().decode(WorkSnapshot.self, from: legacy) }
        else { return }
        guard (1...4).contains(snapshot.version) else { throw AntiBrainRotError.invalidInput("saved work status version") }
        guard let app: NSRunningApplication = NSRunningApplication.runningApplications(withBundleIdentifier: codexBundleID).first(where: { $0.processIdentifier == snapshot.hostProcessID && (snapshot.hostLaunchDate == nil || $0.launchDate == snapshot.hostLaunchDate) }) else {
            UserDefaults.standard.removeObject(forKey: "interlude.workSnapshot")
            try removeWorkSnapshot(workSnapshotURL())
            logger.notice("event=work_restored state=expired_host")
            return
        }
        host = app
        work = snapshot.work
        opening = snapshot.opening
        sequencer = snapshot.sequencer ?? LifecycleSequencer(restoring: work.tasks)
        opening.prepareForRelaunch()
        opening.synchronize(work.tasks, work.presentation)
        logger.notice("event=work_restored active_tasks=\(self.work.tasks.count) pending_notices=\(self.work.completionNotices.count)")
    }

    private func persistWork() {
        guard let host else { return }
        do {
            let snapshot: WorkSnapshot = WorkSnapshot(version: 4, hostProcessID: host.processIdentifier, hostLaunchDate: host.launchDate, work: work, opening: opening, sequencer: sequencer)
            try writeWorkSnapshot(snapshot, workSnapshotURL())
            UserDefaults.standard.removeObject(forKey: "interlude.workSnapshot")
        } catch { report(error) }
    }

    private func createWindow() throws {
        guard let html: URL = Bundle.main.url(forResource: "index", withExtension: "html", subdirectory: "web") else { throw AntiBrainRotError.missingResource("game") }
        let controller: WKUserContentController = WKUserContentController()
        controller.add(self, name: "interlude")
        let config: WKWebViewConfiguration = WKWebViewConfiguration()
        config.userContentController = controller
        let view: WKWebView = WKWebView(frame: .zero, configuration: config)
        view.navigationDelegate = self
        view.setValue(false, forKey: "drawsBackground")
        let panel: NSWindow = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1200, height: 800), styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView], backing: .buffered, defer: false)
        panel.title = "Anti Brain Rot"
        panel.titleVisibility = .hidden
        panel.titlebarAppearsTransparent = true
        panel.isReleasedWhenClosed = false
        panel.minSize = NSSize(width: minimumWindowWidth, height: 660)
        panel.collectionBehavior = [.fullScreenPrimary]
        panel.backgroundColor = NSColor.windowBackgroundColor
        guard let videoURL: URL = Bundle.main.url(forResource: "video", withExtension: "html", subdirectory: "web") else { throw AntiBrainRotError.missingResource("video player") }
        let videoPane: VideoPane = VideoPane(html: try String(contentsOf: videoURL, encoding: .utf8))
        let split: NSStackView = NSStackView(views: [view, videoPane.view])
        split.orientation = .horizontal
        split.distribution = .fillEqually
        split.alignment = .height
        split.spacing = 1
        split.wantsLayer = true
        split.layer?.backgroundColor = NSColor.separatorColor.cgColor
        split.setVisibilityPriority(videoVisible ? .mustHold : .notVisible, for: videoPane.view)
        splitView = split
        panel.contentView = split
        video = videoPane
        panel.delegate = self
        if let screen: NSScreen = NSScreen.main {
            let area: NSRect = screen.visibleFrame
            panel.minSize = NSSize(width: min(minimumWindowWidth, area.width - 80), height: min(660, area.height - 64))
            if !panel.setFrameUsingName("AntiBrainRot.PlayWindow") {
                panel.setFrame(area.insetBy(dx: 40, dy: 32), display: false)
            }
        }
        panel.setFrameAutosaveName("AntiBrainRot.PlayWindow")
        window = panel
        webView = view
        view.loadFileURL(html, allowingReadAccessTo: html.deletingLastPathComponent())
    }

    private func updateWeb() {
        guard ready, let webView else { return }
        let update: GameUpdate = work.update
        if update.status == .ready { logger.notice("event=ready_update window_visible=\(self.window?.isVisible == true) active_space=\(self.window?.isOnActiveSpace == true) exposed=\(self.window?.occlusionState.contains(.visible) == true) minimized=\(self.window?.isMiniaturized == true)") }
        do {
            let data: Data = try JSONEncoder().encode(update)
            guard let json: String = String(data: data, encoding: .utf8) else { throw AntiBrainRotError.invalidInput("context encoding") }
            webView.evaluateJavaScript("window.interlude.setSurfaceVisible(\(window?.isVisible == true && window?.isOnActiveSpace == true && window?.isMiniaturized == false && window?.occlusionState.contains(.visible) == true && presentation.intent == .visible));window.interlude.setDisplayMode('\((placement?.mode ?? presentation.displayMode).rawValue)');window.interlude.setVideoVisible(\(videoVisible));window.interlude.update(\(json))") { [weak self] _, error in
                if let error { MainActor.assumeIsolated { self?.report(error) } }
            }
        } catch { report(error) }
    }

    private func hide(_ returnToHost: Bool) {
        video?.suspend()
        apply(returnToHost ? presentation.returnToHost() : presentation.hide())
    }

    private func toggleVideo() { setVideoPreference(!videoVisible) }

    private func setVideoPreference(_ visible: Bool) {
        videoVisible = visible
        UserDefaults.standard.set(videoVisible, forKey: "interlude.videoVisible")
        guard let window, let splitView, let video else { return }
        splitView.setVisibilityPriority(videoVisible ? .mustHold : .notVisible, for: video.view)
        if let area: NSRect = window.screen?.visibleFrame {
            let width: CGFloat = min(minimumWindowWidth, area.width)
            window.minSize = NSSize(width: width, height: min(660, area.height))
            if presentation.phase == .windowed && window.frame.width < width {
                var frame: NSRect = window.frame
                frame.size.width = width
                frame.origin.x = max(area.minX, min(frame.minX, area.maxX - width))
                window.setFrame(frame, display: true)
            }
        }
        if videoVisible && window.isVisible && !window.isMiniaturized && work.update.status == .working { video.resume() }
        else { video.suspend() }
        logger.notice("event=video_visibility state=\(self.videoVisible ? "shown" : "hidden", privacy: .public)")
        updateWeb()
    }

    private func apply(_ effects: [WindowEffect]) {
        for effect in effects {
            guard presentation.commit(effect) else { continue }
            logger.notice("event=window_effect effect=\(String(describing: effect), privacy: .public) phase=\(String(describing: self.presentation.phase), privacy: .public)")
            switch effect {
            case .show:
                if presentation.displayMode == .companion, let placement, let window {
                    window.collectionBehavior = [.fullScreenAuxiliary, .canJoinAllSpaces]
                    if appliedCompanionID != placement.target.id {
                        if appliedCompanionID == nil { singleScreenFrame = window.frame }
                        window.setFrameAutosaveName("")
                        appliedCompanionID = placement.target.id
                    }
                    window.minSize = NSSize(width: min(minimumWindowWidth, placement.target.usableFrame.width), height: min(660, placement.target.usableFrame.height))
                    if window.frame != placement.target.usableFrame { window.setFrame(placement.target.usableFrame, display: true) }
                    if window.isMiniaturized { window.deminiaturize(nil) }
                    window.orderFrontRegardless()
                } else {
                    window?.collectionBehavior = [.fullScreenPrimary]
                    if appliedCompanionID != nil, let singleScreenFrame, let window {
                        let area: NSRect = placement?.target.usableFrame ?? singleScreenFrame
                        let restored: NSRect = area.contains(singleScreenFrame) ? singleScreenFrame : area.insetBy(dx: 40, dy: 32)
                        window.minSize = NSSize(width: min(minimumWindowWidth, area.width - 80), height: min(660, area.height - 64))
                        window.setFrame(restored, display: false)
                        window.setFrameAutosaveName("AntiBrainRot.PlayWindow")
                        appliedCompanionID = nil
                    }
                    window?.makeKeyAndOrderFront(nil)
                    NSApp.activate(ignoringOtherApps: true)
                }
                if videoVisible && work.update.status == .working { video?.resume() }
                updateWeb()
            case .enterFullscreen, .exitFullscreen:
                window?.toggleFullScreen(nil)
            case .hide, .hideAndReturn:
                window?.orderOut(nil)
                video?.suspend()
                if effect == .hideAndReturn { focusHost() }
            }
        }
    }

    private func focusHost() {
        guard let host, !host.isTerminated else { logger.error("event=return_failed reason=host_unavailable"); return }
        if NSWorkspace.shared.frontmostApplication?.processIdentifier == host.processIdentifier {
            logger.notice("event=return focus=codex state=already_active")
            return
        }
        guard let applicationURL: URL = host.bundleURL else { logger.error("event=return_failed reason=host_bundle_unavailable"); return }
        let configuration: NSWorkspace.OpenConfiguration = NSWorkspace.OpenConfiguration()
        configuration.activates = true
        configuration.createsNewApplicationInstance = false
        configuration.addsToRecentItems = false
        NSApp.yieldActivation(to: host)
        NSWorkspace.shared.openApplication(at: applicationURL, configuration: configuration) { [weak self] application, error in
            Task { @MainActor [weak self] in
                guard let self else { return }
                if let error { self.logger.error("event=return_failed reason=workspace_activation_failed detail=\(error.localizedDescription, privacy: .private)"); return }
                guard application?.processIdentifier == host.processIdentifier else { self.logger.error("event=return_failed reason=unexpected_host_process"); return }
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) { [weak self] in
                    guard let self else { return }
                    if NSWorkspace.shared.frontmostApplication?.processIdentifier == host.processIdentifier { self.logger.notice("event=return focus=codex state=observed") }
                    else { self.logger.error("event=return_failed reason=host_activation_not_observed") }
                }
            }
        }
    }

    /** A direct Ready-button activation affirms its exact notice even if an exposure callback is delayed. */
    private func acknowledgeChosenCompletion(_ session: String, _ turn: String) {
        guard window?.isVisible == true, window?.isMiniaturized == false,
              work.tasks.isEmpty, work.update.notice == CompletionNotice(session: session, turn: turn) else {
            logger.notice("event=ready_acknowledgment state=stale")
            return
        }
        work.confirmCompletionVisible(session, turn)
        work.acknowledgeVisibleCompletion(session, turn)
        logger.notice("event=ready_acknowledged source=button session=\(session, privacy: .public) turn=\(turn, privacy: .public)")
        persistWork()
        updateWeb()
        statusSurface.refresh(currentStatus())
    }

    private func returnFromGame() {
        work.acknowledgeVisibleCompletions()
        statusSurface.refresh(currentStatus())
        if presentation.displayMode == .companion { updateWeb(); focusHost() }
        else { opening.stay(); work.dismiss(); hide(true) }
        persistWork()
    }

    /** The queued closure reads current intent; it never captures a precomputed native command. */
    private func scheduleWindowReconciliation() {
        guard !windowReconciliationScheduled else { return }
        windowReconciliationScheduled = true
        DispatchQueue.main.async { [weak self] in
            guard let self else { return }
            self.windowReconciliationScheduled = false
            self.apply(self.presentation.reconcile())
        }
    }

    private func syncFullscreen() {
        UserDefaults.standard.set(presentation.prefersFullscreen, forKey: "interlude.fullscreen")
        guard ready, let webView else { return }
        let active: Bool = window?.styleMask.contains(.fullScreen) == true
        webView.evaluateJavaScript("window.interlude.setFullscreen(\(active))") { [weak self] _, error in
            if let error { MainActor.assumeIsolated { self?.report(error) } }
        }
    }

    func windowWillEnterFullScreen(_ notification: Notification) { logger.notice("event=fullscreen state=entering"); presentation.willEnterFullscreen() }
    func windowDidEnterFullScreen(_ notification: Notification) {
        clearFullscreenFailure()
        fullscreenRetryCount = 0
        logger.notice("event=fullscreen state=entered")
        syncFullscreen()
        presentation.didEnterFullscreen()
        scheduleWindowReconciliation()
    }
    func windowWillExitFullScreen(_ notification: Notification) { logger.notice("event=fullscreen state=exiting"); presentation.willExitFullscreen(); syncFullscreen() }
    func windowDidExitFullScreen(_ notification: Notification) {
        clearFullscreenFailure()
        fullscreenRetryCount = 0
        logger.notice("event=fullscreen state=exited")
        presentation.didExitFullscreen()
        syncFullscreen()
        scheduleWindowReconciliation()
    }
    func windowDidFailToEnterFullScreen(_ window: NSWindow) {
        guard window === self.window else { return }
        deferFullscreenFailure(.enter)
    }
    func windowDidFailToExitFullScreen(_ window: NSWindow) {
        guard window === self.window else { return }
        deferFullscreenFailure(.exit)
    }

    /** AppKit can report failure immediately before its completion notification; a modal alert must not reenter that transition. */
    private func deferFullscreenFailure(_ failure: FullscreenFailure) {
        clearFullscreenFailure()
        fullscreenFailure = failure
        logger.warning("event=fullscreen_transition warning=reported_failure operation=\(failure.rawValue, privacy: .public)")
        let timer: Timer = Timer(timeInterval: 1, target: self, selector: #selector(confirmFullscreenFailure), userInfo: nil, repeats: false)
        fullscreenFailureTimer = timer
        RunLoop.main.add(timer, forMode: .common)
    }

    private func clearFullscreenFailure() {
        fullscreenFailureTimer?.invalidate()
        fullscreenFailureTimer = nil
        fullscreenFailure = nil
    }

    @objc private func confirmFullscreenFailure() {
        guard let failure: FullscreenFailure = fullscreenFailure else { return }
        clearFullscreenFailure()
        let isFullscreen: Bool = window?.styleMask.contains(.fullScreen) == true
        if (failure == .enter && isFullscreen) || (failure == .exit && !isFullscreen) {
            fullscreenRetryCount = 0
            logger.notice("event=fullscreen state=reconciled operation=\(failure.rawValue, privacy: .public)")
            syncFullscreen()
            if failure == .enter { presentation.didEnterFullscreen() } else { presentation.didExitFullscreen() }
            scheduleWindowReconciliation()
            return
        }
        if fullscreenRetryCount < 2 {
            fullscreenRetryCount += 1
            logger.warning("event=fullscreen_retry operation=\(failure.rawValue, privacy: .public) attempt=\(self.fullscreenRetryCount)")
            apply(failure == .enter ? presentation.retryFullscreenEntry() : presentation.retryFullscreenExit())
            return
        }
        fullscreenRetryCount = 0
        if failure == .enter { presentation.failedToEnterFullscreen() }
        else { presentation.failedToExitFullscreen() }
        syncFullscreen()
        logger.error("event=fullscreen_failed operation=\(failure.rawValue, privacy: .public)")
        let alert: NSAlert = NSAlert()
        alert.messageText = failure == .enter ? "Full screen couldn’t open." : "Full screen couldn’t close."
        alert.informativeText = failure == .enter ? "Try the Full screen button again. Your puzzle is saved." : "Use the green window button to leave full screen, then switch back to Codex. Your puzzle is saved."
        alert.runModal()
    }
    func windowDidMiniaturize(_ notification: Notification) { video?.suspend(); updateWeb() }
    func windowDidDeminiaturize(_ notification: Notification) { if videoVisible && work.update.status == .working { video?.resume() }; updateWeb() }
    func windowDidChangeOcclusionState(_ notification: Notification) { logger.notice("event=surface_exposure exposed=\(self.window?.occlusionState.contains(.visible) == true) active_space=\(self.window?.isOnActiveSpace == true)"); updateWeb() }

    private func finish(_ returnToHost: Bool) {
        hide(returnToHost)
        logger.notice("event=finish state=idle")
    }

    func windowShouldClose(_ sender: NSWindow) -> Bool {
        opening.stay()
        work.acknowledgeVisibleCompletions()
        work.dismiss()
        persistWork()
        hide(true)
        return false
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame else { return }
        guard let body: [String: String] = message.body as? [String: String], let action: String = body["action"] else { report(AntiBrainRotError.invalidInput("game message")); return }
        switch action {
        case "ready": ready = true; logger.notice("event=game_ready"); updateWeb(); syncFullscreen()
        case "dismiss": returnFromGame()
        case "open-source":
            guard let raw: String = body["detail"], let url: URL = URL(string: raw), url.scheme == "https", url.host != nil else { report(AntiBrainRotError.invalidInput("fact source URL")); return }
            if !NSWorkspace.shared.open(url) { report(AntiBrainRotError.invalidInput("fact source could not open")) }
        case "acknowledge-ready":
            guard let session: String = body["session"], let turn: String = body["turn"] else { report(AntiBrainRotError.invalidInput("completion acknowledgement")); return }
            acknowledgeChosenCompletion(session, turn)
        case "return-ready":
            guard let session: String = body["session"], let turn: String = body["turn"] else { report(AntiBrainRotError.invalidInput("completion return")); return }
            acknowledgeChosenCompletion(session, turn)
            returnFromGame()
        case "answer-questions":
            guard let session: String = body["session"], let turn: String = body["turn"] else { report(AntiBrainRotError.invalidInput("question return")); return }
            guard work.update.inputNotice?.session == session, work.update.inputNotice?.turn == turn else { logger.notice("event=input_return state=stale"); updateWeb(); return }
            if presentation.displayMode == .companion { focusHost() }
            else { hide(true) }
        case "input-visible":
            guard let session: String = body["session"], let turn: String = body["turn"],
                  work.update.inputNotice?.session == session, work.update.inputNotice?.turn == turn,
                  window?.isVisible == true, window?.isOnActiveSpace == true, window?.isMiniaturized == false,
                  window?.occlusionState.contains(.visible) == true, presentation.intent == .visible else { logger.notice("event=input_receipt state=stale"); return }
            logger.notice("event=input_visible session=\(session, privacy: .public) turn=\(turn, privacy: .public)")
        case "ready-visible":
            guard let session: String = body["session"], let turn: String = body["turn"] else { report(AntiBrainRotError.invalidInput("completion receipt")); return }
            guard window?.isVisible == true, window?.isOnActiveSpace == true, window?.isMiniaturized == false, window?.occlusionState.contains(.visible) == true, presentation.intent == .visible, work.tasks.isEmpty, work.update.notice == CompletionNotice(session: session, turn: turn) else { logger.notice("event=ready_receipt state=stale"); return }
            work.confirmCompletionVisible(session, turn)
            logger.notice("event=ready_visible session=\(session, privacy: .public) turn=\(turn, privacy: .public)")
        case "fullscreen": toggleFullscreen()
        case "toggle-video": toggleVideo()
        case "escape":
            if presentation.phase != .windowed { apply(presentation.toggleFullscreen()); syncFullscreen() }
            else { opening.stay(); work.acknowledgeVisibleCompletions(); work.dismiss(); persistWork(); hide(true) }
        case "error": logger.error("event=game_error detail=\(body["detail"] ?? "Unknown game error", privacy: .private)")
        default: report(AntiBrainRotError.invalidInput("game action"))
        }
    }

    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction) async -> WKNavigationActionPolicy {
        navigationAction.request.url?.isFileURL == true ? .allow : .cancel
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { report(error) }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { report(error) }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        report(AntiBrainRotError.missingResource("game process"))
        webView.reload()
    }

    private func report(_ error: Error) {
        closeOpeningPrompt()
        logger.error("event=interlude_error detail=\(String(describing: error), privacy: .private)")
        hide(true)
        let alert: NSAlert = NSAlert()
        alert.messageText = "Anti Brain Rot couldn’t open this puzzle."
        alert.informativeText = String(describing: error)
        alert.addButton(withTitle: "Back to Codex")
        alert.runModal()
    }
}

if CommandLine.arguments.contains("--hook") || CommandLine.arguments.contains("--estimate") || CommandLine.arguments.contains("--mcp") || CommandLine.arguments.contains("--identity") {
    do {
        if CommandLine.arguments.contains("--identity") {
            let identity: BuildIdentity = try bundledIdentity()
            let data: Data = try Data(contentsOf: Bundle.main.url(forResource: "Build-Provenance", withExtension: "json")!)
            guard identity.version == Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String else { throw AntiBrainRotError.invalidInput("bundle identity version mismatch") }
            FileHandle.standardOutput.write(data)
        }
        else if CommandLine.arguments.contains("--hook") { try runHook() }
        else if CommandLine.arguments.contains("--estimate") { try runEstimate() }
        else { try runMCP() }
    } catch {
        FileHandle.standardError.write(Data("Anti Brain Rot: \(error)\n".utf8))
        exit(1)
    }
} else {
    let app: NSApplication = NSApplication.shared
    let delegate: AntiBrainRotDelegate = AntiBrainRotDelegate()
    app.delegate = delegate
    app.run()
}
