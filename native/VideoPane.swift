import AppKit
import OSLog
import WebKit

/** Isolates the remote video player from local puzzles, storage and native messages. */
@MainActor final class VideoPane: NSObject, WKNavigationDelegate, WKScriptMessageHandler {
    let view: NSView = NSView()
    private let player: WKWebView
    private let failure: NSStackView = NSStackView()
    private let failureMessage: NSTextField = NSTextField(wrappingLabelWithString: "")
    private let logger: Logger = Logger(subsystem: "com.suhail.interlude", category: "video")
    private var started: Bool = false
    private var suspended: Bool = false
    private var ready: Bool = false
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
        let title: NSTextField = NSTextField(labelWithString: "Video couldn’t load.")
        title.font = .systemFont(ofSize: 20, weight: .semibold)
        title.textColor = .white
        failureMessage.textColor = .lightGray
        failureMessage.alignment = .center
        let retry: NSButton = NSButton(title: "Retry video", target: self, action: #selector(reload))
        retry.bezelStyle = .rounded
        failure.orientation = .vertical
        failure.spacing = 16
        failure.addArrangedSubview(title)
        failure.addArrangedSubview(failureMessage)
        failure.addArrangedSubview(retry)
        failure.translatesAutoresizingMaskIntoConstraints = false
        failure.isHidden = true
        view.addSubview(failure)
        NSLayoutConstraint.activate([
            failure.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            failure.centerYAnchor.constraint(equalTo: view.centerYAnchor),
            failure.widthAnchor.constraint(lessThanOrEqualTo: view.widthAnchor, constant: -48)
        ])
    }

    func resume() {
        if !started { started = true; load() }
        suspended = false
        updatePlayback()
    }

    func beginWork() {
        newWorkPending = true
        resume()
    }

    func suspend() {
        guard started, !suspended else { return }
        suspended = true
        updatePlayback()
    }

    private func updatePlayback() {
        guard ready else { return }
        let script: String = suspended ? "window.loopVideo.suspend()" : newWorkPending ? "window.loopVideo.beginWork()" : "window.loopVideo.resume()"
        if !suspended { newWorkPending = false }
        player.evaluateJavaScript(script) { [weak self] _, error in
            if let error { MainActor.assumeIsolated { self?.showFailure(error) } }
        }
    }

    @objc private func reload() { load() }

    private func load() {
        failure.isHidden = true
        player.isHidden = false
        ready = false
        player.loadHTMLString(html, baseURL: URL(string: "https://com.suhail.interlude/")!)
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
        case "playing": logger.notice("event=video_playing provider=youtube muted=\(body["muted"] ?? "unknown", privacy: .public) volume=\(body["volume"] ?? "unknown", privacy: .public) seconds=\(body["seconds"] ?? "unknown", privacy: .public) rate=\(body["rate"] ?? "unknown", privacy: .public)")
        case "playback-rate": logger.notice("event=video_rate provider=youtube rate=\(body["rate"] ?? "unknown", privacy: .public)")
        case "error": showFailure(NSError(domain: "AntiBrainRot.Video", code: Int(body["code"] ?? "") ?? -1, userInfo: [NSLocalizedDescriptionKey: body["detail"] ?? "YouTube could not play this video."]))
        default: logger.error("event=video_message_invalid")
        }
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { showFailure(error) }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { showFailure(error) }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        showFailure(NSError(domain: "AntiBrainRot.Video", code: 1, userInfo: [NSLocalizedDescriptionKey: "The video player stopped. Retry the video."]))
    }

    private func showFailure(_ error: Error) {
        let failureError: NSError = error as NSError
        if failureError.domain == NSURLErrorDomain && failureError.code == NSURLErrorCancelled { return }
        logger.error("event=video_failed provider=youtube code=\(failureError.code) detail=\(error.localizedDescription, privacy: .private)")
        failureMessage.stringValue = error.localizedDescription
        player.isHidden = true
        failure.isHidden = false
    }
}
