# Beta release checklist

This is the path to a TestFlight beta. The map itself is ready to wrap. The App Store upload has to happen on a Mac signed in to the Apple Developer account.

## What this beta already has

- Truck-aware routing from the saved height, weight, length, width, axles, and hazmat setting
- Search that suggests addresses as you type
- Night, day, and satellite maps
- Turn-by-turn guidance, speed, speed limit, and next truck stops
- Diesel averages, parking counts, showers, and weigh-station open/closed reports
- Privacy page at `www/privacy.html`

## What still needs a person with the Apple account

1. Enroll at [developer.apple.com](https://developer.apple.com) if the account is not active.
2. On a Mac, install Xcode and CocoaPods.
3. From this folder:

```bash
npm install @capacitor/core @capacitor/cli @capacitor/ios @capacitor/geolocation
npx cap add ios
npx cap sync
npx cap open ios
```

4. In Xcode, set the team, bundle id `com.truckersmap.app`, and add these Info.plist lines:

- `NSLocationWhenInUseUsageDescription`: Truckers Map uses your location to show where you are and to navigate truck routes.
- `NSLocationAlwaysAndWhenInUseUsageDescription`: Truckers Map uses your location during navigation so guidance continues while you drive.

5. Archive the app and upload it to App Store Connect.
6. In App Store Connect, create the app, add the privacy policy URL, and send the build to TestFlight.

## Beta limits to tell testers

- Routing uses public Valhalla and falls back to a car route if that server is busy.
- Diesel prices are weekly regional averages unless a driver reports the pump price. Parking and showers show when tagged or reported.
- Weigh-station open/closed status comes from driver reports on this phone.
- Posted signs still win over any route warning.
