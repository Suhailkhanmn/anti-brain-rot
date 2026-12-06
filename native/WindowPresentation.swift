enum FullscreenPhase {
    case windowed, entering, fullscreen, exiting
}

enum WindowIntent {
    case visible, hidden, returnToHost
}

enum WindowEffect: Equatable {
    case show, enterFullscreen, exitFullscreen, hide, hideAndReturn
}

/** Serializes macOS Space transitions while lifecycle signals continue arriving. */
struct WindowPresentation {
    private(set) var phase: FullscreenPhase = .windowed
    private(set) var intent: WindowIntent = .hidden
    private(set) var prefersFullscreen: Bool
    private(set) var displayMode: DisplayMode = .single
    private var surfaceVisible: Bool = false
    private var needsDisplayRefresh: Bool = false

    init(prefersFullscreen: Bool) { self.prefersFullscreen = prefersFullscreen }

    mutating func show() -> [WindowEffect] {
        displayMode = .single
        intent = .visible
        needsDisplayRefresh = true
        return reconcile()
    }

    mutating func showCompanion() -> [WindowEffect] {
        displayMode = .companion
        intent = .visible
        needsDisplayRefresh = true
        return reconcile()
    }

    mutating func hide() -> [WindowEffect] {
        intent = .hidden
        return reconcile()
    }

    mutating func returnToHost() -> [WindowEffect] {
        intent = .returnToHost
        return reconcile()
    }

    mutating func toggleFullscreen() -> [WindowEffect] {
        displayMode = .single
        switch phase {
        case .windowed:
            prefersFullscreen = true
        case .fullscreen:
            prefersFullscreen = false
        case .entering, .exiting: return []
        }
        return reconcile()
    }

    mutating func willEnterFullscreen() { phase = .entering; prefersFullscreen = true }

    /** Native observations update immediately and never commit an unissued command. */
    mutating func didEnterFullscreen() { phase = .fullscreen }

    mutating func willExitFullscreen() {
        if phase != .exiting { prefersFullscreen = false }
        phase = .exiting
    }

    mutating func didExitFullscreen() { phase = .windowed }

    mutating func failedToEnterFullscreen() {
        phase = .windowed
        prefersFullscreen = false
    }

    mutating func failedToExitFullscreen() { phase = .fullscreen }

    mutating func retryFullscreenEntry() -> [WindowEffect] { phase = .windowed; return reconcile() }

    mutating func retryFullscreenExit() -> [WindowEffect] { phase = .fullscreen; return reconcile() }

    /** Plan from current intent when the native owner's deferred drain executes. */
    func reconcile() -> [WindowEffect] {
        switch phase {
        case .entering, .exiting: return []
        case .fullscreen:
            if intent != .visible || displayMode == .companion || !prefersFullscreen { return [.exitFullscreen] }
            return !surfaceVisible || needsDisplayRefresh ? [.show] : []
        case .windowed:
            switch intent {
            case .hidden: return surfaceVisible ? [.hide] : []
            case .returnToHost: return [.hideAndReturn]
            case .visible:
                let visibleEffects: [WindowEffect] = !surfaceVisible || needsDisplayRefresh ? [.show] : []
                return prefersFullscreen && displayMode == .single ? visibleEffects + [.enterFullscreen] : visibleEffects
            }
        }
    }

    /** Commit immediately before its synchronous native effect; stale plans are rejected. */
    mutating func commit(_ effect: WindowEffect) -> Bool {
        guard reconcile().contains(effect) else { return false }
        switch effect {
        case .show:
            surfaceVisible = true
            needsDisplayRefresh = false
        case .enterFullscreen: phase = .entering
        case .exitFullscreen: phase = .exiting
        case .hide:
            surfaceVisible = false
            needsDisplayRefresh = false
        case .hideAndReturn:
            surfaceVisible = false
            needsDisplayRefresh = false
            intent = .hidden
        }
        return true
    }
}
