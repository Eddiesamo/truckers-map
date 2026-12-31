# Truckers Map

A phone-friendly commercial truck GPS map. It shows real truck stops across the USA, plus parking, weigh stations, rest areas, repair shops, truck-restricted roads, and low-clearance bridges from OpenStreetMap. Ordinary gas stations stay off the map. There is no account and no API key.

The whole app is plain HTML, CSS, and JavaScript in the `www` folder. Open a file, change it, refresh the browser. There is no build step.

## Run it on your computer

From this folder:

```bash
cd www
python3 -m http.server 5173
```

Then open http://localhost:5173

You need that little server. Browsers block the map scripts (and the “add to home screen” worker) if you double-click `index.html` and open it as a file.

Any other static server is fine too, as long as the site root is `www`:

```bash
npx serve www
```

The map opens on your current location. Truck stops for the whole United States are saved with the app, so they show up quickly in any state, including when you zoom out. Open Directions, set a destination, add stops if you need them, and tap Start. The route starts from your location. After the route is drawn, the card checks that trip for low bridges and weight limits.

To check the tag logic and the navigation math without a browser:

```bash
node --test tests/places.test.mjs tests/nav.test.mjs tests/style.test.mjs tests/geocode.test.mjs tests/reports.test.mjs tests/favorites.test.mjs tests/sky.test.mjs tests/brands.test.mjs
```

The navigation tests also cover the truck profile, Valhalla route parsing, speed-limit tags, and restriction conflicts.

## How the project is laid out

`www` is the app. Everything the browser loads lives there. That is also the folder a future iPhone or Android wrapper will copy (see below).

| Path | What it is |
| --- | --- |
| `www/index.html` | The page: search box, map, Layers drawer, place card |
| `www/css/styles.css` | Dark GPS chrome, spacing, and the big tap targets |
| `www/js/app.js` | Connects the buttons to the map. Start here to see the flow |
| `www/js/categories.js` | The eight truck layers — add a new kind of place here |
| `www/js/hazards.js` | Reads `maxheight`, `maxweight`, and `hgv=no` tags |
| `www/js/places.js` | How a map dot is named, and what the place card shows |
| `www/js/overpass.js` | Downloads places and hazard overlays for the area you are looking at |
| `www/js/truck-stops.js` | Loads the saved USA truck-stop list so stops appear without waiting on Overpass |
| `www/data/us-truck-stops.json` | Truck stops filtered from OpenStreetMap: travel centers, and other stops with truck parking or showers |
| `www/js/geocode.js` | City and address search, including suggestions as you type |
| `www/js/map-style.js` | Recolors the free OpenFreeMap Liberty style into a day or night driving map |
| `www/js/map.js` | The map, colored dots, hazard overlays, and 3D driving camera. Uses MapLibre when the browser can, Leaflet if not |
| `www/js/details.js` | Fills in the place card |
| `www/js/config.js` | Starting city, zoom limits, and the free servers the app calls |
| `www/js/routing.js` | Fetches a truck route from Valhalla, or a car route from OSRM if that server fails |
| `www/js/truck-profile.js` | Saved height, width, length, weight, axles, and hazmat |
| `www/js/speedlimit.js` | Posted speed limit from OpenStreetMap, only when a `maxspeed` tag is there |
| `www/js/restrictions.js` | Checks the drawn route, including long trips, for low bridges, weight limits, and roads that ban trucks |
| `www/js/nav.js` | Distance, turn text, step progress, and off-route math |
| `www/js/nav-ui.js` | Directions panel, turn list, live GPS, Simulate, and voice |
| `www/sw.js` | Saves the app shell on the phone so the page opens offline |
| `www/manifest.webmanifest` | Name and icons for “Add to Home Screen” |
| `www/icons/` | Home-screen icons. Regenerate them with `scripts/make-icons.py` |
| `www/vendor/leaflet/` | Flat-map fallback library, stored in the project so it works offline |
| `www/vendor/maplibre/` | MapLibre GL JS, used for the tilted 3D driving view |
| `capacitor.config.json` | Settings for a later iOS/Android wrap. Not used by the website |
| `tests/places.test.mjs` | Checks Dallas / I-40 tags, weigh stations, repair shops, and hazard parsing |
| `tests/nav.test.mjs` | Checks turn text, miles/ETA math, step progress, and off-route detection |
| `tests/style.test.mjs` | Checks the light map theme, road hierarchy, shields, and route colors |

## Add a place category

Open `www/js/categories.js`. Categories are a list. The **first match wins**, so put specific places above broad ones. Fuel is broad (`amenity=fuel`), which is why Truck Stops is above it — a Pilot is both a fuel station and a truck stop, and it should only show up once.

Add an object like this (the live Weigh Stations layer already uses these tags; copy the shape for a new kind of place):

```javascript
{
  id: "weigh_station",
  label: "Weigh Stations",
  color: "#c45c26",
  ink: "#ffffff",
  glyph: "W",
  queries: [
    {
      minZoom: 12,
      filters: [
        'nwr["amenity"="weighbridge"]',
        'nwr["highway"="weigh_station"]',
      ],
    },
  ],
  match(tags) {
    return tags.amenity === "weighbridge" || tags.highway === "weigh_station";
  },
},
```

The layer button is built from this list, so you do not edit `index.html` for a new category. `minZoom` is the farthest zoom that still downloads that filter. Zoom 12 is about a town. Farther out, the app refuses to ask — one screen would be a whole metro area and the free data server would time out.

To change what the card says (a new fact chip), edit `collectFacts` in `www/js/places.js`.

Other easy edits:

- Starting map: `DEFAULT_VIEW` in `www/js/config.js`
- How long a downloaded area is reused: `CACHE_MS` in `www/js/config.js`
- Button size and colors: `www/css/styles.css`

## What the buttons do

- **Stops, Parking, Fuel, Scales, and Rest** are one-tap filters under the search bar. **Layers** still opens the full set, including repair shops and hazards. Inside Layers, **Map** and **Satellite** switch the background. Satellite uses sharper Esri imagery with road and place names on top. Your choices are remembered on this phone or computer.
- **Search** suggests cities, addresses, and truck stops as you type. Tap a row to see it, or **Go** to start from your location. Saved places and recent destinations show when the search box is empty.
- **The target button** uses the phone’s location and zooms in.
- **A dot** opens a dark card with the name, brand, whatever else was tagged (diesel, showers, hours, truck spaces), **Navigate here**, and links for Google Maps and Apple Maps. A low bridge or restricted road opens a warning card with the tagged height or truck ban instead.
- **Directions** plans a drive from a start (your location, or a city/address) to a destination. **Navigate here** on a place card fills the destination for you.

Below zoom 14, Fuel only shows stations someone tagged as diesel. Zoom in and Fuel shows every gas station. Many US stations sell diesel and never got that tag, so “no Diesel chip” does not mean “no diesel.”

## Navigation

This version can plan a drive and follow it turn by turn. It is a first navigation layer, not truck-legal routing.

1. Tap **Directions**. Start defaults to **Current location** when the browser can share GPS. You can also type a city or address, or tap a recent destination. After a route is planned, nearby truck stops and parking along that route show in the directions card.
2. Tap **Truck** and save height, width, length, gross weight, axle count, and whether the load is hazardous. Defaults are a typical US semi: 13'6", 8.5 ft wide, 70 ft, 80,000 lb, 5 axles.
3. Type a destination, or open a truck stop / fuel / parking card and tap **Navigate here**.
4. **Get directions** asks the public Valhalla server for a truck route that uses those settings. If that server is busy, the app falls back to a standard car route and says so. It then checks OpenStreetMap for posted height, weight, width, length, truck, and hazmat limits that still conflict with the profile.
5. After **Get directions**, the route card lists construction found on OpenStreetMap and adds that delay to the trip. **Start Navigation** uses live GPS and a first-person driving view. If construction is ahead, the banner says so. If the truck stays much slower than the route speed, the banner says slow traffic and the ETA includes that delay. The route is a thin blue line that stays on the road, the stretch already driven turns gray, and a ring around the truck shows GPS accuracy when the phone reports it. The top panel shows a large turn arrow, distance to the turn, street name, the maneuver, the following maneuver, miles left, ETA, current speed, and a speed-limit sign when OpenStreetMap has a reliable `maxspeed` tag. The bottom dock has large buttons for **Recenter**, **Voice**, **2D/3D**, **Layers**, **Settings**, and **End**. Settings holds the truck profile and **Route overview**. **Simulate** uses the same camera so you can try it at a desk.
6. **Simulate** walks the same route on a computer with no GPS, so you can try the banner, step changes, and voice at a desk. **End** returns to the normal map.

A Valhalla truck route says it used your profile. A fallback car route says the truck server was unavailable. Either way, posted signs still win. Missing OSM tags mean “not filled in,” not “no limit.”

### Where to plug in another router later

The map, turn list, and live navigation only read the route object from `www/js/routing.js` (`coordinates`, `steps`, miles, and time). They do not call the routing server themselves.

- Change `VALHALLA_URL` in `www/js/config.js` if you host your own Valhalla.
- Or replace `fetchRoute()` in `www/js/routing.js` with another provider that still returns that same object.

The truck router is `https://valhalla1.openstreetmap.de/route`. The car fallback is `https://router.project-osrm.org`. Both are free, need no API key, and are meant for light use. A busy app should host its own router.

## Install it on a phone

This is a Progressive Web App. After the site is on the public web with HTTPS (a normal static host is enough), a driver can put it on the home screen. No app store required for that.

- **Android (Chrome):** open the site, menu, **Install app** or **Add to Home screen**.
- **iPhone (Safari):** Share button, **Add to Home Screen**.

The installed icon uses `www/manifest.webmanifest` and the pictures in `www/icons/`. `www/sw.js` saves the page, styles, scripts, and map library on the device. The map still needs a connection to download places and map pictures for a new area. Places you already loaded stay in memory until you close the app; the shell itself opens with no signal.

`localhost` counts as a secure page, so you can try the install from a phone on the same Wi-Fi only if you serve the site over HTTPS. Plain `http://192.168.x.x` will load the map but iOS will not treat it as an installable app.

When you change the app later, bump the `CACHE` name in `www/sw.js` (`truckers-map-shell-v6` to `v7`). Phones drop the old saved files on the next visit.

## Path to the App Store and Google Play

The website is already in the shape [Capacitor](https://capacitorjs.com/) expects: a static `www` folder, relative links (`./js/app.js`, not a server-rendered app), and `capacitor.config.json` at the project root with `"webDir": "www"`. You do not rewrite the map to wrap it.

On a Mac for iOS, and on a machine with Android Studio for Android:

```bash
npm install @capacitor/core @capacitor/cli @capacitor/ios @capacitor/android
npx cap add ios
npx cap add android
npx cap copy
npx cap open android   # or: npx cap open ios
```

`cap copy` copies `www` into the native projects. After you edit the website, run `npx cap copy` again. You do not run `npx cap init` — the config file is already here (`com.truckersmap.app`, app name Truckers Map).

The location button and live navigation use the browser’s `navigator.geolocation` (see `www/js/app.js` and `www/js/nav-ui.js`). That works in the Capacitor web view, but the stores expect a permission prompt. When you are ready, add the official plugin and call it from those location reads:

```bash
npm install @capacitor/geolocation
npx cap sync
```

iOS also needs a location usage sentence in the app’s Info.plist. The plugin’s docs show the exact line. Map code, place data, and the place card stay as they are.

Two things to know before you ship to the stores:

- The service worker is what makes the **browser** install work offline. A Capacitor build already has the files inside the app, so the map still opens with no signal either way.
- Apple and Google will not accept an app that only points at `http://` tiles or data if you later lock the web view down. This version uses normal `https://` links for map tiles, Overpass, search, and routing, which Capacitor allows. A busy public app should move off the shared tile servers (see the limits below).

## Where the data comes from, and its limits

Places come from [OpenStreetMap](https://www.openstreetmap.org/) through a free [Overpass](https://wiki.openstreetmap.org/wiki/Overpass_API) server that keeps a North America copy: `https://ovp.dresel.systems/api-na/interpreter`. No API key. That server allows this kind of app, answered Dallas and I-40 in a few seconds while this was built, and refreshes from OpenStreetMap about once a night. The main server at overpass-api.de asks websites not to use it and was overloaded, so the app only tries it if the North America server fails. To point at Europe or another region, change `OVERPASS_ENDPOINTS` in `www/js/config.js`.

Search uses [Nominatim](https://nominatim.openstreetmap.org/). The 3D map uses free [OpenFreeMap](https://openfreemap.org/) vector tiles, recolored in `www/js/map-style.js` into a light, simple road map. If 3D is unavailable, Leaflet draws the standard OpenStreetMap picture tiles. Please keep this gentle: the code waits until the map stops moving, will not query a huge area, pauses about a second between data requests, and reuses an area you already downloaded for 30 minutes. The North America server also asks for at most a few queries at once; this app sends one at a time. Hazard overlays wait until zoom 13, and low-clearance badges wait until zoom 14.

The tag queries were checked against live US data:

- **Dallas:** Love’s and Pilot travel centers are tagged `highway=services` plus `hgv=yes` (trucks allowed).
- **I-40 around Amarillo:** Pilot, Love’s, TA, and Petro are tagged `amenity=fuel` plus `hgv=yes`. Truck lots are `amenity=parking` with `hgv=yes` or `hgv=designated`. Rest areas are `highway=rest_area`, including the Texas Travel Information Center / safety rest area and a westbound parking area.
- **Diesel:** `fuel:diesel=yes` showed up on some Amarillo stations (a Toot’n Totum and National Truck Stop) and on **none** of the stations in a south-Dallas sample. The tag is sparse, so zoomed-in Fuel shows every gas station and only adds a Diesel chip when the tag is actually there.
- **Weigh stations:** Dallas and Amarillo samples were mostly CAT scales tagged `amenity=weighbridge`. Official `highway=weigh_station` sites are mapped less often.
- **Rest areas:** I-40 at Amarillo has the Texas Travel Information Center / safety rest area. A Dallas metro box had only a couple of `highway=rest_area` objects.
- **Truck repair:** south Dallas returned Speedco and Bosselman Boss Shop as `shop=truck_repair`.
- **Low clearance:** `maxheight` is common in Dallas and Chicago, often as feet-inches (`13'6"`). The map only badges heights at or below 14'6" so ordinary 16-foot overpasses do not flood the screen. `maxheight=default` is skipped.
- **Truck-restricted roads:** `hgv=no` showed up on Dallas streets such as Cedardale Road and on Chicago streets such as North LaSalle. Weight limits below about 36 metric tons also count.

Limits to expect:

- Big-chain stops on interstates are mapped much better than small or rural ones. An empty stretch can mean “nobody tagged it,” not “nowhere to stop.”
- Truck Stops means “tagged as a place trucks use,” not only Pilot, Love’s, TA, and Flying J. A highway service plaza with `hgv=yes` counts. Around south Dallas that includes those travel centers and also a couple of QuikTrip plazas OpenStreetMap marks with truck access and compressed air. An ordinary gas station stays on Fuel.
- Showers, a count of truck spaces, and “open 24/7” are missing on most US stops, including many Pilot and Love’s locations that have those things in real life. The card only shows what was tagged.
- Truck parking is only lots tagged for trucks. Rest areas have their own layer. Plenty of usable parking is untagged.
- A travel center and its lot are often two OpenStreetMap objects, so you may see a truck-stop dot and a parking dot at the same exit. Dots that are the same place and the same category (the fuel desk drawn twice) are merged.
- Phones, hours, and “this store is still open” can be wrong or stale. The card links to the OpenStreetMap object so you can see the raw tags.
- The place server’s North America copy updates about once a night. A stop added to OpenStreetMap today may not appear here until tomorrow.
- If that server is down, the app tries the main public Overpass server and then shows “try again.” If the full fuel list fails, it still tries to show truck stops, tagged diesel, and parking.
- There are no live fuel prices, no “spaces free right now,” and no accounts.
- Directions are a standard car route from the public OSRM server. Low bridges, weight limits, hazmat, and truck routes are not applied yet.
- The same tags work outside the US where people have used them. This version was only checked around Dallas and I-40.
- The public map-tile servers are for light use. If this becomes a popular app, host your own tiles and, if traffic grows, your own Overpass instance. Nominatim’s public service is not for heavy autocomplete; this app searches once per button press.

## Credits

Map display uses [MapLibre GL JS](https://maplibre.org/) (BSD 3-Clause, in `www/vendor/maplibre/`) and, if 3D is unavailable, [Leaflet](https://leafletjs.com/) (BSD 2-Clause, in `www/vendor/leaflet/`). The 3D map starts from the [OpenFreeMap](https://openfreemap.org/) Liberty style and is recolored in `www/js/map-style.js`. Map data and tiles are © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors.
