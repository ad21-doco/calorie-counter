import ExpoModulesCore
#if os(iOS)
import CoreGraphics
import Foundation
import ImageIO
import UIKit
import Vision
#endif

public final class NutritionOcrModule: Module {
  public func definition() -> ModuleDefinition {
    Name("NutritionOcr")

    AsyncFunction("recognizeText") { (uri: String, promise: Promise) in
      #if os(iOS)
      DispatchQueue.global(qos: .userInitiated).async {
        do {
          let fileURL = Self.parseFileURL(uri)

          guard Self.isAllowedImagePath(fileURL) else {
            promise.reject("INVALID_PATH", "許可されていない画像ファイルパスです。")
            return
          }

          guard FileManager.default.fileExists(atPath: fileURL.path) else {
            promise.reject("FILE_NOT_FOUND", "画像ファイルが見つかりませんでした。")
            return
          }

          let request = VNRecognizeTextRequest()
          request.recognitionLevel = .accurate
          request.recognitionLanguages = ["ja-JP", "en-US"]
          request.usesLanguageCorrection = true
          request.customWords = [
            "栄養成分表示",
            "エネルギー",
            "熱量",
            "たんぱく質",
            "タンパク質",
            "蛋白質",
            "脂質",
            "炭水化物",
            "糖質",
            "食物繊維",
            "食塩相当量",
            "内容量",
            "当たり",
            "あたり",
            "kcal",
            "g",
            "mg",
            "µg",
            "μg",
          ]

          // VNImageRequestHandler(url:) は EXIF の向きを自動解釈し、省メモリで処理できる
          let handler = VNImageRequestHandler(url: fileURL, options: [:])
          try handler.perform([request])

          let observations = request.results ?? []
          var blocks: [[String: Any]] = []
          blocks.reserveCapacity(observations.count)

          for observation in observations {
            guard let candidate = observation.topCandidates(1).first else {
              continue
            }
            let text = candidate.string.trimmingCharacters(in: .whitespacesAndNewlines)
            if text.isEmpty {
              continue
            }

            // Vision の正規化座標（左下原点）を左上原点（0.0〜1.0）に変換する
            let box = observation.boundingBox
            let topY = max(0.0, min(1.0, 1.0 - (Double(box.origin.y) + Double(box.size.height))))
            let leftX = max(0.0, min(1.0, Double(box.origin.x)))
            let width = max(0.0, min(1.0, Double(box.size.width)))
            let height = max(0.0, min(1.0, Double(box.size.height)))

            blocks.append([
              "text": text,
              "confidence": Double(candidate.confidence),
              "x": leftX,
              "y": topY,
              "width": width,
              "height": height,
            ])
          }

          promise.resolve(blocks as Any)
        } catch {
          promise.reject("OCR_FAILED", error.localizedDescription)
        }
      }
      #else
      promise.resolve([] as Any)
      #endif
    }
  }

  #if os(iOS)
  /// file:// URI またはローカルパスを安全に URL へ変換する（未エンコード文字にも対応）
  private static func parseFileURL(_ uri: String) -> URL {
    if uri.hasPrefix("file://") {
      if let parsed = URL(string: uri), parsed.isFileURL {
        return parsed
      }
      let stripped = String(uri.dropFirst("file://".count))
      let decoded = stripped.removingPercentEncoding ?? stripped
      return URL(fileURLWithPath: decoded)
    }
    return URL(fileURLWithPath: uri)
  }

  /// アプリ管理下（Documents / Caches / Library / tmp）配下のファイルパスのみ許可する
  private static func isAllowedImagePath(_ fileURL: URL) -> Bool {
    let resolvedPath = fileURL.standardizedFileURL.resolvingSymlinksInPath().path
    let fm = FileManager.default
    var allowedRoots: [URL] = []
    allowedRoots.append(contentsOf: fm.urls(for: .documentDirectory, in: .userDomainMask))
    allowedRoots.append(contentsOf: fm.urls(for: .cachesDirectory, in: .userDomainMask))
    allowedRoots.append(contentsOf: fm.urls(for: .libraryDirectory, in: .userDomainMask))
    allowedRoots.append(fm.temporaryDirectory)

    return allowedRoots.contains { root in
      var prefix = root.standardizedFileURL.resolvingSymlinksInPath().path
      if !prefix.hasSuffix("/") {
        prefix += "/"
      }
      return resolvedPath.hasPrefix(prefix)
    }
  }
  #endif
}
