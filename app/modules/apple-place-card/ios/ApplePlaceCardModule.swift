// Apple Maps' own place card, shown over Pinky (iOS 18+): photos, hours, price, menu and links,
// kept current by Apple. Pinky asks Apple Maps for the place by its name near its spot, takes
// the closest match within a short walk, and presents MKMapItemDetailViewController as a sheet.
// Nothing Apple shows is kept: it's a window onto Apple's data, not a source for ours.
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
        guard let item = best, bestDistance <= 250 else {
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
  }
}

@available(iOS 18.0, *)
final class PlaceCardCloser: NSObject, MKMapItemDetailViewControllerDelegate {
  func mapItemDetailViewControllerDidFinish(_ detailViewController: MKMapItemDetailViewController) {
    detailViewController.dismiss(animated: true)
  }
}
