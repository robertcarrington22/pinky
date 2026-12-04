// Reads the text in a screen recording, on the phone (Import from Beli, Dec 2, 2026). Samples the
// video a few times a second and runs Apple's text recognition (Vision) on each frame. Returns,
// per frame, every line of text Apple found with its confidence and where it sits on the screen
// (fractions from the top left). Nothing is uploaded or kept: the frames live in memory while
// they're read, and only the lines go back to JavaScript (lib/beli.ts makes rows of them).
import AVFoundation
import ExpoModulesCore
import Vision

public final class ScreenTextModule: Module {
  private var cancelled = false

  public func definition() -> ModuleDefinition {
    Name("ScreenText")
    Events("onProgress")

    // [{ t, lines: [{ text, confidence, x, y, w, h }] }]
    AsyncFunction("readVideo") { (uri: String, perSecond: Double, promise: Promise) in
      guard let url = ScreenTextModule.fileURL(uri) else {
        promise.reject("ERR_SCREEN_TEXT_URI", "Couldn't open that video")
        return
      }
      self.cancelled = false
      Task.detached(priority: .userInitiated) {
        do {
          promise.resolve(try await self.read(url: url, perSecond: perSecond))
        } catch {
          promise.reject("ERR_SCREEN_TEXT_READ", error.localizedDescription)
        }
      }
    }

    Function("cancel") {
      self.cancelled = true
    }
  }

  private static func fileURL(_ uri: String) -> URL? {
    if uri.hasPrefix("file://") { return URL(string: uri) }
    if uri.hasPrefix("/") { return URL(fileURLWithPath: uri) }
    return URL(string: uri)
  }

  private func read(url: URL, perSecond: Double) async throws -> [[String: Any]] {
    let asset = AVURLAsset(url: url)
    let duration = try await asset.load(.duration).seconds
    guard duration.isFinite, duration > 0 else { return [] }
    // A few frames a second catches every row of a steady scroll; ten minutes at most.
    let step = 1.0 / max(1.0, min(perSecond, 8.0))
    var times: [CMTime] = []
    var t = 0.0
    while t < min(duration, 600) {
      times.append(CMTime(seconds: t, preferredTimescale: 600))
      t += step
    }

    let generator = AVAssetImageGenerator(asset: asset)
    generator.appliesPreferredTrackTransform = true
    // Big enough to read small print, small enough to read fast.
    generator.maximumSize = CGSize(width: 1100, height: 2600)
    let tolerance = CMTime(seconds: step / 3, preferredTimescale: 600)
    generator.requestedTimeToleranceBefore = tolerance
    generator.requestedTimeToleranceAfter = tolerance

    var frames: [[String: Any]] = []
    var done = 0
    for await result in generator.images(for: times) {
      if cancelled { break }
      done += 1
      switch result {
      case .success(requestedTime: let requested, image: let image, actualTime: _):
        let lines = (try? ScreenTextModule.recognize(image)) ?? []
        if !lines.isEmpty {
          frames.append(["t": requested.seconds, "lines": lines])
        }
      case .failure:
        break
      }
      if done % 4 == 0 || done == times.count {
        sendEvent("onProgress", ["done": done, "total": times.count])
      }
    }
    return frames
  }

  private static func recognize(_ image: CGImage) throws -> [[String: Any]] {
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    // Restaurant names aren't dictionary words: read what's there.
    request.usesLanguageCorrection = false
    request.recognitionLanguages = ["en-US", "fr-FR", "it-IT", "es-ES", "de-DE"]
    try VNImageRequestHandler(cgImage: image, options: [:]).perform([request])
    return (request.results ?? []).compactMap { observation in
      guard let best = observation.topCandidates(1).first else { return nil }
      let box = observation.boundingBox // origin bottom left, 0–1
      return [
        "text": best.string,
        "confidence": Double(best.confidence),
        "x": Double(box.minX),
        "y": Double(1 - box.maxY),
        "w": Double(box.width),
        "h": Double(box.height),
      ]
    }
  }
}
