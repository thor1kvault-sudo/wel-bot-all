'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const {
  getGuildConfig,
  saveGuildConfigAsync,
  flushAllPendingWrites,
  invalidateCache,
} = require('../src/config/guildConfig');
const lavalinkManager = require('../src/music/lavalinkManager');

const INDEX_SRC = fs.readFileSync(path.join(__dirname, '..', 'index.js'), 'utf8');
const GUILDS_DIR = path.join(__dirname, '..', 'data', 'guilds');

test('PR-1: Gateway reconnection lifecycle handlers exist (shardDisconnect, shardReconnecting, shardReady, shardResume, invalidated)', () => {
  for (const evt of ['shardDisconnect', 'shardReconnecting', 'shardReady', 'shardResume', 'shardError', 'invalidated']) {
    assert.ok(INDEX_SRC.includes(`client.on('${evt}'`), `Missing ${evt} handler in index.js`);
  }
});

test('PR-2: Login retry prevents duplicate concurrent attempts and handles 429/500/503 backoff', () => {
  assert.ok(INDEX_SRC.includes('runtimeState.loginInFlight'), 'Missing loginInFlight duplicate-attempt guard');
  assert.ok(INDEX_SRC.includes('if (runtimeState.isShuttingDown || runtimeState.loginInFlight || client.isReady?.()) return;'), 'Missing re-entrancy guard in loginWithRetry');
  assert.ok(INDEX_SRC.includes('status === 429 ? Math.max(baseDelayMs, 15_000) : baseDelayMs'), 'Missing 429 extended backoff');
  assert.ok(INDEX_SRC.includes('TokenInvalid'), 'Missing fast-fail on TokenInvalid');
  assert.ok(INDEX_SRC.includes('disallowed intents'), 'Missing fast-fail on disallowed intents');
});

test('PR-3: Render /health handles startup grace, brief reconnect grace, shutdown 503, and query strings', () => {
  assert.ok(INDEX_SRC.includes("const pathname = (req.url || '/').split('?')[0];"), 'Missing query-string stripping on /health');
  assert.ok(INDEX_SRC.includes('HEALTH_RECONNECT_GRACE_MS'), 'Missing reconnect grace window to prevent Render restart loops');
  assert.ok(INDEX_SRC.includes('if (runtimeState.isShuttingDown) {\n      statusCode = 503;') || INDEX_SRC.includes('if (runtimeState.isShuttingDown) {\r\n      statusCode = 503;'), 'Missing 503 during shutdown');
  assert.ok(INDEX_SRC.includes("if (req.method === 'HEAD')"), 'Missing HEAD method handling');
});

test('PR-4: Shutdown cleans up all timers, closes keep-alive connections, and flushes pending config writes', () => {
  assert.ok(INDEX_SRC.includes('if (birthdayTicker) clearInterval(birthdayTicker);'), 'Missing birthdayTicker cleanup');
  assert.ok(INDEX_SRC.includes('if (loginRetryTimer)'), 'Missing loginRetryTimer cleanup');
  assert.ok(INDEX_SRC.includes('clearInterval(connectionWatchdog);'), 'Missing connectionWatchdog cleanup');
  assert.ok(INDEX_SRC.includes('await flushAllPendingWrites();'), 'Missing flushAllPendingWrites() in shutdown');
  assert.ok(INDEX_SRC.includes('healthServer.closeAllConnections'), 'Missing keep-alive socket cleanup in shutdown');
});

test('PR-5: Pending debounced JSON config writes survive graceful shutdown via flushAllPendingWrites()', async () => {
  const testGuildId = `test_shutdown_flush_${Date.now()}`;
  const testFilePath = path.join(GUILDS_DIR, `${testGuildId}.json`);
  try {
    const cfg = getGuildConfig(testGuildId, 'Shutdown Test Guild');
    cfg.welcome.title = 'FLUSHED_BEFORE_EXIT_OK';
    // Schedule with a long debounce (5000ms) so it would normally be lost on immediate exit
    saveGuildConfigAsync(testGuildId, cfg, 5000);

    // Trigger graceful shutdown flush immediately
    await flushAllPendingWrites();

    assert.ok(fs.existsSync(testFilePath), 'Guild config file was not written on flushAllPendingWrites');
    const diskData = JSON.parse(fs.readFileSync(testFilePath, 'utf8'));
    assert.equal(diskData.welcome.title, 'FLUSHED_BEFORE_EXIT_OK');
  } finally {
    invalidateCache(testGuildId);
    if (fs.existsSync(testFilePath)) fs.unlinkSync(testFilePath);
  }
});

test('PR-6: Lavalink state transitions accurately reflect disconnect (state 3), connecting (state 0), and reconnect (state 1)', () => {
  const originalMock = null;
  try {
    lavalinkManager._setMockNode({ state: 3 }); // DISCONNECTED
    assert.equal(lavalinkManager.isLavalinkReady(), false);

    lavalinkManager._setMockNode({ state: 0 }); // CONNECTING
    assert.equal(lavalinkManager.isLavalinkReady(), false);

    lavalinkManager._setMockNode({ state: 1 }); // CONNECTED
    assert.equal(lavalinkManager.isLavalinkReady(), true);
  } finally {
    lavalinkManager._setMockNode(originalMock);
  }

  const llSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'music', 'lavalinkManager.js'), 'utf8');
  assert.ok(llSrc.includes('reconnectTries: 100'), 'Lavalink reconnectTries should allow extended recovery');
});

