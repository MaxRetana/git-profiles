import Cocoa
import WebKit

// Ventana nativa que arranca el servidor Node (si no está corriendo) y muestra la interfaz en un WKWebView.
final class AppDelegate: NSObject, NSApplicationDelegate, WKUIDelegate {
    var window: NSWindow!
    var web: WKWebView!
    var server: Process?          // solo si lo arrancó esta app; se cierra al salir
    let port = 7878
    var url: URL { URL(string: "http://127.0.0.1:\(port)")! }
    let info = Bundle.main.infoDictionary ?? [:]

    func applicationDidFinishLaunching(_ n: Notification) {
        buildMenu()
        let cfg = WKWebViewConfiguration()
        cfg.userContentController.addUserScript(WKUserScript(source: "window.__native = true;", injectionTime: .atDocumentStart, forMainFrameOnly: true))
        web = WKWebView(frame: .zero, configuration: cfg)
        web.uiDelegate = self
        web.setValue(false, forKey: "drawsBackground")

        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 980, height: 720),
                          styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
        window.title = "Git Profiles"
        window.minSize = NSSize(width: 560, height: 420)
        window.contentView = web
        if !window.setFrameUsingName("GitProfilesMain") { window.center() }
        window.setFrameAutosaveName("GitProfilesMain")
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)

        web.loadHTMLString("<body style='font:15px -apple-system;color:gray;display:grid;place-items:center;height:100vh;margin:0'>Iniciando…</body>", baseURL: nil)
        DispatchQueue.global().async {
            let ok = self.ensureServer()
            DispatchQueue.main.async {
                if ok { self.web.load(URLRequest(url: self.url)) } else { self.fail() }
            }
        }
    }

    func isUp() -> Bool {
        var up = false
        let sem = DispatchSemaphore(value: 0)
        var req = URLRequest(url: url); req.timeoutInterval = 1
        URLSession.shared.dataTask(with: req) { _, resp, _ in up = (resp as? HTTPURLResponse)?.statusCode == 200; sem.signal() }.resume()
        _ = sem.wait(timeout: .now() + 2)
        return up
    }

    func nodePath() -> String? {
        if let p = info["GPNode"] as? String, FileManager.default.isExecutableFile(atPath: p) { return p }
        let sh = Process(); sh.executableURL = URL(fileURLWithPath: "/bin/zsh"); sh.arguments = ["-lic", "command -v node"]
        let pipe = Pipe(); sh.standardOutput = pipe; sh.standardError = FileHandle.nullDevice
        try? sh.run(); sh.waitUntilExit()
        let out = String(data: pipe.fileHandleForReading.readDataToEndOfFile(), encoding: .utf8) ?? ""
        return out.split(separator: "\n").last.map(String.init)
    }

    func ensureServer() -> Bool {
        if isUp() { return true }
        guard let node = nodePath(), let project = info["GPProject"] as? String else { return false }
        let logDir = NSHomeDirectory() + "/.config/gitprofiles"
        try? FileManager.default.createDirectory(atPath: logDir, withIntermediateDirectories: true)
        let logPath = logDir + "/server.log"
        if !FileManager.default.fileExists(atPath: logPath) { FileManager.default.createFile(atPath: logPath, contents: nil) }
        let p = Process()
        p.executableURL = URL(fileURLWithPath: node)
        p.arguments = [project + "/bin/gitprofiles.js", "serve", "--port", String(port)]
        if let log = FileHandle(forWritingAtPath: logPath) { log.seekToEndOfFile(); p.standardOutput = log; p.standardError = log }
        do { try p.run() } catch { return false }
        server = p
        for _ in 0..<30 { if isUp() { return true }; Thread.sleep(forTimeInterval: 0.3) }
        return false
    }

    func fail() {
        let a = NSAlert()
        a.messageText = "No se pudo iniciar el servidor"
        a.informativeText = "Revisa que Node esté instalado y el log en ~/.config/gitprofiles/server.log"
        a.runModal(); NSApp.terminate(nil)
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ s: NSApplication) -> Bool { true }
    func applicationWillTerminate(_ n: Notification) { server?.terminate() }

    // confirm()/alert() de JavaScript
    func webView(_ w: WKWebView, runJavaScriptConfirmPanelWithMessage m: String, initiatedByFrame f: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let a = NSAlert(); a.messageText = m
        a.addButton(withTitle: "Aceptar"); a.addButton(withTitle: "Cancelar")
        completionHandler(a.runModal() == .alertFirstButtonReturn)
    }
    func webView(_ w: WKWebView, runJavaScriptAlertPanelWithMessage m: String, initiatedByFrame f: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let a = NSAlert(); a.messageText = m; a.runModal(); completionHandler()
    }

    @objc func reload() { web.reload() }

    func buildMenu() {
        let main = NSMenu()
        func add(_ title: String, _ items: [NSMenuItem]) {
            let item = NSMenuItem(); main.addItem(item)
            let m = NSMenu(title: title); items.forEach { m.addItem($0) }; item.submenu = m
        }
        func mi(_ t: String, _ sel: Selector?, _ key: String, _ mods: NSEvent.ModifierFlags = .command) -> NSMenuItem {
            let i = NSMenuItem(title: t, action: sel, keyEquivalent: key); i.keyEquivalentModifierMask = mods; return i
        }
        add("Git Profiles", [mi("Salir de Git Profiles", #selector(NSApplication.terminate(_:)), "q")])
        // Menú Edición: necesario para copiar/pegar (p. ej. el token) dentro del WKWebView
        add("Edición", [mi("Deshacer", Selector(("undo:")), "z"), mi("Rehacer", Selector(("redo:")), "z", [.command, .shift]),
                        .separator(), mi("Cortar", #selector(NSText.cut(_:)), "x"), mi("Copiar", #selector(NSText.copy(_:)), "c"),
                        mi("Pegar", #selector(NSText.paste(_:)), "v"), mi("Seleccionar todo", #selector(NSText.selectAll(_:)), "a")])
        let reload = mi("Recargar", #selector(reload), "r"); reload.target = self
        add("Vista", [reload])
        add("Ventana", [mi("Minimizar", #selector(NSWindow.performMiniaturize(_:)), "m"), mi("Cerrar", #selector(NSWindow.performClose(_:)), "w")])
        NSApp.mainMenu = main
    }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
