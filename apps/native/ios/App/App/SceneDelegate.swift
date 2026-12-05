import UIKit
import Capacitor
import WebKit

class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }

        window = UIWindow(windowScene: windowScene)
        window?.rootViewController = SafeAreaContainerViewController()
        window?.makeKeyAndVisible()

        SceneDelegateProxy.shared.scene(scene, willConnectTo: session, options: connectionOptions)
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        SceneDelegateProxy.shared.scene(scene, openURLContexts: URLContexts)
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        SceneDelegateProxy.shared.scene(scene, continue: userActivity)
    }
}

/// Hosts Capacitor's bridge (whose root view IS the WKWebView) below the status bar / notch.
///
/// The native build ships without `viewport-fit=cover` (see native.config.json), so the web has
/// no top safe-area CSS and its fixed header sits at top: 0. Android pads the WebView natively
/// (SystemBars); this does the same on iOS, so the header never overlaps the status bar.
///
/// Keyboard: the WebView's bottom edge follows the keyboard, so the WebView ends above it and
/// `innerHeight`, `dvh` and `position: fixed` (modals, the chat input bar) fit the visible area,
/// like Android's adjustResize. The keyboard plugin runs with `resize: 'none'`: its own resize
/// sets the WebView frame by hand, which these constraints would undo.
class SafeAreaContainerViewController: UIViewController {
    private let bridgeViewController = CAPBridgeViewController()
    private var webBottomConstraint: NSLayoutConstraint?

    override func viewDidLoad() {
        super.viewDidLoad()
        // Fills the status bar area; matches ios.backgroundColor in capacitor.config.ts.
        view.backgroundColor = .white

        addChild(bridgeViewController)
        let webContainer: UIView = bridgeViewController.view
        webContainer.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(webContainer)
        let bottom = webContainer.bottomAnchor.constraint(equalTo: view.bottomAnchor)
        webBottomConstraint = bottom
        NSLayoutConstraint.activate([
            webContainer.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
            webContainer.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            webContainer.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            bottom,
        ])
        bridgeViewController.didMove(toParent: self)

        let center = NotificationCenter.default
        center.addObserver(self, selector: #selector(keyboardWillChange(_:)),
                           name: UIResponder.keyboardWillChangeFrameNotification, object: nil)
        center.addObserver(self, selector: #selector(keyboardWillChange(_:)),
                           name: UIResponder.keyboardWillHideNotification, object: nil)
        center.addObserver(self, selector: #selector(appDidEnterBackground),
                           name: UIApplication.didEnterBackgroundNotification, object: nil)
        center.addObserver(self, selector: #selector(appReturnedToForeground),
                           name: UIApplication.willEnterForegroundNotification, object: nil)
        center.addObserver(self, selector: #selector(appReturnedToForeground),
                           name: UIApplication.didBecomeActiveNotification, object: nil)
    }

    deinit {
        NotificationCenter.default.removeObserver(self)
    }

    // MARK: - Blank WebView recovery

    /// iOS kills WKWebView's WebContent process (jetsam) when the app has been suspended for a
    /// while (~30 min). The native process survives, so there is no relaunch and no splash: the
    /// user comes back to a white screen. Capacitor's own handler
    /// (WebViewDelegationHandler.webViewWebContentProcessDidTerminate → webView.reload()) is not
    /// enough: WebKit may only notice the crash later, the reload can run (and die) while the
    /// app is still suspended, and after a crash `webView.url` can be nil, making reload() a
    /// no-op. Worse, when Capacitor's reload does run in the background it lands on the boot page
    /// (root index.html: white body, NativeBoot navigates client-side), and if that client-side
    /// navigation is lost while suspended the app stays on the white boot page for good.
    ///
    /// So once per return from the background we check that the page shows something and is not
    /// stuck on the boot page ("/"), and reload it otherwise (at most once per return, so a page
    /// that is legitimately text-less can't loop). The reload serves the root index.html, whose
    /// NativeBoot restores the route (apps/native/overrides/src/app/page.tsx).
    ///
    /// Only after a real background: on a cold start the page is legitimately at "/" behind the
    /// splash, and didBecomeActive also fires for Control Center / alerts.
    private var wasBackgrounded = false
    private var isCheckingWebView = false
    private static let resumeDelay: TimeInterval = 0.5
    private static let aliveCheckTimeout: TimeInterval = 2
    private static let loadingRetryInterval: TimeInterval = 1
    private static let maxLoadingRetries = 10

    /// Visible text length and path of the current page.
    private static let aliveCheckScript = """
        JSON.stringify({ path: location.pathname, text: document.body ? document.body.innerText.trim().length : 0 })
        """

    @objc private func appDidEnterBackground() {
        wasBackgrounded = true
    }

    @objc private func appReturnedToForeground() {
        // willEnterForeground and didBecomeActive both land here: only the first one checks.
        guard wasBackgrounded else { return }
        wasBackgrounded = false
        // Let the WebView resume first; a just-relaunched WebContent process needs a moment.
        DispatchQueue.main.asyncAfter(deadline: .now() + Self.resumeDelay) { [weak self] in
            self?.checkWebViewAlive(attempt: 0)
        }
    }

    private func checkWebViewAlive(attempt: Int) {
        guard !isCheckingWebView, let webView = bridgeViewController.webView else { return }

        // A reload (e.g. Capacitor's) is in progress: check again once it is done, and treat a
        // load that never finishes as dead.
        if webView.isLoading {
            if attempt < Self.maxLoadingRetries {
                DispatchQueue.main.asyncAfter(deadline: .now() + Self.loadingRetryInterval) { [weak self] in
                    self?.checkWebViewAlive(attempt: attempt + 1)
                }
            } else {
                recoverWebView(webView, reason: "load never finished")
            }
            return
        }

        isCheckingWebView = true
        var finished = false
        let finish: (_ deadReason: String?) -> Void = { [weak self] deadReason in
            guard let self = self, !finished else { return }
            finished = true
            self.isCheckingWebView = false
            if let reason = deadReason { self.recoverWebView(webView, reason: reason) }
        }

        // A hung or dead process may never call the completion handler.
        DispatchQueue.main.asyncAfter(deadline: .now() + Self.aliveCheckTimeout) {
            finish("no answer")
        }
        webView.evaluateJavaScript(Self.aliveCheckScript) { result, error in
            if error != nil {
                finish("script error")
                return
            }
            guard let json = result as? String,
                  let data = json.data(using: .utf8),
                  let state = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
                finish("unreadable state")
                return
            }
            let path = state["path"] as? String ?? ""
            let text = (state["text"] as? NSNumber)?.intValue ?? 0
            if path == "/" || path == "/index.html" {
                finish("stuck on boot page")
            } else if text == 0 {
                finish("nothing visible")
            } else {
                finish(nil)
            }
        }
    }

    private func recoverWebView(_ webView: WKWebView, reason: String) {
        CAPLog.print("⚡️  WebView blank on foreground (\(reason)), reloading")
        if webView.isLoading { webView.stopLoading() }
        if webView.url != nil {
            webView.reload()
        } else if let serverURL = bridgeViewController.bridge?.config.serverURL {
            webView.load(URLRequest(url: serverURL))
        }
    }

    /// Moves the WebView's bottom edge to the top of the keyboard, animated with it.
    @objc private func keyboardWillChange(_ notification: Notification) {
        guard let constraint = webBottomConstraint, let info = notification.userInfo else { return }

        var overlap: CGFloat = 0
        if notification.name != UIResponder.keyboardWillHideNotification,
           let endFrame = (info[UIResponder.keyboardFrameEndUserInfoKey] as? NSValue)?.cgRectValue {
            let space = view.window?.screen.coordinateSpace ?? UIScreen.main.coordinateSpace
            let keyboardFrame = view.convert(endFrame, from: space)
            overlap = max(0, view.bounds.maxY - keyboardFrame.minY)
        }
        if constraint.constant == -overlap { return }
        constraint.constant = -overlap

        let duration = (info[UIResponder.keyboardAnimationDurationUserInfoKey] as? NSNumber)?.doubleValue ?? 0.25
        let curveRaw = (info[UIResponder.keyboardAnimationCurveUserInfoKey] as? NSNumber)?.uintValue
            ?? UInt(UIView.AnimationCurve.easeInOut.rawValue)
        UIView.animate(withDuration: duration, delay: 0,
                       options: [UIView.AnimationOptions(rawValue: curveRaw << 16), .beginFromCurrentState],
                       animations: { self.view.layoutIfNeeded() })
    }

    // Dark status bar icons on the white strip (same as SystemBars.style 'LIGHT' on Android).
    override var preferredStatusBarStyle: UIStatusBarStyle { .darkContent }
}
