import AppKit
import OSLog
import WebKit

private enum VideoSurface {
    case paused
    case loading
    case playing
    case failed(String)
}

/** Isolates the remote video player from local puzzles, storage and native messages. */
@MainActor final class VideoPane: NSObject, WKNavigationDelegate, WKScriptMessageHandler {
    let view: NSView = NSView()
    private let player: WKWebView
    private let cover: NSView = NSView()
    private let status: NSStackView = NSStackView()
    private let title: NSTextField = NSTextField(labelWithString: "")
    private let detail: NSTextField = NSTextField(wrappingLabelWithString: "")
    private let spinner: NSProgressIndicator = NSProgressIndicator()
    private let retry: NSButton = NSButton(title: "Retry Brain rot video", target: nil, action: nil)
    private let logger: Logger = Logger(subsystem: "com.suhail.interlude", category: "video")
    private var started: Bool = false
    private var suspended: Bool = true
    private var ready: Bool = false
    private var hasFrame: Bool = false
    private var surface: VideoSurface = .paused
    private var loadStarted: TimeInterval?
    private var newWorkPending: Bool = false
    private let html: String

    init(html: String) {
        self.html = html
        let config: WKWebViewConfiguration = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        config.mediaTypesRequiringUserActionForPlayback = []
        config.allowsAirPlayForMediaPlayback = false
        player = WKWebView(frame: .zero, configuration: config)
        super.init()
        player.configuration.userContentController.add(self, name: "video")
        player.navigationDelegate = self
        player.underPageBackgroundColor = .black
        view.wantsLayer = true
        view.layer?.backgroundColor = NSColor.black.cgColor
        player.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(player)
        NSLayoutConstraint.activate([
            player.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            player.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            player.topAnchor.constraint(equalTo: view.topAnchor),
            player.bottomAnchor.constraint(equalTo: view.bottomAnchor)
        ])
        cover.translatesAutoresizingMaskIntoConstraints = false
        cover.wantsLayer = true
        cover.layer?.backgroundColor = NSColor.black.cgColor
        view.addSubview(cover)
        NSLayoutConstraint.activate([
            cover.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            cover.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            cover.topAnchor.constraint(equalTo: view.topAnchor),
            cover.bottomAnchor.constraint(equalTo: view.bottomAnchor)
        ])
        title.font = .systemFont(ofSize: 20, weight: .semibold)
        title.textColor = .white
        detail.textColor = .lightGray
        detail.alignment = .center
        spinner.style = .spinning
        spinner.controlSize = .small
        spinner.isDisplayedWhenStopped = false
        retry.target = self
        retry.action = #selector(reload)
        retry.bezelStyle = .rounded
        status.orientation = .vertical
        status.spacing = 16
        for element: NSView in [spinner, title, detail, retry] { status.addArrangedSubview(element) }
        status.translatesAutoresizingMaskIntoConstraints = false
        cover.addSubview(status)
        NSLayoutConstraint.activate([
            status.centerXAnchor.constraint(equalTo: cover.centerXAnchor),
            status.centerYAnchor.constraint(equalTo: cover.centerYAnchor),
            status.widthAnchor.constraint(lessThanOrEqualTo: cover.widthAnchor, constant: -48),
            status.widthAnchor.constraint(lessThanOrEqualToConstant: 360)
        ])
        render(.paused)
    }

    func resume() {
        suspended = false
        if !started { load() }
        refreshPendingSurface()
        updatePlayback()
    }

    func beginWork() {
        newWorkPending = true
        resume()
    }

    func suspend() {
        suspended = true
        refreshPendingSurface()
        updatePlayback()
    }

    private func updatePlayback() {
        guard ready else { return }
        if case .failed = surface { return }
        let script: String = suspended ? "window.loopVideo.suspend()" : newWorkPending ? "window.loopVideo.beginWork()" : "window.loopVideo.resume()"
        if !suspended { newWorkPending = false }
        player.evaluateJavaScript(script) { [weak self] _, error in
            if let error { MainActor.assumeIsolated { self?.showFailure(error) } }
        }
    }

    @objc private func reload() { load() }

    private func refreshPendingSurface() {
        guard !hasFrame else { return }
        if case .failed = surface { return }
        render(suspended ? .paused : .loading)
    }

    private func load() {
        started = true
        player.isHidden = false
        ready = false
        hasFrame = false
        loadStarted = ProcessInfo.processInfo.systemUptime
        render(suspended ? .paused : .loading)
        logger.notice("event=video_loading provider=youtube")
        player.loadHTMLString(html, baseURL: URL(string: "https://com.suhail.interlude/")!)
    }

    private func render(_ next: VideoSurface) {
        surface = next
        cover.isHidden = false
        spinner.stopAnimation(self)
        spinner.isHidden = true
        retry.isHidden = true
        detail.isHidden = true
        switch next {
        case .paused:
            title.stringValue = "Brain rot video paused"
            detail.stringValue = "It resumes when Codex starts working."
            detail.isHidden = false
        case .loading:
            title.stringValue = "Loading Brain rot video…"
            spinner.isHidden = false
            spinner.startAnimation(self)
        case .playing: cover.isHidden = true
        case .failed(let message):
            title.stringValue = "Brain rot video couldn’t load."
            detail.stringValue = message
            detail.isHidden = false
            retry.isHidden = false
        }
    }

    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction) async -> WKNavigationActionPolicy {
        guard let url: URL = navigationAction.request.url else { return .cancel }
        if url.absoluteString == "about:blank" { return .allow }
        let host: String = url.host ?? ""
        if host == "com.suhail.interlude" { return .allow }
        let provider: Bool = host == "www.youtube-nocookie.com" || host == "www.youtube.com"
        return url.scheme == "https" && provider && navigationAction.targetFrame?.isMainFrame != true && url.path.hasPrefix("/embed/") ? .allow : .cancel
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, let body: [String: String] = message.body as? [String: String] else { return }
        switch body["action"] {
        case "ready": ready = true; updatePlayback()
        case "buffering": if !suspended && !hasFrame { render(.loading) }
        case "paused": if !hasFrame { render(.paused) }
        case "playing":
            guard !suspended else { updatePlayback(); return }
            if !hasFrame, let loadStarted {
                logger.notice("event=video_started provider=youtube startup_ms=\(Int((ProcessInfo.processInfo.systemUptime - loadStarted) * 1000))")
            }
            hasFrame = true
            render(.playing)
            logger.notice("event=video_playing provider=youtube muted=\(body["muted"] ?? "unknown", privacy: .public) volume=\(body["volume"] ?? "unknown", privacy: .public) seconds=\(body["seconds"] ?? "unknown", privacy: .public) rate=\(body["rate"] ?? "unknown", privacy: .public)")
        case "playback-rate": logger.notice("event=video_rate provider=youtube rate=\(body["rate"] ?? "unknown", privacy: .public)")
        case "error": showFailure(NSError(domain: "AntiBrainRot.Video", code: Int(body["code"] ?? "") ?? -1, userInfo: [NSLocalizedDescriptionKey: body["detail"] ?? "YouTube could not play the Brain rot video."]))
        default: logger.error("event=video_message_invalid")
        }
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { showFailure(error) }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { showFailure(error) }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        showFailure(NSError(domain: "AntiBrainRot.Video", code: 1, userInfo: [NSLocalizedDescriptionKey: "The Brain rot video stopped. Try again."]))
    }

    private func showFailure(_ error: Error) {
        let failureError: NSError = error as NSError
        if failureError.domain == NSURLErrorDomain && failureError.code == NSURLErrorCancelled { return }
        logger.error("event=video_failed provider=youtube code=\(failureError.code) detail=\(error.localizedDescription, privacy: .private)")
        player.isHidden = true
        ready = false
        render(.failed(error.localizedDescription))
    }
}
