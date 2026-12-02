NETZAR BLUE TICKET — SAVED LOCATION + OPTIONAL LIVE SHARING

FILES
- blue.html: Blue Tickets page with saved-contact location matching, Google Maps directions, and optional two-person live GPS room.
- front(3).html: profile registration page. The profile QR now contains the profile contact/location payload so another device can import it. Blue imports it into its saved-contact library; it does NOT refill the original profile registration form.
- netzar-location-config.js: add your Google Maps and Firebase web-app configuration here.
- firebase-database.rules.json: Realtime Database rules for authenticated two-person sessions.

IMPORTANT BEFORE TESTING
1. In Google Cloud Console, create/restrict a browser API key. Enable Maps JavaScript API and Geocoding API. Restrict the key to your HTTPS website domain (and localhost during development). Paste it into googleMapsApiKey in netzar-location-config.js.
2. In Firebase Console, create a project and register a Web App. Copy the Web App config into firebaseConfig in netzar-location-config.js. These browser config values are public identifiers; do NOT put service-account JSON, private keys, or admin credentials in this file.
3. In Firebase Authentication, enable Anonymous sign-in.
4. Create a Realtime Database. Copy the contents of firebase-database.rules.json into the Realtime Database Rules editor and publish the rules.
5. Set the correct databaseURL in netzar-location-config.js. Firebase's URL format depends on the database region; copy the exact URL from the Firebase console.
6. Serve the site over HTTPS (or localhost for development). GPS and clipboard APIs will not work reliably from ordinary file:// pages.
7. Replace the current project blue.html with this blue.html. Replace the existing front(3).html with this front(3).html. Put netzar-location-config.js and firebase-database.rules.json alongside the pages. Keep existing sw.js and other assets.

HOW IT WORKS
- A saved imported profile can be opened on the map. The page requests your GPS only when you press SHOW MY LOCATION. It calculates distance and compass direction, then opens Google Maps directions when you press FIND LOCATION IN GOOGLE MAPS.
- Live sharing is separate and optional. One person presses START SHARING and sends the generated link. The other opens the same Blue page with that link and presses START SHARING. The browser then asks each participant for GPS permission. No GPS tracking starts just by opening the link.
- The Realtime Database room allows two participant slots. Coordinates are written as each participant's latest position, not as a route/history. STOP SHARING ends the room and removes its coordinate records. A disconnect also removes that participant's last coordinate.
- Sessions expire logically after 24 hours and expired/ended invitations are rejected. Realtime Database does not automatically delete old session metadata on a timer. For scheduled physical deletion of expired room records, add a Firebase scheduled cleanup function or another trusted server-side TTL cleanup. Do not enable broad public database access to avoid that setup.

TEST CHECKLIST
- Use two different devices/browsers and two different anonymous Firebase users.
- Import a profile QR from front(3).html into Blue on the second device; verify username, phone and saved location appear.
- Select LOCATION, allow GPS only when asked, verify two pins and distance, then test Google Maps directions.
- Create a live session on device A, send the link to device B, and have B join. Both independently press START SHARING and grant permission.
- Verify both moving markers update, then stop from either device and verify coordinates disappear.

LIMITATIONS / CONFIGURATION REQUIRED
This package is code-integrated but cannot connect to your Firebase project or Google Maps until you supply your own project configuration and API key. Live sharing has not been tested against your Firebase instance. The current implementation uses Firebase anonymous authentication and a high-entropy unguessable session URL as the invitation credential. Protect the URL like a private invitation.
