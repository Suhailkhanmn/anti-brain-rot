import AppKit

enum DisplayMode: String { case single, companion }

struct DisplayArea: Equatable {
    let id: UInt32
    let frame: CGRect
    let usableFrame: CGRect
}

struct DisplayPlacement: Equatable {
    let mode: DisplayMode
    let hostID: UInt32
    let target: DisplayArea
}

struct DisplayGeometry: Equatable {
    let id: UInt32
    let frame: CGRect
}

/** Dock/menu changes and native fullscreen alter usable bounds without changing the monitor arrangement. */
func displayGeometry(_ displays: [DisplayArea]) -> [DisplayGeometry] {
    displays.map({ DisplayGeometry(id: $0.id, frame: $0.frame) }).sorted(by: { $0.id < $1.id })
}

@MainActor func currentDisplayAreas() -> [DisplayArea] {
    NSScreen.screens.compactMap { screen in
        guard let number: NSNumber = screen.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? NSNumber else { return nil }
        return DisplayArea(id: number.uint32Value, frame: screen.frame, usableFrame: screen.visibleFrame)
    }
}

enum DisplayLayoutError: Error {
    case noDisplays
    case codexWindowUnavailable
}

/** Uses window geometry only; no window titles, screen recording or accessibility access. */
func chooseDisplay(_ displays: [DisplayArea], _ hostFrame: CGRect?, _ previousTarget: UInt32?) throws -> DisplayPlacement {
    guard let first: DisplayArea = displays.first else { throw DisplayLayoutError.noDisplays }
    if displays.count == 1 { return DisplayPlacement(mode: .single, hostID: first.id, target: first) }
    guard let hostFrame, validDisplayFrame(hostFrame),
          let host: DisplayArea = displays.filter({ intersectionArea($0.frame, hostFrame) > 0 }).max(by: { intersectionArea($0.frame, hostFrame) < intersectionArea($1.frame, hostFrame) }) else { throw DisplayLayoutError.codexWindowUnavailable }
    let others: [DisplayArea] = displays.filter({ $0.id != host.id })
    let target: DisplayArea = others.first(where: { $0.id == previousTarget }) ?? others.max(by: { $0.usableFrame.width * $0.usableFrame.height < $1.usableFrame.width * $1.usableFrame.height })!
    return DisplayPlacement(mode: .companion, hostID: host.id, target: target)
}

private func intersectionArea(_ first: CGRect, _ second: CGRect) -> CGFloat {
    let overlap: CGRect = first.intersection(second)
    return overlap.isNull ? 0 : overlap.width * overlap.height
}

private func validDisplayFrame(_ frame: CGRect) -> Bool {
    frame.origin.x.isFinite && frame.origin.y.isFinite && frame.width.isFinite && frame.height.isFinite && frame.width > 0 && frame.height > 0
}

/** Input is the platform's front-to-back on-screen normal-window inventory. */
func frontmostHostFrame(_ orderedFrames: [CGRect], _ displays: [DisplayArea]) throws -> CGRect {
    guard let frame: CGRect = orderedFrames.first(where: { frame in
        validDisplayFrame(frame) && displays.contains(where: { intersectionArea($0.frame, frame) > 0 })
    }) else { throw DisplayLayoutError.codexWindowUnavailable }
    return frame
}

@MainActor func currentDisplayPlacement(_ hostPID: pid_t?, _ previousTarget: UInt32?) throws -> DisplayPlacement {
    let displays: [DisplayArea] = currentDisplayAreas()
    if displays.count == 1 { return try chooseDisplay(displays, nil, previousTarget) }
    guard let hostPID, let primary: NSScreen = NSScreen.screens.first,
          let windows: [[String: Any]] = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] else { throw DisplayLayoutError.codexWindowUnavailable }
    let hostWindows: [CGRect] = windows.compactMap { raw -> CGRect? in
        guard (raw[kCGWindowOwnerPID as String] as? NSNumber)?.int32Value == hostPID,
              (raw[kCGWindowLayer as String] as? NSNumber)?.intValue == 0,
              let bounds: NSDictionary = raw[kCGWindowBounds as String] as? NSDictionary,
              let frame: CGRect = CGRect(dictionaryRepresentation: bounds), validDisplayFrame(frame) else { return nil }
        return CGRect(x: frame.minX, y: primary.frame.maxY - frame.maxY, width: frame.width, height: frame.height)
    }
    let hostFrame: CGRect = try frontmostHostFrame(hostWindows, displays)
    return try chooseDisplay(displays, hostFrame, previousTarget)
}
