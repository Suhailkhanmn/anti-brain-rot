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

    init(prefersFullscreen: Bool) { self.prefersFullscreen = prefersFullscreen }

    mutating func show() -> [WindowEffect] {
        displayMode = .single
        intent = .visible
        return reconcile()
    }

    mutating func showCompanion() -> [WindowEffect] {
        displayMode = .companion
        intent = .visible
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
            phase = .entering
            return [.enterFullscreen]
        case .fullscreen:
            prefersFullscreen = false
            phase = .exiting
            return [.exitFullscreen]
        case .entering, .exiting: return []
        }
    }

    mutating func willEnterFullscreen() { phase = .entering; prefersFullscreen = true }

    mutating func didEnterFullscreen() -> [WindowEffect] {
        phase = .fullscreen
        if intent == .visible && displayMode == .single { return [] }
        return reconcile()
    }

    mutating func willExitFullscreen() {
        if phase != .exiting { prefersFullscreen = false }
        phase = .exiting
    }

    mutating func didExitFullscreen() -> [WindowEffect] {
        phase = .windowed
        return reconcile()
    }

    mutating func failedToEnterFullscreen() {
        phase = .windowed
        prefersFullscreen = false
    }

    mutating func failedToExitFullscreen() { phase = .fullscreen }

    mutating func retryFullscreenEntry() -> [WindowEffect] { phase = .windowed; return reconcile() }

    mutating func retryFullscreenExit() -> [WindowEffect] { phase = .fullscreen; return reconcile() }

    private mutating func reconcile() -> [WindowEffect] {
        switch phase {
        case .entering, .exiting: return []
        case .fullscreen:
            guard intent != .visible || displayMode == .companion else { return [.show] }
            phase = .exiting
            return [.exitFullscreen]
        case .windowed:
            switch intent {
            case .hidden: return [.hide]
            case .returnToHost: return [.hideAndReturn]
            case .visible:
                if prefersFullscreen && displayMode == .single { phase = .entering; return [.show, .enterFullscreen] }
                return [.show]
            }
        }
    }
}
