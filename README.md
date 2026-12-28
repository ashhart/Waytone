# Waytone

Waytone helps blind and low-vision people use their phone’s camera to read text, look for a seat and ask what’s ahead. It combines on-device speech, vibration and an optional magnifier with highlighted edges.

## Screenshots

<p align="center">
  <img src="docs/images/waytone-ios-welcome.png" width="240" alt="Waytone on iPhone introduces hands-free questions and on-device processing, with Guided practice and Start Waytone buttons." />
  <img src="docs/images/waytone-android-guidance.png" width="240" alt="Waytone is listening on Android. Shortcuts ask what’s ahead, find a seat or read text. A notice says depth is unavailable." />
  <img src="docs/images/waytone-android-magnifier.png" width="240" alt="The Android magnifier outlines a bookshelf, television and cabinet in yellow, with 1×, 2× and 4× zoom controls." />
</p>

The iPhone simulator shows the welcome screen. The Android emulator shows voice guidance and the magnifier outlining objects in a virtual room. Depth measurements are unavailable in this scene.

### Dark mode and high contrast

<p align="center">
  <img src="docs/images/waytone-ios-dark-mode.png" width="240" alt="The iPhone welcome screen in dark mode has white text and a light blue Start Waytone button." />
  <img src="docs/images/waytone-android-practice.png" width="240" alt="Lesson four of six plays a sample obstacle warning with the camera and microphone off." />
  <img src="docs/images/waytone-android-accessibility.png" width="240" alt="Android settings show high contrast, large controls and spoken camera alignment enabled, with yellow icons on black." />
</p>

Try an obstacle warning in **Guided practice** with the camera and microphone off. You can turn on **High contrast** and **Large controls** independently of dark mode.

## Using Waytone

Choose **Guided practice** during setup or in Settings to try six lessons with the camera and microphone off. Practice covers interrupting speech, pausing and resuming, aiming the camera, recognising obstacle vibrations and responding to tracking loss.

During guidance, tap the main area to ask a question or interrupt speech. Double-tap it to pause or resume. With VoiceOver, use a two-finger double-tap to pause or resume. With TalkBack, choose the corresponding action from the actions menu. You can also use the labelled buttons for these controls.

Settings includes **High contrast**, **Large controls** and **Spoken camera alignment**. Open the magnifier for a live view at 1×, 2× or 4× and optional yellow edges. Zoom only changes the displayed preview. [Learn the vibration patterns](modules/tensorfold-haptics/README.md).

## Runtime architecture

1. Native ARKit or ARCore captures timestamped camera, tracking, depth, and confidence data.
2. Native geometry and detectors produce proximity warnings, coarse direction and distance, step estimates, seat evidence, and OCR. This path does not wait for a language model.
3. An explicit scene question can freeze one current frame for SmolVLM2-500M through LiteRT-LM. A single noun is an uncertain visual label with no position or distance. A formatted `object | direction` response also provides a coarse direction.
4. The guidance layer associates a visual label with measured geometry only for an unambiguous coarse-direction match. Otherwise it speaks the label without distance.
5. TensorFold answers open questions when the platform has its native conversation backend. Every platform can use deterministic native scene facts. Generated prose is rejected when evidence IDs, known labels, directions, or numeric measurements do not match.
6. Offline speech synthesis speaks the answer. Recognition restarts afterward while hands-free mode and guidance remain active.

Pausing, backgrounding, disabling hands-free mode, or losing a headphone route stops the relevant camera and microphone work. Speech and inference have request-specific cancellation. Sensor degradation and recovery have separate spoken status cues.

## Platform capabilities

| Capability | iOS 17+ | Android 10+ |
| --- | --- | --- |
| Camera and tracking | ARKit on supported devices | ARCore on supported devices |
| Measured depth | LiDAR scene depth when present | ARCore raw depth and confidence when supported |
| Object evidence | Mesh classes, person detection, and supplemental SmolVLM2 labels | Generic depth geometry and supplemental SmolVLM2 labels |
| Free-seat evidence | Native visual/geometry evidence plus supplemental image evidence | Requires compatible visual and geometric evidence; ambiguous scenes return no seat |
| OCR | Apple Vision | Bundled offline ML Kit |
| Conversation | Embedded TensorFold with Metal | Unavailable: upstream Vulkan lacks a served mobile checkpoint-loading generation engine |
| Visual model | LiteRT-LM 0.19.1 with SmolVLM2-500M | LiteRT-LM 0.19.1 with SmolVLM2-500M |
| Voice | On-device speech recognition and an installed offline synthesis voice | On-device recognizer and installed offline voice data |
| Directional haptics | Core Haptics | Android vibration patterns |

Unsupported hardware or missing offline assets returns an explicit unavailable state. The app does not replace those failures with cloud inference or simulated measurements. ARCore depth is optional on supported ARCore devices; distances and steps are omitted when depth confidence or freshness is insufficient.

## Models

In Settings, open On-device models and download the visual model first. Waytone verifies each download, loads it and restores installed models on subsequent launches. Unload releases memory until the next launch. Text reading and depth measurements work independently of both models.

On an iPhone or iPad with supported scene depth, wait for LiDAR to show Measuring in Settings. Aim at a stationary surface and say or tap “How far ahead?” to measure the centre of the camera view. Waytone withholds the measurement if tracking, freshness or depth confidence is insufficient.

- **TensorFold:** Qwen3.5-2B language inference for open scene questions. Installation uses pinned artifacts, checksums, atomic installation, explicit loading, and cancellation.
- **Vision:** `litert-community/SmolVLM2-500M`, revision `8dbba113efdeca80107357d76ab00fc0c71048fd`, Apache-2.0, approximately 363 MB. Model output is limited to validated line-based object/seat labels and one conversation per frozen image.

FastVLM is not used: its model license excludes product development. Model downloads use the network. Installed inference, perception, recognition, and synthesis run locally; the operating system must have the required offline speech assets.

## Wearables

The phone provides one vibration location, so direction uses learned temporal patterns with redundant speech, not spatial vibration. See [wearable integration boundaries](docs/wearables.md) for Meta glasses, watches, and multi-actuator devices. Glasses camera APIs do not supply LiDAR or metric depth, and Meta's current iOS store restriction prevents presenting that adapter as a store-ready feature.

## Repository layout

- `src/app/`: Expo Router screens and spoken onboarding.
- `src/lib/guidance/`: request lifecycle, grounding, command, alert, and recovery policy.
- `modules/tensorfold-engine/`: embedded TensorFold native module.
- `modules/tensorfold-vision/`: pinned LiteRT-LM visual inference.
- `modules/tensorfold-perception/`: native camera, depth, detection, frozen captures, and scene snapshots.
- `modules/tensorfold-voice/`: offline speech and audio routing.
- `modules/tensorfold-haptics/`: native directional patterns.
- `engine/`: app-owned TensorFold build adaptation.
- `vendor/TensorFold/`: pinned upstream source, fetched by the bootstrap script.

## Development

Install Bun, Xcode with an iOS device target, Android SDK tools, and the exact Zig version from `vendor/TensorFold/.zig-version` after bootstrapping.

```sh
bun install
./scripts/bootstrap-engine.sh
node scripts/engine/build-mobile.mjs
bun run verify
bun run ios
bun run android
```

The engine build creates both device and arm64 Simulator libraries, packages them as `engine/out/ios/TensorFoldMobile.xcframework`, copies that XCFramework into the engine pod's ignored vendor directory, and builds Android arm64 and x86_64 libraries.

The iOS run script downloads and verifies the pinned LiteRT-LM 0.19.1 XCFramework before building. For direct `expo prebuild`, CocoaPods, or `xcodebuild` commands, run `bun run vendor:litert-ios` first. The generated binary stays out of Git; the pinned production Swift wrappers and their license are in `modules/tensorfold-vision/ios/LiteRTLM/`.

Use physical devices for camera, depth, Bluetooth, haptics, offline speech assets, model-memory, and thermal testing. Simulators and the web surface can verify interface and some native-runtime behavior but cannot qualify spatial guidance or device performance. Guidance supplements usual mobility aids; it never decides when a path is safe or when to cross a road.

## Verification status

The example in the original vision prompt led the model to report an unoccupied chair for a virtual house. With the example removed, SmolVLM2-500M returned “house” for that same frame on the iOS simulator and Android emulator. The Qwen checkpoint passed file verification but its Metal pipeline failed to compile in the simulator. Physical LiDAR testing remains outstanding.

Run `bun run verify` to check types, lint the project and exercise the guidance logic. Tests cover evidence checks, speech priority, camera alignment and recovery from stale or missing frames. Physical testing is still needed for camera accuracy, Bluetooth routing, speech, VoiceOver, TalkBack, haptics and sustained performance.
