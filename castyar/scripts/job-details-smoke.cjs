// Compatibility entrypoint for the current database-backed v4 call flow.
// Local: start TestV4BrowserHarness and Next with its BACKEND_INTERNAL_URL,
// then run this file. The former mocked-only flow was superseded by real APIs.
// Public deployment: CASTYAR_URL=https://185.26.32.132 selects the public smoke.
if(process.env.CASTYAR_URL==='https://185.26.32.132')require('./v4-production-smoke.cjs');
else require('./v4-browser-smoke.cjs');
