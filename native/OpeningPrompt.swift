import AppKit

/** A non-activating panel gives a choice without intercepting typing in Codex. */
@MainActor final class OpeningPrompt: NSObject {
    private let panel: NSPanel
    private let countdown: NSTextField = NSTextField(labelWithString: "")
    private let onContinue: @MainActor () -> Void
    private let onStay: @MainActor () -> Void
    private let onVideoChoice: @MainActor (Bool) -> Void

    init(disclosesVideo: Bool, onContinue: @escaping @MainActor () -> Void, onStay: @escaping @MainActor () -> Void, onVideoChoice: @escaping @MainActor (Bool) -> Void) {
        self.onContinue = onContinue
        self.onStay = onStay
        self.onVideoChoice = onVideoChoice
        panel = NSPanel(contentRect: NSRect(x: 0, y: 0, width: 384, height: disclosesVideo ? 236 : 148), styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
        super.init()
        panel.title = "Take a quick break?"
        panel.isReleasedWhenClosed = false
        panel.becomesKeyOnlyIfNeeded = true
        panel.hidesOnDeactivate = false
        panel.level = .floating
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.hasShadow = true
        let surface: NSVisualEffectView = NSVisualEffectView()
        surface.material = .popover
        surface.state = .active
        surface.wantsLayer = true
        surface.layer?.cornerRadius = 18
        surface.layer?.masksToBounds = true
        let title: NSTextField = NSTextField(labelWithString: "Take a quick break?")
        title.font = .systemFont(ofSize: 15, weight: .semibold)
        countdown.font = .systemFont(ofSize: 12)
        countdown.textColor = .secondaryLabelColor
        let stay: NSButton = NSButton(title: "Stay in Codex", target: self, action: #selector(stayInCodex))
        let proceed: NSButton = NSButton(title: "Continue to app", target: self, action: #selector(continueToApp))
        for button: NSButton in [stay, proceed] { button.bezelStyle = .rounded; button.controlSize = .large }
        stay.setAccessibilityLabel("Stay in Codex for this task")
        proceed.setAccessibilityLabel("Continue to app now")
        proceed.bezelColor = .controlAccentColor
        let actions: NSStackView = NSStackView(views: [stay, proceed])
        actions.orientation = .horizontal
        actions.spacing = 10
        actions.distribution = .fillEqually
        let content: NSStackView = NSStackView(views: [title, countdown])
        if disclosesVideo {
            let note: NSTextField = NSTextField(wrappingLabelWithString: "Brain rot video uses YouTube and the internet. Starts at 2× with sound at 100% player volume. Hide it anytime.")
            note.font = .systemFont(ofSize: 11)
            note.textColor = .secondaryLabelColor
            content.addArrangedSubview(note)
            let videoChoice: NSButton = NSButton(checkboxWithTitle: "Include Brain rot video", target: self, action: #selector(chooseVideo(_:)))
            videoChoice.state = .on
            videoChoice.setAccessibilityLabel("Include optional Brain rot video from YouTube with sound")
            content.addArrangedSubview(videoChoice)
        }
        content.addArrangedSubview(actions)
        content.orientation = .vertical
        content.alignment = .leading
        content.spacing = 10
        content.translatesAutoresizingMaskIntoConstraints = false
        surface.addSubview(content)
        NSLayoutConstraint.activate([
            content.leadingAnchor.constraint(equalTo: surface.leadingAnchor, constant: 20),
            content.trailingAnchor.constraint(equalTo: surface.trailingAnchor, constant: -20),
            content.centerYAnchor.constraint(equalTo: surface.centerYAnchor),
            actions.widthAnchor.constraint(equalTo: content.widthAnchor)
        ])
        panel.contentView = surface
    }

    func show(_ seconds: Int, _ hostArea: NSRect) {
        updateCountdown(seconds)
        panel.setFrameOrigin(NSPoint(x: hostArea.midX - panel.frame.width / 2, y: hostArea.midY - panel.frame.height / 2))
        panel.orderFrontRegardless()
    }

    func updateCountdown(_ seconds: Int) {
        let text: String = "Codex is working. Opening in \(seconds) \(seconds == 1 ? "second" : "seconds")."
        if countdown.stringValue != text { countdown.stringValue = text }
    }

    func close() { panel.close() }
    @objc private func continueToApp() { onContinue() }
    @objc private func chooseVideo(_ sender: NSButton) { onVideoChoice(sender.state == .on) }
    @objc private func stayInCodex() { onStay() }
}
