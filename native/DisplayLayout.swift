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

enum DisplayLayoutError: Error {
    case noDisplays
    case codexWindowUnavailable
}

/** Uses window geometry only; no window titles, screen recording or accessibility access. */
func chooseDisplay(_ displays: [DisplayArea], _ hostFrame: CGRect?, _ previousTarget: UInt32?) throws -> DisplayPlacement {
    guard let first: DisplayArea = displays.first else { throw DisplayLayoutError.noDisplays }
    if displays.count == 1 { return DisplayPlacement(mode: .single, hostID: first.id, target: first) }
    guard let hostFrame else { throw DisplayLayoutError.codexWindowUnavailable }
    let host: DisplayArea = displays.max(by: { intersectionArea($0.frame, hostFrame) < intersectionArea($1.frame, hostFrame) })!
    let others: [DisplayArea] = displays.filter({ $0.id != host.id })
    let target: DisplayArea = others.first(where: { $0.id == previousTarget }) ?? others.max(by: { $0.usableFrame.width * $0.usableFrame.height < $1.usableFrame.width * $1.usableFrame.height })!
    return DisplayPlacement(mode: .companion, hostID: host.id, target: target)
}

private func intersectionArea(_ first: CGRect, _ second: CGRect) -> CGFloat {
    let overlap: CGRect = first.intersection(second)
    return overlap.isNull ? 0 : overlap.width * overlap.height
}

@MainActor func currentDisplayPlacement(_ hostPID: pid_t?, _ previousTarget: UInt32?) throws -> DisplayPlacement {
    let displays: [DisplayArea] = NSScreen.screens.compactMap { screen in
        guard let number: NSNumber = screen.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? NSNumber else { return nil }
        return DisplayArea(id: number.uint32Value, frame: screen.frame, usableFrame: screen.visibleFrame)
    }
    if displays.count == 1 { return try chooseDisplay(displays, nil, previousTarget) }
    guard let hostPID, let primary: NSScreen = NSScreen.screens.first,
          let windows: [[String: Any]] = CGWindowListCopyWindowInfo([.optionAll, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] else { throw DisplayLayoutError.codexWindowUnavailable }
    let hostWindows: [(frame: CGRect, onScreen: Bool)] = windows.compactMap { raw -> (frame: CGRect, onScreen: Bool)? in
        guard (raw[kCGWindowOwnerPID as String] as? NSNumber)?.int32Value == hostPID,
              (raw[kCGWindowLayer as String] as? NSNumber)?.intValue == 0,
              let bounds: NSDictionary = raw[kCGWindowBounds as String] as? NSDictionary,
              let frame: CGRect = CGRect(dictionaryRepresentation: bounds), frame.width > 400, frame.height > 300 else { return nil }
        return (CGRect(x: frame.minX, y: primary.frame.maxY - frame.maxY, width: frame.width, height: frame.height), (raw[kCGWindowIsOnscreen as String] as? NSNumber)?.boolValue == true)
    }
    let hostFrame: CGRect? = hostWindows.max(by: { first, second in
        if first.onScreen != second.onScreen { return !first.onScreen }
        return first.frame.width * first.frame.height < second.frame.width * second.frame.height
    })?.frame
    return try chooseDisplay(displays, hostFrame, previousTarget)
}
