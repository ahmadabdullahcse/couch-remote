// Couch Remote — macOS key presser. Built automatically on first start (needs Xcode Command Line Tools).
// Usage: mac-keys <playpause|next|prev|back|forward>
// (Media keys can't be sent reliably from JavaScript for Automation, so this part is native.)
import Cocoa
import ApplicationServices

// Media keys (NX_KEYTYPE_*): go to whatever app is "Now Playing", even when it isn't in front.
func mediaKey(_ key: Int) {
    for down in [true, false] {
        let ev = NSEvent.otherEvent(
            with: .systemDefined, location: .zero,
            modifierFlags: NSEvent.ModifierFlags(rawValue: down ? 0xa00 : 0xb00),
            timestamp: 0, windowNumber: 0, context: nil,
            subtype: 8, data1: (key << 16) | ((down ? 0xa : 0xb) << 8), data2: -1)
        ev?.cgEvent?.post(tap: .cghidEventTap)
        usleep(20_000)
    }
}

// Arrow keys: go to the app in front.
func key(_ code: CGKeyCode) {
    for down in [true, false] {
        CGEvent(keyboardEventSource: nil, virtualKey: code, keyDown: down)?.post(tap: .cghidEventTap)
        usleep(20_000)
    }
}

guard AXIsProcessTrusted() else {
    // Show macOS's "allow Accessibility" prompt, and report it.
    _ = AXIsProcessTrustedWithOptions([kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: true] as CFDictionary)
    print("needs-permission")
    exit(3)
}

switch CommandLine.arguments.dropFirst().first ?? "" {
case "playpause": mediaKey(16)
case "next":      mediaKey(17)
case "prev":      mediaKey(18)
case "back":      key(123)
case "forward":   key(124)
default:
    FileHandle.standardError.write("usage: mac-keys <playpause|next|prev|back|forward>\n".data(using: .utf8)!)
    exit(2)
}
print("ok")
