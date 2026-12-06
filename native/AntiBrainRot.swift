import AppKit
import Foundation
import OSLog
import WebKit

struct HookInput: Decodable {
    let session_id: String
    let turn_id: String?
    let hook_event_name: String
}

struct EstimateInput: Decodable {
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

struct WorkSnapshot: Codable {
    let version: Int
    let hostProcessID: Int32
    let work: WorkLedger
    let opening: OpeningGate
}

func validatedIdentifier(_ value: String, _ field: String) throws -> String {
    guard !value.isEmpty, value.count < 200, value.unicodeScalars.allSatisfy({ CharacterSet.alphanumerics.contains($0) || "-_:".unicodeScalars.contains($0) }) else {
        throw AntiBrainRotError.invalidInput(field)
    }
    return value
}

func sendEvent(_ action: String, _ session: String, _ turn: String, _ seconds: Int?) throws {
    var components: URLComponents = URLComponents()
    components.scheme = "interlude-codex"
    components.host = action
    components.queryItems = [URLQueryItem(name: "session", value: session), URLQueryItem(name: "turn", value: turn)]
    if let seconds { components.queryItems?.append(URLQueryItem(name: "seconds", value: String(seconds))) }
    guard let url: URL = components.url else { throw AntiBrainRotError.invalidInput("event URL") }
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
    let action: String
    switch input.hook_event_name {
    case "UserPromptSubmit": action = "start"
    case "Stop": action = "finish"
    case "Interrupt", "SessionEnd": action = "cancel"
    case "PermissionRequest", "PreToolUse": action = "wait"
    case "PreModelRequest": action = "resume"
    default: throw AntiBrainRotError.invalidInput("unsupported hook event")
    }
    try sendEvent(action, session, turn, nil)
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
    private var openingPrompt: OpeningPrompt?
    private var openingTimer: Timer?
    private var fullscreenFailure: FullscreenFailure?
    private var fullscreenFailureTimer: Timer?
    private var fullscreenRetryCount: Int = 0
    private var context: WorkContext? { work.current }
    private var host: NSRunningApplication?
    private var ready: Bool = false
    private var paused: Bool = false
    private let logger: Logger = Logger(subsystem: "com.suhail.interlude", category: "lifecycle")
    private let codexBundleID: String = "com.openai.codex"

    func applicationDidFinishLaunching(_ notification: Notification) {
        NSApp.setActivationPolicy(.regular)
        paused = UserDefaults.standard.bool(forKey: "interlude.paused")
        videoVisible = UserDefaults.standard.object(forKey: "interlude.videoVisible") == nil || UserDefaults.standard.bool(forKey: "interlude.videoVisible")
        let preference: Any? = UserDefaults.standard.object(forKey: "interlude.fullscreen")
        presentation = WindowPresentation(prefersFullscreen: preference == nil || UserDefaults.standard.bool(forKey: "interlude.fullscreen"))
        do { try restoreWork() } catch { report(error) }
        configureMenu()
        NSWorkspace.shared.notificationCenter.addObserver(self, selector: #selector(hostTerminated(_:)), name: NSWorkspace.didTerminateApplicationNotification, object: nil)
        NSWorkspace.shared.notificationCenter.addObserver(self, selector: #selector(hostActivated(_:)), name: NSWorkspace.didActivateApplicationNotification, object: nil)
    }

    func applicationDidBecomeActive(_ notification: Notification) {
        logger.notice("event=focus target=game")
    }

    func application(_ application: NSApplication, open urls: [URL]) {
        for url in urls {
            do { try receive(url) }
            catch { report(error) }
        }
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { false }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        return false
    }

    func applicationWillTerminate(_ notification: Notification) {
        persistWork()
        closeOpeningPrompt()
        clearFullscreenFailure()
        NSWorkspace.shared.notificationCenter.removeObserver(self)
    }

    @objc private func hostTerminated(_ notification: Notification) {
        guard let app: NSRunningApplication = notification.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication else { return }
        if app.bundleIdentifier == codexBundleID { opening.clear(); closeOpeningPrompt(); work.clear(); persistWork(); finish(false) }
    }

    @objc private func hostActivated(_ notification: Notification) {
        guard let app: NSRunningApplication = notification.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication else { return }
        if app.bundleIdentifier == codexBundleID { logger.notice("event=focus target=codex") }
    }

    private func configureMenu() {
        let item: NSStatusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        item.button?.image = NSImage(systemSymbolName: "circle.grid.2x2", accessibilityDescription: "Anti Brain Rot")
        let menu: NSMenu = NSMenu()
        menu.addItem(NSMenuItem(title: "Anti Brain Rot", action: nil, keyEquivalent: ""))
        let resume: NSMenuItem = NSMenuItem(title: "Return to puzzle", action: #selector(showCurrent), keyEquivalent: "")
        resume.target = self
        menu.addItem(resume)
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
    }

    @objc private func quitApp() {
        closeOpeningPrompt()
        hide(true)
        NSApp.terminate(nil)
    }

    @objc private func showCurrent() {
        guard !paused, context != nil else { return }
        guard work.present() == .open else { return }
        opening.presentManually()
        persistWork()
        closeOpeningPrompt()
        do { try show(); window?.makeKeyAndOrderFront(nil); NSApp.activate(ignoringOtherApps: true) } catch { report(error) }
    }

    private func receive(_ url: URL) throws {
        guard url.scheme == "interlude-codex", let action: String = url.host, let parts: URLComponents = URLComponents(url: url, resolvingAgainstBaseURL: false) else { throw AntiBrainRotError.invalidInput("URL") }
        let query: [URLQueryItem] = parts.queryItems ?? []
        let session: String = try validatedIdentifier(query.first(where: { $0.name == "session" })?.value ?? "", "session")
        let turn: String = try validatedIdentifier(query.first(where: { $0.name == "turn" })?.value ?? "", "turn")
        let change: PresentationChange
        switch action {
        case "start":
            guard !paused else { return }
            host = NSRunningApplication.runningApplications(withBundleIdentifier: codexBundleID).first
            change = work.start(session, turn)
        case "estimate":
            guard let raw: String = query.first(where: { $0.name == "seconds" })?.value, let seconds: Int = Int(raw), (5...14400).contains(seconds) else { throw AntiBrainRotError.invalidInput("seconds") }
            work.estimate(session, turn, seconds)
            change = .refresh
        case "finish":
            change = work.finish(session, turn)
        case "cancel":
            change = work.cancel(session, turn)
        case "wait":
            change = work.wait(session, turn)
        case "resume":
            change = work.resume(session, turn)
        default: throw AntiBrainRotError.invalidInput("unknown action")
        }
        if action == "start" && change != .none {
            let surface: OpeningSurface = window?.isVisible == true && window?.isOnActiveSpace == true && presentation.intent == .visible && (presentation.displayMode == .companion || NSApp.isActive) ? .visible : .hidden
            opening.register(OpeningTask(session: session, turn: turn), surface)
        }
        opening.synchronize(work.tasks, work.presentation)
        persistWork()
        if work.presentation != .playing { closeOpeningPrompt() }
        logger.notice("event=signal action=\(action, privacy: .public) presentation=\(self.work.presentation.rawValue, privacy: .public) active_tasks=\(self.work.tasks.count) pending_notices=\(self.work.completionNotices.count) ready_notices=\(self.work.update?.pendingCount ?? 0) session=\(session, privacy: .public) turn=\(turn, privacy: .public)")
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
        case .none: break
        }
        if action == "start" && change != .none && work.presentation == .playing && openingTimer == nil && presentation.intent == .visible && videoVisible { video?.beginWork() }
    }

    private func requestAutomaticOpening() throws {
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
                let display: DisplayPlacement = try currentDisplayPlacement(host?.processIdentifier, appliedCompanionID)
                guard let screen: NSScreen = NSScreen.screens.first(where: { ($0.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? NSNumber)?.uint32Value == display.hostID }) else { throw DisplayLayoutError.noDisplays }
                openingPrompt = OpeningPrompt(onContinue: { [weak self] in self?.continueOpening() }, onStay: { [weak self] in self?.stayInCodex() })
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
        if window == nil { try createWindow() }
        guard let window else { throw AntiBrainRotError.missingResource("window") }
        placement = try currentDisplayPlacement(host?.processIdentifier, appliedCompanionID)
        let effects: [WindowEffect] = placement?.mode == .companion ? presentation.showCompanion() : presentation.show()
        updateWeb()
        apply(effects)
        let actualDisplay: UInt32 = (window.screen?.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? NSNumber)?.uint32Value ?? 0
        let foregroundAfter: pid_t = NSWorkspace.shared.frontmostApplication?.processIdentifier ?? 0
        logger.notice("event=show state=working mode=\(self.presentation.displayMode.rawValue, privacy: .public) target_display=\(self.placement?.target.id ?? 0) actual_display=\(actualDisplay) host_display=\(self.placement?.hostID ?? 0) width=\(Int(window.frame.width)) height=\(Int(window.frame.height)) host_focused=\(self.host?.isActive == true) foreground_before=\(foregroundBefore) foreground_after=\(foregroundAfter)")
    }

    /** Restore only within the same Codex process; a new host process starts a fresh work ledger. */
    private func restoreWork() throws {
        guard !paused, let data: Data = UserDefaults.standard.data(forKey: "interlude.workSnapshot") else { return }
        let snapshot: WorkSnapshot = try JSONDecoder().decode(WorkSnapshot.self, from: data)
        guard snapshot.version == 1 else { throw AntiBrainRotError.invalidInput("saved work status version") }
        guard let app: NSRunningApplication = NSRunningApplication.runningApplications(withBundleIdentifier: codexBundleID).first(where: { $0.processIdentifier == snapshot.hostProcessID }) else {
            UserDefaults.standard.removeObject(forKey: "interlude.workSnapshot")
            logger.notice("event=work_restored state=expired_host")
            return
        }
        host = app
        work = snapshot.work
        opening = snapshot.opening
        opening.prepareForRelaunch()
        opening.synchronize(work.tasks, work.presentation)
        logger.notice("event=work_restored active_tasks=\(self.work.tasks.count) pending_notices=\(self.work.completionNotices.count)")
    }

    private func persistWork() {
        guard let host else { return }
        do {
            let snapshot: WorkSnapshot = WorkSnapshot(version: 1, hostProcessID: host.processIdentifier, work: work, opening: opening)
            UserDefaults.standard.set(try JSONEncoder().encode(snapshot), forKey: "interlude.workSnapshot")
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
        guard ready, let update: GameUpdate = work.update, let webView else { return }
        do {
            let data: Data = try JSONEncoder().encode(update)
            guard let json: String = String(data: data, encoding: .utf8) else { throw AntiBrainRotError.invalidInput("context encoding") }
            webView.evaluateJavaScript("window.interlude.setDisplayMode('\(presentation.displayMode.rawValue)');window.interlude.setVideoVisible(\(videoVisible));window.interlude.update(\(json))") { [weak self] _, error in
                if let error { MainActor.assumeIsolated { self?.report(error) } }
            }
        } catch { report(error) }
    }

    private func hide(_ returnToHost: Bool) {
        video?.suspend()
        apply(returnToHost ? presentation.returnToHost() : presentation.hide())
    }

    private func toggleVideo() {
        guard let window, let splitView, let video else { report(AntiBrainRotError.missingResource("video layout")); return }
        videoVisible.toggle()
        UserDefaults.standard.set(videoVisible, forKey: "interlude.videoVisible")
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
        if videoVisible && window.isVisible && !window.isMiniaturized && work.presentation != .attention { video.resume() }
        else { video.suspend() }
        logger.notice("event=video_visibility state=\(self.videoVisible ? "shown" : "hidden", privacy: .public)")
        updateWeb()
    }

    private func apply(_ effects: [WindowEffect]) {
        for effect in effects {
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
                if videoVisible { video?.resume() }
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
        guard let host else { logger.error("event=return_failed reason=host_unavailable"); return }
        if host.activate(options: []) { logger.notice("event=return focus=codex") }
        else { logger.error("event=return_failed reason=host_activation_failed") }
    }

    private func returnFromGame() {
        work.acknowledgeAllCompletions()
        if presentation.displayMode == .companion { updateWeb(); focusHost() }
        else { opening.stay(); work.dismiss(); hide(true) }
        persistWork()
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
        apply(presentation.didEnterFullscreen())
    }
    func windowWillExitFullScreen(_ notification: Notification) { logger.notice("event=fullscreen state=exiting"); presentation.willExitFullscreen(); syncFullscreen() }
    func windowDidExitFullScreen(_ notification: Notification) {
        clearFullscreenFailure()
        fullscreenRetryCount = 0
        logger.notice("event=fullscreen state=exited")
        let effects: [WindowEffect] = presentation.didExitFullscreen()
        syncFullscreen()
        DispatchQueue.main.async { [weak self] in self?.apply(effects) }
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
            apply(failure == .enter ? presentation.didEnterFullscreen() : presentation.didExitFullscreen())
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
    func windowDidMiniaturize(_ notification: Notification) { video?.suspend() }
    func windowDidDeminiaturize(_ notification: Notification) { if videoVisible && work.presentation != .attention { video?.resume() } }

    private func finish(_ returnToHost: Bool) {
        hide(returnToHost)
        logger.notice("event=finish state=idle")
    }

    func windowShouldClose(_ sender: NSWindow) -> Bool {
        opening.stay()
        work.acknowledgeAllCompletions()
        work.dismiss()
        persistWork()
        hide(true)
        return false
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame else { return }
        guard let body: [String: String] = message.body as? [String: String], let action: String = body["action"] else { report(AntiBrainRotError.invalidInput("game message")); return }
        switch action {
        case "ready": ready = true; updateWeb(); syncFullscreen()
        case "dismiss": returnFromGame()
        case "open-source":
            guard let raw: String = body["detail"], let url: URL = URL(string: raw), url.scheme == "https", url.host != nil else { report(AntiBrainRotError.invalidInput("fact source URL")); return }
            if !NSWorkspace.shared.open(url) { report(AntiBrainRotError.invalidInput("fact source could not open")) }
        case "acknowledge-ready":
            guard let session: String = body["session"], let turn: String = body["turn"] else { report(AntiBrainRotError.invalidInput("completion acknowledgement")); return }
            work.acknowledgeCompletion(session, turn)
            persistWork()
            updateWeb()
        case "ready-visible":
            guard let session: String = body["session"], let turn: String = body["turn"] else { report(AntiBrainRotError.invalidInput("completion receipt")); return }
            guard work.tasks.isEmpty, work.update?.notice == CompletionNotice(session: session, turn: turn) else { logger.notice("event=ready_receipt state=stale"); return }
            logger.notice("event=ready_visible session=\(session, privacy: .public) turn=\(turn, privacy: .public)")
        case "fullscreen": toggleFullscreen()
        case "toggle-video": toggleVideo()
        case "escape":
            if presentation.phase != .windowed { apply(presentation.toggleFullscreen()); syncFullscreen() }
            else { opening.stay(); work.acknowledgeAllCompletions(); work.dismiss(); persistWork(); hide(true) }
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

if CommandLine.arguments.contains("--hook") || CommandLine.arguments.contains("--estimate") || CommandLine.arguments.contains("--mcp") {
    do {
        if CommandLine.arguments.contains("--hook") { try runHook() }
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
