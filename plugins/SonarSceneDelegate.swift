// This class is included in the generated Expo application delegate by with-guide-config.
@objc(SonarSceneDelegate)
final class SonarSceneDelegate: UIResponder, UIWindowSceneDelegate {
  var window: UIWindow?

  func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
    guard let scene = scene as? UIWindowScene,
          let app = UIApplication.shared.delegate as? AppDelegate,
          let factory = app.reactNativeFactory else { return }
    let host = UIWindow(windowScene: scene)
    window = host
    if let root = app.window?.rootViewController {
      host.rootViewController = root
      host.makeKeyAndVisible()
    } else {
      var launchOptions = app.initialOptions ?? [:]
      if let url = options.urlContexts.first?.url ?? options.userActivities.first?.webpageURL {
        launchOptions[.url] = url
      }
      app.window = host
      factory.startReactNative(withModuleName: "main", in: host, launchOptions: launchOptions)
      app.initialOptions = nil
    }
    app.window = host
  }

  func scene(_ scene: UIScene, openURLContexts contexts: Set<UIOpenURLContext>) {
    guard let app = UIApplication.shared.delegate as? AppDelegate else { return }
    for context in contexts {
      _ = app.application(.shared, open: context.url, options: [:])
    }
  }

  func scene(_ scene: UIScene, continue activity: NSUserActivity) {
    guard let app = UIApplication.shared.delegate as? AppDelegate else { return }
    _ = app.application(.shared, continue: activity, restorationHandler: { _ in })
  }
}
