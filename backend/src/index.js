'use strict';

const { createApp } = require('./app');

const PORT = process.env.PORT ? Number(process.env.PORT) : 3000;
// Bind to all interfaces so it's reachable over LAN if needed, but this is
// documented as DEMO-ONLY: do not expose this beyond a trusted local network.
const HOST = process.env.HOST || '0.0.0.0';

const { server } = createApp();

server.listen(PORT, HOST, () => {
  console.log(`[emergency-platform-fast-demo] backend listening on http://${HOST}:${PORT}`);
  console.log('[emergency-platform-fast-demo] DEMO ONLY - accounts/battery are durable (SQLite), the active alert is not.');
  console.log('[emergency-platform-fast-demo] The operator dashboard still has NO login - see README security notice.');
  console.log(`[emergency-platform-fast-demo] For Android USB testing run: adb reverse tcp:${PORT} tcp:${PORT}`);
  console.log(`[emergency-platform-fast-demo] Operator dashboard: http://127.0.0.1:${PORT}/demo/dashboard`);
});
