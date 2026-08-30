'use strict';

/**
 * The operator dashboard: one self-contained HTML page (inline CSS + vanilla
 * JS, no build step, no external CDN, no framework) served directly by the
 * zero-dependency backend at GET /demo/dashboard.
 *
 * It only talks to endpoints that already exist for the Android app
 * (GET /demo/alert, GET /demo/summary, POST /demo/alert, POST /demo/reset)
 * plus the endpoints added for the dashboard/accounts feature (GET
 * /demo/devices, and the two local branding images at GET /demo/assets/*).
 * It never sees or displays a device token, password hash, or password
 * salt - see the dedicated backend test asserting that.
 *
 * Sidebar navigation only lists sections that are real and wired to live
 * data (لوحة التحكم / التنبيهات الفورية / الأجهزة المسجلة, all anchors
 * within this one page) - there is no fake "reports"/"settings"/"logs"
 * module here, on purpose, because none of that exists on the backend.
 *
 * The device table now shows each account's real name and last-known
 * battery percentage (both durable, from SQLite - see db.js), and a
 * per-row "show details" toggle reveals the real medical/emergency fields
 * a citizen chose to provide at signup (blood type, chronic conditions,
 * allergies, emergency contact, a free-text medical-notes field) plus
 * personal-info fields (date of birth, gender, personal phone, address) -
 * collapsed by default so the table
 * stays scannable, but hidden behind nothing more than a client-side
 * toggle. The one field that is NOT shown in full is the national id: only
 * `maskedNationalId` (last 4 characters, e.g. "****0123") ever reaches this
 * page - the backend never sends the full value to the browser at all (see
 * db.js maskNationalId()), since a government identity number is a real
 * identity-theft risk in a way the other fields are not.
 *
 * DEMO ONLY: this page has no login and no access control, exactly like the
 * rest of this backend. Since accounts can now include real names and real
 * medical information, that absence of a login matters more than it used
 * to - see the README security notice for the full explanation.
 *
 * REGION-TARGETED ALERTS: the alert-composer form has an optional
 * "استهداف منطقة جغرافية فقط" checkbox that reveals a plain center
 * latitude/longitude + radius (km) circle - no embedded map/tiles, so this
 * page stays fully usable with no internet access (the one exception is the
 * per-device "فتح في الخريطة" link, an outbound Google Maps link the
 * operator can click - nothing is ever fetched automatically). A
 * "معاينة الأجهزة ضمن هذا النطاق" button calls GET /demo/devices/in-region
 * to show which currently-registered devices would actually receive the
 * alert *before* it's sent. The active-alert banner always shows whether
 * the current alert is regional or global (GET /demo/alert with no
 * deviceId always reports any active alert, regardless of targeting - only
 * a phone's own deviceId-scoped request is filtered by region).
 */

const DASHBOARD_HTML = `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>مركز عمليات الطوارئ - عرض تجريبي</title>
<style>
  :root {
    --bg-deep: #0A1526;
    --surface: #122036;
    --surface-2: #182B47;
    --surface-3: #1E3252;
    --border: #26385A;
    --border-soft: #1C2C48;
    --gold: #C9A94F;
    --gold-bright: #E8CD85;
    --text: #F4F6FA;
    --muted: #93A5C7;
    --muted-dim: #6C80A6;
    --green: #22C55E;
    --red: #E4433A;
    --red-dark: #7F1D1D;
    --orange: #F59E0B;
    --shadow: 0 12px 32px rgba(2,6,16,0.45);
  }
  * { box-sizing: border-box; }
  html, body { height: 100%; }
  body {
    margin: 0;
    background: var(--bg-deep);
    color: var(--text);
    font-family: "Segoe UI", Tahoma, Arial, sans-serif;
    line-height: 1.5;
  }
  button, input, select, textarea { font-family: inherit; }
  img { display: block; }

  /* ================= App shell (sidebar left, content right) ============= */
  .app-shell {
    display: flex;
    direction: ltr;
    min-height: 100vh;
  }

  /* ---------- Sidebar ---------- */
  .sidebar {
    direction: rtl;
    width: 292px;
    flex-shrink: 0;
    background: linear-gradient(180deg, var(--surface) 0%, #0D1A2E 100%);
    border-left: 1px solid var(--border-soft);
    padding: 26px 22px 22px;
    display: flex;
    flex-direction: column;
    position: sticky;
    top: 0;
    height: 100vh;
    overflow-y: auto;
    transition: width 0.22s ease, padding 0.22s ease;
  }
  .sidebar.collapsed { width: 88px; padding: 26px 14px; }
  .sidebar.collapsed .hide-on-collapse { display: none !important; }
  .sidebar.collapsed .brand-eagle { margin: 0 auto; }
  .sidebar.collapsed .nav-item { justify-content: center; }

  .sidebar-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 20px;
  }
  .toggle-btn {
    background: var(--surface-2);
    border: 1px solid var(--border);
    color: var(--muted);
    width: 34px;
    height: 34px;
    border-radius: 9px;
    cursor: pointer;
    font-size: 15px;
    flex-shrink: 0;
  }
  .toggle-btn:hover { color: var(--gold-bright); border-color: var(--gold); }

  .brand { text-align: center; margin-bottom: 26px; }
  .brand-eagle { width: 64px; height: auto; margin: 0 auto 12px; filter: drop-shadow(0 4px 10px rgba(201,169,79,0.25)); }
  .brand h1 { font-size: 16.5px; margin: 0 0 6px; color: var(--text); letter-spacing: -0.01em; }
  .brand p { font-size: 11.5px; color: var(--muted-dim); margin: 0; line-height: 1.5; }

  .nav { display: flex; flex-direction: column; gap: 4px; margin-bottom: 20px; }
  .nav-item {
    display: flex;
    align-items: center;
    gap: 12px;
    width: 100%;
    text-align: right;
    background: transparent;
    border: 1px solid transparent;
    color: var(--muted);
    padding: 12px 14px;
    border-radius: 10px;
    font-size: 14px;
    font-weight: 600;
    cursor: pointer;
  }
  .nav-item .icon { font-size: 16px; width: 20px; text-align: center; flex-shrink: 0; }
  .nav-item:hover { background: var(--surface-2); color: var(--text); }
  .nav-item.active {
    background: var(--surface-3);
    border-color: var(--border);
    color: var(--gold-bright);
  }

  .sidebar-spacer { flex: 1; }

  .sidebar-status-dot-only { display: none; justify-content: center; padding: 10px 0; }
  .sidebar.collapsed .hide-when-expanded { display: flex; }

  .sidebar-status-card {
    position: relative;
    border-radius: 14px;
    overflow: hidden;
    border: 1px solid var(--border);
    margin-bottom: 16px;
    min-height: 108px;
    display: flex;
    flex-direction: column;
    justify-content: flex-end;
    padding: 14px 16px;
  }
  .sidebar-status-card .bg-photo {
    position: absolute;
    inset: 0;
    background-size: cover;
    background-position: center 30%;
    opacity: 0.55;
  }
  .sidebar-status-card .bg-overlay {
    position: absolute;
    inset: 0;
    background: linear-gradient(180deg, rgba(10,21,38,0.35) 0%, rgba(10,21,38,0.92) 100%);
  }
  .sidebar-status-card .content { position: relative; z-index: 1; }
  .sidebar-status-pill {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    font-size: 12px;
    font-weight: 700;
    margin-bottom: 8px;
  }
  .status-dot { width: 9px; height: 9px; border-radius: 50%; background: var(--muted-dim); flex-shrink: 0; }
  .status-dot.ok { background: var(--green); box-shadow: 0 0 0 4px rgba(34,197,94,0.18); }
  .status-dot.bad { background: var(--red); box-shadow: 0 0 0 4px rgba(228,67,58,0.18); }
  .sidebar-clock { font-size: 20px; font-weight: 700; font-variant-numeric: tabular-nums; color: var(--text); }
  .sidebar-date { font-size: 11.5px; color: var(--muted); margin-top: 2px; }

  .danger-label {
    font-size: 11px;
    color: var(--muted-dim);
    text-transform: uppercase;
    letter-spacing: 0.03em;
    margin: 4px 0 8px;
  }
  .btn-reset-sidebar {
    width: 100%;
    padding: 12px 14px;
    border-radius: 10px;
    background: transparent;
    border: 1.5px solid var(--red);
    color: var(--red);
    font-size: 13.5px;
    font-weight: 700;
    cursor: pointer;
  }
  .btn-reset-sidebar:hover { background: rgba(228,67,58,0.12); }

  /* ---------- Main content ---------- */
  .main {
    direction: rtl;
    flex: 1;
    min-width: 0;
    padding: 26px clamp(16px, 3vw, 40px) 60px;
  }

  .topbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 16px;
    margin-bottom: 22px;
  }
  .topbar h2 { font-size: 22px; margin: 0 0 4px; }
  .topbar .subtitle { font-size: 13.5px; color: var(--muted); margin: 0; }
  .topbar-time { text-align: right; }
  .topbar-time .label { display: block; font-size: 11.5px; color: var(--muted-dim); margin-bottom: 2px; }
  .topbar-time .clock { font-size: 22px; font-weight: 700; font-variant-numeric: tabular-nums; color: var(--gold-bright); }
  .topbar-time .date { font-size: 12px; color: var(--muted); }

  /* ---------- KPI cards ---------- */
  .kpi-row {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 16px;
    margin-bottom: 22px;
  }
  @media (max-width: 900px) {
    .kpi-row { grid-template-columns: repeat(2, 1fr); }
  }
  .kpi-card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-top: 3px solid var(--muted-dim);
    border-radius: 14px;
    box-shadow: var(--shadow);
    padding: 20px 20px 18px;
    text-align: center;
  }
  .kpi-card.total { border-top-color: var(--gold); }
  .kpi-card.safe { border-top-color: var(--green); }
  .kpi-card.need-help { border-top-color: var(--red); }
  .kpi-card.unknown { border-top-color: var(--orange); }
  .kpi-card .num { display: block; font-size: 38px; font-weight: 800; letter-spacing: -0.02em; }
  .kpi-card.total .num { color: var(--gold-bright); }
  .kpi-card.safe .num { color: var(--green); }
  .kpi-card.need-help .num { color: var(--red); }
  .kpi-card.unknown .num { color: var(--orange); }
  .kpi-card .label { font-size: 13px; color: var(--muted); font-weight: 600; }
  .invariant-note { text-align: center; font-size: 12.5px; color: var(--muted); margin: -8px 0 22px; }
  .invariant-note.ok { color: var(--green); }
  .invariant-note.bad { color: var(--red); font-weight: bold; }

  /* ---------- Active alert banner ---------- */
  .active-alert-banner {
    display: none;
    background: linear-gradient(135deg, #B3261E 0%, var(--red-dark) 100%);
    border: 1px solid #FF6B60;
    color: #fff;
    border-radius: 16px;
    padding: 24px 28px;
    margin-bottom: 22px;
    box-shadow: 0 14px 34px rgba(127,29,29,0.4);
  }
  .active-alert-banner.showing { display: block; }
  .active-alert-banner .eyebrow {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-size: 13px;
    font-weight: 700;
    background: rgba(255,255,255,0.16);
    padding: 5px 14px;
    border-radius: 999px;
    margin-bottom: 14px;
  }
  .active-alert-banner h3 { margin: 0 0 16px; font-size: 24px; }
  .active-alert-fields { display: grid; grid-template-columns: repeat(3, 1fr); gap: 18px; margin-bottom: 14px; }
  @media (max-width: 760px) { .active-alert-fields { grid-template-columns: 1fr; } }
  .active-alert-fields .label { display: block; font-size: 11.5px; text-transform: uppercase; letter-spacing: 0.04em; opacity: 0.82; margin-bottom: 4px; }
  .active-alert-fields .value { font-size: 15.5px; font-weight: 700; }
  .active-alert-instructions { background: rgba(255,255,255,0.14); border-radius: 10px; padding: 14px 16px; font-size: 15px; line-height: 1.6; }

  .no-alert-banner {
    display: flex;
    align-items: center;
    gap: 12px;
    background: var(--surface);
    border: 1px dashed var(--border);
    border-radius: 16px;
    padding: 18px 24px;
    margin-bottom: 22px;
    color: var(--muted);
    font-size: 14px;
    font-weight: 600;
  }

  /* ---------- Layout grid ---------- */
  .grid { display: grid; grid-template-columns: 1.3fr 1fr; gap: 18px; align-items: start; }
  @media (max-width: 980px) { .grid { grid-template-columns: 1fr; } }

  .card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 16px;
    box-shadow: var(--shadow);
    padding: 22px;
    margin-bottom: 18px;
    scroll-margin-top: 20px;
  }
  .card-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 4px; }
  .card h3 { margin: 0; font-size: 16.5px; }
  .card .card-sub { margin: 0 0 16px; font-size: 12.5px; color: var(--muted); }

  .search-input {
    padding: 8px 12px;
    border-radius: 8px;
    border: 1px solid var(--border);
    background: var(--surface-2);
    color: var(--text);
    font-size: 13px;
    width: 180px;
  }
  .search-input::placeholder { color: var(--muted-dim); }

  /* ---------- Device table ---------- */
  table { width: 100%; border-collapse: collapse; font-size: 14px; }
  th, td { text-align: right; padding: 13px 10px; border-bottom: 1px solid var(--border-soft); }
  th { color: var(--muted-dim); font-weight: 600; font-size: 11.5px; text-transform: uppercase; letter-spacing: 0.02em; }
  tbody tr:last-child td { border-bottom: none; }
  tbody tr.need-help-row { background: rgba(228,67,58,0.14); }
  tbody tr.need-help-row td:first-child { border-right: 4px solid var(--red); }
  .badge { display: inline-block; padding: 5px 13px; border-radius: 999px; color: #0A1526; font-size: 12px; font-weight: 700; }
  .badge.safe { background: var(--green); }
  .badge.need-help { background: var(--red); color: #fff; }
  .badge.unknown { background: var(--orange); }
  .empty-row td { color: var(--muted); text-align: center; padding: 24px; }
  .device-id { font-family: "Consolas", monospace; color: var(--muted); font-size: 12.5px; }
  .device-name { font-weight: 700; color: var(--text); }

  .battery-cell { display: flex; align-items: center; gap: 8px; white-space: nowrap; }
  .battery-pct { font-variant-numeric: tabular-nums; font-weight: 700; font-size: 13px; }
  .battery-bar { width: 46px; height: 8px; border-radius: 5px; background: var(--surface-3); border: 1px solid var(--border); overflow: hidden; flex-shrink: 0; }
  .battery-bar > span { display: block; height: 100%; border-radius: 5px 0 0 5px; }
  .battery-ok > span { background: var(--green); }
  .battery-low > span { background: var(--orange); }
  .battery-critical > span { background: var(--red); }
  .battery-unknown { color: var(--muted-dim); font-size: 12.5px; }

  .details-toggle {
    background: var(--surface-2);
    border: 1px solid var(--border);
    color: var(--muted);
    border-radius: 8px;
    padding: 6px 12px;
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
    white-space: nowrap;
  }
  .details-toggle:hover { color: var(--gold-bright); border-color: var(--gold); }

  tr.details-row td {
    background: var(--surface-2);
    padding: 16px 18px;
  }
  .medical-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
    gap: 12px;
  }
  .medical-field .label { display: block; font-size: 11px; color: var(--muted-dim); text-transform: uppercase; letter-spacing: 0.03em; margin-bottom: 3px; }
  .medical-field .value { font-size: 13.5px; color: var(--text); }
  .medical-field .value.empty { color: var(--muted-dim); font-style: italic; }
  .medical-field.emergency-contact .value { color: var(--gold-bright); font-weight: 700; }
  /* direction:ltr is required here, not just style: in the page's RTL
     context, the bidi algorithm was reordering "****0123" to display as
     "0123****" (digits are weak-LTR, so they swap past the leading neutral
     asterisks) - forcing ltr keeps the masked value visually in the exact
     order maskNationalId() returns it. */
  .medical-field.national-id .value { font-family: "Consolas", monospace; letter-spacing: 0.05em; direction: ltr; unicode-bidi: embed; text-align: right; }
  .medical-field.medical-notes { grid-column: 1 / -1; }
  .medical-field.medical-notes .value { line-height: 1.6; white-space: pre-wrap; }
  .map-link { color: var(--gold-bright); text-decoration: none; font-weight: 700; font-size: 12.5px; }
  .map-link:hover { text-decoration: underline; }

  .details-section-label {
    font-size: 11.5px;
    font-weight: 700;
    color: var(--gold);
    text-transform: uppercase;
    letter-spacing: 0.03em;
    margin: 0 0 10px;
  }
  .details-section-label.second { margin-top: 18px; padding-top: 16px; border-top: 1px solid var(--border-soft); }

  /* ---------- Alert control form ---------- */
  form .field { margin-bottom: 15px; display: flex; flex-direction: column; gap: 6px; }
  form label { font-size: 12.5px; color: var(--muted); font-weight: 600; }
  form input, form select, form textarea {
    padding: 12px 14px;
    border: 1.5px solid var(--border);
    border-radius: 10px;
    font-size: 14.5px;
    background: var(--surface-2);
    color: var(--text);
  }
  form input:focus, form select:focus, form textarea:focus {
    outline: none;
    border-color: var(--gold);
  }
  form textarea { resize: vertical; min-height: 70px; }
  form option { background: var(--surface-2); color: var(--text); }
  .btn { padding: 14px 20px; border-radius: 10px; border: none; font-size: 15px; font-weight: 700; cursor: pointer; width: 100%; }
  .btn-primary { background: var(--red); color: #fff; }
  .btn-primary:hover { background: #C7332B; }

  /* ---------- Region-targeted alert composer ---------- */
  .checkbox-label {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 13px;
    color: var(--text);
    cursor: pointer;
    margin: 4px 0 14px;
  }
  .checkbox-label input { width: 16px; height: 16px; accent-color: var(--gold); cursor: pointer; }
  .region-fields {
    background: var(--surface-2);
    border: 1px solid var(--border);
    border-radius: 12px;
    padding: 14px;
    margin-bottom: 16px;
  }
  .field-row { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
  .field-row .field { min-width: 0; }
  .field-row .field.field-wide { grid-column: 1 / -1; }
  .field-row .field input { width: 100%; box-sizing: border-box; }
  .btn-preview {
    width: 100%;
    padding: 10px;
    border-radius: 9px;
    border: 1.5px solid var(--gold);
    background: transparent;
    color: var(--gold-bright);
    font-size: 12.5px;
    font-weight: 700;
    cursor: pointer;
    margin-top: 2px;
  }
  .btn-preview:hover { background: rgba(201,169,79,0.12); }
  .region-preview-result { margin-top: 10px; font-size: 12.5px; color: var(--muted); min-height: 16px; line-height: 1.6; }
  .region-preview-result.ok { color: var(--green); }
  .region-preview-result.error { color: var(--red); }
  .alert-scope { font-size: 12.5px; color: rgba(255,255,255,0.85); margin: 4px 0 12px; }

  /* A small, consistent press feedback (transition + active-state shrink)
     across every clickable control on the dashboard - nav items, the
     collapse/reset buttons, the details toggle, and the alert-submit
     button - so the whole page feels tactile, not just hoverable. */
  .btn, .btn-reset-sidebar, .toggle-btn, .nav-item, .details-toggle, .btn-preview {
    transition: transform 0.1s ease, background 0.15s ease, color 0.15s ease, border-color 0.15s ease;
  }
  .btn:active, .btn-reset-sidebar:active, .toggle-btn:active, .nav-item:active, .details-toggle:active, .btn-preview:active {
    transform: scale(0.97);
  }
  .form-status { margin-top: 12px; font-size: 12.5px; min-height: 18px; font-weight: 600; }
  .form-status.ok { color: var(--green); }
  .form-status.error { color: var(--red); }

  /* ---------- Bottom status strip ---------- */
  .status-strip {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 14px;
    padding: 16px 22px;
    margin-top: 6px;
    font-size: 13px;
    color: var(--muted);
  }
  .status-strip strong { color: var(--text); }

  footer.page-footer {
    text-align: center;
    font-size: 11.5px;
    color: var(--muted-dim);
    margin-top: 22px;
  }
</style>
</head>
<body>

<div class="app-shell">

  <aside class="sidebar" id="sidebar">
    <div class="sidebar-top">
      <button id="sidebarToggle" class="toggle-btn" type="button" aria-label="طي/توسيع القائمة">☰</button>
    </div>

    <div class="brand">
      <img class="brand-eagle" src="/demo/assets/eagle.png" alt="شعار" />
      <div class="hide-on-collapse">
        <h1>منصة إدارة الكوارث</h1>
        <p>وزارة الداخلية - الجمهورية العربية السورية</p>
      </div>
    </div>

    <nav class="nav">
      <button type="button" class="nav-item active" data-target="overviewSection">
        <span class="icon">🏠</span><span class="hide-on-collapse">لوحة التحكم</span>
      </button>
      <button type="button" class="nav-item" data-target="alertPanel">
        <span class="icon">🔔</span><span class="hide-on-collapse">التنبيهات الفورية</span>
      </button>
      <button type="button" class="nav-item" data-target="devicesSection">
        <span class="icon">📡</span><span class="hide-on-collapse">الأجهزة المسجلة</span>
      </button>
    </nav>

    <div class="sidebar-spacer"></div>

    <div class="sidebar-status-card hide-on-collapse">
      <div class="bg-photo" style="background-image:url('/demo/assets/hero-bottom.jpg');"></div>
      <div class="bg-overlay"></div>
      <div class="content">
        <span class="sidebar-status-pill"><span id="statusDot" class="status-dot"></span><span id="statusText">جارٍ الاتصال…</span></span>
        <div id="sidebarClock" class="sidebar-clock">—</div>
        <div id="sidebarDate" class="sidebar-date">—</div>
      </div>
    </div>
    <div class="sidebar-status-dot-only hide-when-expanded">
      <span id="statusDotCollapsed" class="status-dot"></span>
    </div>

    <div class="hide-on-collapse">
      <p class="danger-label">إدارة جلسة العرض</p>
      <button id="resetButton" type="button" class="btn-reset-sidebar">إعادة ضبط الديمو</button>
      <div id="resetStatus" class="form-status"></div>
    </div>
  </aside>

  <main class="main">
    <div id="overviewSection" class="topbar">
      <div class="topbar-time">
        <span class="label">الوقت المحلي</span>
        <div id="mainClock" class="clock">—</div>
        <div id="mainDate" class="date">—</div>
      </div>
      <div>
        <h2>مرحباً بك في منصة إدارة الكوارث</h2>
        <p class="subtitle">مركز القيادة والتحكم - مراقبة التنبيهات في الوقت الفعلي</p>
      </div>
    </div>

    <div class="kpi-row">
      <div class="kpi-card total">
        <span id="sumTotal" class="num">0</span>
        <span class="label">إجمالي الأجهزة</span>
      </div>
      <div class="kpi-card safe">
        <span id="sumSafe" class="num">0</span>
        <span class="label">بخير</span>
      </div>
      <div class="kpi-card need-help">
        <span id="sumNeedHelp" class="num">0</span>
        <span class="label">يحتاج مساعدة</span>
      </div>
      <div class="kpi-card unknown">
        <span id="sumUnknown" class="num">0</span>
        <span class="label">لم يستجب</span>
      </div>
    </div>
    <div id="invariantNote" class="invariant-note">—</div>

    <div id="activeAlertBanner" class="active-alert-banner">
      <span class="eyebrow">🚨 تنبيه نشط - يتطلب استجابة فورية</span>
      <h3 id="alertTitle">—</h3>
      <div id="alertScope" class="alert-scope">—</div>
      <div class="active-alert-fields">
        <div><span class="label">نوع الخطر</span><span id="alertHazard" class="value">—</span></div>
        <div><span class="label">مستوى الخطورة</span><span id="alertSeverity" class="value">—</span></div>
      </div>
      <div class="active-alert-instructions">
        <span class="label">التعليمات</span><br />
        <span id="alertInstructions">—</span>
      </div>
    </div>
    <div id="noAlertBanner" class="no-alert-banner">
      <span>✅</span>
      <span>لا يوجد تنبيه نشط حاليًا - النظام في وضع الاستعداد</span>
    </div>

    <div class="grid">
      <div>
        <div id="devicesSection" class="card">
          <div class="card-head">
            <h3>الأجهزة المسجلة</h3>
            <input id="deviceSearchInput" class="search-input" type="text" placeholder="بحث بالاسم أو المعرّف…" />
          </div>
          <p class="card-sub">قائمة مباشرة بجميع الحسابات المسجَّلة، حالتها، ونسبة شحن بطاريتها</p>
          <table>
            <thead>
              <tr><th>الاسم</th><th>الحالة</th><th>البطارية</th><th>آخر تحديث</th><th></th></tr>
            </thead>
            <tbody id="devicesBody">
              <tr class="empty-row"><td colspan="5">لا توجد أجهزة مسجلة بعد</td></tr>
            </tbody>
          </table>
        </div>
      </div>

      <div>
        <div id="alertPanel" class="card">
          <h3>إرسال تنبيه جديد</h3>
          <p class="card-sub">سيظهر هذا التنبيه تلقائيًا على جميع أجهزة الهاتف المسجَّلة</p>
          <form id="alertForm">
            <div class="field">
              <label for="titleInput">عنوان التنبيه</label>
              <input id="titleInput" type="text" required />
            </div>
            <div class="field">
              <label for="hazardInput">نوع الخطر</label>
              <input id="hazardInput" type="text" list="hazardSuggestions" required />
              <datalist id="hazardSuggestions">
                <option value="حريق"></option>
                <option value="زلزال"></option>
                <option value="فيضان"></option>
                <option value="تسرب غاز"></option>
                <option value="عاصفة"></option>
              </datalist>
            </div>
            <div class="field">
              <label for="severityInput">مستوى الخطورة</label>
              <select id="severityInput" required>
                <option value="منخفضة">منخفضة</option>
                <option value="متوسطة">متوسطة</option>
                <option value="عالية" selected>عالية</option>
                <option value="حرجة">حرجة</option>
              </select>
            </div>
            <div class="field">
              <label for="instructionsInput">التعليمات</label>
              <textarea id="instructionsInput" required></textarea>
            </div>

            <label class="checkbox-label">
              <input type="checkbox" id="targetRegionToggle" />
              <span>استهداف منطقة جغرافية فقط (بدل كل الأجهزة)</span>
            </label>
            <div id="targetRegionFields" class="region-fields" hidden>
              <p class="card-sub">
                أدخل مركز الدائرة ونصف قطرها بالكيلومتر - سيصل هذا التنبيه فقط للأجهزة التي
                سبق وأرسلت موقعها ضمن هذا النطاق (الأجهزة التي لم يصل منها موقع بعد لن يصلها).
              </p>
              <div class="field-row">
                <div class="field">
                  <label for="regionLatInput">خط العرض</label>
                  <input id="regionLatInput" type="number" step="any" placeholder="33.5138" />
                </div>
                <div class="field">
                  <label for="regionLonInput">خط الطول</label>
                  <input id="regionLonInput" type="number" step="any" placeholder="36.2765" />
                </div>
                <div class="field field-wide">
                  <label for="regionRadiusInput">نصف القطر (كم)</label>
                  <input id="regionRadiusInput" type="number" step="any" min="0.1" placeholder="10" />
                </div>
              </div>
              <button type="button" id="previewRegionButton" class="btn-preview">معاينة الأجهزة ضمن هذا النطاق</button>
              <div id="regionPreviewResult" class="region-preview-result"></div>
            </div>

            <button type="submit" class="btn btn-primary">إرسال التنبيه الآن</button>
            <div id="formStatus" class="form-status"></div>
          </form>
        </div>
      </div>
    </div>

    <div class="status-strip">
      <span>آخر تحديث: <strong id="lastUpdatedText">—</strong></span>
      <span>معدل التأكيد: <strong id="confirmationRateText">—</strong></span>
    </div>

    <footer class="page-footer">جميع الحقوق محفوظة © 2026 - وزارة الداخلية - الجمهورية العربية السورية · عرض تجريبي غير مخصص للإنتاج</footer>
  </main>

</div>

<script>
(function () {
  'use strict';

  var statusDot = document.getElementById('statusDot');
  var statusDotCollapsed = document.getElementById('statusDotCollapsed');
  var statusText = document.getElementById('statusText');

  var sidebarClock = document.getElementById('sidebarClock');
  var sidebarDate = document.getElementById('sidebarDate');
  var mainClock = document.getElementById('mainClock');
  var mainDate = document.getElementById('mainDate');

  var activeAlertBanner = document.getElementById('activeAlertBanner');
  var noAlertBanner = document.getElementById('noAlertBanner');
  var alertTitle = document.getElementById('alertTitle');
  var alertScope = document.getElementById('alertScope');
  var alertHazard = document.getElementById('alertHazard');
  var alertSeverity = document.getElementById('alertSeverity');
  var alertInstructions = document.getElementById('alertInstructions');

  var targetRegionToggle = document.getElementById('targetRegionToggle');
  var targetRegionFields = document.getElementById('targetRegionFields');
  var regionLatInput = document.getElementById('regionLatInput');
  var regionLonInput = document.getElementById('regionLonInput');
  var regionRadiusInput = document.getElementById('regionRadiusInput');
  var previewRegionButton = document.getElementById('previewRegionButton');
  var regionPreviewResult = document.getElementById('regionPreviewResult');

  var sumTotal = document.getElementById('sumTotal');
  var sumSafe = document.getElementById('sumSafe');
  var sumNeedHelp = document.getElementById('sumNeedHelp');
  var sumUnknown = document.getElementById('sumUnknown');
  var invariantNote = document.getElementById('invariantNote');

  var devicesBody = document.getElementById('devicesBody');
  var deviceSearchInput = document.getElementById('deviceSearchInput');
  var lastUpdatedText = document.getElementById('lastUpdatedText');
  var confirmationRateText = document.getElementById('confirmationRateText');

  var alertForm = document.getElementById('alertForm');
  var formStatus = document.getElementById('formStatus');
  var resetButton = document.getElementById('resetButton');
  var resetStatus = document.getElementById('resetStatus');

  var sidebar = document.getElementById('sidebar');
  var sidebarToggle = document.getElementById('sidebarToggle');
  var navItems = Array.prototype.slice.call(document.querySelectorAll('.nav-item'));

  var refreshInFlight = false;
  var lastDevices = [];
  var deviceFilter = '';
  // The live dashboard polls and rebuilds this table every 1.5s (see
  // refreshDashboard below), so which rows' medical details are expanded
  // has to be tracked here by device id and re-applied on every rebuild -
  // otherwise an operator's open row would snap shut on the next poll.
  var expandedDeviceIds = {};

  // ---- Clock (local operator-machine time, purely cosmetic) ----------------

  function updateClocks() {
    try {
      var now = new Date();
      var time = now.toLocaleTimeString();
      var date = now.toLocaleDateString('ar', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
      sidebarClock.textContent = time;
      mainClock.textContent = time;
      sidebarDate.textContent = date;
      mainDate.textContent = date;
    } catch (e) {
      // Non-critical - leave the previous value in place.
    }
  }

  // ---- Sidebar collapse (purely a local UI convenience) --------------------

  sidebarToggle.addEventListener('click', function () {
    sidebar.classList.toggle('collapsed');
  });

  // ---- Sidebar nav -> scroll to the real section it names -------------------

  navItems.forEach(function (item) {
    item.addEventListener('click', function () {
      navItems.forEach(function (i) { i.classList.remove('active'); });
      item.classList.add('active');
      var target = document.getElementById(item.getAttribute('data-target'));
      if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  });

  // ---- Connection + data rendering ------------------------------------------

  function setConnected(ok) {
    var dotClass = 'status-dot ' + (ok ? 'ok' : 'bad');
    statusDot.className = dotClass;
    statusDotCollapsed.className = dotClass;
    statusText.textContent = ok ? 'متصل بالخادم' : 'تعذر الاتصال بالخادم';
  }

  function statusLabel(status) {
    if (status === 'SAFE') return 'بخير';
    if (status === 'NEED_HELP') return 'يحتاج مساعدة';
    return 'لم يستجب';
  }

  function statusBadgeClass(status) {
    if (status === 'SAFE') return 'badge safe';
    if (status === 'NEED_HELP') return 'badge need-help';
    return 'badge unknown';
  }

  function shortId(id) {
    if (!id) return '—';
    return id.length > 8 ? id.slice(0, 8) + '…' : id;
  }

  // Names and medical fields are free text a citizen typed at signup -
  // escape before inserting as HTML.
  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function batteryCellHtml(pct) {
    if (pct === null || pct === undefined) {
      return '<span class="battery-unknown">—</span>';
    }
    var level = pct <= 15 ? 'critical' : (pct <= 35 ? 'low' : 'ok');
    return (
      '<div class="battery-cell">' +
        '<span class="battery-pct">' + pct + '%</span>' +
        '<span class="battery-bar battery-' + level + '"><span style="width:' + Math.max(0, Math.min(100, pct)) + '%"></span></span>' +
      '</div>'
    );
  }

  function medicalFieldHtml(labelText, value, extraClass) {
    var hasValue = value !== null && value !== undefined && String(value).trim() !== '';
    return (
      '<div class="medical-field' + (extraClass ? ' ' + extraClass : '') + '">' +
        '<span class="label">' + labelText + '</span>' +
        '<span class="value' + (hasValue ? '' : ' empty') + '">' + (hasValue ? escapeHtml(value) : 'غير مُدخل') + '</span>' +
      '</div>'
    );
  }

  /**
   * Last-known location field: no embedded map (see README - a plain
   * center+radius circle was the explicit choice over a real map/tiles, to
   * keep this dashboard fully offline-capable), just the coordinates plus a
   * plain outbound link the operator can click to open them in Google Maps
   * - that link is the only place this page ever reaches out to the
   * internet, and only if an operator actually clicks it.
   */
  function locationFieldHtml(d) {
    var hasValue = d.latitude !== null && d.latitude !== undefined && d.longitude !== null && d.longitude !== undefined;
    var valueHtml = 'غير مُدخل';
    if (hasValue) {
      var coords = d.latitude.toFixed(5) + ', ' + d.longitude.toFixed(5);
      var mapsUrl = 'https://www.google.com/maps?q=' + encodeURIComponent(d.latitude) + ',' + encodeURIComponent(d.longitude);
      valueHtml = escapeHtml(coords) + ' <a class="map-link" href="' + mapsUrl + '" target="_blank" rel="noopener noreferrer">فتح في الخريطة ↗</a>';
    }
    return (
      '<div class="medical-field location-field">' +
        '<span class="label">آخر موقع معروف</span>' +
        '<span class="value' + (hasValue ? '' : ' empty') + '">' + valueHtml + '</span>' +
      '</div>'
    );
  }

  function formatTime(iso) {
    if (!iso) return '—';
    try {
      return new Date(iso).toLocaleTimeString();
    } catch (e) {
      return iso;
    }
  }

  function renderAlert(alertResponse) {
    var active = !!(alertResponse && alertResponse.active && alertResponse.alert);
    activeAlertBanner.className = 'active-alert-banner' + (active ? ' showing' : '');
    noAlertBanner.style.display = active ? 'none' : 'flex';
    if (!active) {
      alertTitle.textContent = '—';
      alertScope.textContent = '—';
      alertHazard.textContent = '—';
      alertSeverity.textContent = '—';
      alertInstructions.textContent = '—';
      return;
    }
    var alert = alertResponse.alert;
    alertTitle.textContent = alert.title || '—';
    alertHazard.textContent = alert.hazardType || '—';
    alertSeverity.textContent = alert.severity || '—';
    alertInstructions.textContent = alert.instructions || '—';

    // This banner always reflects the raw alert (GET /demo/alert with no
    // deviceId always reports it as active - see app.js) even when it's
    // region-targeted and therefore NOT active for every phone - the
    // operator must always be able to see/monitor it.
    if (alert.targetRegion) {
      alertScope.textContent =
        '📍 إنذار مناطقي - نصف قطر ' + alert.targetRegion.radiusKm + ' كم حول (' +
        alert.targetRegion.latitude + ', ' + alert.targetRegion.longitude +
        ') - الأجهزة خارج هذا النطاق أو التي لم يصل منها موقع لن يصلها';
    } else {
      alertScope.textContent = '🌍 إنذار عام - يصل لجميع الأجهزة المسجَّلة';
    }
  }

  function renderSummary(summary) {
    if (!summary) return;
    var total = summary.total || 0;
    var safe = summary.safe || 0;
    var needHelp = summary.needHelp || 0;
    var unknown = summary.unknown || 0;

    sumTotal.textContent = total;
    sumSafe.textContent = safe;
    sumNeedHelp.textContent = needHelp;
    sumUnknown.textContent = unknown;

    var consistent = total === safe + needHelp + unknown;
    invariantNote.className = 'invariant-note ' + (consistent ? 'ok' : 'bad');
    invariantNote.textContent = consistent
      ? '✓ الإجمالي = بخير + يحتاج مساعدة + لم يستجب'
      : '⚠ عدم تطابق في الأعداد - أعد تحميل الصفحة';

    // Confirmation rate is a real ratio computed from the live counts above
    // (never a fabricated metric) - the share of registered devices that
    // have responded at all, either SAFE or NEED_HELP.
    if (total === 0) {
      confirmationRateText.textContent = '—';
    } else {
      var rate = Math.round(((safe + needHelp) / total) * 100);
      confirmationRateText.textContent = rate + '%';
    }
  }

  function renderDevices() {
    var devices = lastDevices;
    if (deviceFilter) {
      devices = devices.filter(function (d) {
        return (
          (d.id || '').toLowerCase().indexOf(deviceFilter) !== -1 ||
          (d.name || '').toLowerCase().indexOf(deviceFilter) !== -1
        );
      });
    }
    if (devices.length === 0) {
      var message = lastDevices.length === 0 ? 'لا توجد أجهزة مسجلة بعد' : 'لا توجد نتائج مطابقة';
      devicesBody.innerHTML = '<tr class="empty-row"><td colspan="5">' + message + '</td></tr>';
      return;
    }
    var rows = [];
    for (var i = 0; i < devices.length; i++) {
      var d = devices[i];
      var rowClass = d.status === 'NEED_HELP' ? ' class="need-help-row"' : '';
      var isExpanded = !!expandedDeviceIds[d.id];
      rows.push(
        '<tr' + rowClass + '>' +
          '<td><span class="device-name">' + escapeHtml(d.name || shortId(d.id)) + '</span> <span class="device-id">' + shortId(d.id) + '</span></td>' +
          '<td><span class="' + statusBadgeClass(d.status) + '">' + statusLabel(d.status) + '</span></td>' +
          '<td>' + batteryCellHtml(d.batteryPercent) + '</td>' +
          '<td>' + formatTime(d.updatedAt) + '</td>' +
          '<td><button type="button" class="details-toggle" data-device-id="' + escapeHtml(d.id) + '">' + (isExpanded ? 'إخفاء التفاصيل' : 'التفاصيل الطبية والشخصية') + '</button></td>' +
        '</tr>' +
        '<tr class="details-row" data-device-id="' + escapeHtml(d.id) + '"' + (isExpanded ? '' : ' hidden') + '>' +
          '<td colspan="5">' +
            '<p class="details-section-label">معلومات طبية وطارئة</p>' +
            '<div class="medical-grid">' +
              medicalFieldHtml('فصيلة الدم', d.bloodType) +
              medicalFieldHtml('أمراض مزمنة / حالات صحية', d.chronicConditions) +
              medicalFieldHtml('حساسية من أدوية أو مواد', d.allergies) +
              medicalFieldHtml('رقم اتصال الطوارئ', d.emergencyContact, 'emergency-contact') +
              medicalFieldHtml('ملاحظات طبية', d.medicalNotes, 'medical-notes') +
            '</div>' +
            '<p class="details-section-label second">معلومات شخصية</p>' +
            '<div class="medical-grid">' +
              medicalFieldHtml('الرقم الوطني', d.maskedNationalId, 'national-id') +
              medicalFieldHtml('تاريخ الميلاد', d.dateOfBirth) +
              medicalFieldHtml('الجنس', d.gender) +
              medicalFieldHtml('رقم الهاتف الشخصي', d.personalPhone) +
              medicalFieldHtml('العنوان', d.address) +
              locationFieldHtml(d) +
            '</div>' +
          '</td>' +
        '</tr>'
      );
    }
    devicesBody.innerHTML = rows.join('');

    // Real toggle, not a fake "coming soon" control - it just shows/hides
    // the medical fields already fetched for this row. State is keyed by
    // device id in expandedDeviceIds (above) so it survives the next poll.
    var toggles = devicesBody.querySelectorAll('.details-toggle');
    for (var j = 0; j < toggles.length; j++) {
      toggles[j].addEventListener('click', function (event) {
        var deviceId = event.currentTarget.getAttribute('data-device-id');
        expandedDeviceIds[deviceId] = !expandedDeviceIds[deviceId];
        renderDevices();
      });
    }
  }

  deviceSearchInput.addEventListener('input', function () {
    deviceFilter = deviceSearchInput.value.trim().toLowerCase();
    renderDevices();
  });

  function refreshDashboard() {
    if (refreshInFlight) return;
    refreshInFlight = true;

    Promise.all([
      fetch('/demo/alert').then(function (r) { return r.json(); }),
      fetch('/demo/summary').then(function (r) { return r.json(); }),
      fetch('/demo/devices').then(function (r) { return r.json(); })
    ]).then(function (results) {
      setConnected(true);
      renderAlert(results[0]);
      renderSummary(results[1]);
      lastDevices = (results[2] && results[2].devices) || [];
      renderDevices();
      lastUpdatedText.textContent = new Date().toLocaleTimeString();
    }).catch(function () {
      setConnected(false);
    }).finally(function () {
      refreshInFlight = false;
    });
  }

  targetRegionToggle.addEventListener('change', function () {
    targetRegionFields.hidden = !targetRegionToggle.checked;
    if (!targetRegionToggle.checked) {
      regionPreviewResult.className = 'region-preview-result';
      regionPreviewResult.textContent = '';
    }
  });

  /** Reads+validates the three region inputs; returns null if any is invalid. */
  function readRegionInputs() {
    var latitude = parseFloat(regionLatInput.value);
    var longitude = parseFloat(regionLonInput.value);
    var radiusKm = parseFloat(regionRadiusInput.value);
    if (
      !isFinite(latitude) || latitude < -90 || latitude > 90 ||
      !isFinite(longitude) || longitude < -180 || longitude > 180 ||
      !isFinite(radiusKm) || radiusKm <= 0
    ) {
      return null;
    }
    return { latitude: latitude, longitude: longitude, radiusKm: radiusKm };
  }

  previewRegionButton.addEventListener('click', function () {
    var region = readRegionInputs();
    if (!region) {
      regionPreviewResult.className = 'region-preview-result error';
      regionPreviewResult.textContent = 'يرجى إدخال خط عرض (-90..90) وخط طول (-180..180) ونصف قطر أكبر من صفر';
      return;
    }
    regionPreviewResult.className = 'region-preview-result';
    regionPreviewResult.textContent = 'جارٍ البحث…';

    var url = '/demo/devices/in-region?latitude=' + encodeURIComponent(region.latitude) +
      '&longitude=' + encodeURIComponent(region.longitude) +
      '&radiusKm=' + encodeURIComponent(region.radiusKm);

    fetch(url).then(function (res) { return res.json().then(function (body) { return { status: res.status, body: body }; }); })
      .then(function (result) {
        if (result.status !== 200) {
          regionPreviewResult.className = 'region-preview-result error';
          regionPreviewResult.textContent = 'تعذر التحقق - تأكد من صحة القيم المدخلة';
          return;
        }
        var devices = result.body.devices || [];
        if (devices.length === 0) {
          regionPreviewResult.className = 'region-preview-result error';
          regionPreviewResult.textContent = 'لا يوجد أي جهاز ضمن هذا النطاق حاليًا (بحسب آخر موقع معروف لكل جهاز)';
          return;
        }
        regionPreviewResult.className = 'region-preview-result ok';
        regionPreviewResult.textContent =
          devices.length + ' جهاز ضمن هذا النطاق: ' + devices.map(function (d) { return d.name; }).join('، ');
      }).catch(function () {
        regionPreviewResult.className = 'region-preview-result error';
        regionPreviewResult.textContent = 'تعذر الوصول إلى الخادم';
      });
  });

  alertForm.addEventListener('submit', function (event) {
    event.preventDefault();

    var title = document.getElementById('titleInput').value.trim();
    var hazardType = document.getElementById('hazardInput').value.trim();
    var severity = document.getElementById('severityInput').value.trim();
    var instructions = document.getElementById('instructionsInput').value.trim();

    if (!title || !hazardType || !severity || !instructions) {
      formStatus.className = 'form-status error';
      formStatus.textContent = 'يرجى تعبئة جميع الحقول';
      return;
    }

    var payload = { title: title, hazardType: hazardType, severity: severity, instructions: instructions };

    if (targetRegionToggle.checked) {
      var region = readRegionInputs();
      if (!region) {
        formStatus.className = 'form-status error';
        formStatus.textContent = 'يرجى إدخال خط عرض وخط طول ونصف قطر صالحين لاستهداف منطقة';
        return;
      }
      payload.targetRegion = region;
    }

    formStatus.className = 'form-status';
    formStatus.textContent = 'جارٍ الإرسال…';

    fetch('/demo/alert', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify(payload)
    }).then(function (res) {
      if (!res.ok) {
        formStatus.className = 'form-status error';
        formStatus.textContent = 'الخادم أعاد خطأ ' + res.status;
        return;
      }
      formStatus.className = 'form-status ok';
      formStatus.textContent = 'تم إرسال التنبيه بنجاح';
      refreshDashboard();
    }).catch(function () {
      formStatus.className = 'form-status error';
      formStatus.textContent = 'تعذر الوصول إلى الخادم';
    });
  });

  resetButton.addEventListener('click', function () {
    var confirmed = window.confirm(
      'هل أنت متأكد من إعادة ضبط العرض التجريبي؟ سيتم مسح التنبيه وجميع الأجهزة والاستجابات.'
    );
    if (!confirmed) return;

    resetStatus.className = 'form-status';
    resetStatus.textContent = 'جارٍ إعادة الضبط…';

    fetch('/demo/reset', { method: 'POST' }).then(function (res) {
      if (!res.ok) {
        resetStatus.className = 'form-status error';
        resetStatus.textContent = 'الخادم أعاد خطأ ' + res.status;
        return;
      }
      resetStatus.className = 'form-status ok';
      resetStatus.textContent = 'تمت إعادة الضبط. الأجهزة ستُسجَّل من جديد عند فتح التطبيق أو العودة إليه.';
      refreshDashboard();
    }).catch(function () {
      resetStatus.className = 'form-status error';
      resetStatus.textContent = 'تعذر الوصول إلى الخادم';
    });
  });

  updateClocks();
  setInterval(updateClocks, 1000);
  refreshDashboard();
  setInterval(refreshDashboard, 1500);
})();
</script>

</body>
</html>
`;

module.exports = { DASHBOARD_HTML };
