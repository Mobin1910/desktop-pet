import Foundation
import AppKit

/// Owns all persisted state. Single source of truth on disk.
///
/// Layout of ~/Library/Application Support/DesktopPet/
///   state.json            – tasks, reminders, prefs, history, character metadata
///   state.json.bak        – last known-good copy (written before each save)
///   characters/<id>.png   – user-owned character images, never deleted eagerly
final class Store {
    static let shared = Store()

    private let queue = DispatchQueue(label: "pet.store")
    private(set) var state: [String: Any] = [:]

    let rootURL: URL
    let charactersURL: URL
    private var stateURL: URL { rootURL.appendingPathComponent("state.json") }
    private var backupURL: URL { rootURL.appendingPathComponent("state.json.bak") }

    /// Bumped whenever state changes so renderers can cheaply detect staleness.
    private(set) var revision: Int = 0

    private init() {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first!
        rootURL = base.appendingPathComponent("DesktopPet", isDirectory: true)
        charactersURL = rootURL.appendingPathComponent("characters", isDirectory: true)
        try? FileManager.default.createDirectory(at: charactersURL, withIntermediateDirectories: true)
        load()
    }

    // MARK: - Load / save

    private func load() {
        for url in [stateURL, backupURL] {
            guard let data = try? Data(contentsOf: url) else { continue }
            if let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
                state = migrate(obj)
                return
            }
            NSLog("[Store] %@ was unreadable, trying next candidate", url.lastPathComponent)
        }
        state = Store.defaultState()
        persist()
    }

    /// Fill in anything a state file written by an older build is missing.
    ///
    /// Defaults are merged *underneath* what was loaded, so the user's choices
    /// always win. Doing it here rather than in the renderer means the file on
    /// disk is always complete: previously a new preference only reached disk if
    /// the settings window happened to save, so a fresh key could sit undefined
    /// forever while each renderer quietly re-invented its own default.
    private func migrate(_ loaded: [String: Any]) -> [String: Any] {
        var merged = Store.deepMerge(Store.defaultState(), loaded)
        // Arrays otherwise replace wholesale (correct for a task list), which
        // meant a state file missing a built-in reminder could never regain it.
        merged["wellbeing"] = Store.mergeWellbeing(
            defaults: Store.defaultState()["wellbeing"] as? [[String: Any]] ?? [],
            loaded: loaded["wellbeing"] as? [[String: Any]])
        // Only rewrite when the merge actually added something.
        let before = try? JSONSerialization.data(withJSONObject: loaded, options: [.sortedKeys])
        let after = try? JSONSerialization.data(withJSONObject: merged, options: [.sortedKeys])
        if before != after {
            state = merged
            persist()
            NSLog("[Store] state file topped up with new defaults")
        }
        return merged
    }

    /// Replace the whole state blob. The renderer holds the domain model, so it
    /// hands us complete snapshots; we keep a backup so a crash mid-write can
    /// never cost the user their tasks.
    func replace(_ newState: [String: Any]) {
        queue.sync {
            self.state = newState
            self.revision += 1
            self.persist()
        }
    }

    /// Recursive merge. This is how *all* renderer writes arrive.
    ///
    /// Two windows are live at once (the pet and settings) and each only knows
    /// about the part of the state it owns. Merging rather than replacing means
    /// neither can ever clobber the other's keys — which is what previously lost
    /// the character and the `onboarded` flag when a stale full snapshot from the
    /// pet landed just after onboarding finished.
    func patch(_ incoming: [String: Any]) {
        queue.sync {
            self.state = Store.deepMerge(self.state, incoming)
            self.revision += 1
            self.persist()
        }
    }

    /// Union the wellbeing catalogue by id.
    ///
    /// The user's own entries always win — their edits, their custom reminders,
    /// and their enabled/disabled choices are untouched. Any built-in reminder
    /// that is simply *absent* gets appended. The settings UI only lets custom
    /// reminders be deleted (built-ins can be switched off but not removed), so
    /// a missing built-in is always a gap to repair, never a deliberate choice.
    static func mergeWellbeing(defaults: [[String: Any]], loaded: [[String: Any]]?) -> [[String: Any]] {
        guard let loaded = loaded, !loaded.isEmpty else { return defaults }
        var out = loaded
        let present = Set(loaded.compactMap { $0["id"] as? String })
        for d in defaults {
            guard let id = d["id"] as? String, !present.contains(id) else { continue }
            out.append(d)
        }
        return out
    }

    /// Dictionaries merge key by key; arrays and scalars are replaced outright
    /// (a task list is a value, not something to merge element-wise).
    static func deepMerge(_ base: [String: Any], _ incoming: [String: Any]) -> [String: Any] {
        var out = base
        for (k, v) in incoming {
            if let sub = v as? [String: Any], let existing = out[k] as? [String: Any] {
                out[k] = deepMerge(existing, sub)
            } else {
                out[k] = v
            }
        }
        return out
    }

    private func persist() {
        guard let data = try? JSONSerialization.data(withJSONObject: state, options: [.prettyPrinted, .sortedKeys]) else {
            NSLog("[Store] refusing to persist unserialisable state")
            return
        }
        // Keep the previous good file as .bak before overwriting.
        if FileManager.default.fileExists(atPath: stateURL.path) {
            try? FileManager.default.removeItem(at: backupURL)
            try? FileManager.default.copyItem(at: stateURL, to: backupURL)
        }
        let tmp = stateURL.appendingPathExtension("tmp")
        do {
            try data.write(to: tmp, options: .atomic)
            _ = try FileManager.default.replaceItemAt(stateURL, withItemAt: tmp)
        } catch {
            NSLog("[Store] save failed: %@", error.localizedDescription)
        }
    }

    // MARK: - Character files

    /// Write a new character PNG. The previous image is intentionally left on
    /// disk until the renderer confirms the new one loaded, so a bad upload
    /// can never leave the user without a pet.
    func writeCharacter(id: String, pngData: Data) throws -> URL {
        let url = charactersURL.appendingPathComponent("\(id).png")
        try pngData.write(to: url, options: .atomic)
        return url
    }

    /// Width / height of a PNG on disk, for laying the character out before the
    /// renderer has had a chance to load it.
    static func aspectOfImage(at url: URL) -> Double? {
        guard let img = NSImage(contentsOf: url) else { return nil }
        guard let rep = img.representations.first, rep.pixelsHigh > 0 else { return nil }
        return Double(rep.pixelsWide) / Double(rep.pixelsHigh)
    }

    func characterURL(id: String) -> URL? {
        let url = charactersURL.appendingPathComponent("\(id).png")
        return FileManager.default.fileExists(atPath: url.path) ? url : nil
    }

    /// Remove character images that are no longer referenced by state.
    func pruneCharacters(keeping keepIDs: Set<String>) {
        guard let files = try? FileManager.default.contentsOfDirectory(at: charactersURL,
                                                                      includingPropertiesForKeys: nil) else { return }
        for f in files where f.pathExtension == "png" {
            let id = f.deletingPathExtension().lastPathComponent
            if !keepIDs.contains(id) { try? FileManager.default.removeItem(at: f) }
        }
    }

    // MARK: - Small typed accessors the Swift side needs

    var prefs: [String: Any] { state["preferences"] as? [String: Any] ?? [:] }
    var character: [String: Any] { state["character"] as? [String: Any] ?? [:] }
    var onboarded: Bool { state["onboarded"] as? Bool ?? false }

    func prefBool(_ key: String, _ fallback: Bool) -> Bool { prefs[key] as? Bool ?? fallback }
    func prefDouble(_ key: String, _ fallback: Double) -> Double {
        if let d = prefs[key] as? Double { return d }
        if let i = prefs[key] as? Int { return Double(i) }
        return fallback
    }

    // MARK: - Defaults

    static func defaultState() -> [String: Any] {
        return [
            "schemaVersion": 1,
            "onboarded": false,
            "character": [
                "id": NSNull(),
                "displayName": "Buddy",
                "size": 140,                  // rendered height in points
                "position": ["mode": "bottom-right", "x": NSNull(), "y": NSNull(), "screen": NSNull()],
                "animation": [
                    "enabled": true,
                    "intensity": "low",        // low | medium | high
                    "idle": "breathing",
                    "attention": "bounce",
                    "celebration": "jump",
                    "flip": false
                ]
            ],
            "preferences": [
                "dayEndTime": "22:30",
                "morningCheckinEnabled": true,
                "checkInFrequencyMinutes": 180,
                "activeHoursStart": "09:00",
                "activeHoursEnd": "21:00",
                "quietHoursEnabled": true,
                "maxInterruptionsPerHour": 3,
                "minMinutesBetweenInterruptions": 20,
                "snoozeMinutes": 15,
                "carryForwardEnabled": true,
                "fridayMode": true,
                "salaryDay": 0,                // 0 = disabled, 1..31, 31 means last day
                "nativeNotifications": false,
                "launchAtLogin": false,
                "alwaysOnTop": true,
                "gravity": true,
                "wander": true,
                "reduceWhenIdle": false,
                "autoHideMinutes": 2,
                "tone": "warm",
                "messageSeconds": 45,
                "userName": ""
            ],
            "wellbeing": [
                ["id": "water", "type": "water", "title": "Water check", "emoji": "💧",
                 "everyMinutes": 60, "from": "10:00", "to": "18:00", "enabled": true],
                ["id": "movement", "type": "movement", "title": "Time to stand up", "emoji": "🚶",
                 "everyMinutes": 90, "from": "10:00", "to": "18:00", "enabled": true],
                ["id": "eyes", "type": "eyes", "title": "Look away from the screen", "emoji": "👀",
                 "everyMinutes": 120, "from": "10:00", "to": "18:00", "enabled": false]
            ],
            "recentPets": [],
            "tasks": [],
            "sessions": [],
            "runtime": [:]
        ]
    }
}
