import Foundation

// Copy of Store.deepMerge, exercised against the exact scenario that lost the
// user's character: the pet flushing a stale slice right after onboarding wrote.
func deepMerge(_ base: [String: Any], _ incoming: [String: Any]) -> [String: Any] {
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

var pass = 0, fail = 0
func check(_ name: String, _ cond: Bool) {
    if cond { pass += 1; print("PASS  \(name)") }
    else { fail += 1; print("FAIL  \(name)") }
}

// Canonical state after onboarding finished.
var canonical: [String: Any] = [
    "onboarded": true,
    "character": ["id": "abc123", "size": 150, "animation": ["intensity": "low", "enabled": true]],
    "preferences": ["dayEndTime": "22:30", "salaryDay": 30],
    "tasks": [["id": "t1", "title": "Real task"]],
    "runtime": ["reminders": ["water": ["ignoreStreak": 2]], "busyMode": false]
]

// The pet's slice — note it carries NO character and NO onboarded flag at all.
let petSlice: [String: Any] = [
    "tasks": [["id": "t1", "title": "Real task"], ["id": "t2", "title": "New task"]],
    "sessions": [["date": "2026-08-27"]],
    "runtime": ["reminders": ["water": ["ignoreStreak": 0]], "lastSeenDay": "2026-08-27"]
]
canonical = deepMerge(canonical, petSlice)

check("onboarded survives a pet write", canonical["onboarded"] as? Bool == true)
check("character survives a pet write",
      (canonical["character"] as? [String: Any])?["id"] as? String == "abc123")
check("nested animation settings survive",
      ((canonical["character"] as? [String: Any])?["animation"] as? [String: Any])?["intensity"] as? String == "low")
check("the pet's tasks did land", (canonical["tasks"] as? [[String: Any]])?.count == 2)
check("runtime merged, not replaced",
      (canonical["runtime"] as? [String: Any])?["busyMode"] as? Bool == false)
check("nested reminder state updated",
      (((canonical["runtime"] as? [String: Any])?["reminders"] as? [String: Any])?["water"]
        as? [String: Any])?["ignoreStreak"] as? Int == 0)

// The settings window's slice — carries no tasks.
let uiSlice: [String: Any] = [
    "character": ["id": "newchar", "version": 2],
    "preferences": ["dayEndTime": "23:00"],
    "onboarded": true
]
canonical = deepMerge(canonical, uiSlice)

check("a character replacement lands", (canonical["character"] as? [String: Any])?["id"] as? String == "newchar")
check("…without discarding size", (canonical["character"] as? [String: Any])?["size"] as? Int == 150)
check("…and tasks are untouched by a settings write", (canonical["tasks"] as? [[String: Any]])?.count == 2)
check("unrelated prefs preserved", (canonical["preferences"] as? [String: Any])?["salaryDay"] as? Int == 30)
check("changed pref applied", (canonical["preferences"] as? [String: Any])?["dayEndTime"] as? String == "23:00")

// Arrays must replace wholesale, not merge element-wise.
let shrink: [String: Any] = ["tasks": [["id": "t2", "title": "New task"]]]
canonical = deepMerge(canonical, shrink)
check("arrays replace outright (a deleted task stays deleted)",
      (canonical["tasks"] as? [[String: Any]])?.count == 1)

// The load-time migration: defaults merged UNDERNEATH what was loaded, so a
// state file from an older build gains new keys without losing any choices.
let defaults: [String: Any] = [
    "onboarded": false,
    "character": ["size": 140, "animation": ["intensity": "low", "flip": false]],
    "preferences": ["dayEndTime": "22:30", "gravity": true, "wander": true, "autoHideMinutes": 2],
    "tasks": []
]
let oldFile: [String: Any] = [
    "onboarded": true,
    "character": ["id": "frog", "size": 162, "animation": ["intensity": "medium"]],
    "preferences": ["dayEndTime": "18:00", "salaryDay": 1],
    "tasks": [["id": "t1", "title": "Real task"]]
]
let migrated = deepMerge(defaults, oldFile)

check("migration adds a preference the old file never had",
      (migrated["preferences"] as? [String: Any])?["gravity"] as? Bool == true)
check("…and the new auto-hide default",
      (migrated["preferences"] as? [String: Any])?["autoHideMinutes"] as? Int == 2)
check("but the user's own day-end wins over the default",
      (migrated["preferences"] as? [String: Any])?["dayEndTime"] as? String == "18:00")
check("their size wins over the default",
      (migrated["character"] as? [String: Any])?["size"] as? Int == 162)
check("their nested animation choice wins",
      ((migrated["character"] as? [String: Any])?["animation"] as? [String: Any])?["intensity"] as? String == "medium")
check("while a missing nested key is filled in",
      ((migrated["character"] as? [String: Any])?["animation"] as? [String: Any])?["flip"] as? Bool == false)
check("onboarded is not reset to the default",
      migrated["onboarded"] as? Bool == true)
check("tasks are not wiped by the defaults",
      (migrated["tasks"] as? [[String: Any]])?.count == 1)

// Clearing a flag: null overwrites, an omitted key does not. This is why the
// renderer must null things out rather than deleting them.
var flags: [String: Any] = ["runtime": ["testReminderQueued": "water", "busyMode": true]]
flags = deepMerge(flags, ["runtime": ["busyMode": false]])
check("omitting a key leaves the old value in place",
      (flags["runtime"] as? [String: Any])?["testReminderQueued"] as? String == "water")
check("...while a key that is present is overwritten",
      (flags["runtime"] as? [String: Any])?["busyMode"] as? Bool == false)

flags = deepMerge(flags, ["runtime": ["testReminderQueued": NSNull()]])
check("an explicit null does clear it",
      (flags["runtime"] as? [String: Any])?["testReminderQueued"] is NSNull)

// The wellbeing catalogue unions by id rather than replacing wholesale.
func mergeWellbeing(defaults: [[String: Any]], loaded: [[String: Any]]?) -> [[String: Any]] {
    guard let loaded = loaded, !loaded.isEmpty else { return defaults }
    var out = loaded
    let present = Set(loaded.compactMap { $0["id"] as? String })
    for d in defaults {
        guard let id = d["id"] as? String, !present.contains(id) else { continue }
        out.append(d)
    }
    return out
}

let defaultWellbeing: [[String: Any]] = [
    ["id": "water", "everyMinutes": 60, "enabled": true],
    ["id": "movement", "everyMinutes": 90, "enabled": true],
    ["id": "eyes", "everyMinutes": 120, "enabled": false]
]

// The exact failure: a state file that only ever had water.
var onlyWater: [[String: Any]] = [["id": "water", "everyMinutes": 25, "enabled": true]]
var repaired = mergeWellbeing(defaults: defaultWellbeing, loaded: onlyWater)
check("a missing built-in reminder is restored", repaired.count == 3)
check("...including movement",
      repaired.contains { ($0["id"] as? String) == "movement" })
check("the user's own interval is not reset",
      (repaired.first { ($0["id"] as? String) == "water" }?["everyMinutes"] as? Int) == 25)

// Switching a built-in off must survive — that is a choice, not a gap.
let switchedOff: [[String: Any]] = [
    ["id": "water", "enabled": false], ["id": "movement", "enabled": true], ["id": "eyes", "enabled": false]
]
let kept = mergeWellbeing(defaults: defaultWellbeing, loaded: switchedOff)
check("a disabled built-in stays disabled",
      (kept.first { ($0["id"] as? String) == "water" }?["enabled"] as? Bool) == false)
check("nothing is duplicated", kept.count == 3)

// Custom reminders are preserved alongside the built-ins.
let withCustom: [[String: Any]] = [["id": "water", "enabled": true], ["id": "r-abc", "enabled": true]]
let both = mergeWellbeing(defaults: defaultWellbeing, loaded: withCustom)
check("a custom reminder survives", both.contains { ($0["id"] as? String) == "r-abc" })
check("and the gaps are still filled", both.count == 4)

check("an empty list falls back to the defaults",
      mergeWellbeing(defaults: defaultWellbeing, loaded: []).count == 3)

print("\n\(pass) passed, \(fail) failed")
exit(fail == 0 ? 0 : 1)
