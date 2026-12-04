// Apple Maps for a place in Pinky. `show` presents Apple's own place card over Pinky (iOS 18+):
// photos, hours, price, menu and links, kept current by Apple. `lookup` returns the place's
// website and phone from Apple Maps (any iOS), so the card can link them directly when Pinky's
// own data has none. Both find the place by its name near its spot and take the closest match
// within a short walk. Nothing Apple returns is stored on a server: it's shown on the phone.
import ExpoModulesCore
import MapKit
import UIKit

public final class ApplePlaceCardModule: Module {
  // The sheet's delegate is weak; this keeps it alive while the card is up.
  private var closer: AnyObject?

  public func definition() -> ModuleDefinition {
    Name("ApplePlaceCard")

    Function("isAvailable") { () -> Bool in
      if #available(iOS 18.0, *) {
        return true
      }
      return false
    }

    // "shown", "notFound" (Apple Maps has nothing that close by that name) or "unavailable".
    AsyncFunction("show") { (name: String, latitude: Double, longitude: Double, promise: Promise) in
      guard #available(iOS 18.0, *) else {
        promise.resolve("unavailable")
        return
      }
      ApplePlaceCardModule.find(name: name, latitude: latitude, longitude: longitude) { item in
        guard let item = item else {
          promise.resolve("notFound")
          return
        }
        DispatchQueue.main.async {
          guard let top = self.appContext?.utilities?.currentViewController() else {
            promise.resolve("notFound")
            return
          }
          let card = MKMapItemDetailViewController(mapItem: item, displaysMap: false)
          let closer = PlaceCardCloser()
          card.delegate = closer
          self.closer = closer
          card.modalPresentationStyle = .pageSheet
          if let sheet = card.sheetPresentationController {
            sheet.detents = [.medium(), .large()]
            sheet.prefersGrabberVisible = true
          }
          top.present(card, animated: true)
          promise.resolve("shown")
        }
      }
    }.runOnQueue(DispatchQueue.main)

    // { url, phone } from Apple Maps, or an empty object when there's no close match.
    AsyncFunction("lookup") { (name: String, latitude: Double, longitude: Double, promise: Promise) in
      ApplePlaceCardModule.find(name: name, latitude: latitude, longitude: longitude) { item in
        var out: [String: String] = [:]
        if let url = item?.url?.absoluteString { out["url"] = url }
        if let phone = item?.phoneNumber { out["phone"] = phone }
        promise.resolve(out)
      }
    }.runOnQueue(DispatchQueue.main)
  }

  /// The closest point of interest by this name within 250 m of the spot, if any.
  static func find(name: String, latitude: Double, longitude: Double, done: @escaping (MKMapItem?) -> Void) {
    let center = CLLocationCoordinate2D(latitude: latitude, longitude: longitude)
    let request = MKLocalSearch.Request()
    request.naturalLanguageQuery = name
    request.region = MKCoordinateRegion(center: center, latitudinalMeters: 800, longitudinalMeters: 800)
    request.resultTypes = .pointOfInterest
    MKLocalSearch(request: request).start { response, _ in
      let here = CLLocation(latitude: latitude, longitude: longitude)
      var best: MKMapItem?
      var bestDistance = CLLocationDistance.greatestFiniteMagnitude
      for item in response?.mapItems ?? [] {
        let c = item.placemark.coordinate
        let d = CLLocation(latitude: c.latitude, longitude: c.longitude).distance(from: here)
        if d < bestDistance {
          best = item
          bestDistance = d
        }
      }
      // A short walk at most: a same-named place across town isn't this one.
      done(bestDistance <= 250 ? best : nil)
    }
  }
}

@available(iOS 18.0, *)
final class PlaceCardCloser: NSObject, MKMapItemDetailViewControllerDelegate {
  func mapItemDetailViewControllerDidFinish(_ detailViewController: MKMapItemDetailViewController) {
    detailViewController.dismiss(animated: true)
  }
}
