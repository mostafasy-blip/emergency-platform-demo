# emergency-platform-fast-demo

**DISPOSABLE demo project. Not the production platform. Delete after the presentation.**

This is a completely separate, isolated project built for a time-boxed demo. It does not
touch, import from, or depend on `emergency-platform-phase1`, `emergency-platform-phase2`,
the formal `docs/01`-`docs/10`, or any production architecture decisions. Nothing here should
ever be merged into or reused by the production codebase as-is — it is optimized for
reliability and speed of a live demo, not for production correctness, security, or scale.

## What this demonstrates

1. A Node.js backend starts on a Windows laptop. The single active alert is still in-memory
   only, but personal accounts, medical/emergency info, and battery readings are now durable
   (a local SQLite file via Node's built-in `node:sqlite` — still zero npm dependencies). The
   operator dashboard itself still has no login of its own — see "Security notice" below.
2. A small Kotlin Android app installed on a real Android phone (connected by USB). Opening it
   for the first time asks the user to create a personal account (name + password + optional
   medical/emergency info) or log into an existing one — see "Accounts, login, and medical
   info" below.
3. The phone's home screen shows an Arabic-first "system ready" status, the logged-in account's
   name, battery %, and a manual "check for alert" button. The real battery percentage is also
   reported to the backend so it survives a restart and shows up on the dashboard.
4. An operator opens the **operator dashboard** in a browser
   (`http://127.0.0.1:3000/demo/dashboard`) and creates one active emergency alert from a small
   Arabic form — no PowerShell required during the presentation, though the PowerShell path
   below still works too. **Without touching the phone**, the app notices the new alert
   automatically within ~2 seconds and opens the emergency screen on its own — whether or not
   the app is even open at that moment. If the app is open, "Auto-alert delivery" below handles
   it; if it isn't (screen locked, another app in front, phone in a pocket), the phone still
   wakes and shows the alert suddenly, like an incoming call — see "Sudden, always-on alert
   delivery" below.
5. The emergency screen (premium, high-contrast, one-handed layout) shows the alert details and
   starts a **repeating** vibration + tone through official Android APIs that keeps going until
   the user taps "أنا بخير" (SAFE), taps "أحتاج مساعدة" (NEED_HELP), or leaves the screen — see
   "Premium UI + persistent alarm" below. The manual "التحقق من وجود تنبيه" button on the home
   screen still works too, as a fallback/debug control.
6. If the user never responds, the backend reports that device as UNKNOWN — it never assumes
   SAFE from silence.
7. The user can change their answer at any time (SAFE ↔ NEED_HELP) without inflating the
   summary counts, because the backend overwrites the one response it stores per device
   instead of appending to a list.
8. `GET /demo/summary` always satisfies `total = safe + needHelp + unknown`, and the dashboard
   shows this live: a device-status table, four large summary counters, and a small
   consistency check under them.
9. The operator can now target an alert at a **specific geographic area** instead of every
   device: check "استهداف منطقة جغرافية فقط" on the alert form, enter a center point (latitude/
   longitude) and a radius in kilometers, optionally preview which registered devices fall
   inside that circle right now, then send. Only phones whose last-reported location is inside
   the circle will treat the alert as active — a phone that never reported a location, or is
   outside the circle, will not — see "Location & region-targeted alerts" below.

## Security notice (read this before showing this to anyone)

**The operator dashboard still has no login, no authorization, and no rate limiting — by
explicit choice.** Anyone who can reach the backend's port can open the dashboard, create
alerts, and (now) see every registered account's real name, live status, battery %, the
medical/emergency info they chose to provide (blood type, chronic conditions, allergies,
emergency contact phone), **and each device's last-reported location** (latitude/longitude plus
a click-through link to Google Maps) — see "Accounts, login, and medical info" and "Location &
region-targeted alerts" below. That trade-off (a zero-friction internal tool vs. real personal/
medical/location data being readable by anyone on the network) is more consequential than it was
in earlier revisions of this demo, when the dashboard only showed anonymous device ids. **Do not
expose this backend beyond a trusted local network**, and think about who is in the room before
demoing with real people's real information — use made-up names/data (and made-up coordinates)
for a rehearsal.

**The Android app now has real accounts**, by contrast: a name + password hashed with Node's
built-in `crypto.scrypt` (never stored in plaintext — see `backend/src/auth.js`), and a
per-account device token that is now actually checked by the backend on `POST /demo/response`
and `POST /demo/battery` (previously, in earlier revisions, this token was accepted but never
verified). This is still **not production-grade auth**: no password reset, no login rate
limiting, no session expiry, and no HTTPS (add a reverse proxy with TLS before using this
anywhere but a local/USB demo).

No secrets, passwords, or tokens are ever hard-coded, logged, or embedded anywhere in this
project. **The dashboard is a demo convenience, not production architecture**: a real
operations platform needs authenticated operator roles, audit logging, and encryption at rest
for medical data, none of which exist here.

---

## Project layout

```
emergency-platform-fast-demo/
  backend/     Node.js, zero runtime dependencies, Express-free HTTP server
               (backend/assets/ holds the two small local branding images it serves)
               (backend/data/ is created at runtime for the SQLite file - gitignored, never shipped)
  android/     Kotlin Android app, plain android.app.Activity (no AppCompat), no OkHttp
               (drawable-nodpi/ holds the splash + emblem images)
  README.md    This file
```

## Architecture choices, and why

- **Backend has zero npm dependencies, even for real accounts.** It's built directly on
  Node's built-in `http` module, and now also Node's built-in `node:sqlite` module (see
  `backend/src/db.js`) for durable account/battery storage — no Express, no ORM, no database
  driver to `npm install` from the network right before a demo. `npm install` still works (and
  is part of the documented flow below) — it just has nothing to fetch. `node:sqlite` requires
  **Node.js >= 22.5** (see `package.json`'s `engines` field).
- **Durable where it matters, disposable everywhere else.** Accounts, medical/emergency info,
  battery readings, and now each device's last-reported location survive a plain backend restart
  (SQLite file at `backend/data/emergency.db`, created automatically on first run). The single
  active alert (including its `targetRegion`, when one was set) is still
  in-memory only — restarting the backend clears whichever alert was active, which is fine for
  a live demo. `POST /demo/reset` deliberately wipes **both** the alert and every account, for
  starting a clean demo rehearsal — that is unchanged, intentional behavior.
- **Android app avoids AppCompat, OkHttp, Gson/Moshi, and coroutines.** It uses plain
  `android.app.Activity`, `java.net.HttpURLConnection`, and a small hand-written ~200-line
  JSON parser (`SimpleJson.kt`). This is fewer Maven artifacts that have to resolve on a
  possibly-constrained Windows build machine, and it makes the JSON/model parsing logic
  directly unit-testable on a plain JVM (no Robolectric needed).
- **Foreground polling while the app is open, a foreground Service while it isn't — still no
  FCM, no `WorkManager`, no `AlarmManager`.** The home screen itself checks `GET /demo/alert`
  automatically every ~2 seconds only while it is visible (started in `onResume()`, stopped in
  `onPause()`). This was originally the *only* polling mechanism in this project ("foreground-
  only, no background work" — an earlier, deliberate simplicity choice), but that meant a real
  alert would never reach the phone unless someone happened to have the app open at that exact
  moment, which defeats the point of an emergency alert. `AlertPollingService` (a plain foreground
  `Service`, added on explicit request) now takes over the identical polling job the instant the
  home screen is not visible, and hands it back the instant it is — see "Sudden, always-on alert
  delivery" below for the full design and its trade-offs. There is still no `WorkManager`, no
  `AlarmManager`, no Firebase/FCM, and no continuous location-updates subscription anywhere in
  this app — only one plain `Handler`/`Runnable` poll loop, owned by exactly one of the two
  places at a time. Location (added for region-targeted alerts — see "Location & region-targeted
  alerts" below) uses the plain `android.location.LocationManager` API either way (no Google Play
  Services/`FusedLocationProvider`), reading only a last-known fix, never forcing a fresh GPS
  request.

---

## Auto-alert delivery while the app is open (no button press needed)

The home screen (`HomeActivity`) automatically checks `GET /demo/alert` every ~2 seconds
while it is on screen, using a plain `Handler`/`Runnable` loop — no `WorkManager`, no
`AlarmManager`, no wake lock, no FCM. (This is the "app is open" half of alert delivery only —
see "Sudden, always-on alert delivery" below for what happens the rest of the time, which is now
the more important half for a real emergency alert.)

- **Starts** in `onResume()`, once the device is registered and the battery reading is known
  and above 15%.
- **Stops** unconditionally in `onPause()` (handing polling off to `AlertPollingService` at that
  exact moment — see below), and also the moment an alert is found.
- **Never overlaps requests** — a `requestInFlight` flag blocks a new tick from starting until
  the previous one has finished, and the next tick is only scheduled from inside that
  completion callback (never on a fixed timer that could fire twice).
- **Never reopens the same alert** — an in-memory `AlertLaunchTracker` remembers the id of the
  last alert it auto-launched; the exact same still-active alert will not reopen
  `EmergencyActivity` a second time (e.g. if the user backs out and returns home). A genuinely
  new alert (a new id from a new `POST /demo/alert`) always triggers again.
- **Backs off gracefully, never crashes, never dialogs** — if the backend is briefly
  unreachable, the status line shows "إعادة محاولة الاتصال بالخادم…" and the loop just tries
  again on the next 2-second tick. No token or credential is ever logged.
- **Disabled at ≤15% battery, or while battery is unknown** — the low-power banner
  ("وضع طوارئ منخفض الطاقة") shows instead, and the manual "التحقق من وجود تنبيه" button
  remains the only way to check. This is a deliberate, conservative choice: an unread battery
  is treated the same as a low one rather than guessed at.
- The manual check button still works at any time and always opens the alert immediately,
  regardless of what the auto-poll tracker has already seen.

`PollingPolicy.kt` holds the two pure yes/no decisions above (`shouldAutoPoll`,
`shouldLaunchAlert`) with no Android framework dependency, so they're covered by plain JVM
unit tests independent of the Handler/lifecycle wiring in `HomeActivity`.

---

## Sudden, always-on alert delivery (works without the app open)

An emergency alert that only ever arrives while someone happens to have the app open on screen
defeats the point of an emergency alert. On explicit request, this project now delivers an alert
whether or not the app is open — phone locked, screen off, another app in front, the demo phone
sitting in a pocket — and makes it arrive **suddenly**: the screen wakes and the emergency screen
appears directly, the same way an incoming call or an alarm clock does, not as a quiet
notification the user has to notice and tap on their own.

**`AlertPollingService`** is a plain foreground `Service` (still zero new libraries — no
Firebase/FCM, no `WorkManager`, no Play Services) that does the exact same job as the home
screen's own poll loop — check `GET /demo/alert?deviceId=`, report a changed battery/location —
but keeps running while the home screen is not visible:

- **Handoff, never both at once** — `HomeActivity.onPause()` starts this service the instant the
  screen is no longer visible; `HomeActivity.onResume()` stops it the instant the screen is
  visible again. Exactly one of the two poll loops is ever running for a logged-in device, so
  there is never a duplicate/overlapping request, and both share the same `AlertLaunchTracker` so
  an alert already shown is never re-announced a second time.
- **A required "is running" notification** — Android requires any foreground service to show a
  visible, ongoing notification the whole time it runs. It is low-importance (silent, no
  heads-up), says only "المراقبة نشطة" (monitoring is active), and reveals nothing sensitive;
  tapping it reopens the app.
- **When an alert is found, a high-importance notification with a full-screen intent is posted**
  (`Notification.CATEGORY_ALARM`, `setFullScreenIntent(..., true)`) — this is the specific
  platform mechanism that lets Android wake the screen and launch `EmergencyActivity` directly,
  even over a locked screen, without the user unlocking or opening anything first. If the screen
  is already on and unlocked, the same notification instead appears as a heads-up banner (Android
  decides which based on how actively the phone is in use), still with the same tap target.
  `EmergencyActivity` itself was updated (`showOverLockScreenAndWake()`) to display directly on
  top of a locked screen and turn the screen on — it does **not** force-unlock the device (no
  `requestDismissKeyguard()`), so no PIN/pattern prompt interrupts the alert; SAFE/NEED_HELP are
  fully tappable right on top of the lock screen, same as answering a call.
- **Battery and location keep reporting while backgrounded, too** — the same guarded,
  only-on-change pattern as the foreground loop (`BatteryReader`/`LocationReader`, small shared
  helpers used by both `HomeActivity` and this service so the exact read logic can never quietly
  drift between the two), so the dashboard's battery/location columns and region-targeting stay
  current even while nobody has the app open.
- **Never loops forever with nothing to do** — the moment there is no logged-in account (e.g. a
  dashboard reset wiped it), the service stops itself (`stopSelf()`) rather than polling
  pointlessly; `HomeActivity` also explicitly stops it on logout.
- **The alert notification plays on the ALARM stream with the device's actual alarm sound** —
  not the default notification chime every other app shares — via
  `AudioAttributes.USAGE_ALARM` on the channel, the same STREAM_ALARM idea
  `EmergencyActivity`'s own `ToneGenerator` already used. Alarms are exempt from Do Not Disturb
  filtering on stock Android by the OS itself, with no extra permission needed for that
  specifically. **Gotcha worth knowing if this channel's sound/vibration/importance is ever
  edited again**: Android locks a notification channel's settings the first time it is created
  on a device and silently ignores any change to the same channel id afterward (by design, so an
  app update can never quietly override a user's own customization) — so a real device that
  already ran an earlier build needs the channel id bumped (see `CHANNEL_MONITORING`/
  `CHANNEL_ALERT` in `AlertPollingService.kt`) for a settings change to actually take effect;
  a plain rebuild + `adb install -r` is enough once the id changes, no uninstall required.

**New permissions this required** (see `AndroidManifest.xml`): `FOREGROUND_SERVICE` +
`FOREGROUND_SERVICE_SPECIAL_USE` (Android 14 requires every foreground service to declare a type;
`specialUse` is the honest one for "life-safety background monitoring," with a short justification
string right in the manifest), `POST_NOTIFICATIONS` (Android 13+ — without it, **neither** the
required "is running" notification nor the alert notification can be shown at all; requested at
runtime alongside the location permission, in `HomeActivity.ensureRuntimePermissions()`), and
`USE_FULL_SCREEN_INTENT` (lets the alert notification take over the screen). None of these change
what the app can see or do beyond what "check for an alert and show it" already implied — there is
no new network capability, no new data collection beyond the location reporting already described
above.

**One real, unavoidable Android 14 wrinkle**: starting with Android 14, `USE_FULL_SCREEN_INTENT`
is not automatically usable by an ordinary sideloaded app — the user has to explicitly allow it
once, in Settings. `HomeActivity.ensureFullScreenIntentPermission()` checks this
(`NotificationManager.canUseFullScreenIntent()`) and opens that exact settings screen once per
process if it is not yet allowed, so this can be granted ahead of time rather than discovered
missing mid-demo. If it is never granted on an Android 14 device, the alert notification still
posts and still makes a sound/vibration per its channel — it just shows as a heads-up banner
instead of forcibly waking a locked screen. See "Known demo limitations" below for this and the
other realistic limits of background delivery (force-stop, aggressive OEM battery managers,
reboot).

---

## Premium UI + persistent alarm

Both the phone app and the operator dashboard were redesigned for a polished, presentation-
ready look — still plain Android XML views (no new UI framework/library) and plain HTML/CSS/JS
(no CDN, no React/Vue) respectively:

- **Home screen** — a clear header with a connection dot, a real bordered "تسجيل الخروج" pill
  button (not a bare text link), a large "النظام جاهز" status card, a battery card with a large
  percentage, a progress bar, and a low-power banner, an auto-alert status card explaining that
  alerts appear automatically, a collapsed-by-default "معلوماتي" card showing the account's own
  medical/personal info (see "Accounts, login, and medical info" below), and the manual check
  button restyled as a clearly secondary, outlined fallback action. Every tappable control here
  (logout, the info-card toggle, the fallback button) has ripple/press feedback via
  `android:foreground`, and the whole screen fades/rises in once on first load
  (`R.anim.fade_slide_in`) — a restrained polish pass, not a behavior change.
- **Emergency screen** — a full-width red header with the brand eagle centered at the very top
  (so this screen still reads as the same government identity as the rest of the app, under a
  thin gold divider), generous header padding for a calmer/more spacious feel even in an urgent
  moment, a large alert title, a colored severity pill (`alertSeverityBadge`, centered under the
  title, tinted at runtime from `severityCritical`/`errorRed`/`warningOrange`/`severityNeutral` —
  see `SeverityPresentation.kt` below), separate hazard and instructions cards, and two large,
  always-reachable SAFE/NEED_HELP buttons (each with press/ripple feedback) pinned in a fixed
  bottom bar so the screen is usable one-handed.
- **Operator dashboard** — a professional header with a live clock, four large KPI cards, a
  prominent red banner when an alert is active (and a calm "in standby" banner otherwise), a
  larger alert-creation form, and the destructive reset control moved into its own visually
  separated "danger zone" card (dashed red border) so it's never mistaken for a normal action.
- **Persistent emergency alarm** (`EmergencyActivity.kt`) — replaces the previous one-shot
  buzz/beep with a loop that keeps going until the user explicitly acts:
  - **Vibration** uses the platform's own indefinite-repeat support
    (`VibrationEffect.createWaveform(pattern, repeatIndex = 0)` on API 26+, the legacy
    `vibrator.vibrate(pattern, repeatIndex = 0)` below that) — no polling loop of ours is needed
    to keep it going; `vibrator.cancel()` is the only thing that ever stops it.
  - **Tone** has no built-in "repeat forever" mode in `ToneGenerator`, so a single
    self-rescheduling `Handler`/`Runnable` re-triggers `TONE_CDMA_ALERT_CALL_GUARD` every 1.8
    seconds (the same, unchanged tone constant — see Known Limitations).
  - **Stops immediately** — before the network call, not after — the instant SAFE or NEED_HELP
    is tapped, and again (idempotently) in `onPause()`/`onDestroy()` as a lifecycle-safety net,
    so leaving the screen always silences it and no `Handler` callback or `ToneGenerator` can
    ever leak past the Activity's lifetime.
  - **Never restarts on its own** — `startAlarm()` only ever runs once, from `onCreate()`, so
    changing a response later (SAFE → NEED_HELP or back) never re-triggers the sound/vibration.
  - Uses only public APIs on the alarm stream (`AudioManager.STREAM_ALARM`) and the standard
    `Vibrator`/`VibrationEffect` APIs — no Do Not Disturb bypass, no privileged permission, no
    hidden API.

`SeverityPresentation.kt` holds the one pure decision above (mapping a free-text severity string
to a `CRITICAL`/`HIGH`/`MEDIUM`/`NEUTRAL` tier) with no Android framework dependency, so it is
covered by a plain JVM unit test independently of the color/drawable wiring in
`EmergencyActivity`.

---

## Government UI identity (navy + gold)

The phone app, the launch screen, and the operator dashboard now share one visual identity —
deep navy surfaces with a restrained metallic-gold accent — so they read as one product:

- **Shared palette** — `colors.xml` (Android) and the dashboard's inline `:root` CSS variables
  use the same values: a deep navy background/surface scale, a muted gold (`colorGold`/
  `--gold`) for borders, captions, and the active nav state, plus the existing bright
  green/red/orange status colors re-tuned to read clearly on a dark background. Only the color
  *values* changed from the previous light-theme revision — every existing resource **name**
  (`backgroundLight`, `cardBackground`, `cardBorder`, `textPrimary`, `mutedText`, `statusGreen`,
  `errorRed`, `severityCritical`, `warningOrange`, `dotPending/Ok/Warn/Bad`) still resolves, so
  no layout or Kotlin reference needed renaming.
- **Branded launch screen** — a new `SplashActivity` (still plain `android.app.Activity`, still
  the app's real launcher-of-record) shows a single local full-bleed image for about 2.3 seconds
  before handing off to `HomeActivity` via one `Handler.postDelayed()` call, with the callback
  removed in `onDestroy()` so it can never fire after the screen is gone. No splash-screen
  library, no heavy dependency. A small "تطوير: مصطفى صوان" developer credit sits over its own
  subtle bottom gradient scrim so it stays readable without covering or altering the hero
  artwork itself. The screen that "appears and disappears" got its own small polish pass per
  explicit request: it fades and softly zooms in on appearance (`R.anim.splash_reveal`, applied
  to the root view only — the hero artwork itself is completely unchanged, just how it enters),
  and the handoff to `HomeActivity` cross-fades via
  `overridePendingTransition(R.anim.fade_in, R.anim.fade_out)` instead of the previous abrupt cut
  — both are plain platform `Animation` resources, no new dependency.
- **Local branding images only** — two small images live in this repo and are the *only* new
  binary assets: `android/app/src/main/res/drawable-nodpi/splash_hero.jpg` (the launch screen)
  and `.../brand_eagle.png` (a small emblem mark used in the phone's home-screen header and
  reused, byte-for-byte, as `backend/assets/brand_eagle.png` for the dashboard). A third image,
  `backend/assets/hero_bottom.jpg`, is a low-opacity decorative background behind the
  dashboard sidebar's connection-status card only — never behind dense text, per the same
  "readability first" rule the dashboard's red alert banner already followed. Nothing is
  fetched from the internet or from a temporary filesystem path; the backend serves its two
  images from its own `assets/` folder at `GET /demo/assets/eagle.png` and
  `GET /demo/assets/hero-bottom.jpg`, read into memory once and cached.
- **Emergency screen now carries the same eagle mark, centered** — an earlier revision of this
  demo deliberately kept the alert screen logo-free; per explicit request this was revisited so
  every screen (splash, home, account, emergency) shares one consistent identity. The mark sits
  above the warning glyph/title, small (48dp) and unobtrusive, so it reinforces the identity
  without competing with the alert itself for attention.
- **Dashboard sidebar** — the operator dashboard gained a persistent right-hand-adjacent
  navy sidebar (branding + a live clock/connection card + the reset control in its own
  "إدارة جلسة العرض" zone) instead of the previous single-column layout. It only lists sections
  that are real and scroll to a part of this same page — لوحة التحكم (top), التنبيهات الفورية
  (the alert-composer card), الأجهزة المسجلة (the device table) — there is no fake "reports" or
  "settings" module, because neither exists on this backend. The sidebar can also be collapsed
  to icons-only (a real, working local UI toggle, not backed by any data).
- **No fabricated analytics anywhere** — the KPI row is still exactly the four real counters
  (`total`/`safe`/`needHelp`/`unknown`) from `GET /demo/summary`; the "معدل التأكيد" figure at
  the bottom of the page is a real ratio computed client-side from those same numbers
  (`(safe + needHelp) / total`), not an invented metric, and there is no "system uptime %" or
  trend-arrow decoration anywhere since the backend has no historical data to back either.

---

## Accounts, login, and medical info

There is no more anonymous device registration. Opening the Android app now requires a real
account:

- **Create a new account** — a name (this becomes the account's display name everywhere,
  including the operator dashboard's device table — there is no separate "device name"), a
  password (>= 4 characters, hashed with `crypto.scryptSync` before it ever touches storage —
  see `backend/src/auth.js`), five **optional** medical/emergency fields (blood type, chronic
  conditions/health issues, allergies to medications/substances, an emergency contact phone
  number, a free-text medical-notes box), and five more **optional** personal-info fields
  (national id, date of birth, gender, personal phone number, home address). Blood type is a
  plain `Spinner` dropdown (a fixed list of standard types plus "غير محدد"/unspecified — see
  `res/values/arrays.xml`), and chronic conditions and allergies each use an "add another" UI
  (`AccountActivity.addDynamicRow()`/`collectDynamicValues()`) so a person can list more than one
  disease or medication cleanly instead of cramming them into one line — client-side only, joined
  with "، " into the same single string column each field already had (no backend schema change
  needed for those two). Every field other than blood type is stored exactly as typed (truncated
  to a generous per-field limit) — nothing else is validated against a fixed list or format, on
  purpose, since national id formats and address formats vary by country and a responder needs to
  see what the person actually wrote.
- **Log into an existing account** — name + password against the stored (hashed) password.
- Either call returns a `deviceId` + a **real per-account token**, stored locally
  (`DevicePrefs.kt`) and sent on every subsequent `POST /demo/response` and `POST
  /demo/battery` call — the backend now actually verifies this token (a 401 `invalid_token` if
  it's wrong or missing), unlike the unchecked demo-flavor token from earlier revisions of this
  project.
- **"تسجيل الخروج / تبديل الحساب"** (logout/switch account) on the home screen is a real,
  bordered pill button (not a bare text link) with its own press feedback — tapping it clears the
  locally-stored account and returns to the account screen.
- **"معلوماتي" (my info) card on the home screen** — the logged-in phone can see its own full
  medical/personal profile in a neat, collapsed-by-default card, fetched from the new
  `POST /demo/account/me` (see below) at most once per account per process. Only fields that
  actually have a value are rendered, and the whole card stays hidden if none do. Unlike the
  operator dashboard, this shows the account's own **unmasked** national id — this is the account
  owner looking at their own data on their own phone, authenticated with their own token, which
  is a different trust boundary than the unauthenticated dashboard.
- **If the operator dashboard's "إعادة ضبط الديمو" wipes this device's account server-side**,
  the app does **not** silently recreate it (it never holds the plaintext password after
  login/registration, so it has nothing safe to recreate the account with) — instead, the next
  time the home screen resumes it clears its local state and sends the user back to the account
  screen to log in or register again. This is a deliberate behavior change from earlier
  revisions of this project, which used to auto-re-register a fresh anonymous device silently.
- **Battery reporting** — the home screen reports the phone's real battery percentage to
  `POST /demo/battery` whenever it changes (checked on every screen resume and on every ~2
  second auto-poll tick while the screen is open), so the dashboard's device table shows a
  durable, current reading rather than nothing. This is a plain best-effort call: it never
  blocks the UI, and a failed report is simply retried the next time the percentage changes.
- **The operator dashboard's device table** shows each account's real name, live status,
  battery percentage (with a small colored bar; a dash when never reported), and a per-row
  "التفاصيل الطبية والشخصية" (medical & personal details) toggle that reveals the five
  medical/emergency fields (including the free-text medical-notes box, shown full-width since it
  can run longer than the other fields) plus the five personal-info fields in two clearly
  separated sub-sections — collapsed by default, and its open/closed state survives the
  dashboard's 1.5-second live refresh instead of snapping shut on the next poll.
- **The national id is the one field that is never shown in full on the dashboard.**
  `GET /demo/devices` only ever returns `maskedNationalId` — a fixed `****1234` form (last 4
  characters) computed server-side in `backend/src/db.js` (`maskNationalId()`); the full value
  is stored in SQLite but is never sent to the browser at all, not even in a hidden field. This
  is a deliberate exception to "the dashboard shows everything a citizen typed in" — a
  government identity number carries a real identity-theft risk that the other fields don't. (The
  masked value is additionally forced to render `direction: ltr` in CSS — the page's RTL bidi
  reordering was otherwise displaying `****0123` as `0123****`, which would have visually broken
  the masking convention even though the underlying data was never actually more exposed.) The
  phone's own `POST /demo/account/me` (see below) is the one place the **unmasked** national id
  is ever returned, and only to the account owner's own authenticated request.

---

## Location & region-targeted alerts

An operator can now target an alert at only the registered devices inside a specific
geographic area (e.g. "an earthquake just hit this part of the city — only alert phones there"),
instead of always alerting every device. This was built around two explicit design decisions:

- **The target area is a circle (center point + radius in kilometers), not an interactive map.**
  The operator types a latitude, a longitude, and a radius as plain number inputs — there is no
  map-tile widget, no internet-hosted map imagery, and no per-device manual checklist. This keeps
  the whole dashboard usable with **no internet access**, matching the rest of this demo's
  offline-friendly design; the only thing that ever reaches an external host is the optional,
  purely outbound "فتح في الخريطة ↗" (open in Maps) link next to a device's location, which the
  operator clicks only if they want to.
- **A device with no known location does not receive a region-targeted alert.** This is the
  deliberately safer default: if the backend has never received a location report from a device,
  that device is treated as outside every region-targeted alert rather than as a fallback
  "include it just in case." An all-devices alert (the region toggle left unchecked) still
  reaches every device exactly as before — region-targeting is opt-in per alert, not a new
  requirement for every alert.

**How it works end-to-end:**

- **Android reports its location** (`HomeActivity.refreshLocation()`/`maybeReportLocation()`,
  mirroring the existing battery-reporting pattern) using the plain
  `android.location.LocationManager` API — no Play Services. A runtime permission prompt
  (`ACCESS_FINE_LOCATION`/`ACCESS_COARSE_LOCATION`) appears once; if denied, the app keeps working
  normally and simply never reports a location for that device (see the safer-default rule
  above — there is no degraded "approximate" fallback to build). When permission is granted, the
  best available last-known fix (GPS or network provider, whichever is more recent) is sent to
  `POST /demo/location` on every home-screen resume and again on every ~2 second poll tick, but
  only when it actually changed since the last successful report — the same guarded,
  at-most-one-in-flight pattern `maybeReportBattery()` already used.
- **The backend stores each device's last-reported latitude/longitude** (`backend/src/db.js` —
  three new nullable columns, added via the same idempotent `ALTER TABLE` migration already used
  for the medical/personal-info fields) and computes distance with a small dependency-free
  haversine implementation (`backend/src/geo.js`, unit-tested on its own — same-point, a known
  ~300km Damascus↔Aleppo distance, inside/outside a radius, and fail-safe `false`/rejection on
  malformed input rather than throwing).
- **`POST /demo/alert` accepts an optional `targetRegion: {latitude, longitude, radiusKm}`.**
  Omit it (the default) and the alert reaches every device, exactly as before this feature
  existed.
- **`GET /demo/alert` has two intentionally different behaviors depending on the caller**, so the
  dashboard's own monitoring view and an individual phone's "is this alert active for me" check
  can both be correct at once:
  - **No `?deviceId=`** (the operator dashboard's own polling) → always reports the raw alert as
    active, regardless of targeting — the dashboard must be able to see and monitor a
    region-targeted alert even though it isn't "active" for every phone.
  - **`?deviceId=<id>`** (an individual phone's polling — see `ApiClient.getActiveAlert()`) →
    applies the region filter: `active` is only `true` for that device if the alert has no
    `targetRegion` at all, or that device's last-known location falls inside the circle.
- **`GET /demo/devices/in-region?latitude=&longitude=&radiusKm=`** lets the operator preview
  which currently-registered devices a candidate region would reach, before sending anything —
  the dashboard's "معاينة الأجهزة ضمن هذا النطاق" button calls this live.
- **The dashboard's alert form** gained a "استهداف منطقة جغرافية فقط (بدل كل الأجهزة)" checkbox
  that reveals the center-point/radius fields and the preview button/result described above; the
  active-alert banner also now states its scope ("لكل الأجهزة" or the specific region) so it's
  never ambiguous what an active alert actually covers. Each device's details row shows
  "آخر موقع معروف" (last known location) with its coordinates and the outbound Maps link when a
  location has ever been reported, or "غير مُدخل" (not provided) when it hasn't.

---

## Backend endpoints

| Method | Path                          | Purpose                                                    |
|--------|-------------------------------|-------------------------------------------------------------|
| GET    | `/`                           | Redirects (302) to `/demo/dashboard`                        |
| GET    | `/demo/dashboard`             | The operator dashboard (self-contained HTML/CSS/JS)          |
| GET    | `/demo/assets/eagle.png`      | Local emblem image used by the dashboard (no external CDN)   |
| GET    | `/demo/assets/hero-bottom.jpg`| Local decorative sidebar background image                    |
| GET    | `/health`                     | Liveness + basic counts                                     |
| POST   | `/demo/reset`                 | Clears the alert and **all accounts** (durable data included) |
| POST   | `/demo/alert`                 | Creates/replaces the one active alert; accepts an optional `targetRegion` |
| GET    | `/demo/alert`                 | `{active:false}` or `{active:true, alert:{...}}` — with `?deviceId=` present, `active` also reflects region-targeting for that device (see "Location & region-targeted alerts") |
| POST   | `/demo/account/register`      | Creates an account (name, password, optional medical + personal-info fields); returns `deviceId` + `token` + `name` |
| POST   | `/demo/account/login`         | Logs into an existing account (name, password); returns `deviceId` + `token` + `name` |
| POST   | `/demo/account/me`            | Returns the caller's own **full** profile (real `token` required) — including the **unmasked** national id; used for the phone's "معلوماتي" card |
| POST   | `/demo/battery`                | Persists this account's battery % (`deviceId` + `token` + `batteryPercent`, real token required) |
| POST   | `/demo/location`              | Persists this account's last known latitude/longitude (`deviceId` + `token` + `latitude` + `longitude`, real token required) |
| GET    | `/demo/devices/in-region`     | `?latitude=&longitude=&radiusKm=` → `{devices:[{id, name}, ...]}` — a live preview of which registered devices fall inside a candidate region, before sending anything |
| POST   | `/demo/response`              | Records SAFE or NEED_HELP for a `deviceId` (real `token` now required) |
| GET    | `/demo/summary`               | `{total, safe, needHelp, unknown}`                           |
| GET    | `/demo/devices`               | `{devices:[{id, name, status, updatedAt, batteryPercent, batteryUpdatedAt, bloodType, chronicConditions, allergies, emergencyContact, medicalNotes, maskedNationalId, dateOfBirth, gender, personalPhone, address, latitude, longitude, locationUpdatedAt}, ...]}` — never a token, password hash, password salt, or the full national id |

Alert fields (all required strings): `title`, `hazardType`, `severity`, `instructions`. Plus one
optional field: `targetRegion: {latitude, longitude, radiusKm}` — when present, restricts which
devices see this alert as active to those inside that circle (see "Location & region-targeted
alerts" above); omitted entirely, the alert reaches every device as before.

Account fields: `name` and `password` are required (name 1-60 chars, password >= 4 chars). Ten
more fields are all optional free-text strings, omitted from the stored record entirely when
blank rather than saved as an empty string: `bloodType`, `chronicConditions`, `allergies`,
`emergencyContact` (medical/emergency, truncated to 500 characters each), `medicalNotes`
(truncated to 1000 characters), and `nationalId` (truncated to 50 characters), `dateOfBirth`
(20), `gender` (30), `personalPhone` (40), `address` (500) (personal info). `nationalId` is
stored in full but only ever returned in full by `POST /demo/account/me` (the account's own
authenticated request) — every other endpoint that includes it at all returns `maskedNationalId`
instead; see "Accounts, login, and medical info" above.

---

## Operator dashboard

Open `http://127.0.0.1:3000/demo/dashboard` in any browser on the same Windows machine (or
over `adb reverse`'d USB/LAN) once the backend is running. It's one self-contained HTML page —
no React, no build step, no external CDN — served directly by the backend, and it only calls
endpoints that already exist. It now uses an operations-center layout: a persistent navy
sidebar plus a main content column, both in the navy/gold identity described above.

- **Sidebar** — the emblem + "منصة إدارة الكوارث" branding, three nav buttons that smooth-scroll
  to a real section of this same page (لوحة التحكم / التنبيهات الفورية / الأجهزة المسجلة — no
  fake "reports"/"settings"/"logs" module), a live clock + connection-status card, and the
  "إعادة ضبط الديمو" control set apart in its own "إدارة جلسة العرض" zone so it's never mistaken
  for a normal nav item. A ☰ button collapses the sidebar to icons-only (a real, local,
  data-free UI convenience).
- **Topbar** — a welcome heading plus a live clock/date widget, both computed client-side.
- **Active-alert banner** — a full-width, dramatic red banner with title, hazard type, severity,
  instructions, and now the alert's scope ("لكل الأجهزة" or the specific targeted region)
  whenever an alert is active; a calm "لا يوجد تنبيه نشط" banner otherwise.
- **KPI cards** — four large cards for إجمالي الأجهزة (total), بخير (SAFE, green), يحتاج مساعدة
  (NEED_HELP, red), لم يستجب (UNKNOWN, orange) — with a small live check that
  `total = safe + needHelp + unknown`.
- **Device status table** — a search box (filters the already-fetched real account list
  client-side, by name or id substring), each account's real name, a colored
  SAFE/NEED_HELP/UNKNOWN badge with a left-edge red accent stripe on any NEED_HELP row so it's
  never missed, a battery percentage with a small colored bar (green/orange/red by level, a
  dash when never reported), the last update time, and a per-row "التفاصيل الطبية" toggle that
  reveals blood type / chronic conditions / allergies / emergency contact for that account, plus
  its last known location (coordinates + an outbound "فتح في الخريطة ↗" link, or "غير مُدخل" if
  none was ever reported) — collapsed by default, and its expanded/collapsed state is preserved
  across the table's 1.5-second live refresh rather than snapping shut on the next poll.
- **"إرسال التنبيه" form** — title/hazard/severity/instructions fields that `POST /demo/alert`
  directly from the browser, plus an "استهداف منطقة جغرافية فقط" checkbox that reveals a
  center-point/radius region composer and a "معاينة الأجهزة ضمن هذا النطاق" button (calls
  `GET /demo/devices/in-region` live, before sending anything) — see "Location & region-targeted
  alerts" above. No PowerShell needed during the presentation.
- **"إعادة ضبط الديمو" button** — lives in the sidebar's own visually separated danger zone.
  Asks for confirmation (a plain browser `confirm()` dialog, intentionally simple), then calls
  `POST /demo/reset`, clearing the alert and **every account** (including medical info and
  battery history). **After a reset, every phone's stored account is gone server-side** — the
  app does not silently recreate it (see "Accounts, login, and medical info" above); the next
  time its home screen resumes it sends the user back to the account screen to log in or
  register again.
- **Status strip** — "آخر تحديث" (the real time of the last successful poll) and "معدل التأكيد"
  (a real ratio, `(safe + needHelp) / total`, computed from the live counts — never a fabricated
  metric).

The dashboard polls `GET /demo/alert`, `GET /demo/summary`, and `GET /demo/devices` every 1.5
seconds while the page is open (plain `fetch`, no WebSockets, guarded against overlapping
requests the same way the Android poll loop is) and never crashes or dialogs on a failed
fetch — it just shows "تعذر الاتصال بالخادم" and tries again on the next tick.

---

## Windows operator flow (copy-paste)

### 1. Backend

**Requires Node.js >= 22.5** (for the built-in `node:sqlite` module used by accounts/battery
storage — see `package.json`'s `engines` field). Open a terminal (PowerShell) in
`emergency-platform-fast-demo/backend`:

```powershell
npm install
npm test
npm run dev
```

`npm install` has nothing to download (zero dependencies) — it should finish instantly.
`npm test` runs the backend's automated test suite (62 tests). `npm run dev` starts the
server on `http://0.0.0.0:3000` (with `--no-warnings`, so Node's one-line "SQLite is an
experimental feature" notice — cosmetic, the feature itself works fully — doesn't clutter the
startup banner), and prints the dashboard URL. It also creates `backend/data/emergency.db` on
first run (gitignored, holds accounts/battery/medical data — delete it to start with zero
accounts).

Leave that terminal running. Open the dashboard at `http://127.0.0.1:3000/demo/dashboard` in
a browser — this is now the primary way to create an alert during the presentation. A second
PowerShell terminal for the same command is still available below if you prefer it.

### 2. Create the one active alert (PowerShell alternative to the dashboard form)

```powershell
$body = @{
    title        = "إنذار حريق"
    hazardType   = "fire"
    severity     = "high"
    instructions = "غادر المبنى فورًا عبر أقرب مخرج"
} | ConvertTo-Json -Compress

$bytes = [System.Text.Encoding]::UTF8.GetBytes($body)

Invoke-RestMethod -Uri "http://127.0.0.1:3000/demo/alert" `
    -Method Post -ContentType "application/json; charset=utf-8" -Body $bytes
```

(Encoding to UTF-8 bytes explicitly avoids PowerShell mangling the Arabic text — this works
the same way on Windows PowerShell 5.1 and PowerShell 7.)

To target only devices inside a specific area instead of every device, add a `targetRegion` to
the same body (the dashboard's own region checkbox does exactly this):

```powershell
$body = @{
    title        = "إنذار زلزال"
    hazardType   = "زلزال"
    severity     = "حرجة"
    instructions = "ابتعد عن المباني وتوجه لمكان مفتوح فورًا"
    targetRegion = @{ latitude = 33.5138; longitude = 36.2765; radiusKm = 10 }
} | ConvertTo-Json -Compress

$bytes = [System.Text.Encoding]::UTF8.GetBytes($body)

Invoke-RestMethod -Uri "http://127.0.0.1:3000/demo/alert" `
    -Method Post -ContentType "application/json; charset=utf-8" -Body $bytes
```

Other useful operator commands:

```powershell
# See the current alert
Invoke-RestMethod -Uri "http://127.0.0.1:3000/demo/alert" -Method Get

# See the response summary (total = safe + needHelp + unknown, always)
Invoke-RestMethod -Uri "http://127.0.0.1:3000/demo/summary" -Method Get

# Reset everything between demo runs (clears the alert and all devices)
Invoke-RestMethod -Uri "http://127.0.0.1:3000/demo/reset" -Method Post
```

### 3. Android — build and install (USB connection, recommended)

Plug the Android phone in by USB with USB debugging enabled, then, from
`emergency-platform-fast-demo/android`:

```powershell
adb reverse tcp:3000 tcp:3000
.\gradlew.bat assembleDebug
adb install -r app\build\outputs\apk\debug\app-debug.apk
```

`adb reverse tcp:3000 tcp:3000` is what makes `http://127.0.0.1:3000` (the app's built-in
default backend URL) resolve to the Windows machine's backend from the phone's point of view.
**This is the recommended primary connection method** — it sidesteps Wi-Fi/VPN/firewall/IP
guessing entirely. Re-run the `adb reverse` command any time the phone is unplugged and
replugged.

If `.\gradlew.bat` reports no Java/Android SDK, install Android Studio (which bundles both)
and either open this `android/` folder in Android Studio once (it configures everything
automatically), or set `ANDROID_HOME`/create `android/local.properties` with
`sdk.dir=C:\\Users\\<you>\\AppData\\Local\\Android\\Sdk` before running `gradlew.bat` from a
plain terminal.

To point the app at a different backend URL (e.g. a real LAN IP instead of USB reverse),
change `BACKEND_BASE_URL` in `android/app/build.gradle.kts` and rebuild.

### 4. Run the demo (hands-off — this is the key presentation moment)

1. Open the app on the phone. A ~2.3-second branded launch screen appears first
   (`SplashActivity`, with a small developer credit at the bottom), then — on first launch, or
   after a dashboard reset — the account screen asks the user to create an account (name +
   password + optional medical/emergency and personal-info fields) or log in. Once logged in,
   the home screen shows "النظام جاهز", the account's name, battery %, and "الاستماع للتنبيهات
   مفعل" once auto-polling is active (battery above 15% and the account is confirmed still known
   to the backend).
2. A location-permission prompt appears once on this screen — accept it if you plan to demo
   region-targeted alerts (the `targetRegion` example above); declining it is harmless, the phone
   just won't be reachable by a region-targeted alert (see "Location & region-targeted alerts").
   On Android 13+ you may also see a notifications permission prompt, and on Android 14
   specifically the app may open a system settings screen to grant "Full screen intents" once —
   accept/enable both, since they're what let an alert wake the phone when the app isn't open
   (see "Sudden, always-on alert delivery" above); the demo still works without them, just less
   dramatically (no lock-screen wake, and possibly no visible monitoring/alert notification at
   all without the notifications permission).
3. **Now leave the app** — press the phone's home button, lock the screen, or switch to another
   app; this is the realistic scenario and the more impressive one to demo. From the second
   PowerShell terminal, run the `POST /demo/alert` command from step 2 above.
4. Within ~2 seconds, the phone wakes on its own and opens the emergency screen directly, even
   over a locked screen: red header, alert title/hazard/severity/instructions, battery %, and a
   vibration + tone attempt — no button press, and no need to have had the app open at all. (If
   you'd rather demo the "app already open" path instead, it works exactly the same way and just
   as fast — see "Auto-alert delivery while the app is open" above.)
5. Tap "أنا بخير" or "أحتاج مساعدة" — a confirmation line appears, and either button can
   still be tapped again to change the answer.
6. If you'd rather trigger the check manually (e.g. for debugging, or if the battery is at or
   below 15% and auto-poll is off), the "التحقق من وجود تنبيه" button on the home screen still
   works exactly as before.
7. Back in a PowerShell terminal, `Invoke-RestMethod -Uri "http://127.0.0.1:3000/demo/summary" -Method Get`
   shows the updated counts.

### Backend unit tests

```powershell
cd backend
npm test
```

Covers: health, alert create/get (+ validation), account registration (success, optional
medical fields round-trip through `GET /demo/devices`, optional personal-info fields round-trip
the same way, missing name, too-short password, duplicate name → 409), login (success, wrong
password, unknown name → 401), battery updates (success with a valid token, 401 with a
wrong/missing token, 400 on an out-of-range percentage), SAFE/NEED_HELP responses now requiring
a valid per-account token (401 on a wrong/missing token or an unregistered `deviceId`, with no
summary side effect), changing a response without inflating counts, the UNKNOWN calculation,
the `total = safe + needHelp + unknown` invariant under a mixed population, invalid-response
error paths, reset (clears both the alert and the SQLite accounts table), `GET /demo/devices`
(empty list, UNKNOWN before a response, SAFE after a response, NEED_HELP replacing SAFE without
creating a second account, cleared by reset, and never containing a `token`, `password_hash`,
or `password_salt` field/substring), the national id masking specifically (registering with a
14-character national id and confirming the raw value never appears anywhere in the
`GET /demo/devices` response body — not even the substring `"nationalId"` — while
`maskedNationalId` correctly shows only the last 4 characters, and that an account with no
national id gets `null` rather than a masked empty string), a free-text `medicalNotes` field
round-tripping through `GET /demo/devices` alongside multi-value chronic-conditions/allergies
strings, and the new `POST /demo/account/me` self-info endpoint (returns the caller's own full
profile including the **unmasked** national id given a valid token; 401 on a wrong token; 400 on
a missing `deviceId`/`token`), that `GET /demo/dashboard` serves the page and `GET /` redirects
to it, and the two local branding image routes (`GET /demo/assets/eagle.png` /
`.../hero-bottom.jpg` return the right content-type and a non-empty body; an unknown
`/demo/assets/*` path 404s rather than leaking the filesystem).

Also covers the location/region-targeting feature specifically: `backend/test/geo.test.js` (7
tests) unit-tests the pure `haversineDistanceKm`/`isWithinRadius`/`isValidRegion` helpers in
isolation (same-point ≈0km, a known ~300km Damascus↔Aleppo distance, inside/outside a radius,
and fail-safe `false`/rejection on malformed input rather than throwing — never a crash from bad
coordinates). `backend/test/api.test.js` adds coverage for `POST /demo/location` (success,
round-trips through `GET /demo/devices`, 401 on a wrong/missing token, 400 on an out-of-range
latitude/longitude), `GET /demo/devices/in-region` (returns only the devices inside a given
circle, empty for an empty/out-of-range circle, 400 on invalid query params), `POST /demo/alert`
accepting and storing an optional `targetRegion` (400 on a malformed one), and — most
importantly — the two-tier `GET /demo/alert` semantics: with no `deviceId`, a region-targeted
alert always reports `active:true` (the dashboard must be able to monitor it regardless of
targeting); with `?deviceId=`, it's only `true` for a device whose last-known location falls
inside the circle, `false` for one outside it, and `false` (the safer default) for a device that
never reported a location at all. All 62 tests pass (verified in this repository's build
environment against an in-memory SQLite database — `createApp({dbPath: ':memory:'})` — for full
test isolation, plus a live end-to-end curl-and-Playwright rehearsal of the region-targeting
scenario specifically: three registered devices — one in Damascus, one in Aleppo ~300km away,
one that never reported a location — a 10km circle centered on Damascus correctly previews and
targets only the Damascus device, and the dashboard's region-composer fields render correctly
inside the narrower alert-form column).

### Android unit tests

```powershell
cd android
.\gradlew.bat testDebugUnitTest
```

Covers alert/account-auth/summary/response/device-list/my-account JSON parsing (including Arabic
text and escaped characters, the shared `AccountAuth` shape returned by both register and login,
the fail-safe behavior on a malformed device list, and `MyAccount.fromJson()`/`hasAnyDetails()`
for the home screen's "معلوماتي" card - a full profile including the unmasked national id, an
account with no optional fields reporting nothing to show, and a missing `id` being rejected),
the battery-percentage helper (normal readings, unusable readings return `null` rather than a
guessed number, and the low-power threshold), the two pure auto-poll decisions in
`PollingPolicy.kt` (never auto-poll at/below 15% or on an unknown battery; never relaunch an
alert id already opened), and the pure severity-tier mapping in `SeverityPresentation.kt` used
for the emergency screen's severity pill (Arabic and English keywords, unknown/blank falls back
to neutral). These 38 tests were verified in this
repository's build environment using a standalone Kotlin+JUnit toolchain (the sandbox that
built this project has no Android SDK installed, so the full `gradlew testDebugUnitTest`
command itself was not run here — see Known Limitations). `SplashActivity.kt`,
`HomeActivity.kt`, `EmergencyActivity.kt`, and `AccountActivity.kt` use real Android
framework classes and so cannot be run through that standalone toolchain; all four were
reviewed manually and by `grep` for the specific regressions this project must never
reintroduce (`AppCompatActivity`, any `androidx.*` import, the invalid
`TONE_CDMA_EMERGENCY_RINGBACK_TONE_ON` constant, `WorkManager`/`AlarmManager`/background
`Service`/wake locks/FCM) — none were found. This manual/`grep` review also covers
`AccountActivity.kt`'s national-id/date-of-birth/gender/personal-phone/address fields added in
this revision, including its use of the plain platform `android.app.DatePickerDialog` (no new
dependency; a future birthdate is blocked via `datePicker.maxDate = System.currentTimeMillis()`,
and the month is corrected for `Calendar.MONTH` being zero-indexed when formatting the
`yyyy-MM-dd` string), and the small edit to `SplashActivity.kt` covered below. A full
stub-based compile of `AccountActivity.kt` itself was attempted (stubbing `Activity`, the
`widget` classes, `DatePickerDialog`, `Intent`, `Bundle`, and `R`) but abandoned as impractical —
the stub surface needed kept growing (`setOnClickListener`, `isEnabled`, cross-references to
`HomeActivity`/`DevicePrefs`/`BackgroundTask`) for no real gain over manual review, so it falls
under the same manual/`grep` treatment as the other three Activities. This same review also
covers this revision's UI-polish changes: `AccountActivity.kt`'s blood-type `Spinner` (backed by
`ArrayAdapter`/`R.array.blood_type_options`, with a custom `spinner_selected_item`/
`spinner_dropdown_item` layout pair so it matches the app's own dark theme instead of the system
default) and its `addDynamicRow()`/`collectDynamicValues()` "add another" pattern for chronic
conditions/allergies (each row inflated from `row_dynamic_field.xml`, joined client-side with
"، " into the one string the backend still stores); `HomeActivity.kt`'s new "معلوماتي" card
(`fetchMyInfoIfNeeded()`/`populateMyInfo()`/`addInfoRow()`, rows inflated from
`row_info_field.xml`) and its restyled logout button; and `SplashActivity.kt`'s
`AnimationUtils.loadAnimation()`/`overridePendingTransition()` calls (plain platform `Animation`
resources — `R.anim.splash_reveal`, `fade_in`, `fade_out`, `fade_slide_in` — no new dependency).
`ApiClient.kt` (whose `registerAccount()` now also takes `medicalNotes`, and which gained
`getMyAccount()`) and `DevicePrefs.kt` (which touch `BuildConfig`/`android.content` respectively,
so they're excluded from the framework-free toolchain above) were separately compiled against
small hand-written stubs of those two types to confirm they are free of syntax/type errors. Every
`R.id`/`R.color`/`R.string`/`R.array`/`R.anim`/`R.layout`/`@drawable` reference across all four
Activities and every layout file was cross-checked against the resource XML files to confirm
nothing is unresolved, every XML file under `res/` was confirmed well-formed, and
`EmergencyActivity`'s self-rescheduling tone loop still uses the explicit
`object : Runnable { override fun run() { ...; toneHandler.postDelayed(this, ...) } }` form
(rather than a lambda referencing its own `val` before that reference is guaranteed resolvable)
to remove any doubt about the self-reference being safe.

The location/region-targeting changes added to `HomeActivity.kt` and `ApiClient.kt` this
revision — `hasLocationPermission()`/`ensureLocationPermission()`/`onRequestPermissionsResult()`
(plain `Activity.checkSelfPermission()`/`requestPermissions()`, no `androidx` dependency),
`refreshLocation()` (plain `android.location.LocationManager`, reading whichever of
`GPS_PROVIDER`/`NETWORK_PROVIDER` has the more recent last-known fix, wrapped in a
`SecurityException` catch), `maybeReportLocation()` (mirrors `maybeReportBattery()`'s
guarded/at-most-one-in-flight/only-on-change pattern exactly), and `ApiClient.getActiveAlert()`'s
new required `deviceId` parameter/`postLocation()` — fall under the same manual/`grep` review as
the rest of `HomeActivity.kt`, for the same reason (real `Activity`/`LocationManager` framework
classes, not runnable through the standalone toolchain). The `grep` pass specifically confirmed
no `com.google.android.gms.*`/Play Services import, no `FusedLocationProviderClient`, and no
continuous `requestLocationUpdates()` subscription was introduced — only a one-shot
`getLastKnownLocation()` read per refresh. `AndroidManifest.xml`'s two new `<uses-permission>`
entries (`ACCESS_FINE_LOCATION`/`ACCESS_COARSE_LOCATION`) were included in the XML
well-formedness check above.

The background-delivery feature added in this revision — `AlertPollingService.kt` (new),
`LocationReader.kt`/`BatteryReader.kt` (new, small shared helpers factored out of `HomeActivity`
so the exact permission-check/provider-selection/battery-read logic used by both the foreground
loop and the background service can never quietly drift apart), `HomeActivity.kt`'s service
handoff (`startMonitoringService()`/`stopMonitoringService()`/`ensureRuntimePermissions()`/
`ensureFullScreenIntentPermission()`), and `EmergencyActivity.kt`'s
`showOverLockScreenAndWake()` — falls under the same manual/`grep` review, for the same reason
(`Service`, `NotificationManager`, `LocationManager`, `KeyguardManager`-adjacent window-flag APIs
are all real Android framework classes, not runnable through the standalone toolchain). The
`grep` pass specifically confirmed: no `com.google.firebase.*`/FCM import anywhere in the
project, no `WorkManager`/`AlarmManager` import, and no `requestDismissKeyguard()` call (this
screen shows over the lock screen without forcing an unlock, by design — see the class doc
comment). `AndroidManifest.xml`'s new `<service>` declaration, its `foregroundServiceType`/
`<property>` pair, and the four new `<uses-permission>` entries (`FOREGROUND_SERVICE`,
`FOREGROUND_SERVICE_SPECIAL_USE`, `POST_NOTIFICATIONS`, `USE_FULL_SCREEN_INTENT`) were included
in the same XML well-formedness check above. This service, like the other four framework classes,
could not be exercised against a real device/emulator in the sandbox that produced this archive —
see "Known demo limitations" below for what that means in practice and what to verify on the
actual demo phone.

---

## Error handling

The app never collapses every failure into a generic "check your connection" message. It
distinguishes:

- **تعذر الوصول إلى الخادم** — could not reach the server at all (network/timeout).
- **الخادم أعاد خطأ &lt;code&gt;** — the server responded with an HTTP error status.
- **استجابة الخادم غير صالحة** — the server responded, but the body wasn't valid/expected JSON.

No credentials, tokens, or request bodies are ever written to the Android log or shown in the
UI.

---

## Known demo limitations

- **The single active alert is still in-memory only.** Restarting the backend process loses
  whichever alert is active. Accounts, medical info, and battery readings are **not** lost on a
  plain restart (SQLite-backed — see "Accounts, login, and medical info" above); use
  `POST /demo/reset` if you specifically want to wipe accounts too, between demo rehearsals.
- **No authentication on the operator dashboard, by explicit choice.** Anyone who can reach the
  backend's port can open it, create alerts, and see every account's real name, status, battery
  %, and medical/emergency info. Fine for a trusted local/USB demo, unacceptable beyond that —
  no fake login was added to the dashboard, on purpose (see "Security notice" above). The
  Android app's accounts ARE real (hashed passwords, checked tokens), but this is still not a
  production-grade auth system: no password reset, no login rate limiting, no session expiry.
- **Single active alert.** Creating a new alert replaces the previous one; there's no alert
  history or multi-alert support. The dashboard's "current alert" card always reflects
  whichever one is currently active.
- **Resetting from the dashboard now requires the phone to log in again — it no longer
  silently re-registers.** `POST /demo/reset` (via the dashboard's confirmation-gated button or
  PowerShell) clears every account server-side (including medical info and battery history),
  and the phone has no push notification telling it that happened. `HomeActivity` checks its
  stored account id against `GET /demo/devices` every time the home screen resumes
  (`verifyDeviceStillRegistered()`), and if it's no longer known, clears the phone's local
  account state and sends the user to the account screen to log in or register again — it
  deliberately does **not** auto-recreate the account, because it never holds the plaintext
  password after login/registration and doing so silently would mean fabricating a new
  identity for the same person. This is a behavior change from earlier revisions of this
  project (which used to auto-re-register a fresh anonymous device on reset); the check itself
  is unchanged and still fails safe (assume still-registered rather than force a spurious
  logout) if that one network check happens to fail transiently.
- **Android build was not executed in the environment that produced this archive** — there is
  no Android SDK installed there. The Kotlin sources were verified to compile cleanly and
  pass all 38 unit tests using a standalone Kotlin compiler + JUnit runner (bypassing the
  Android Gradle Plugin, which needs the SDK). The Gradle wrapper itself (`gradlew`,
  `gradlew.bat`, `gradle-wrapper.jar`) is genuine — generated from a real local Gradle 8.14.3
  installation — and was confirmed to launch correctly and reach the point of downloading the
  real Gradle distribution (blocked only by that sandbox's network policy, not a defect in the
  project). The full `gradlew assembleDebug` / `gradlew testDebugUnitTest` build needs to run
  on a machine with the Android SDK — i.e., the Windows demo machine described above.
- **ToneGenerator/vibration are best-effort, but now persistent.** Some phones, emulators, or
  muted/DND states may not produce sound; the visual red emergency screen is the primary,
  unconditional signal. The repeating tone/vibration loop starts once in `onCreate()` and stops
  immediately on a SAFE/NEED_HELP tap or when the screen is left (see "Premium UI + persistent
  alarm" above) — it never bypasses Do Not Disturb and never requests a privileged permission.
  The tone constant is `ToneGenerator.TONE_CDMA_ALERT_CALL_GUARD` — a real on-device compile
  confirmed `TONE_CDMA_EMERGENCY_RINGBACK_TONE_ON` does not exist on the actual SDK; do not
  reintroduce it.
- **Auto-polling costs a little battery** (a tiny HTTP request every ~2 seconds) whether the app
  is open (the home screen's own loop) or not (`AlertPollingService` — see "Sudden, always-on
  alert delivery" above) — expected and accepted for a life-safety alert feature; the foreground
  loop specifically still stops the instant the battery drops to 15%, to protect what's left of
  the battery for actually responding to an alert.
- **Location is last-known and permission-gated — it can be stale, absent, or denied, and that is
  by design.** `getLastKnownLocation()` returns whatever fix the device already has cached; it
  does not force a fresh GPS/network fix, so a device that has never gotten one (a fresh emulator
  with no location set, or a phone with location services off) will simply never report a
  location, and a device that hasn't been read from in a while may report a slightly out-of-date
  position. Declining the permission prompt has the same effect: no location is ever reported for
  that device. In every one of these cases the device is treated as outside every region-targeted
  alert — the explicit, safer-default behavior chosen for this feature — while it still receives
  any all-devices (non-targeted) alert normally.
- **Background alert delivery has real, OS-level limits that no app can fully engineer around.**
  `AlertPollingService` survives the home screen being backgrounded, the phone being locked, and
  even the process being killed under memory pressure (`START_STICKY` restarts it) — but it does
  **not** survive the user explicitly force-stopping the app from Android's Settings (the OS
  will not let *any* app restart itself after that, by design), and it does **not** restart itself
  after a full device reboot (this project intentionally did not add a boot-completed receiver +
  auto-start, since that reaches beyond "works without the app open" into "runs before the user
  has ever opened it this boot" — if that's needed too, it's a small, separate addition). Some
  OEMs' aggressive battery managers (certain Xiaomi/Huawei/Oppo skins, for example) kill
  background services more eagerly than stock Android regardless of `START_STICKY`; if a demo
  phone shows this, the OEM's own "no restrictions"/"auto-start" allowlist setting for this app is
  the fix, not something this codebase can control. And on Android 14 specifically, the alert's
  full-screen wake-the-lock-screen behavior additionally depends on the user having granted the
  one-time "Full screen intents" permission (see "Sudden, always-on alert delivery" above for how
  this project proactively prompts for it) — without that grant, the alert still arrives and still
  makes noise, it just cannot force a locked screen to wake, so verify this setting specifically
  before a demo on an Android 14 device.
- **`android:allowBackup="false"` and no ProGuard/R8 tuning** — irrelevant for a demo APK
  installed directly via `adb install`, but note it's not release-hardened.
