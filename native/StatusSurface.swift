import AppKit

struct CompanionStatus {
    let title: String
    let detail: String
    let lastSignal: Date?
    let trackingProblem: String?
    let installationProblem: String?
}

/** Provides deliberate launch and recovery without inventing a running Codex task. */
@MainActor final class StatusSurface: NSObject, NSWindowDelegate {
    private var window: NSWindow?
    private var openPuzzle: (@MainActor () -> Void)?
    private var resetTracking: (@MainActor () -> Void)?
    private var titleField: NSTextField?
    private var detailField: NSTextField?
    private var signalField: NSTextField?

    func show(_ status: CompanionStatus, _ onOpenPuzzle: @escaping @MainActor () -> Void, _ onResetTracking: @escaping @MainActor () -> Void) {
        openPuzzle = onOpenPuzzle
        resetTracking = onResetTracking
        let panel: NSWindow = window ?? NSWindow(contentRect: NSRect(x: 0, y: 0, width: 460, height: 340), styleMask: [.titled, .closable], backing: .buffered, defer: false)
        panel.title = "Anti Brain Rot"
        panel.isReleasedWhenClosed = false
        panel.delegate = self
        let content: NSStackView = NSStackView()
        content.orientation = .vertical
        content.alignment = .leading
        content.spacing = 16
        content.translatesAutoresizingMaskIntoConstraints = false
        let title: NSTextField = NSTextField(labelWithString: status.title)
        title.font = .systemFont(ofSize: 25, weight: .semibold)
        titleField = title
        let detail: NSTextField = NSTextField(wrappingLabelWithString: status.detail)
        detail.font = .systemFont(ofSize: 14)
        detail.textColor = .secondaryLabelColor
        detailField = detail
        content.addArrangedSubview(title)
        content.addArrangedSubview(detail)
        if let problem: String = status.installationProblem {
            let error: NSTextField = NSTextField(wrappingLabelWithString: problem)
            error.textColor = .systemRed
            content.addArrangedSubview(error)
        }
        if let problem: String = status.trackingProblem {
            let error: NSTextField = NSTextField(wrappingLabelWithString: problem)
            error.textColor = .systemRed
            content.addArrangedSubview(error)
            let reset: NSButton = NSButton(title: "Reset work tracking", target: self, action: #selector(reset))
            reset.bezelStyle = .rounded
            content.addArrangedSubview(reset)
        }
        let freshness: NSTextField = NSTextField(wrappingLabelWithString: signalText(status.lastSignal))
        freshness.font = .systemFont(ofSize: 12)
        freshness.textColor = .secondaryLabelColor
        signalField = freshness
        content.addArrangedSubview(freshness)
        let open: NSButton = NSButton(title: "Open saved puzzle", target: self, action: #selector(openSavedPuzzle))
        open.isEnabled = status.installationProblem == nil
        open.bezelStyle = .rounded
        open.keyEquivalent = "\r"
        content.addArrangedSubview(open)
        let note: NSTextField = NSTextField(wrappingLabelWithString: "Puzzles stay on this Mac. Optional Brain rot video uses YouTube and the internet, starting at 2× with sound at 100% player volume. Hide it anytime.")
        note.font = .systemFont(ofSize: 11)
        note.textColor = .secondaryLabelColor
        content.addArrangedSubview(note)
        let surface: NSView = NSView()
        surface.addSubview(content)
        NSLayoutConstraint.activate([
            content.leadingAnchor.constraint(equalTo: surface.leadingAnchor, constant: 28),
            content.trailingAnchor.constraint(equalTo: surface.trailingAnchor, constant: -28),
            content.topAnchor.constraint(equalTo: surface.topAnchor, constant: 28),
            content.bottomAnchor.constraint(equalTo: surface.bottomAnchor, constant: -28)
        ])
        panel.contentView = surface
        panel.setContentSize(NSSize(width: 460, height: max(310, content.fittingSize.height + 56)))
        if window == nil { panel.center() }
        window = panel
        panel.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    /** Refresh an already-open status surface without presenting or activating it. */
    func refresh(_ status: CompanionStatus) {
        guard window?.isVisible == true else { return }
        titleField?.stringValue = status.title
        detailField?.stringValue = status.detail
        signalField?.stringValue = signalText(status.lastSignal)
    }

    private func signalText(_ signal: Date?) -> String {
        guard let signal else { return "Setup not verified. After installing, review the seven local hooks in Codex using /hooks, then restart Codex once. This app never approves Codex actions." }
        let date: String = DateFormatter.localizedString(from: signal, dateStyle: .medium, timeStyle: .short)
        return "Last Codex signal: \(date)"
    }

    func close() { window?.orderOut(nil) }
    @objc private func openSavedPuzzle() { close(); openPuzzle?() }
    @objc private func reset() { resetTracking?() }
}
