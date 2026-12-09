import Foundation
import WebKit

/// Message plumbing between the Swift shell and the web renderers.
///
/// JS side:   `await Bridge.call("op", payload)`  ->  resolved with a JSON value
/// Swift side: `router.register("op") { payload in ... }`
///
/// Swift can push unsolicited events with `emit(_:_:)`, which land on
/// `window.__petBridge.receive(name, payload)` in every attached web view.
final class BridgeRouter: NSObject, WKScriptMessageHandlerWithReply {

    typealias Handler = ([String: Any]) throws -> Any?

    private var handlers: [String: Handler] = [:]
    private weak var webView: WKWebView?

    /// Ops that were emitted before the renderer signalled readiness.
    private var pendingEmits: [(String, Any)] = []
    private var ready = false

    func attach(_ webView: WKWebView) {
        self.webView = webView
    }

    func register(_ op: String, _ handler: @escaping Handler) {
        handlers[op] = handler
    }

    /// Synchronously run a registered op from Swift, reusing the renderer's
    /// code path so geometry logic lives in exactly one place.
    @discardableResult
    func invoke(_ op: String, _ payload: [String: Any]) throws -> Any? {
        guard let handler = handlers[op] else { throw BridgeError.noHandler(op) }
        return try handler(payload)
    }

    var isReady: Bool { ready }

    func markReady() {
        ready = true
        let queued = pendingEmits
        pendingEmits.removeAll()
        for (name, payload) in queued { emit(name, payload) }
    }

    // MARK: - JS -> Swift

    func userContentController(_ ucc: WKUserContentController,
                               didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        guard let body = message.body as? [String: Any],
              let op = body["op"] as? String else {
            replyHandler(nil, "malformed bridge message")
            return
        }
        let payload = body["payload"] as? [String: Any] ?? [:]

        guard let handler = handlers[op] else {
            replyHandler(nil, "no handler for op \(op)")
            return
        }
        do {
            let result = try handler(payload)
            // WKWebView requires the reply be a JSON-serialisable plist type.
            replyHandler(sanitise(result), nil)
        } catch {
            replyHandler(nil, error.localizedDescription)
        }
    }

    // MARK: - Swift -> JS

    func emit(_ name: String, _ payload: Any = [:]) {
        guard ready, let webView = webView else {
            pendingEmits.append((name, payload))
            return
        }
        let safe = sanitise(payload) ?? [:]
        guard let data = try? JSONSerialization.data(withJSONObject: ["name": name, "payload": safe]),
              let json = String(data: data, encoding: .utf8) else { return }
        let js = "window.__petBridge && window.__petBridge.receive(\(json));"
        DispatchQueue.main.async {
            webView.evaluateJavaScript(js, completionHandler: nil)
        }
    }

    /// Strip anything WKWebView cannot marshal (NSNull is fine, custom types are not).
    private func sanitise(_ value: Any?) -> Any? {
        guard let value = value else { return nil }
        if JSONSerialization.isValidJSONObject(value) { return value }
        // Wrap scalars: isValidJSONObject only accepts arrays/dicts at top level.
        if value is String || value is NSNumber || value is Bool || value is NSNull { return value }
        return String(describing: value)
    }

    /// The JS shim injected into every renderer before any page script runs.
    static var injectedScript: String {
        return """
        (function () {
          const pending = new Map();
          let seq = 0;
          const listeners = new Map();

          window.__petBridge = {
            receive(msg) {
              const set = listeners.get(msg.name);
              if (set) for (const fn of Array.from(set)) { try { fn(msg.payload); } catch (e) { console.error(e); } }
              const any = listeners.get('*');
              if (any) for (const fn of Array.from(any)) { try { fn(msg.name, msg.payload); } catch (e) { console.error(e); } }
            }
          };

          window.Bridge = {
            async call(op, payload) {
              try {
                return await window.webkit.messageHandlers.pet.postMessage({ op, payload: payload || {} });
              } catch (e) {
                console.error('[bridge] ' + op + ' failed:', e);
                throw e;
              }
            },
            on(name, fn) {
              if (!listeners.has(name)) listeners.set(name, new Set());
              listeners.get(name).add(fn);
              return () => listeners.get(name).delete(fn);
            }
          };
        })();
        """
    }
}

enum BridgeError: LocalizedError {
    case noHandler(String)
    var errorDescription: String? {
        switch self { case .noHandler(let op): return "No handler registered for \(op)" }
    }
}

/// Serves the user's character PNG (and any other local asset) to the web view
/// over a custom scheme, which sidesteps every file:// CORS restriction and
/// lets us return a graceful 404 instead of a broken image when a character
/// file has been deleted behind our back.
final class AssetSchemeHandler: NSObject, WKURLSchemeHandler {
    static let scheme = "petasset"

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url else { task.didFailWithError(URLError(.badURL)); return }
        // petasset://character/<id>.png
        let host = url.host ?? ""
        let name = url.lastPathComponent

        var fileURL: URL?
        if host == "character" {
            let id = (name as NSString).deletingPathExtension
            fileURL = Store.shared.characterURL(id: id)
        }

        guard let f = fileURL, let data = try? Data(contentsOf: f) else {
            // Deliberately a clean 404 so the renderer can fall back.
            let resp = HTTPURLResponse(url: url, statusCode: 404, httpVersion: "HTTP/1.1",
                                      headerFields: ["Content-Length": "0"])!
            task.didReceive(resp)
            task.didFinish()
            return
        }
        let resp = HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1",
                                   headerFields: [
                                    "Content-Type": "image/png",
                                    "Content-Length": "\(data.count)",
                                    "Cache-Control": "no-cache"
                                   ])!
        task.didReceive(resp)
        task.didReceive(data)
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
}
