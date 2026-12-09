import AppKit
import Carbon.HIToolbox

/// Global shortcuts via Carbon's `RegisterEventHotKey`.
///
/// Deliberately *not* an `NSEvent` global monitor: keyboard monitors require the
/// user to grant Accessibility permission, which is a heavy ask for a desktop
/// pet. Carbon hot keys need no permission at all.
final class HotKeyManager {

    enum Action: UInt32 {
        case summon = 1
        case addTask = 2
        case showToday = 3
        case togglePause = 4
    }

    private var actions: [UInt32: () -> Void] = [:]
    private var refs: [EventHotKeyRef?] = []
    private var handlerRef: EventHandlerRef?

    func start(_ dispatch: @escaping (Action) -> Void) {
        installHandler()

        let cmdOpt = UInt32(cmdKey | optionKey)
        register(.summon,       keyCode: UInt32(kVK_ANSI_P), modifiers: cmdOpt) { dispatch(.summon) }
        register(.addTask,      keyCode: UInt32(kVK_ANSI_N), modifiers: cmdOpt) { dispatch(.addTask) }
        register(.showToday,    keyCode: UInt32(kVK_ANSI_T), modifiers: cmdOpt) { dispatch(.showToday) }
        register(.togglePause,  keyCode: UInt32(kVK_ANSI_M), modifiers: cmdOpt) { dispatch(.togglePause) }
    }

    private func installHandler() {
        var spec = EventTypeSpec(eventClass: OSType(kEventClassKeyboard),
                                 eventKind: UInt32(kEventHotKeyPressed))
        let callback: EventHandlerUPP = { _, event, userData in
            guard let event = event, let userData = userData else { return noErr }
            var hkID = EventHotKeyID()
            let status = GetEventParameter(event,
                                           EventParamName(kEventParamDirectObject),
                                           EventParamType(typeEventHotKeyID),
                                           nil,
                                           MemoryLayout<EventHotKeyID>.size,
                                           nil,
                                           &hkID)
            guard status == noErr else { return status }
            let mgr = Unmanaged<HotKeyManager>.fromOpaque(userData).takeUnretainedValue()
            DispatchQueue.main.async { mgr.actions[hkID.id]?() }
            return noErr
        }
        InstallEventHandler(GetApplicationEventTarget(), callback, 1, &spec,
                            Unmanaged.passUnretained(self).toOpaque(), &handlerRef)
    }

    private func register(_ action: Action, keyCode: UInt32, modifiers: UInt32, block: @escaping () -> Void) {
        actions[action.rawValue] = block
        var ref: EventHotKeyRef?
        // 'PET!' as a four-char signature.
        let hkID = EventHotKeyID(signature: OSType(0x50455421), id: action.rawValue)
        let status = RegisterEventHotKey(keyCode, modifiers, hkID, GetApplicationEventTarget(), 0, &ref)
        if status == noErr {
            refs.append(ref)
        } else {
            NSLog("[hotkeys] could not register action %u (status %d) – likely already taken", action.rawValue, status)
        }
    }

    deinit {
        for r in refs { if let r = r { UnregisterEventHotKey(r) } }
        if let h = handlerRef { RemoveEventHandler(h) }
    }
}
