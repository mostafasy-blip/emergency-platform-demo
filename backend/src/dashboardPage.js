'use strict';

/**
 * The operator dashboard: one self-contained HTML page (inline CSS + vanilla
 * JS, no build step, no external CDN, no framework) served directly by the
 * zero-dependency backend at GET /demo/dashboard.
 *
 * It only talks to endpoints that already exist for the Android app
 * (GET /demo/alert, GET /demo/summary, POST /demo/alert, POST /demo/reset)
 * plus the two small endpoints added for this dashboard (GET /demo/devices,
 * and the two local branding images at GET /demo/assets/*). It never sees
 * or displays a device token.
 *
 * Sidebar navigation only lists sections that are real and wired to live
 * data (لوحة التحكم / التنبيهات الفورية / الأجهزة المسجلة, all anchors
 * within this one page) - there is no fake "reports"/"settings"/"logs"
 * module here, on purpose, because none of that exists on the backend.
 *
 * DEMO ONLY: this page has no login and no access control, exactly like the
 * rest of this backend - see the README security notice.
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
            <input id="deviceSearchInput" class="search-input" type="text" placeholder="بحث بمعرّف الجهاز…" />
          </div>
          <p class="card-sub">قائمة مباشرة بجميع الأجهزة المسجَّلة واستجاباتها</p>
          <table>
            <thead>
              <tr><th>المعرف</th><th>الحالة</th><th>آخر تحديث</th></tr>
            </thead>
            <tbody id="devicesBody">
              <tr class="empty-row"><td colspan="3">لا توجد أجهزة مسجلة بعد</td></tr>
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
  var alertHazard = document.getElementById('alertHazard');
  var alertSeverity = document.getElementById('alertSeverity');
  var alertInstructions = document.getElementById('alertInstructions');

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
        return (d.id || '').toLowerCase().indexOf(deviceFilter) !== -1;
      });
    }
    if (devices.length === 0) {
      var message = lastDevices.length === 0 ? 'لا توجد أجهزة مسجلة بعد' : 'لا توجد نتائج مطابقة';
      devicesBody.innerHTML = '<tr class="empty-row"><td colspan="3">' + message + '</td></tr>';
      return;
    }
    var rows = [];
    for (var i = 0; i < devices.length; i++) {
      var d = devices[i];
      var rowClass = d.status === 'NEED_HELP' ? ' class="need-help-row"' : '';
      rows.push(
        '<tr' + rowClass + '>' +
          '<td class="device-id">' + shortId(d.id) + '</td>' +
          '<td><span class="' + statusBadgeClass(d.status) + '">' + statusLabel(d.status) + '</span></td>' +
          '<td>' + formatTime(d.updatedAt) + '</td>' +
        '</tr>'
      );
    }
    devicesBody.innerHTML = rows.join('');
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

    formStatus.className = 'form-status';
    formStatus.textContent = 'جارٍ الإرسال…';

    fetch('/demo/alert', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({ title: title, hazardType: hazardType, severity: severity, instructions: instructions })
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
