// SPDX-License-Identifier: GPL-3.0-or-later
// macOS reader for YomiDesktop. Speaks the same JSON-lines protocol (protocol 1) as native/TextProbe.exe:
// events on stdout, commands on stdin. Reads the character under the pointer with the Accessibility API,
// falls back to Apple Vision OCR on a screen capture around the pointer. Never records typed keys: only
// the scan key and Esc are looked at.
import AppKit
import ApplicationServices
import ScreenCaptureKit
import Vision

// MARK: - Output

let outQueue = DispatchQueue(label: "out")
func send(_ object: [String: Any]) {
    guard let data = try? JSONSerialization.data(withJSONObject: object, options: [.withoutEscapingSlashes]) else { return }
    outQueue.async {
        FileHandle.standardOutput.write(data)
        FileHandle.standardOutput.write(Data([0x0A]))
    }
}

/// Diagnostics on stderr (main.cjs shows them only with YOMIDESKTOP_DEBUG=1). Never includes recognised text.
func debug(_ message: String) { FileHandle.standardError.write(Data((message + "\n").utf8)) }

// MARK: - Shared state (touched from main thread, stdin thread and worker)

final class State {
    private let lock = NSLock()
    private var _enabled = true, _ocr = true, _extent = 50, _scanKey = 0x10
    private var _own: Set<pid_t> = [getpid()]
    func get<T>(_ f: (State) -> T) -> T { lock.lock(); defer { lock.unlock() }; return f(self) }
    func set(_ f: (State) -> Void) { lock.lock(); f(self); lock.unlock() }
    var enabled: Bool { get { get { $0._enabled } } set { set { $0._enabled = newValue } } }
    var ocr: Bool { get { get { $0._ocr } } set { set { $0._ocr = newValue } } }
    var extent: Int { get { get { $0._extent } } set { set { $0._extent = newValue } } }
    var scanKey: Int { get { get { $0._scanKey } } set { set { $0._scanKey = newValue } } }
    var own: Set<pid_t> { get { get { $0._own } } set { set { $0._own = newValue } } }
}
let state = State()

// MARK: - Scan key (Windows VK codes from main.cjs → macOS)

enum ScanKey {
    case modifier(CGEventFlags)
    case key(UInt16)
    case mouse(Int)  // CGMouseButton raw value
    case none        // a key macOS has no code for: never scans
}
let vkToMac: [Int: UInt16] = {
    var m: [Int: UInt16] = [
        0x41: 0, 0x53: 1, 0x44: 2, 0x46: 3, 0x48: 4, 0x47: 5, 0x5A: 6, 0x58: 7, 0x43: 8, 0x56: 9, 0x42: 11,
        0x51: 12, 0x57: 13, 0x45: 14, 0x52: 15, 0x59: 16, 0x54: 17, 0x31: 18, 0x32: 19, 0x33: 20, 0x34: 21,
        0x36: 22, 0x35: 23, 0x39: 25, 0x37: 26, 0x38: 28, 0x30: 29, 0x4F: 31, 0x55: 32, 0x49: 34, 0x50: 35,
        0x4C: 37, 0x4A: 38, 0x4B: 40, 0x4E: 45, 0x4D: 46, 0x20: 49, 0x09: 48, 0x08: 51, 0x0D: 36,
        0xC0: 50, 0xBD: 27, 0xBB: 24, 0xDB: 33, 0xDD: 30, 0xDC: 42, 0xBA: 41, 0xDE: 39, 0xBC: 43, 0xBE: 47, 0xBF: 44,
        0x25: 123, 0x27: 124, 0x28: 125, 0x26: 126, 0x2E: 117, 0x24: 115, 0x23: 119, 0x21: 116, 0x22: 121,
    ]
    let f: [UInt16] = [122, 120, 99, 118, 96, 97, 98, 100, 101, 109, 103, 111, 105, 107, 113, 106, 64, 79, 80, 90]
    for (i, code) in f.enumerated() { m[0x70 + i] = code }  // F1–F20
    return m
}()
func scanKey(_ vk: Int) -> ScanKey {
    switch vk {
    case 0x10, 0xA0, 0xA1: return .modifier(.maskShift)
    case 0x11, 0xA2, 0xA3: return .modifier(.maskControl)
    case 0x12, 0xA4, 0xA5: return .modifier(.maskAlternate)
    case 0x5B, 0x5C, 0x5D: return .modifier(.maskCommand)
    case 0x14: return .modifier(.maskAlphaShift)
    case 0x04: return .mouse(2)
    case 0x05: return .mouse(3)
    case 0x06: return .mouse(4)
    default: if let code = vkToMac[vk] { return .key(code) }; return .none
    }
}

// MARK: - Accessibility text reader

let systemWide = AXUIElementCreateSystemWide()
var manualAccessibility: Set<pid_t> = []  // worker queue only
var enhancedApps: Set<pid_t> = []  // worker queue only; switched back off by restoreApps()
/// Chromium keeps AXEnhancedUserInterface on until it restarts, and some window managers misbehave with it.
func restoreApps() {
    for pid in enhancedApps { AXUIElementSetAttributeValue(AXUIElementCreateApplication(pid), "AXEnhancedUserInterface" as CFString, kCFBooleanFalse) }
    enhancedApps.removeAll()
}
let chromiumBrowsers: Set<String> = ["com.google.Chrome", "com.google.Chrome.beta", "com.google.Chrome.canary", "com.brave.Browser",
                                     "com.microsoft.edgemac", "company.thebrowser.Browser", "com.vivaldi.Vivaldi", "org.chromium.Chromium"]

func attr(_ e: AXUIElement, _ name: String) -> CFTypeRef? {
    var v: CFTypeRef?
    return AXUIElementCopyAttributeValue(e, name as CFString, &v) == .success ? v : nil
}
func paramAttr(_ e: AXUIElement, _ name: String, _ p: CFTypeRef) -> CFTypeRef? {
    var v: CFTypeRef?
    return AXUIElementCopyParameterizedAttributeValue(e, name as CFString, p, &v) == .success ? v : nil
}
func axRange(_ v: CFTypeRef?) -> CFRange? {
    guard let v, CFGetTypeID(v) == AXValueGetTypeID() else { return nil }
    var r = CFRange(); return AXValueGetValue(v as! AXValue, .cfRange, &r) ? r : nil
}
func axRect(_ v: CFTypeRef?) -> CGRect? {
    guard let v, CFGetTypeID(v) == AXValueGetTypeID() else { return nil }
    var r = CGRect.zero; return AXValueGetValue(v as! AXValue, .cgRect, &r) ? r : nil
}
func rangeValue(_ loc: Int, _ len: Int) -> AXValue { var r = CFRange(location: loc, length: len); return AXValueCreate(.cfRange, &r)! }

func appName(_ pid: pid_t) -> String { NSRunningApplication(processIdentifier: pid)?.localizedName ?? "App" }
func windowTitle(_ e: AXUIElement) -> String {
    if let w = attr(e, kAXWindowAttribute), let t = attr(w as! AXUIElement, kAXTitleAttribute) as? String, !t.isEmpty { return t }
    return ""
}
func rectDict(_ r: CGRect) -> [String: Double] { ["x": r.minX, "y": r.minY, "width": r.width, "height": r.height] }

enum Direct { case text([String: Any]), unsupported(pid_t), none, skip }

func elementAt(_ p: CGPoint) -> AXUIElement? {
    var el: AXUIElement?
    let err = AXUIElementCopyElementAtPosition(systemWide, Float(p.x), Float(p.y), &el)
    if err != .success { debug("ax: element at \(Int(p.x)),\(Int(p.y)) failed \(err.rawValue)") }
    return err == .success ? el : nil
}
func role(_ e: AXUIElement) -> String { [(attr(e, kAXRoleAttribute) as? String) ?? "?", (attr(e, kAXSubroleAttribute) as? String) ?? ""].joined(separator: "/") }

func readDirect(_ p: CGPoint, extent: Int, own: Set<pid_t>) -> Direct {
    guard var el = elementAt(p) else { return .none }
    var pid: pid_t = 0; AXUIElementGetPid(el, &pid)
    if own.contains(pid) { return .skip }  // the popup itself: nested lookups are Yomitan's own job
    if (attr(el, kAXSubroleAttribute) as? String) == (kAXSecureTextFieldSubrole as String) { return .skip }
    // Chromium and Electron apps build their accessibility tree only when asked to.
    if !manualAccessibility.contains(pid) {
        manualAccessibility.insert(pid)
        let app = AXUIElementCreateApplication(pid)
        AXUIElementSetMessagingTimeout(app, 1.0)  // the app builds its tree while answering
        let manual = AXUIElementSetAttributeValue(app, "AXManualAccessibility" as CFString, kCFBooleanTrue)
        var asked = manual == .success
        // Chromium browsers ignore AXManualAccessibility and build their tree for AXEnhancedUserInterface instead.
        // Only for them: on other apps that attribute can disturb window positioning.
        if let id = NSRunningApplication(processIdentifier: pid)?.bundleIdentifier, chromiumBrowsers.contains(id) {
            let enhanced = AXUIElementSetAttributeValue(app, "AXEnhancedUserInterface" as CFString, kCFBooleanTrue)
            asked = enhanced == .success || asked
            if enhanced == .success { enhancedApps.insert(pid) }
            debug("ax: \(id) manual \(manual.rawValue) enhanced \(enhanced.rawValue)")
        }
        if asked {
            usleep(300_000)  // the tree is built asynchronously
            if let again = elementAt(p) { el = again }
        }
    }
    var point = p
    let pos = AXValueCreate(.cgPoint, &point)!
    // Web content (WebKit, Chromium): text markers span text nodes, so ruby and inline markup keep the sentence.
    if let hit = markerText(el, pos: pos, point: p, extent: extent, pid: pid) { return .text(hit) }
    // Chromium answers text-marker questions on the page (AXWebArea), not on the text element under the pointer.
    var up: AXUIElement? = attr(el, kAXParentAttribute).map { $0 as! AXUIElement }
    for _ in 0..<20 {
        guard let e = up else { break }
        if (attr(e, kAXRoleAttribute) as? String) == "AXWebArea" {
            if let hit = markerText(e, pos: pos, point: p, extent: extent, pid: pid) { return .text(hit) }
            break
        }
        up = attr(e, kAXParentAttribute).map { $0 as! AXUIElement }
    }
    var names: CFArray?
    AXUIElementCopyParameterizedAttributeNames(el, &names)
    debug("ax: pid \(pid) \(appName(pid)) role \(role(el)) no text marker; params \(((names as? [String]) ?? []).joined(separator: ","))")
    var current: AXUIElement? = el
    for _ in 0..<5 {
        guard let e = current else { break }
        if let hit = textAt(e, pos: pos, point: p, extent: extent, pid: pid) ?? boxText(e, point: p, pid: pid) { return .text(hit) }
        current = attr(e, kAXParentAttribute).map { $0 as! AXUIElement }
    }
    debug("ax: no range-based text up the parents")
    return .unsupported(pid)
}

func markerText(_ e: AXUIElement, pos: AXValue, point: CGPoint, extent: Int, pid: pid_t) -> [String: Any]? {
    guard var marker = paramAttr(e, "AXTextMarkerForPosition", pos) else { return nil }
    func step(_ m: CFTypeRef, _ name: String) -> CFTypeRef? { paramAttr(e, name, m) }
    func range(_ a: CFTypeRef, _ b: CFTypeRef) -> CFTypeRef? { paramAttr(e, "AXTextMarkerRangeForUnorderedTextMarkers", [a, b] as CFArray) }
    func box(_ a: CFTypeRef, _ b: CFTypeRef) -> CGRect? { axRect(range(a, b).flatMap { paramAttr(e, "AXBoundsForTextMarkerRange", $0) }).flatMap { $0.width > 0 && $0.height > 0 ? $0 : nil } }
    // Same caret-versus-character correction as for ranges.
    if let next = step(marker, "AXNextTextMarkerForTextMarker"), let here = box(marker, next), !here.contains(point),
       let prev = step(marker, "AXPreviousTextMarkerForTextMarker"), let before = box(prev, marker), before.contains(point) { marker = prev }
    func string(_ r: CFTypeRef?) -> String? { r.flatMap { paramAttr(e, "AXStringForTextMarkerRange", $0) as? String } }
    let steps = min(extent, 64)
    var start = marker, end = marker
    for _ in 0..<steps { guard let m = step(start, "AXPreviousTextMarkerForTextMarker") else { break }; start = m }
    for _ in 0..<(steps + 1) { guard let m = step(end, "AXNextTextMarkerForTextMarker") else { break }; end = m }
    guard let next = step(marker, "AXNextTextMarkerForTextMarker"),
          let text = string(range(start, end)), let prefix = string(range(start, marker)) else { return nil }
    let utf16 = Array(text.utf16), offset = prefix.utf16.count
    guard offset < utf16.count else { return nil }
    let rect = axRect(range(marker, next).flatMap { paramAttr(e, "AXBoundsForTextMarkerRange", $0) }).flatMap { $0.width > 0 && $0.height > 0 ? $0 : nil }
    if let r = rect, !r.insetBy(dx: -8, dy: -8).contains(point) { return nil }
    var hit: [String: Any] = ["kind": "text", "text": text, "offset": offset,
                              "query": String(decoding: utf16[offset...], as: UTF16.self), "x": point.x, "y": point.y,
                              "source": appName(pid), "title": windowTitle(e), "pid": pid, "hwnd": 0,
                              "provider": "AXTextMarker"]
    if let r = rect { hit["rect"] = rectDict(r) }
    return hit
}

/// For text elements that report character boxes but not the character at a point (Chromium's static text):
/// walk the element's characters and take the one whose box holds the pointer.
func boxText(_ e: AXUIElement, point: CGPoint, pid: pid_t) -> [String: Any]? {
    guard (attr(e, kAXRoleAttribute) as? String) == "AXStaticText", let value = attr(e, kAXValueAttribute) as? String else { return nil }
    let utf16 = Array(value.utf16)
    guard !utf16.isEmpty, utf16.count <= 2000,
          let frame = axRect(attr(e, "AXFrame")), frame.insetBy(dx: -2, dy: -2).contains(point) else { return nil }
    func box(_ i: Int) -> CGRect? {
        let len = UTF16.isLeadSurrogate(utf16[i]) && i + 1 < utf16.count ? 2 : 1
        return axRect(paramAttr(e, "AXBoundsForRange", rangeValue(i, len))).flatMap { $0.width > 0 ? $0 : nil }
    }
    // Characters run line by line from top to bottom: find the first one whose box reaches the pointer's height
    // (about log2(n) calls), then walk only that line.
    var lo = 0, hi = utf16.count
    while lo < hi { let mid = (lo + hi) / 2; if let r = box(mid), r.maxY < point.y { lo = mid + 1 } else { hi = mid } }
    var i = lo, calls = 0
    while i < utf16.count && calls < 400 {
        if UTF16.isTrailSurrogate(utf16[i]) { i += 1; continue }
        calls += 1
        guard let r = box(i) else { i += 1; continue }
        if r.minY > point.y { break }  // past the pointer's line
        if r.contains(point) {
            return ["kind": "text", "text": value, "offset": i, "query": String(decoding: utf16[i...], as: UTF16.self),
                    "x": point.x, "y": point.y, "rect": rectDict(r), "source": appName(pid), "title": windowTitle(e),
                    "pid": pid, "hwnd": 0, "provider": "AXBoundsForRange"]
        }
        i += 1
    }
    return nil
}

/// Debug only: read-only look at an app's accessibility tree (no pointer, no focus change). Finds the first static
/// text containing `needle` and reports which text APIs answer for it.
func debugProbe(pid: pid_t, needle: String) {
    let app = AXUIElementCreateApplication(pid)
    AXUIElementSetMessagingTimeout(app, 1.0)
    var queue: [AXUIElement] = [app], seen = 0
    while !queue.isEmpty && seen < 20000 {
        let e = queue.removeFirst(); seen += 1
        if (attr(e, kAXRoleAttribute) as? String) == "AXStaticText", let v = attr(e, kAXValueAttribute) as? String, let r = v.range(of: needle) {
            let i = v.utf16.distance(from: v.utf16.startIndex, to: r.lowerBound.samePosition(in: v.utf16)!)
            var names: CFArray?; AXUIElementCopyParameterizedAttributeNames(e, &names)
            let box = axRect(paramAttr(e, "AXBoundsForRange", rangeValue(i, 1)))
            var back = "none"
            if let b = box, let h = boxText(e, point: CGPoint(x: b.midX, y: b.midY), pid: pid) { back = "boxText offset \(h["offset"]!) of \(i)" }
            debug("probe: found after \(seen) nodes; box \(box.map { "\($0)" } ?? "nil"); \(back); params \(((names as? [String]) ?? []).joined(separator: ","))")
            return
        }
        if let kids = attr(e, kAXChildrenAttribute) as? [AXUIElement] { queue.append(contentsOf: kids) }
    }
    debug("probe: '\(needle.count) chars' not found in \(seen) nodes")
}

func textAt(_ e: AXUIElement, pos: AXValue, point: CGPoint, extent: Int, pid: pid_t) -> [String: Any]? {
    guard let range = axRange(paramAttr(e, "AXRangeForPosition", pos)), range.location >= 0 else { return nil }
    let count = (attr(e, kAXNumberOfCharactersAttribute) as? Int) ?? Int.max
    var loc = min(range.location, max(0, count - 1))
    // AXRangeForPosition can answer the nearest caret position (the gap after the character under the pointer
    // when it is in that character's right half): use the character whose box holds the pointer.
    func box(_ i: Int) -> CGRect? { axRect(paramAttr(e, "AXBoundsForRange", rangeValue(i, 1))).flatMap { $0.width > 0 && $0.height > 0 ? $0 : nil } }
    if loc > 0, let here = box(loc), !here.contains(point), let before = box(loc - 1), before.contains(point) { loc -= 1 }
    let start = max(0, loc - extent), end = min(count, loc + extent + 1)
    guard end > start, let text = paramAttr(e, "AXStringForRange", rangeValue(start, end - start)) as? String else { return nil }
    let utf16 = Array(text.utf16)
    let offset = loc - start
    guard offset >= 0, offset < utf16.count else { return nil }
    // The character's own box; some apps answer with an empty rect, then the pointer stands in.
    let rect = axRect(paramAttr(e, "AXBoundsForRange", rangeValue(loc, 1))).flatMap { $0.width > 0 && $0.height > 0 ? $0 : nil }
    // Reject hits whose character box is far from the pointer (stale ranges at the end of a line).
    if let r = rect, r.insetBy(dx: -8, dy: -8).contains(point) == false { return nil }
    let query = String(decoding: utf16[offset...], as: UTF16.self)
    var hit: [String: Any] = ["kind": "text", "text": text, "offset": offset, "query": query, "x": point.x, "y": point.y,
                              "source": appName(pid), "title": windowTitle(e), "pid": pid, "hwnd": 0,
                              "provider": "AXRangeForPosition"]
    if let r = rect { hit["rect"] = rectDict(r) }
    return hit
}

// MARK: - OCR (ScreenCaptureKit + Vision)

let captureSize = CGSize(width: 1000, height: 480)
/// Tried first: most text under a pointer (a subtitle, a line in an app) fits a strip; about a third of the pixels.
let stripSize = CGSize(width: 720, height: 200)

func displayFor(_ p: CGPoint) -> (CGDirectDisplayID, CGRect)? {
    var id: CGDirectDisplayID = 0, n: UInt32 = 0
    guard CGGetDisplaysWithPoint(p, 1, &id, &n) == .success, n > 0 else { return nil }
    return (id, CGDisplayBounds(id))
}

enum Shot { case image(CGImage, CGRect), denied, failed }
/// Result slot for one capture; a capture that times out can no longer write into the next one's.
final class ShotBox { let lock = NSLock(); var value = Shot.failed; var closed = false
    func set(_ v: Shot) { lock.lock(); if !closed { value = v }; lock.unlock() }
    func close() -> Shot { lock.lock(); closed = true; let v = value; lock.unlock(); return v } }
/// Screen Recording as ScreenCaptureKit last answered it (CGPreflightScreenCaptureAccess caches until relaunch).
/// A time other threads can read: when something last happened.
final class Stamp { private let lock = NSLock(); private var t = Date.distantPast
    func mark() { lock.lock(); t = Date(); lock.unlock() }
    var age: TimeInterval { lock.lock(); defer { lock.unlock() }; return Date().timeIntervalSince(t) }
}
final class Flag { private let lock = NSLock(); private var v: Bool?
    var value: Bool? { get { lock.lock(); defer { lock.unlock() }; return v } set { lock.lock(); v = newValue; lock.unlock() } } }
let screenGranted = Flag()

/// Displays and running apps (to leave YomiDesktop's own popup out of a capture) change rarely: the list is kept
/// until it lacks the display or our app, or after 10 minutes. Asking costs 50-150 ms per press.
final class ContentCache { private let lock = NSLock(); private var value: (SCShareableContent, DispatchTime)?
    func get(display: CGDirectDisplayID, own: Set<pid_t>) -> SCShareableContent? { lock.lock(); defer { lock.unlock() }
        guard let (c, t) = value, DispatchTime.now().uptimeNanoseconds - t.uptimeNanoseconds < 600_000_000_000,
              c.displays.contains(where: { $0.displayID == display }),
              c.applications.contains(where: { own.contains($0.processID) }) else { return nil }  // own also holds helper pids
        return c }
    func set(_ c: SCShareableContent) { lock.lock(); value = (c, .now()); lock.unlock() } }
let shareableContent = ContentCache()

func capture(around p: CGPoint, size: CGSize = captureSize, own: Set<pid_t>) -> Shot {
    guard let (display, bounds) = displayFor(p) else { return .failed }
    let w = min(size.width, bounds.width), h = min(size.height, bounds.height)
    let x = min(max(p.x - w / 2, bounds.minX), bounds.maxX - w), y = min(max(p.y - h / 2, bounds.minY), bounds.maxY - h)
    let region = CGRect(x: x, y: y, width: w, height: h)
    let done = DispatchSemaphore(value: 0), box = ShotBox()
    Task {
        defer { done.signal() }
        var content: SCShareableContent
        // All windows, not only on-screen ones: our popup is listed even while hidden, so a kept list still excludes it.
        if let cached = shareableContent.get(display: display, own: own) { content = cached }
        else { do { content = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: false); shareableContent.set(content) }
        catch {
            let declined = (error as NSError).domain == SCStreamErrorDomain && (error as NSError).code == SCStreamError.Code.userDeclined.rawValue
            box.set(declined ? .denied : .failed); return
        } }
        guard let scDisplay = content.displays.first(where: { $0.displayID == display }) else { return }
        let ours = content.applications.filter { own.contains($0.processID) }
        let filter = SCContentFilter(display: scDisplay, excludingApplications: ours, exceptingWindows: [])
        let config = SCStreamConfiguration()
        let scale = CGFloat(filter.pointPixelScale)
        config.sourceRect = region.offsetBy(dx: -bounds.minX, dy: -bounds.minY)
        config.width = Int(region.width * scale); config.height = Int(region.height * scale)
        config.showsCursor = false
        if let image = try? await SCScreenshotManager.captureImage(contentFilter: filter, configuration: config) { box.set(.image(image, region)) }
    }
    _ = done.wait(timeout: .now() + 3)
    let shot = box.close()
    let before = screenGranted.value
    if case .image = shot { screenGranted.value = true } else if case .denied = shot { screenGranted.value = false }
    if screenGranted.value != before { DispatchQueue.main.async { probe.checkPermissions() } }
    return shot
}

struct OcrHit { let text: String; let offset: Int; let rect: CGRect; let confidence: Float; let line: CGRect }
typealias OcrLine = (text: VNRecognizedText, rect: CGRect, region: CGRect)

/// Recognises the lines in an image. `region` maps the image onto global points (top-left origin).
func ocrLines(_ image: CGImage, region: CGRect) -> [OcrLine] {
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    request.recognitionLanguages = ["ja-JP", "en-US"]
    request.usesLanguageCorrection = false
    try? VNImageRequestHandler(cgImage: image).perform([request])
    return (request.results ?? []).compactMap { o in
        guard let c = o.topCandidates(1).first else { return nil }
        return (c, toGlobal(o.boundingBox, region), region)
    }
}
func toGlobal(_ b: CGRect, _ region: CGRect) -> CGRect {
    CGRect(x: region.minX + b.minX * region.width, y: region.minY + (1 - b.maxY) * region.height,
           width: b.width * region.width, height: b.height * region.height)
}

/// Finds the recognised character under `p` among `lines` (the nearest line within `reach` points).
func pick(_ lines: [OcrLine], at p: CGPoint, reach: CGFloat = 24) -> OcrHit? {
    func distance(_ r: CGRect) -> CGFloat {
        let dx = max(r.minX - p.x, 0, p.x - r.maxX), dy = max(r.minY - p.y, 0, p.y - r.maxY)
        return (dx * dx + dy * dy).squareRoot()
    }
    guard let (line, lineRect, region) = lines.filter({ distance($0.rect) <= reach }).min(by: { distance($0.rect) < distance($1.rect) }) else { return nil }
    let s = line.string
    var best: (index: String.Index, rect: CGRect, d: CGFloat)?
    var i = s.startIndex
    while i < s.endIndex {
        let next = s.index(after: i)
        if !s[i].isWhitespace, let box = try? line.boundingBox(for: i..<next)?.boundingBox, box.width > 0 {
            let r = toGlobal(box, region), d = distance(r)
            if best == nil || d < best!.d { best = (i, r, d) }
        }
        i = next
    }
    guard var best else { return nil }
    // Some lines come back with the whole-line box for every character: interpolate along the line instead.
    let chars = Array(s.indices)
    if chars.count > 1, best.rect.width >= lineRect.width * 0.9, best.rect.height >= lineRect.height * 0.9 {
        let vertical = lineRect.height > lineRect.width * 1.5
        let t = vertical ? (p.y - lineRect.minY) / lineRect.height : (p.x - lineRect.minX) / lineRect.width
        let i = min(chars.count - 1, max(0, Int(t * CGFloat(chars.count))))
        let n = CGFloat(chars.count)
        let r = vertical
            ? CGRect(x: lineRect.minX, y: lineRect.minY + lineRect.height * CGFloat(i) / n, width: lineRect.width, height: lineRect.height / n)
            : CGRect(x: lineRect.minX + lineRect.width * CGFloat(i) / n, y: lineRect.minY, width: lineRect.width / n, height: lineRect.height)
        best = (chars[i], r, 0)
    }
    return OcrHit(text: s, offset: s.utf16.distance(from: s.utf16.startIndex, to: best.index.samePosition(in: s.utf16)!),
                  rect: best.rect, confidence: line.confidence, line: lineRect)
}

/// Reads a capture of `region`: the strip around `p` first, the whole image only when needed.
func readShot(_ image: CGImage, region: CGRect, at p: CGPoint) -> (hit: OcrHit?, region: CGRect, lines: [OcrLine], log: String) {
    var log = ""
    if let (crop, strip) = cropStrip(image, region: region, around: p) {
        let lines = ocrLines(crop, region: strip), hit = pick(lines, at: p)
        let cut = hit.map { cutAtEdge($0, region: strip, at: p) } ?? true
        log = "strip \(lines.count) lines \(hit == nil ? "no hit" : cut ? "cut" : "hit")"
        if let hit, !cut { return (hit, strip, lines, log) }
    }
    let lines = ocrLines(image, region: region), hit = pick(lines, at: p)
    return (hit, region, lines, log + ", full \(lines.count) lines \(hit == nil ? "no hit" : "hit")")
}

/// The strip (stripSize, centred on `p`, kept inside `region`) cut out of a capture of `region`, without copying pixels.
func cropStrip(_ image: CGImage, region: CGRect, around p: CGPoint) -> (CGImage, CGRect)? {
    let scale = CGFloat(image.width) / region.width
    let w = min(stripSize.width, region.width), h = min(stripSize.height, region.height)
    let x = min(max(p.x - w / 2, region.minX), region.maxX - w), y = min(max(p.y - h / 2, region.minY), region.maxY - h)
    let pixels = CGRect(x: (x - region.minX) * scale, y: (y - region.minY) * scale, width: w * scale, height: h * scale).integral
    guard let crop = image.cropping(to: pixels) else { return nil }
    let strip = CGRect(x: region.minX + pixels.minX / scale, y: region.minY + pixels.minY / scale,
                       width: CGFloat(crop.width) / scale, height: CGFloat(crop.height) / scale)
    return (crop, strip)
}

/// Whether the strip may have cut the hit's line where the lookup needs it: across the line (characters cut in half)
/// or ahead of the pointer within about 12 characters (a lookup reads forward from the pointer). Text cut off before
/// the pointer only loses sentence context, so it does not cost a second read.
func cutAtEdge(_ hit: OcrHit, region: CGRect, at p: CGPoint) -> Bool {
    let l = hit.line, edge: CGFloat = 3
    if l.height > l.width * 1.5 {  // vertical text reads downwards
        return l.minX - region.minX < edge || region.maxX - l.maxX < edge
            || (region.maxY - l.maxY < edge && region.maxY - p.y < 12 * l.width)
    }
    return l.minY - region.minY < edge || region.maxY - l.maxY < edge
        || (region.maxX - l.maxX < edge && region.maxX - p.x < 12 * l.height)
}

/// Reads a small rendered Japanese word once, so Vision has its model loaded before the first press.
func warmUpOcr() {
    let w = 160, h = 48
    guard let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0,
                              space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue) else { return }
    ctx.setFillColor(gray: 1, alpha: 1); ctx.fill(CGRect(x: 0, y: 0, width: w, height: h))
    let font = CTFontCreateWithName("Hiragino Sans W3" as CFString, 28, nil)
    let line = CTLineCreateWithAttributedString(NSAttributedString(string: "日本語", attributes: [.font: font, .foregroundColor: CGColor(gray: 0, alpha: 1)]))
    ctx.textPosition = CGPoint(x: 12, y: 12); CTLineDraw(line, ctx)
    guard let image = ctx.makeImage() else { return }
    let started = DispatchTime.now()
    let lines = ocrLines(image, region: CGRect(x: 0, y: 0, width: w, height: h))
    debug("ocr: warmed up in \((DispatchTime.now().uptimeNanoseconds - started.uptimeNanoseconds) / 1_000_000) ms, read \(lines.first?.text.string ?? "nothing")")
}

/// Kept for the CLI (--ocr-image) and tests.
func recognise(_ image: CGImage, region: CGRect, at p: CGPoint) -> OcrHit? { pick(ocrLines(image, region: region), at: p) }

/// Lines recognised for the current press of the scan key: sliding along the same text reuses them.
/// Worker thread only. Kept 2 s, so a subtitle that changes while the key is held is read again soon.
var ocrCache: (gesture: Int64, time: DispatchTime, region: CGRect, lines: [OcrLine])?

func readOcr(_ p: CGPoint, own: Set<pid_t>, gesture: Int64 = -1) -> [String: Any]? {
    if let el = elementAt(p) { var pid: pid_t = 0; AXUIElementGetPid(el, &pid); if own.contains(pid) { return nil } }
    var found: OcrHit?
    if let cache = ocrCache, cache.gesture == gesture, gesture >= 0,
       DispatchTime.now().uptimeNanoseconds - cache.time.uptimeNanoseconds < 2_000_000_000,
       let hit = pick(cache.lines, at: p, reach: 4) {
        // The kept lines may be the strip's: a line it cuts where the lookup needs it is read again.
        if cutAtEdge(hit, region: cache.region, at: p) { debug("ocr: reused line cut at the edge, reading again") }
        else { found = hit; debug("ocr: reused lines of this press") }
    }
    if found == nil {
        // One capture of the full area; the strip inside it is read first (about a third of the pixels), the full
        // image only when the strip has no hit or cuts the line where the lookup needs it.
        let started = DispatchTime.now()
        let ms = { Int((DispatchTime.now().uptimeNanoseconds - started.uptimeNanoseconds) / 1_000_000) }
        let shot = capture(around: p, size: captureSize, own: own)
        if case .denied = shot {
            DispatchQueue.main.async { if !probe.screenRequested { probe.request("screen") } }
            return ["kind": "unsupported", "source": "Screen", "pid": 0, "reason": "no-screen-permission"]
        }
        guard case .image(let image, let region) = shot else { debug("ocr: capture failed"); return nil }
        let captured = ms()
        let read = readShot(image, region: region, at: p)
        debug("ocr: capture \(captured) ms, \(read.log), total \(ms()) ms")
        if let hit = read.hit { found = hit; ocrCache = (gesture, .now(), read.region, read.lines) }
    }
    guard let hit = found else { return nil }
    let el = elementAt(p)
    var pid: pid_t = 0; if let el { AXUIElementGetPid(el, &pid) }
    let name = pid > 0 ? appName(pid) : "Screen"
    let title = (el.map(windowTitle) ?? "")
    return ["kind": "text", "text": hit.text, "offset": hit.offset,
            "query": String(decoding: Array(hit.text.utf16)[hit.offset...], as: UTF16.self),
            "x": p.x, "y": p.y, "rect": rectDict(hit.rect), "source": name, "title": (title.isEmpty ? name : title) + " · OCR",
            "url": "ocr://" + name, "pid": pid, "hwnd": 0, "provider": "OCR.AppleVision",
            "approximate": true, "confidence": hit.confidence, "capture": "screen"]
}

// MARK: - Pausing video while the popup is open

/// Pauses the app under the pointer while its popup is open, and plays it again when the popup closes.
/// Safe by construction: it acts only on an app that is playing sound right now (Core Audio's process list), resumes
/// only what it paused and only while that app is still silent, and undoes a media key that started another app.
enum Media {
    /// Players where Space is play/pause; Space goes straight to that app, not to whatever has the keyboard.
    static let spacePlayers: Set<String> = ["com.westbridge.stremio5-mac", "com.stremio.stremio", "com.colliderli.iina",
        "org.videolan.vlc", "com.apple.QuickTimePlayerX", "io.mpv", "com.firecore.infuse", "com.movist.MovistPro"]
    enum Method: String { case space, mediaKey = "media-key" }
    static let queue = DispatchQueue(label: "media")
    /// `confirmed` is false for a media key after which the app still played (the browser's other tab, an AudioContext,
    /// slow output): resume then presses the key again without waiting for silence, to put back what it toggled.
    typealias Paused = (pid: pid_t, bundle: String, method: Method, confirmed: Bool)
    static var paused: Paused?  // queue only
    /// A browser keeps its sound output open for about 5 s after a pause, so Core Audio cannot tell "just paused" from
    /// "playing". After the user's own key press, click or media key in the last 6 s, nothing is pressed.
    static let userInput = Stamp(), ownKey = Stamp()
    static let recentInput: TimeInterval = 6

    private static func address(_ s: AudioObjectPropertySelector) -> AudioObjectPropertyAddress {
        .init(mSelector: s, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
    }
    /// Bundle IDs of the processes sending sound to an output now (helpers too, e.g. com.google.Chrome.helper).
    static func playing() -> Set<String> {
        guard #available(macOS 14.4, *) else { return [] }  // no process list before 14.4: never pauses
        var a = address(kAudioHardwarePropertyProcessObjectList), size: UInt32 = 0
        let system = AudioObjectID(kAudioObjectSystemObject)
        guard AudioObjectGetPropertyDataSize(system, &a, 0, nil, &size) == noErr, size > 0 else { return [] }
        var ids = [AudioObjectID](repeating: 0, count: Int(size) / MemoryLayout<AudioObjectID>.size)
        guard AudioObjectGetPropertyData(system, &a, 0, nil, &size, &ids) == noErr else { return [] }
        var out = Set<String>()
        for id in ids {
            var running: UInt32 = 0, s = UInt32(MemoryLayout<UInt32>.size), p = address(kAudioProcessPropertyIsRunningOutput)
            guard AudioObjectGetPropertyData(id, &p, 0, nil, &s, &running) == noErr, running != 0 else { continue }
            var bundle: Unmanaged<CFString>?; s = UInt32(MemoryLayout<Unmanaged<CFString>?>.size); p = address(kAudioProcessPropertyBundleID)
            if AudioObjectGetPropertyData(id, &p, 0, nil, &s, &bundle) == noErr, let b = bundle?.takeRetainedValue() { out.insert(b as String) }
        }
        return out
    }
    static func plays(_ bundle: String, _ set: Set<String>) -> Bool { set.contains { $0 == bundle || $0.hasPrefix(bundle + ".") } }

    static func postSpace(to pid: pid_t) {
        let source = CGEventSource(stateID: .privateState)
        for down in [true, false] {
            let e = CGEvent(keyboardEventSource: source, virtualKey: 49, keyDown: down); e?.flags = []; e?.postToPid(pid)
        }
    }
    static func postPlayPause() {  // NX_KEYTYPE_PLAY, as the keyboard's play/pause key sends it
        ownKey.mark()  // the event monitor sees this key too: not the user's
        for down in [true, false] {
            let state = down ? 0xa : 0xb
            NSEvent.otherEvent(with: .systemDefined, location: .zero, modifierFlags: NSEvent.ModifierFlags(rawValue: UInt(state << 8)),
                               timestamp: 0, windowNumber: 0, context: nil, subtype: 8, data1: (16 << 16) | (state << 8), data2: -1)?
                .cgEvent?.post(tap: .cghidEventTap)
        }
    }
    static func press(_ method: Method, _ pid: pid_t) { if method == .space { postSpace(to: pid) } else { postPlayPause() } }
    /// Waits up to `limit` seconds for `done` (checked every 100 ms): only right after a key was sent, never idle.
    static func wait(_ limit: Double, until done: () -> Bool) -> Bool {
        for _ in 0..<Int(limit * 10) { if done() { return true }; Thread.sleep(forTimeInterval: 0.1) }
        return done()
    }

    /// Safari plays through WebKit's shared GPU process, not a helper under its own bundle ID.
    static func sources(_ bundle: String) -> [String] { bundle == "com.apple.Safari" ? [bundle, "com.apple.WebKit.GPU"] : [bundle] }
    static func playsApp(_ bundle: String, _ set: Set<String>) -> Bool { sources(bundle).contains { plays($0, set) } }
    /// What else is playing: everything but the target app and YomiDesktop itself (its pronunciation audio).
    static func others(_ bundle: String, _ set: Set<String>) -> Set<String> {
        let own = Set(state.own.compactMap { NSRunningApplication(processIdentifier: $0)?.bundleIdentifier })
        return set.filter { b in !playsApp(bundle, [b]) && !own.contains { b == $0 || b.hasPrefix($0 + ".") } }
    }
    /// After a media key: did it reach another app? The key is only used when no other app plays, so the one way it
    /// can go astray is starting a paused player (Music, Spotify): another app starts within 0.6 s. Then press it again
    /// to put that back. An app that stops is not counted (none was playing).
    static func mediaKeyMissed(_ bundle: String, before: Set<String>, action: String) -> Bool {
        let was = others(bundle, before)
        guard wait(0.6, until: { !others(bundle, playing()).isSubset(of: was) }) else { return false }
        postPlayPause(); report(action, "\(bundle) media key reached another app, undone"); return true
    }

    static func pause(pid: pid_t) {
        queue.async {
            guard paused == nil else { return }
            guard let bundle = NSRunningApplication(processIdentifier: pid)?.bundleIdentifier else { report("pause", "no app"); announce(); return }
            let before = playing()
            guard playsApp(bundle, before) else { report("pause", "\(bundle) silent"); announce(); return }
            let age = userInput.age
            guard age >= recentInput else {
                report("pause", "\(bundle) user input \(String(format: "%.1f", age)) s ago, may be paused already: left alone"); announce(); return }
            // Browsers keep their output running while a video is paused, so "playing" cannot be told from "paused"
            // and the play/pause key would start a paused video: only the players in `spacePlayers` are paused.
            guard spacePlayers.contains(bundle) else { report("pause", "\(bundle) not a known player: left alone"); announce(); return }
            let method: Method = .space
            // The media key goes to the system's "now playing" app: with another app also playing it could be that
            // one (music in the background), so the key is only used when the target is the only app playing.
            if method == .mediaKey, !others(bundle, before).isEmpty { report("pause", "\(bundle) not the only app playing: left alone"); announce(); return }
            press(method, pid)
            if method == .mediaKey, mediaKeyMissed(bundle, before: before, action: "pause") { return }
            if wait(1.5, until: { !playsApp(bundle, playing()) }) { paused = (pid, bundle, method, true); report("pause", "\(bundle) paused by \(method.rawValue)"); announce() }
            else if method == .mediaKey {
                paused = (pid, bundle, method, false); report("pause", "\(bundle) still playing after media-key: pressed again on resume"); announce()
            } else { report("pause", "\(bundle) still playing after \(method.rawValue): not resumed later"); announce() }
        }
    }
    /// `known` is what main.cjs kept from an earlier helper (this one restarted while the video was paused).
    static func resume(known: Paused?) {
        queue.async {
            guard let p = paused ?? known else { return }
            paused = nil; announce()
            // The user may have pressed play already, or closed the app (or its pid now belongs to another app).
            let before = playing()
            // An unconfirmed media-key pause may have left the app playing: the key is pressed again regardless.
            guard NSRunningApplication(processIdentifier: p.pid)?.bundleIdentifier == p.bundle, !p.confirmed || !playsApp(p.bundle, before) else {
                report("resume", "\(p.bundle) already playing or gone"); return }
            if p.method == .mediaKey, !others(p.bundle, before).isEmpty { report("resume", "\(p.bundle) another app is playing now: left paused"); return }
            press(p.method, p.pid)
            if p.method == .mediaKey, mediaKeyMissed(p.bundle, before: before, action: "resume") { return }
            report("resume", "\(p.bundle) by \(p.method.rawValue)\(p.confirmed ? "" : " (unconfirmed pause)")")
        }
    }
    /// Tells main.cjs what is paused (or nil), so a restarted helper can still resume it.
    static func announce() {
        send(["kind": "media-paused", "paused": paused.map { ["pid": Int($0.pid), "bundle": $0.bundle, "method": $0.method.rawValue, "confirmed": $0.confirmed] as [String: Any] } ?? NSNull()])
    }
    static func report(_ action: String, _ detail: String) { debug("media: \(action): \(detail)") }
}

// MARK: - Worker: always runs the newest request, drops the ones it replaced

struct Job { let point: CGPoint; let sequence: Int64; let gesture: Int64; let ocrOnly: Bool; var queued = DispatchTime.now() }
final class Worker {
    private let lock = NSLock(), signal = DispatchSemaphore(value: 0)
    private var pending: Job?
    private var _busy = false
    var busy: Bool { get { lock.lock(); defer { lock.unlock() }; return _busy } set { lock.lock(); _busy = newValue; lock.unlock() } }
    private var latest: Int64 = 0
    func submit(_ job: Job) {
        lock.lock()
        // An OCR request from main.cjs counts only for the newest scan (the Windows reader does the same).
        if job.ocrOnly && job.sequence != latest { lock.unlock(); return }
        latest = job.sequence; pending = job
        lock.unlock(); signal.signal()
    }
    func isLatest(_ s: Int64) -> Bool { lock.lock(); defer { lock.unlock() }; return s == latest }
    func start() {
        Thread {
            while true {
                self.signal.wait()
                self.lock.lock(); let job = self.pending; self.pending = nil; self.lock.unlock()
                guard let job else { continue }
                self.busy = true; send(["kind": "heartbeat", "busy": true])
                let started = DispatchTime.now()
                let data = lookup(job)
                // Timing (ms): waiting in the queue, then reading the text (direct or OCR).
                let wait = Double(started.uptimeNanoseconds - job.queued.uptimeNanoseconds) / 1e6
                let read = Double(DispatchTime.now().uptimeNanoseconds - started.uptimeNanoseconds) / 1e6
                if self.isLatest(job.sequence) { send(["kind": "result", "sequence": job.sequence, "gesture": job.gesture, "data": data ?? NSNull(), "waitMs": Int(wait), "readMs": Int(read)]) }
                self.busy = false; send(["kind": "heartbeat", "busy": false])
            }
        }.start()
    }
}
let worker = Worker()

func lookup(_ job: Job) -> Any? {
    let own = state.own, ocrOn = state.ocr
    if !job.ocrOnly {
        switch readDirect(job.point, extent: state.extent, own: own) {
        case .text(let hit): return hit
        case .unsupported(let pid):
            if ocrOn, let hit = readOcr(job.point, own: own, gesture: job.gesture) { return hit }
            return ["kind": "unsupported", "source": appName(pid), "pid": pid, "reason": "no-character-provider"]
        case .skip:
            return nil
        case .none:
            break
        }
    }
    return ocrOn ? readOcr(job.point, own: own, gesture: job.gesture) : nil
}

// MARK: - stdin commands

func readCommands() {
    Thread {
        while let line = readLine() {
            guard let d = try? JSONSerialization.jsonObject(with: Data(line.utf8)) as? [String: Any] else { continue }
            if let pids = d["pids"] as? [Int] { state.own = Set(pids.map { pid_t($0) }).union([getpid()]) }
            if let e = d["enabled"] as? Bool { state.enabled = e }
            if let x = d["extent"] as? Int, x > 0 { state.extent = min(x, 400) }
            if let o = d["ocr"] as? Bool { state.ocr = o }
            if let k = d["scanKey"] as? Int, k >= 0x04, k <= 0xFE, k != 0x07, k != 0x1B {
                if k != state.scanKey { debug("key: scan key vk \(String(k, radix: 16)) -> \(scanKey(k))") }
                state.scanKey = k
            }
            if let o = d["ocrPoint"] as? [String: Any], let x = o["x"] as? Double, let y = o["y"] as? Double {
                worker.submit(Job(point: CGPoint(x: x, y: y), sequence: (o["sequence"] as? Int64) ?? 0,
                                  gesture: (o["gesture"] as? Int64) ?? 0, ocrOnly: true))
            }
            if d["raiseApp"] as? String == "anki" {
                DispatchQueue.main.async {
                    let app = NSRunningApplication.runningApplications(withBundleIdentifier: "net.ankiweb.dtop").first
                        ?? NSWorkspace.shared.runningApplications.first { $0.localizedName == "Anki" }
                    guard let url = app?.bundleURL else { send(["kind": "raise-app", "result": "not-running"]); return }
                    let config = NSWorkspace.OpenConfiguration(); config.activates = true
                    NSWorkspace.shared.openApplication(at: url, configuration: config) { _, error in
                        send(["kind": "raise-app", "result": error == nil ? "ok" : "failed"])
                    }
                }
            }
            if let o = d["debugScan"] as? [String: Any], let x = o["x"] as? Double, let y = o["y"] as? Double {
                DispatchQueue.main.async { probe.debugScan(CGPoint(x: x, y: y)) }
            }
            if let o = d["debugProbe"] as? [String: Any], let pid = o["pid"] as? Int, let needle = o["text"] as? String {
                DispatchQueue.global().async { debugProbe(pid: pid_t(pid), needle: needle) }
            }
            if let m = d["media"] as? [String: Any] {
                if m["action"] as? String == "pause", let pid = m["pid"] as? Int, pid > 0 { Media.pause(pid: pid_t(pid)) }
                else if m["action"] as? String == "resume" {
                    let k = m["known"] as? [String: Any]
                    let confirmed = (k?["confirmed"] as? Bool) ?? true  // an older main.cjs sends none: confirmed
                    let known = (k?["pid"] as? Int).flatMap { pid in (k?["bundle"] as? String).flatMap { b in
                        (k?["method"] as? String).flatMap(Media.Method.init(rawValue:)).map { (pid_t(pid), b, $0, confirmed) } } }
                    Media.resume(known: known)
                }
            }
            if let what = d["requestPermission"] as? String { DispatchQueue.main.async { probe.request(what) } }
            if d["checkPermissions"] as? Bool == true { DispatchQueue.main.async { probe.checkPermissions(probeScreen: true) } }
            if d["scanKey"] != nil || d["enabled"] != nil { DispatchQueue.main.async { probe.keyChanged() } }
            if let w = d["ownerWindow"] { send(["kind": "owner-attached", "window": w, "ok": false]) }
        }
        // main.cjs closed the pipe: a resume it sent last finishes first, and its events are written before exit.
        Media.queue.sync {}; restoreApps(); outQueue.sync {}; exit(0)
    }.start()
}

// MARK: - Debug CLI

func cli() -> Bool {
    let a = CommandLine.arguments
    func exit(_ code: Int32) -> Never { fflush(stdout); Darwin.exit(code) }
    if a.count == 5, a[1] == "--ocr-image", let x = Double(a[3]), let y = Double(a[4]) {
        guard let src = CGImageSourceCreateWithURL(URL(fileURLWithPath: a[2]) as CFURL, nil),
              let img = CGImageSourceCreateImageAtIndex(src, 0, nil) else { print("{\"error\":\"image\"}"); exit(1) }
        let region = CGRect(x: 0, y: 0, width: img.width, height: img.height)
        if let hit = recognise(img, region: region, at: CGPoint(x: x, y: y)) {
            let q = String(decoding: Array(hit.text.utf16)[hit.offset...], as: UTF16.self)
            let out: [String: Any] = ["text": hit.text, "offset": hit.offset, "query": q, "rect": rectDict(hit.rect)]
            print(String(data: try! JSONSerialization.data(withJSONObject: out), encoding: .utf8)!)
        } else { print("null") }
        exit(0)
    }
    // Like a screen capture: the image is the capture area at `scale` pixels per point (strip first, then full).
    if a.count == 6, a[1] == "--ocr-shot", let x = Double(a[3]), let y = Double(a[4]), let scale = Double(a[5]) {
        guard let src = CGImageSourceCreateWithURL(URL(fileURLWithPath: a[2]) as CFURL, nil),
              let img = CGImageSourceCreateImageAtIndex(src, 0, nil) else { print("{\"error\":\"image\"}"); exit(1) }
        let region = CGRect(x: 0, y: 0, width: Double(img.width) / scale, height: Double(img.height) / scale)
        let read = readShot(img, region: region, at: CGPoint(x: x, y: y))
        let out: [String: Any] = ["text": read.hit?.text ?? NSNull(), "offset": read.hit?.offset ?? -1, "log": read.log,
                                  "region": rectDict(read.region)]
        print(String(data: try! JSONSerialization.data(withJSONObject: out), encoding: .utf8)!)
        exit(0)
    }
    if a.count == 2, a[1] == "--playing" { print(Media.playing().sorted().joined(separator: "\n")); exit(0) }  // read-only
    if a.count == 4, a[1] == "--point", let x = Double(a[2]), let y = Double(a[3]) {
        let data = lookup(Job(point: CGPoint(x: x, y: y), sequence: 0, gesture: 0, ocrOnly: false))
        print(String(data: try! JSONSerialization.data(withJSONObject: data ?? NSNull(), options: [.fragmentsAllowed]), encoding: .utf8)!)
        exit(0)
    }
    if a.count == 2, a[1] == "--status" {
        print("{\"accessibility\":\(AXIsProcessTrusted()),\"screen\":\(CGPreflightScreenCaptureAccess())}")
        exit(0)
    }
    return false
}

// MARK: - Input (event-driven: nothing runs while you're not typing or moving the mouse)

func pointer() -> CGPoint { CGEvent(source: nil)?.location ?? .zero }

/// Main thread only.
final class Probe {
    var gesture: Int64 = 0, sequence: Int64 = 0
    var held = false, keyIsDown = false
    var capsLock: Bool?  // the lock bit last seen: one toggle is one press, never two
    var keyFor = state.scanKey  // the scan key keyIsDown belongs to
    var lastScan = CGPoint(x: -1e9, y: 0)
    var pendingMove: CGPoint?, moveScheduled = false, lastMoveSent = Date.distantPast
    var perms: (ax: Bool, screen: Bool, input: Bool)?
    var monitor: Any?, screenRequested = false

    /// At startup, when YomiDesktop's window comes to the front, and after a permission request.
    func checkPermissions(probeScreen: Bool = false) {
        let p = (ax: AXIsProcessTrusted(), screen: screenGranted.value ?? CGPreflightScreenCaptureAccess(), input: CGPreflightListenEventAccess())
        if perms == nil || p != perms! {
            perms = p
            send(["kind": "permissions", "accessibility": p.ax, "screen": p.screen, "inputMonitoring": p.input])
        }
        if p.ax && monitor == nil {
            monitor = NSEvent.addGlobalMonitorForEvents(matching: [.flagsChanged, .keyDown, .keyUp, .mouseMoved,
                .leftMouseDragged, .rightMouseDragged, .otherMouseDragged, .leftMouseDown, .rightMouseDown, .otherMouseDown, .otherMouseUp, .systemDefined]) { [weak self] e in self?.handle(e) }
            send(["kind": "shortcut-hook", "ok": monitor != nil])
        }
        // CGPreflightScreenCaptureAccess keeps its first answer until relaunch: ask ScreenCaptureKit instead,
        // but only once the user asked for the permission (otherwise this could show the system prompt).
        if probeScreen && !p.screen && screenRequested {
            Task {
                do { _ = try await SCShareableContent.excludingDesktopWindows(true, onScreenWindowsOnly: true); screenGranted.value = true }
                catch { return }
                DispatchQueue.main.async { self.checkPermissions() }
            }
        }
    }

    func request(_ what: String) {
        if what == "accessibility" {
            _ = AXIsProcessTrustedWithOptions([kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: true] as CFDictionary)
        } else if what == "screen" {
            screenRequested = true
            _ = CGRequestScreenCaptureAccess()  // adds YomiDesktop to the Screen Recording list
        }
        checkPermissions()
    }

    func handle(_ e: NSEvent) {
        let key = scanKey(state.scanKey)
        switch e.type {
        case .keyDown:
            if e.keyCode == 53 { send(["kind": "escape"]) }
            if case .key(let code) = key, code == e.keyCode { keyIsDown = true } else if e.keyCode != 53 { Media.userInput.mark() }
        case .keyUp:
            if case .key(let code) = key, code == e.keyCode { keyIsDown = false }
        case .otherMouseDown, .otherMouseUp:
            if case .mouse(let b) = key, e.buttonNumber == b { keyIsDown = e.type == .otherMouseDown }
            else if e.type == .otherMouseDown { Media.userInput.mark() }
        case .leftMouseDown:
            Media.userInput.mark()
            let p = pointer(); send(["kind": "pointer-down", "x": p.x, "y": p.y])
        case .rightMouseDown:
            Media.userInput.mark(); return
        case .systemDefined:  // subtype 8: media and volume keys; only a play/pause key the helper did not send counts
            if e.subtype.rawValue == 8, (e.data1 >> 16) & 0xff == 16, Media.ownKey.age > 1 { Media.userInput.mark() }
            return
        case .flagsChanged:
            let lock = e.modifierFlags.contains(.capsLock)
            if e.keyCode == 57, case .modifier(.maskAlphaShift) = key, lock != capsLock { capsLockPressed() }
            capsLock = lock
        default:  // pointer moved
            queueMove(); return
        }
        update(pointer())
    }

    /// Pointer moves are sent at most every 16 ms; the last position is always sent.
    func queueMove() {
        pendingMove = pointer()
        guard !moveScheduled else { return }
        moveScheduled = true
        let wait = max(0, 0.016 - Date().timeIntervalSince(lastMoveSent))
        DispatchQueue.main.asyncAfter(deadline: .now() + wait) {
            self.moveScheduled = false; self.lastMoveSent = Date()
            guard let p = self.pendingMove else { return }
            send(["kind": "pointer-move", "x": p.x, "y": p.y])
            self.update(p)
        }
    }

    /// Debug only: a scan at a point, as if the scan key were pressed there.
    func debugScan(_ p: CGPoint) {
        gesture += 1; sequence += 1
        send(["kind": "shift-down", "gesture": gesture, "x": p.x, "y": p.y])
        send(["kind": "cursor", "x": p.x, "y": p.y, "pid": 0, "hwnd": 0, "shift": true, "sequence": sequence, "gesture": gesture, "delegated": false])
        worker.submit(Job(point: p, sequence: sequence, gesture: gesture, ocrOnly: false))
    }

    /// Caps Lock as the scan key: the flag is the lock state, not "held", so each toggle is one press at the pointer.
    func capsLockPressed() {
        guard state.enabled, perms?.ax == true else { return }
        let p = pointer()
        gesture += 1; sequence += 1
        let pid = NSWorkspace.shared.frontmostApplication?.processIdentifier ?? 0  // as update() sends it
        send(["kind": "shift-down", "gesture": gesture, "x": p.x, "y": p.y])
        send(["kind": "cursor", "x": p.x, "y": p.y, "pid": pid, "hwnd": 0, "shift": true, "sequence": sequence, "gesture": gesture, "delegated": false])
        worker.submit(Job(point: p, sequence: sequence, gesture: gesture, ocrOnly: false))
        send(["kind": "shift-up", "gesture": gesture])
        lastScan = p
        debug("key: press \(scanKey(state.scanKey))")
    }

    /// After a settings push: a key held down stays held unless the scan key itself changed.
    func keyChanged() {
        if state.scanKey != keyFor { keyFor = state.scanKey; keyIsDown = false }
        update(pointer())
    }

    func isHeld() -> Bool {
        guard state.enabled, perms?.ax == true else { return false }
        switch scanKey(state.scanKey) {
        case .modifier(let flag):  // Caps Lock's flag is its lock state: pressed, never held (capsLockPressed)
            return flag != .maskAlphaShift && CGEventSource.flagsState(.combinedSessionState).contains(flag)
        case .key(let code):
            // keyUp can be missed (Secure Event Input): the event source state says whether it is still held.
            if keyIsDown && !CGEventSource.keyState(.combinedSessionState, key: code) { keyIsDown = false }
            return keyIsDown
        case .mouse: return keyIsDown
        case .none: return false
        }
    }

    func update(_ p: CGPoint) {
        let now = isHeld()
        if now && !held { gesture += 1; send(["kind": "shift-down", "gesture": gesture, "x": p.x, "y": p.y]) }
        if now && (!held || p != lastScan) {
            sequence += 1
            let pid = NSWorkspace.shared.frontmostApplication?.processIdentifier ?? 0  // not read by main.cjs
            send(["kind": "cursor", "x": p.x, "y": p.y, "pid": pid, "hwnd": 0, "shift": true,
                  "sequence": sequence, "gesture": gesture, "delegated": false])
            worker.submit(Job(point: p, sequence: sequence, gesture: gesture, ocrOnly: false))
            lastScan = p
        }
        if !now && held { send(["kind": "shift-up", "gesture": gesture]) }
        if now != held { debug("key: \(now ? "down" : "up") \(scanKey(state.scanKey))") }
        held = now
    }
}

if cli() { exit(0) }
signal(SIGPIPE, SIG_IGN)
// main.cjs stops the reader with SIGTERM: put Chromium browsers back first.
signal(SIGTERM, SIG_IGN)
let termSource = DispatchSource.makeSignalSource(signal: SIGTERM, queue: .main)
termSource.setEventHandler { Media.queue.sync {}; restoreApps(); outQueue.sync {}; exit(0) }
termSource.resume()
let app = NSApplication.shared
app.setActivationPolicy(.prohibited)
AXUIElementSetMessagingTimeout(systemWide, 0.15)
let probe = Probe()
readCommands()
worker.start()
send(["kind": "ready", "protocol": 1])
probe.checkPermissions()
DispatchQueue.global().async {
    let ok = (try? VNRecognizeTextRequest().supportedRecognitionLanguages().contains("ja-JP")) ?? false
    send(["kind": "ocr-ready", "available": ok, "language": "ja"])
    // Once at start, so the first press does not pay for it: loading the Japanese text model takes up to ~1 s,
    // and the list of displays and apps for a capture (only when Screen Recording is already allowed: no prompt).
    if ok { warmUpOcr() }
    if CGPreflightScreenCaptureAccess() {
        Task { if let c = try? await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: false) { shareableContent.set(c) } }
    }
}
NSWorkspace.shared.notificationCenter.addObserver(forName: NSWorkspace.didActivateApplicationNotification, object: nil, queue: .main) { n in
    if let a = n.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication {
        send(["kind": "foreground", "pid": a.processIdentifier, "hwnd": 0])
    }
}
app.run()
