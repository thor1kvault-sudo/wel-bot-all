'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { AuditLogEvent, PermissionsBitField } = require('discord.js');

const { buildApplicationCommands, validateCommandPayload } = require('../src/commands/commandRegistry');
const {
  ANTINUKE_MODULES,
  DEFAULT_EVENT_PUNISHMENTS,
  getAntiNukeConfig,
  setAntiNukeModule,
  setAllAntiNukeModules,
  setEventPunishment,
} = require('../src/security/antiNuke/antiNukeConfig');
const { handleAntiNukeSecurityEvent } = require('../src/security/antiNuke/antiNukeEngine');
const { _clearDetectorCache } = require('../src/security/antiNuke/antiNukeDetector');
const { executeAntiNukePunishment, _clearPunishmentCooldowns } = require('../src/security/antiNuke/antiNukePunishment');
const { resolveAuditExecutor } = require('../src/security/antiNuke/antiNukeAudit');
const { addAntiNukeWhitelist, removeAntiNukeWhitelist } = require('../src/security/antiNuke/antiNukeWhitelist');
const { AUDIT_ACTION_TO_EVENT_KEY } = require('../src/security/antiNuke/antiNukeGateway');

const { AUTOMOD_MODULES, setAutoModPunishment, getAutoModConfig } = require('../src/security/autoMod/autoModConfig');
const { processAutoModMessage, _clearProcessedMessages } = require('../src/security/autoMod/autoModEngine');
const { _resetAutoModTrackers } = require('../src/security/autoMod/autoModDetector');
const { addAutoModWhitelist, removeAutoModWhitelist } = require('../src/security/autoMod/autoModWhitelist');
const { addIgnoredChannel, addIgnoredRole, resetAutoModIgnores } = require('../src/security/autoMod/autoModIgnore');
const { getGuildConfig } = require('../src/config/guildConfig');

const ROOT = path.join(__dirname, '..');
const GUILDS_DIR = path.join(ROOT, 'data', 'guilds');
const tempGuildIds = [];

function trackGuild(id) {
  tempGuildIds.push(id);
  return id;
}

function makeGuild(id, overrides = {}) {
  trackGuild(id);
  const membersCache = new Map();
  return {
    id,
    name: 'Audit Test Guild',
    ownerId: '100000000000000001',
    client: { user: { id: '100000000000000002' } },
    members: {
      cache: membersCache,
      me: {
        id: '100000000000000002',
        permissions: { has: () => true },
        roles: { highest: { position: 50 } },
      },
      fetch: async (uid) => membersCache.get(uid) || {
        id: uid,
        roles: { highest: { position: 5 } },
        timeout: async () => ({}),
        kick: async () => ({}),
      },
    },
    bans: { create: async () => ({}) },
    channels: { create: async (opts) => ({ id: 'restored_ch', ...opts }) },
    roles: { create: async (opts) => ({ id: 'restored_role', ...opts }) },
    ...overrides,
  };
}

test.after(() => {
  for (const id of tempGuildIds) {
    try {
      const f = path.join(GUILDS_DIR, `${id}.json`);
      if (fs.existsSync(f)) fs.unlinkSync(f);
    } catch (_) {}
  }
});

test('AUDIT-P1: All AntiNuke & AutoMod slash commands register cleanly with zero duplicates and correct permissions', () => {
  const cmds = buildApplicationCommands().map(c => c.toJSON());
  const validation = validateCommandPayload(cmds);
  assert.equal(validation.valid, true, `Validation failed: ${validation.errors?.join('; ')}`);

  const an = cmds.find(c => c.name === 'antinuke');
  const am = cmds.find(c => c.name === 'automod');
  assert.ok(an && am);
  assert.equal(an.default_member_permissions, String(PermissionsBitField.Flags.Administrator));
  assert.equal(am.default_member_permissions, String(PermissionsBitField.Flags.Administrator));

  const anSubs = (an.options || []).map(o => o.name).sort();
  assert.deepEqual(anSubs, ['disable', 'enable', 'status', 'whitelist']);
  const amSubs = (am.options || []).map(o => o.name).sort();
  assert.deepEqual(amSubs, ['disable', 'enable', 'ignore', 'punishment', 'status', 'unignore', 'whitelist']);

  // Both interactive panels have zero slash-command input options
  assert.equal((an.options.find(o => o.name === 'whitelist').options || []).length, 0);
  assert.equal((am.options.find(o => o.name === 'punishment').options || []).length, 0);
});

test('AUDIT-P2: All 48 AntiNuke event keys are wired to real Gateway/AuditLog listeners and reach the engine', async () => {
  _clearDetectorCache();
  _clearPunishmentCooldowns();

  const indexSrc = fs.readFileSync(path.join(ROOT, 'index.js'), 'utf8');
  const gwSrc = fs.readFileSync(path.join(ROOT, 'src', 'security', 'antiNuke', 'antiNukeGateway.js'), 'utf8');
  const combinedWiring = `${indexSrc}\n${gwSrc}`;
  const auditMappedKeys = new Set(Object.values(AUDIT_ACTION_TO_EVENT_KEY));

  const all48Keys = Object.keys(DEFAULT_EVENT_PUNISHMENTS);
  assert.equal(all48Keys.length, 48, 'Expected exactly 48 AntiNuke event keys');
  assert.equal(ANTINUKE_MODULES.length, 22, 'Expected exactly 22 AntiNuke modules');

  const gId = `audit_an48_${Date.now()}`;
  setAllAntiNukeModules(gId, true);

  let bans = 0;
  let timeouts = 0;
  const guild = makeGuild(gId, {
    bans: { create: async () => { bans++; } },
    members: {
      cache: new Map(),
      me: { id: '100000000000000002', permissions: { has: () => true }, roles: { highest: { position: 50 } } },
      fetch: async (uid) => ({
        id: uid,
        roles: { highest: { position: 5 } },
        timeout: async () => { timeouts++; },
        kick: async () => ({}),
      }),
    },
  });

  for (let i = 0; i < all48Keys.length; i++) {
    const eventKey = all48Keys[i];
    const wired = combinedWiring.includes(`'${eventKey}'`) || auditMappedKeys.has(eventKey);
    assert.equal(wired, true, `AntiNuke eventKey "${eventKey}" is NOT wired in index.js or antiNukeGateway.js`);

    const res = await handleAntiNukeSecurityEvent({
      guild,
      eventKey,
      executor: { id: `500000000000000${String(i).padStart(3, '0')}`, tag: `Attacker${i}#0001`, bot: false },
      targetId: `target_${i}`,
      eventId: `audit_ev_${gId}_${i}`,
    });
    assert.equal(res.handled, true, `Event "${eventKey}" must be handled by AntiNuke engine`);
    assert.equal(res.punishment.success, true, `Punishment for "${eventKey}" must succeed`);
  }

  // 19 ban events + 29 timeout events = 48 total
  assert.equal(bans, 19);
  assert.equal(timeouts, 29);

  // Whitelisted executor excluded while non-whitelisted executor is still punished
  addAntiNukeWhitelist(gId, '600000000000000001', 'user');
  const wlSkip = await handleAntiNukeSecurityEvent({
    guild,
    eventKey: 'channelDelete',
    executor: { id: '600000000000000001', bot: false },
    eventId: `wl_skip_${gId}`,
  });
  assert.equal(wlSkip.handled, false);
  assert.equal(wlSkip.skipped, true);

  const nonWlHit = await handleAntiNukeSecurityEvent({
    guild,
    eventKey: 'channelDelete',
    executor: { id: '600000000000000002', bot: false },
    eventId: `non_wl_hit_${gId}`,
  });
  assert.equal(nonWlHit.handled, true);
  removeAntiNukeWhitelist(gId, '600000000000000001', 'user');
});

test('AUDIT-P4: AntiNuke handles kick punishment, missing ViewAuditLog, audit-log delay retry, and Discord 403/429/500 errors safely', async () => {
  _clearDetectorCache();
  _clearPunishmentCooldowns();

  // 1. Custom kick punishment
  const gKick = `audit_an_kick_${Date.now()}`;
  setEventPunishment(gKick, 'channelCreate', 'kick', 0);
  let kicked = false;
  const guildKick = makeGuild(gKick, {
    members: {
      cache: new Map([['700000000000000001', { id: '700000000000000001', roles: { highest: { position: 5 } }, kick: async () => { kicked = true; } }]]),
      me: { id: '100000000000000002', permissions: { has: () => true }, roles: { highest: { position: 50 } } },
    },
  });
  const kickRes = await executeAntiNukePunishment(guildKick, { id: '700000000000000001' }, 'channelCreate');
  assert.equal(kickRes.success, true);
  assert.equal(kicked, true);

  // 2. Missing ViewAuditLog permission -> safely refuses attribution (no false punishment)
  const guildNoAuditPerm = makeGuild(`audit_no_perm_${Date.now()}`, {
    members: {
      cache: new Map(),
      me: { id: '100000000000000002', permissions: { has: () => false }, roles: { highest: { position: 50 } } },
    },
    fetchAuditLogs: async () => ({ entries: [] }),
  });
  const noPermAudit = await resolveAuditExecutor(guildNoAuditPerm, AuditLogEvent.ChannelDelete, 'ch_1', { maxRetries: 0 });
  assert.equal(noPermAudit.executor, null);
  assert.ok(noPermAudit.reason.includes('ViewAuditLog'));

  // 3. Delayed audit log (appears on attempt 2)
  let fetchAttempt = 0;
  const guildDelayed = makeGuild(`audit_delayed_${Date.now()}`, {
    fetchAuditLogs: async () => {
      fetchAttempt++;
      if (fetchAttempt < 2) return { entries: [] };
      return {
        entries: [{
          action: AuditLogEvent.ChannelDelete,
          createdTimestamp: Date.now(),
          target: { id: 'ch_delay_1' },
          executor: { id: '700000000000000009', tag: 'Delayed#0001' },
        }],
      };
    },
  });
  const delayedRes = await resolveAuditExecutor(guildDelayed, AuditLogEvent.ChannelDelete, 'ch_delay_1', { maxRetries: 2, retryDelayMs: 10 });
  assert.equal(delayedRes.executor?.id, '700000000000000009');

  // 4. Discord API 403, 429, 500 errors handled cleanly without throwing
  for (const [code, msg] of [[403, 'Missing Permissions'], [429, 'You are being rate limited'], [500, 'Internal Server Error']]) {
    const gErr = `audit_err_${code}_${Date.now()}`;
    const errGuild = makeGuild(gErr, {
      bans: { create: async () => { throw Object.assign(new Error(msg), { status: code, code }); } },
    });
    const res = await executeAntiNukePunishment(errGuild, { id: `700000000000000${code}` }, 'channelDelete');
    assert.equal(res.executed, true);
    assert.equal(res.success, false);
    assert.ok(res.result.includes('BAN Failed'));
  }
});

test('AUDIT-P5-P7: AutoMod false positives, edited-message interception, whitelist/ignore combinations, and API error safety', async () => {
  _clearProcessedMessages();
  _resetAutoModTrackers();

  const gId = `audit_am_full_${Date.now()}`;
  const baseGuild = makeGuild(gId);
  assert.equal(AUTOMOD_MODULES.length, 19);

  const mkMsg = (overrides = {}) => ({
    id: `m_${Math.random().toString(36).slice(2)}`,
    content: '',
    attachments: [],
    mentions: { everyone: false, users: new Map(), roles: new Map() },
    channel: { id: 'ch_general', name: 'general' },
    author: { id: '800000000000000001', tag: 'Member#0001', bot: false },
    member: {
      id: '800000000000000001',
      permissions: { has: () => false },
      roles: { cache: new Map(), highest: { position: 5 } },
      timeout: async () => ({}),
      kick: async () => ({}),
    },
    guild: baseGuild,
    delete: async () => ({}),
    ...overrides,
  });

  // 1. Benign messages (false positive checks)
  const benignSamples = [
    'Hello everyone, welcome to the server!',
    'Watch this tutorial: https://youtube.com/watch?v=dQw4w9WgXcQ',
    'OK',
    'Thanks <@111> and <@222>!',
  ];
  for (const text of benignSamples) {
    const res = await processAutoModMessage(mkMsg({ content: text }));
    assert.equal(res.intercepted, false, `False positive on benign message: "${text}"`);
  }

  // 2. Edited message interception (clean initial message -> edited to scam link with same message.id)
  const editMsgId = `edit_msg_${Date.now()}`;
  const editAuthor = { id: '800000000000000002', tag: 'Editor#0001', bot: false };
  const cleanFirst = await processAutoModMessage(mkMsg({ id: editMsgId, author: editAuthor, content: 'Nice chat today' }));
  assert.equal(cleanFirst.intercepted, false);
  const editedBad = await processAutoModMessage(mkMsg({ id: editMsgId, author: editAuthor, content: 'claim free nitro at dlscord.gift/free' }));
  assert.equal(editedBad.intercepted, true);
  assert.equal(editedBad.moduleKey, 'antiFakeNitroLinks');

  // 3. Combined whitelist + ignore channel + ignore role does not bypass unrelated users
  addAutoModWhitelist(gId, '800000000000000010', 'user');
  addIgnoredChannel(gId, 'ch_ignored');
  addIgnoredRole(gId, 'role_ignored');

  assert.equal((await processAutoModMessage(mkMsg({ author: { id: '800000000000000010', bot: false }, content: 'discord.gg/abc' }))).intercepted, false);
  assert.equal((await processAutoModMessage(mkMsg({ channel: { id: 'ch_ignored' }, content: 'discord.gg/abc' }))).intercepted, false);
  const roleMember = {
    id: '800000000000000011',
    roles: { cache: new Map([['role_ignored', { id: 'role_ignored' }]]), highest: { position: 5 } },
    timeout: async () => ({}),
  };
  assert.equal((await processAutoModMessage(mkMsg({ author: { id: '800000000000000011', bot: false }, member: roleMember, content: 'discord.gg/abc' }))).intercepted, false);

  // Unrelated user in normal channel is STILL protected
  const normalHit = await processAutoModMessage(mkMsg({ author: { id: '800000000000000099', bot: false }, content: 'discord.gg/abc' }));
  assert.equal(normalHit.intercepted, true);
  assert.equal(normalHit.moduleKey, 'antiInvites');

  // 4. Discord API failure during AutoMod punishment is logged safely without crashing
  setAutoModPunishment(gId, 'antiInvites', 'timeout', 300);
  const failMsg = mkMsg({
    author: { id: '800000000000000088', bot: false },
    content: 'discord.gg/crash',
    member: {
      id: '800000000000000088',
      roles: { cache: new Map(), highest: { position: 5 } },
      timeout: async () => { throw Object.assign(new Error('Missing Permissions'), { code: 50013 }); },
    },
  });
  const failRes = await processAutoModMessage(failMsg);
  assert.equal(failRes.intercepted, true);
  assert.equal(failRes.punishment.success, false);
  assert.ok(failRes.punishment.result.includes('Missing Permissions'));

  removeAutoModWhitelist(gId, '800000000000000010', 'user');
  resetAutoModIgnores(gId);
});

test('AUDIT-P9: Corrupted guild JSON recovers safely to defaults and package.json has zero forbidden DB dependencies', () => {
  const corruptId = trackGuild(`audit_corrupt_${Date.now()}`);
  fs.writeFileSync(path.join(GUILDS_DIR, `${corruptId}.json`), '{ broken json !!!', 'utf8');

  // Must not throw; recovers cleanly with default config
  const cfg = getGuildConfig(corruptId, 'Corrupt Guild');
  assert.ok(cfg && cfg.guildId === corruptId);
  assert.equal(getAutoModConfig(corruptId).enabled, true);
  assert.equal(getAntiNukeConfig(corruptId).modules.linkedRoleProtection, true);

  // Forbidden DB dependency scan
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const allDeps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
  for (const forbidden of ['mongodb', 'mongoose', 'redis', 'ioredis']) {
    assert.equal(allDeps[forbidden], undefined, `Forbidden dependency "${forbidden}" found in package.json`);
  }
});

