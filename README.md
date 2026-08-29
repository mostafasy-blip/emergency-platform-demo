# emergency-platform-fast-demo

**DISPOSABLE demo project. Not the production platform. Delete after the presentation.**

This is a completely separate, isolated project built for a time-boxed demo. It does not
touch, import from, or depend on `emergency-platform-phase1`, `emergency-platform-phase2`,
the formal `docs/01`-`docs/10`, or any production architecture decisions. Nothing here should
ever be merged into or reused by the production codebase as-is — it is optimized for
reliability and speed of a live demo, not for production correctness, security, or scale.

## What this demonstrates

1. A Node.js backend starts on a Windows laptop, in-memory only, no database, no auth.
2. A small Kotlin Android app installed on a real Android phone (connected by USB).
3. The phone's home screen shows an Arabic-first "system ready" status, battery %, and a
   manual "check for alert" button.
4. An operator opens the **operator dashboard** in a browser
   (`http://127.0.0.1:3000/demo/dashboard`) and creates one active emergency alert from a small
   Arabic form — no PowerShell required during the presentation, though the PowerShell path
   below still works too. **Without touching the phone**, the app notices the new alert
   automatically within ~2 seconds (see "Auto-alert delivery" below) and opens the emergency
   screen on its own.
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

## Security notice (read this before showing this to anyone)

This backend — **including the operator dashboard** — has **no authentication, no
authorization, and no rate limiting**, on purpose, because this is a disposable demo meant to
be built in under two days and thrown away afterward. Anyone who can reach the backend's port
can open the dashboard, create alerts, register devices, and submit responses. Device "tokens"
returned by `/demo/device/register` are random strings for demo flavor only; no endpoint ever
checks them, and `/demo/devices` never returns them. No secrets, passwords, or tokens are
hard-coded, logged, or embedded anywhere in this project, and none were added to make the
dashboard look more "real" — there is no fake login. Do not expose this backend beyond a
trusted local network. **The dashboard is a demo convenience, not production architecture**: a
real operations platform needs authenticated operator roles, audit logging, and durable
storage, none of which exist here.

---

## Project layout

```
emergency-platform-fast-demo/
  backend/     Node.js, zero runtime dependencies, in-memory Express-free HTTP server
               (backend/assets/ holds the two small local branding images it serves)
  android/     Kotlin Android app, plain android.app.Activity (no AppCompat), no OkHttp
               (drawable-nodpi/ holds the splash + emblem images)
  README.md    This file
```

## Architecture choices, and why

- **Backend has zero npm dependencies.** It's built directly on Node's built-in `http`
  module. No Express, no database driver, nothing to `npm install` from the network right
  before a demo. `npm install` still works (and is part of the documented flow below) — it
  just has nothing to fetch.
- **In-memory only.** Restarting the backend wipes all state. That's intentional for a
  disposable demo; use `POST /demo/reset` to clear state without restarting the process.
- **Android app avoids AppCompat, OkHttp, Gson/Moshi, and coroutines.** It uses plain
  `android.app.Activity`, `java.net.HttpURLConnection`, and a small hand-written ~200-line
  JSON parser (`SimpleJson.kt`). This is fewer Maven artifacts that have to resolve on a
  possibly-constrained Windows build machine, and it makes the JSON/model parsing logic
  directly unit-testable on a plain JVM (no Robolectric needed).
- **Foreground-only polling, no GPS, no FCM, no background work.** The home screen checks
  `GET /demo/alert` automatically every ~2 seconds, but only while it is visible (started in
  `onResume()`, stopped in `onPause()`) — see "Auto-alert delivery" below. There is no
  background service, no `WorkManager`, no `AlarmManager`, no wake lock, and no location
  access anywhere in the app.

---

## Auto-alert delivery (no button press needed)

The home screen (`HomeActivity`) automatically checks `GET /demo/alert` every ~2 seconds
while it is on screen, using a plain `Handler`/`Runnable` loop — no `WorkManager`, no
`AlarmManager`, no background service, no wake lock, no FCM:

- **Starts** in `onResume()`, once the device is registered and the battery reading is known
  and above 15%.
- **Stops** unconditionally in `onPause()`, and also the moment an alert is found.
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

## Premium UI + persistent alarm

Both the phone app and the operator dashboard were redesigned for a polished, presentation-
ready look — still plain Android XML views (no new UI framework/library) and plain HTML/CSS/JS
(no CDN, no React/Vue) respectively:

- **Home screen** — a clear header with a connection dot, a large "النظام جاهز" status card, a
  battery card with a large percentage, a progress bar, and a low-power banner, an auto-alert
  status card explaining that alerts appear automatically, and the manual check button
  restyled as a clearly secondary, outlined fallback action.
- **Emergency screen** — a full-width red header, a large alert title, a colored severity pill
  (`alertSeverityBadge`, tinted at runtime from `severityCritical`/`errorRed`/`warningOrange`/
  `severityNeutral` — see `SeverityPresentation.kt` below), separate hazard and instructions
  cards, and two large, always-reachable SAFE/NEED_HELP buttons pinned in a fixed bottom bar so
  the screen is usable one-handed.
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
  the app's real launcher-of-record) shows a single local full-bleed image for about 1.3 seconds
  before handing off to `HomeActivity` via one `Handler.postDelayed()` call, with the callback
  removed in `onDestroy()` so it can never fire after the screen is gone. No splash-screen
  library, no heavy dependency.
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
- **Emergency screen stays logo-free on purpose** — the red alert screen is the one place the
  eagle mark is deliberately *not* shown, so nothing competes with the alert itself for
  attention (the mark's own background doesn't match the red header either).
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

## Backend endpoints

| Method | Path                          | Purpose                                                    |
|--------|-------------------------------|-------------------------------------------------------------|
| GET    | `/`                           | Redirects (302) to `/demo/dashboard`                        |
| GET    | `/demo/dashboard`             | The operator dashboard (self-contained HTML/CSS/JS)          |
| GET    | `/demo/assets/eagle.png`      | Local emblem image used by the dashboard (no external CDN)   |
| GET    | `/demo/assets/hero-bottom.jpg`| Local decorative sidebar background image                    |
| GET    | `/health`                     | Liveness + basic counts                                     |
| POST   | `/demo/reset`                 | Clears the alert and all registered devices                 |
| POST   | `/demo/alert`                 | Creates/replaces the one active alert                       |
| GET    | `/demo/alert`                 | `{active:false}` or `{active:true, alert:{...}}`             |
| POST   | `/demo/device/register`       | Registers a device, returns `deviceId` + `token`             |
| POST   | `/demo/response`              | Records SAFE or NEED_HELP for a `deviceId`                   |
| GET    | `/demo/summary`               | `{total, safe, needHelp, unknown}`                           |
| GET    | `/demo/devices`               | `{devices:[{id, status, updatedAt}, ...]}` — no token, ever   |

Alert fields (all required strings): `title`, `hazardType`, `severity`, `instructions`.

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
  and instructions whenever an alert is active; a calm "لا يوجد تنبيه نشط" banner otherwise.
- **KPI cards** — four large cards for إجمالي الأجهزة (total), بخير (SAFE, green), يحتاج مساعدة
  (NEED_HELP, red), لم يستجب (UNKNOWN, orange) — with a small live check that
  `total = safe + needHelp + unknown`.
- **Device status table** — a search box (filters the already-fetched real device list
  client-side, by id substring), a short id, a colored SAFE/NEED_HELP/UNKNOWN badge with a
  left-edge red accent stripe on any NEED_HELP row so it's never missed, and the last update
  time for every registered device.
- **"إرسال التنبيه" form** — title/hazard/severity/instructions fields that `POST /demo/alert`
  directly from the browser. No PowerShell needed during the presentation.
- **"إعادة ضبط الديمو" button** — lives in the sidebar's own visually separated danger zone.
  Asks for confirmation (a plain browser `confirm()` dialog, intentionally simple), then calls
  `POST /demo/reset`, clearing the alert, all registered devices, and all responses. **After a
  reset, the Android app's stored device id is gone server-side** — it will silently re-register
  itself the next time its home screen resumes (see `HomeActivity.ensureDeviceRegistered()`), so
  just reopen/foreground the app on the phone after resetting from the dashboard.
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

Open a terminal (PowerShell) in `emergency-platform-fast-demo/backend`:

```powershell
npm install
npm test
npm run dev
```

`npm install` has nothing to download (zero dependencies) — it should finish instantly.
`npm test` runs the backend's automated test suite (24 tests). `npm run dev` starts the
server on `http://0.0.0.0:3000`, prints a startup banner, and prints the dashboard URL.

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

1. Open the app on the phone. A ~1.3-second branded launch screen appears first (`SplashActivity`),
   then the home screen shows "النظام جاهز", battery %, device registration status, and
   "الاستماع للتنبيهات مفعل" once auto-polling is active (battery above 15% and device
   registered).
2. **Do not touch the phone.** From the second PowerShell terminal, run the
   `POST /demo/alert` command from step 2 above.
3. Within ~2 seconds, the phone automatically opens the emergency screen on its own: red
   header, alert title/hazard/severity/instructions, battery %, and a vibration + tone
   attempt — no button press involved.
4. Tap "أنا بخير" or "أحتاج مساعدة" — a confirmation line appears, and either button can
   still be tapped again to change the answer.
5. If you'd rather trigger the check manually (e.g. for debugging, or if the battery is at or
   below 15% and auto-poll is off), the "التحقق من وجود تنبيه" button on the home screen still
   works exactly as before.
5. Back in a PowerShell terminal, `Invoke-RestMethod -Uri "http://127.0.0.1:3000/demo/summary" -Method Get`
   shows the updated counts.

### Backend unit tests

```powershell
cd backend
npm test
```

Covers: health, alert create/get (+ validation), device registration, SAFE, NEED_HELP,
changing a response without inflating counts, the UNKNOWN calculation, the
`total = safe + needHelp + unknown` invariant under a mixed population, unregistered-device
and invalid-response error paths, reset, `GET /demo/devices` (empty list, UNKNOWN before a
response, SAFE after a response, NEED_HELP replacing SAFE without creating a second device,
cleared by reset, and never containing a `token` field), that `GET /demo/dashboard` serves the
page and `GET /` redirects to it, and the two local branding image routes
(`GET /demo/assets/eagle.png` / `.../hero-bottom.jpg` return the right content-type and a
non-empty body; an unknown `/demo/assets/*` path 404s rather than leaking the filesystem). All
24 tests pass (verified in this repository's build environment, including a live end-to-end
curl rehearsal of the dashboard scenario: register → UNKNOWN → SAFE → NEED_HELP → summary
invariant holds throughout, plus a headless-Chromium screenshot pass of the redesigned
dashboard at both its expanded and collapsed-sidebar states).

### Android unit tests

```powershell
cd android
.\gradlew.bat testDebugUnitTest
```

Covers alert/registration/summary/response/device-list JSON parsing (including Arabic text and
escaped characters, and the fail-safe behavior on a malformed device list), the
battery-percentage helper (normal readings, unusable readings return `null` rather than a
guessed number, and the low-power threshold), the two pure auto-poll decisions in
`PollingPolicy.kt` (never auto-poll at/below 15% or on an unknown battery; never relaunch an
alert id already opened), and the pure severity-tier mapping in `SeverityPresentation.kt` used
for the emergency screen's severity pill (Arabic and English keywords, unknown/blank falls back
to neutral). These 34 tests were verified in this repository's build environment using a
standalone Kotlin+JUnit toolchain (the sandbox that built this project has no Android SDK
installed, so the full `gradlew testDebugUnitTest` command itself was not run here — see Known
Limitations). `SplashActivity.kt`, `HomeActivity.kt`, and `EmergencyActivity.kt` use real
Android framework classes and so cannot be run through that standalone toolchain; all three
were reviewed manually and by `grep` for the specific regressions this project must never
reintroduce (`AppCompatActivity`, any `androidx.*` import, the invalid
`TONE_CDMA_EMERGENCY_RINGBACK_TONE_ON` constant, `WorkManager`/`AlarmManager`/background
`Service`/wake locks/FCM) — none were found. Every `R.id`/`R.color`/`R.string`/`R.layout`/
`@drawable` reference across all three Activities was cross-checked against the layout/resource
XML files to confirm nothing is unresolved, every XML file under `res/` was confirmed
well-formed, and `EmergencyActivity`'s self-rescheduling tone loop uses the explicit
`object : Runnable { override fun run() { ...; toneHandler.postDelayed(this, ...) } }` form
(rather than a lambda referencing its own `val` before that reference is guaranteed resolvable)
to remove any doubt about the self-reference being safe.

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

- **In-memory only.** Restarting the backend process loses all alerts/devices/responses.
  Use `POST /demo/reset` between demo runs instead of restarting, if you want a clean slate
  without a restart; restart is also fine, it just clears everything too.
- **No authentication anywhere, dashboard included.** Anyone who can reach the backend's port
  can open the operator dashboard, create alerts, register devices, and submit responses. Fine
  for a local/USB demo, unacceptable beyond that — no fake login was added, on purpose. A real
  operations platform needs authenticated operator roles and durable storage.
- **Single active alert.** Creating a new alert replaces the previous one; there's no alert
  history or multi-alert support. The dashboard's "current alert" card always reflects
  whichever one is currently active.
- **Resetting from the dashboard re-registers the phone automatically.** `POST /demo/reset`
  (via the dashboard's confirmation-gated button or PowerShell) clears all registered devices
  server-side, and the phone has no push notification telling it that happened. To handle this
  reliably, `HomeActivity` no longer just trusts its stored device id: every time its home
  screen resumes, it checks the id against `GET /demo/devices` (`verifyDeviceStillRegistered()`
  in `HomeActivity.kt`) and silently registers a fresh one if the old id is no longer known to
  the backend — without ever double-registering (and inflating the device count) when the
  stored id is still good, and without retrying if that one check happens to fail over the
  network (fail-safe: assume still-registered rather than force a spurious re-register). In
  practice: after resetting from the dashboard, just bring the app to the foreground (or
  reopen it) before the next alert — it re-registers on its own and reappears in the
  dashboard's device table as UNKNOWN.
- **Android build was not executed in the environment that produced this archive** — there is
  no Android SDK installed there. The Kotlin sources were verified to compile cleanly and
  pass all 34 unit tests using a standalone Kotlin compiler + JUnit runner (bypassing the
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
- **Auto-polling costs a little battery while the home screen is open** (a tiny HTTP request
  every ~2 seconds, foreground-only) — expected and accepted for a live demo; it stops the
  instant the screen is backgrounded or the battery drops to 15%.
- **`android:allowBackup="false"` and no ProGuard/R8 tuning** — irrelevant for a demo APK
  installed directly via `adb install`, but note it's not release-hardened.
