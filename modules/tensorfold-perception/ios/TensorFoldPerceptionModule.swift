import ExpoModulesCore
import UIKit
import Foundation

public final class TensorFoldPerceptionModule: Module {
  private var lifecycleObservers: [NSObjectProtocol] = []
  private lazy var controller: PerceptionController = {
    let controller = PerceptionController()
    controller.emit = { [weak self] name, body in
      guard let self else { return }
      switch name {
      case "onSnapshot": self.sendEvent("onPerceptionEvent", ["type": "snapshot", "snapshot": PerceptionContract.snapshot(body)])
      case "onWarning": self.sendEvent("onPerceptionEvent", ["type": "warning", "warning": PerceptionContract.warning(body)])
      case "onStatus":
        if let message = PerceptionContract.statusMessage(body) { self.sendEvent("onPerceptionEvent", ["type": "status", "message": message]) }
      case "onError": self.sendEvent("onPerceptionEvent", ["type": "error", "message": body["message"] as? String ?? "Perception failed."])
      default: break
      }
    }
    return controller
  }()

  public func definition() -> ModuleDefinition {
    Name("TensorFoldPerception")
    Events("onPerceptionEvent")

    View(CameraPreviewView.self) { [weak self] in
      Prop("playing") { [weak self] (view: CameraPreviewView, playing: Bool) in
        view.bind(playing ? self?.controller : nil)
      }
      Prop("outlines") { (view: CameraPreviewView, value: Bool) in view.outlines = value }
      Prop("zoom") { (view: CameraPreviewView, value: Double) in view.zoom = CGFloat(max(1, min(4, value))) }
    }

    OnCreate { [weak self] in
      let center = NotificationCenter.default
      self?.lifecycleObservers.append(center.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main) { _ in
        self?.sendEvent("onPerceptionEvent", ["type": "lifecycle", "foreground": false])
      })
      self?.lifecycleObservers.append(center.addObserver(forName: UIApplication.willEnterForegroundNotification, object: nil, queue: .main) { _ in
        self?.sendEvent("onPerceptionEvent", ["type": "lifecycle", "foreground": true])
      })
    }

    AsyncFunction("getCapabilities") { controller.capabilities() }

    AsyncFunction("isForeground") {
      UIApplication.shared.applicationState == .active
    }.runOnQueue(.main)

    AsyncFunction("getStatus") { controller.currentStatus() }

    AsyncFunction("startSession") { (options: [String: Any]?, promise: Promise) in
      controller.start(options: options) { result in
        switch result {
        case .success: promise.resolve(nil)
        case .failure(let error): promise.reject(error.code, error.message)
        }
      }
    }

    AsyncFunction("stopSession") { (promise: Promise) in
      controller.stop { _ in promise.resolve(nil) }
    }

    AsyncFunction("captureScene") { (options: [String: Any]?, promise: Promise) in
      controller.capture(options: options) { result in
        switch result {
        case .success(let value): promise.resolve(PerceptionContract.snapshot(value))
        case .failure(let error): promise.reject(error.code, error.message)
        }
      }
    }

    AsyncFunction("releaseCapture") { (uri: String) in controller.release(uri) }
    OnDestroy {
      lifecycleObservers.forEach(NotificationCenter.default.removeObserver)
      lifecycleObservers.removeAll()
      controller.stop { _ in }
    }
  }
}

final class CameraPreviewView: ExpoView {
  private let imageView = UIImageView()
  private weak var controller: PerceptionController?

  var zoom: CGFloat = 1 { didSet { setNeedsLayout() } }
  var outlines = false { didSet { updateSubscription() } }
  private var subscription = 0

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    isAccessibilityElement = false
    accessibilityElementsHidden = true
    isUserInteractionEnabled = false
    clipsToBounds = true
    imageView.contentMode = .scaleAspectFill
    addSubview(imageView)
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    imageView.bounds = CGRect(origin: .zero, size: CGSize(width: bounds.width * zoom, height: bounds.height * zoom))
    imageView.center = CGPoint(x: bounds.midX, y: bounds.midY)
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    updateSubscription()
  }

  func bind(_ controller: PerceptionController?) {
    if self.controller !== controller {
      self.controller?.setPreview(id: ObjectIdentifier(self), display: nil)
      self.controller = controller
    }
    updateSubscription()
  }

  private func updateSubscription() {
    subscription += 1
    let generation = subscription
    let id = ObjectIdentifier(self)
    guard window != nil, let controller else {
      imageView.image = nil
      controller?.setPreview(id: id, display: nil)
      return
    }
    controller.setPreview(id: id, outlines: outlines) { [weak self] image in
      DispatchQueue.main.async {
        guard let self, self.window != nil, self.controller != nil, self.subscription == generation else { return }
        self.imageView.image = UIImage(cgImage: image)
      }
    }
  }
}
