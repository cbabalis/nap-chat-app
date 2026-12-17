# 11. PWA and notifications

## Manifest

```json
{
  "name": "<App name>",
  "short_name": "<App>",
  "lang": "el",
  "start_url": "/?source=pwa",
  "scope": "/",
  "display": "standalone",
  "orientation": "portrait",
  "background_color": "#fffaf0",
  "theme_color": "#2747b8",
  "icons": [ 192, 512, and 512 maskable PNGs ],
  "shortcuts": [
    { "name": "Πρωινό", "url": "/?log=meal:breakfast" },
    { "name": "Σνακ", "url": "/?log=snack" },
    { "name": "Ύπνος", "url": "/?log=sleep" }
  ]
}
```

The product name is not decided yet; use a placeholder constant `APP_NAME` in one place.

Also add `apple-touch-icon` (180 px), `apple-mobile-web-app-capable`, status bar style `default`, and `viewport-fit=cover` with `env(safe-area-inset-*)` padding.

Shortcuts (Android long-press on icon) deep-link with `?log=…&source=shortcut`. The app logs immediately only in standalone display mode with `source=shortcut`; any other `?log=` link opens the details sheet unsaved (SEC-27).

## Service worker (vite-plugin-pwa, `injectManifest` or `generateSW`)

- Precache the app shell, fonts and icons.
- Runtime: network-only for `/api/*` (data goes through Dexie, not the SW cache).
- Update flow: when a new version is waiting, show a small toast "Νέα έκδοση · Ανανέωση"; never reload mid-entry.
- Handle `push` and `notificationclick` (open `/entry/:id` or `/`).
- Use Background Sync where supported (Android Chrome) to flush the outbox; iOS doesn't support it, so the app also flushes on open (file 06).

## Install guide (`/install` + card on Today)

Detect platform:
- **iOS Safari**: no install prompt exists. Show 4 illustrated steps: tap Share → "Προσθήκη στην οθόνη Αφετηρίας" → "Προσθήκη" → **"Αν σου ζητήσει κωδικό, δες τον εδώ στο Safari"** (the installed app's cookie jar doesn't always match Safari's, file 04's sign-in codes are the fix: the step shows where to read the code from the still-signed-in Safari tab). If opened in another iOS browser, say to open in Safari.
- **Android Chrome / desktop Chromium**: capture `beforeinstallprompt` and show "Εγκατάσταση" button.
- Hide the card when `display-mode: standalone` matches, or after dismissal (remember for 14 days).

## iOS facts to design around

- Push works only for web apps added to the Home Screen, on iOS/iPadOS 16.4 or later, and only after the user grants permission from a user gesture.
- Safari may clear a site's local storage if it isn't used for about 7 days; for installed web apps this is less aggressive, but the server is always the source of truth anyway. On launch, if Dexie is empty but the user is signed in, re-pull silently.
- Whether an installed home-screen app shares Safari's cookie jar varies by iOS version — don't rely on it. If a request comes back 401, the app asks for a sign-in code (file 04) rather than assuming the person must be lost.
- No background sync, no widgets.
- Home-screen web apps work in the EU (Apple reversed its plan to remove them in iOS 17.4, March 2024).

## Notifications (Phase 2)

### Permission
Never ask on first launch. Offer it in `/me` → Ειδοποιήσεις, and once as a card after 3 days of use: "Θες υπενθύμιση αν ξεχαστεί κάποιο γεύμα;". Ask the browser only after the user taps "Ναι".

### Reminder rules (`reminder_prefs.rules`)
- Missed meal slot: no entry 60 min after the slot time → "Δεν έχει καταγραφεί το Μεσημεριανό του Νίκου".
- Sleep running past usual wake +60 min → "Ξύπνησε ο Νίκος;".
- Teacher note posted (to parents).
- Routing: on school days during school hours, reminders for school trackers go to teachers with grants; otherwise to parents who enabled them (and grandparents if enabled). Respect quiet hours.

### Sending
No cron service or edge functions: the app server runs an in-process scheduler (`setInterval`, every 5 minutes) that evaluates the rules per child in the family's time zone, de-duplicates (one reminder per rule per child-day, stored in `sent_reminders`), and sends Web Push with VAPID (`web-push` npm package; the keypair is generated once on first use and stored in the `meta` table). Expired subscriptions (404/410) are deleted. Payload contains only the text and a URL, no other child data. The scheduler runs inside the same `app` container — there's nothing else to deploy or secure for this.

### Badges
Use the Badging API (`navigator.setAppBadge`) for unread teacher notes, where supported.

## Future: app stores (Phase 3)
Wrap the same build with Capacitor for iOS/Android if widgets, watch complications or more reliable background behaviour are needed. Keep platform-specific code behind `src/lib/platform.ts` so this is possible.
