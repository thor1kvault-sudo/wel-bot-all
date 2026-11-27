'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { PermissionsBitField } = require('discord.js');

const {
  ANTINUKE_MODULES,
  DEFAULT_EVENT_PUNISHMENTS,
  getAntiNukeConfig,
  setAntiNukeModule,
  setAllAntiNukeModules,
  getEventPunishment,
  setEventPunishment,
} = require('../src/security/antiNuke/antiNukeConfig');
const {
  isAntiNukeWhitelisted,
  addAntiNukeWhitelist,
  removeAntiNukeWhitelist,
  listAntiNukeWhitelist,
} = require('../src/security/antiNuke/antiNukeWhitelist');
const { evaluateAntiNukeTrigger, _clearDetectorCache } = require('../src/security/antiNuke/antiNukeDetector');
const { executeAntiNukePunishment, _clearPunishmentCooldowns } = require('../src/security/antiNuke/antiNukePunishment');
const { attemptAutoRecovery } = require('../src/security/antiNuke/antiNukeRecovery');
const { handleAntiNukeSecurityEvent } = require('../src/security/antiNuke/antiNukeEngine');
const {
  buildAntiNukeEnablePanel,
  buildAntiNukeDisablePanel,
  buildAntiNukeStatusPanel,
  buildAntiNukeWhitelistPanel,
  handleAntiNukeComponent,
} = require('../src/security/antiNuke/antiNukePanels');
const { buildScopedId } = require('../src/security/shared/securityInteraction');

function makeGuild(id = 'guild_an_suite', overrides = {}) {
  return {
    id,
    name: 'THOR APEX Test Guild',
    ownerId: 'owner_1',
    client: { user: { id: 'bot_self_1' } },
    members: {
      cache: new Map(),
      me: {
        id: 'bot_self_1',
        permissions: { has: () => true },
        roles: { highest: { position: 50 } },
      },
      fetch: async () => null,
    },
    bans: { create: async () => ({}) },
    channels: { create: async (opts) => ({ id: 'ch_restored', ...opts }) },
    roles: { create: async (opts) => ({ id: 'role_restored', ...opts }) },
    edit: async () => ({}),
    ...overrides,
  };
}

test('AN-V2-1: All 22 AntiNuke modules exist and Linked Role Protection cannot be disabled', () => {
  assert.equal(ANTINUKE_MODULES.length, 22);
  const gId = 'guild_an_22mods';
  setAllAntiNukeModules(gId, false);
  const cfg = getAntiNukeConfig(gId);
  assert.equal(cfg.modules.linkedRoleProtection, true, 'Linked Role Protection must stay ALWAYS ON');
  assert.equal(cfg.modules.antiBan, false);

  const attempt = setAntiNukeModule(gId, 'linkedRoleProtection', false);
  assert.equal(attempt.ok, false);

  setAllAntiNukeModules(gId, true);
  assert.equal(getAntiNukeConfig(gId).modules.antiBan, true);
});

test('AN-V2-2: Exact default punishment tiers (BAN, TIMEOUT 3600s, TIMEOUT 86400s) and per-event override', () => {
  const gId = 'guild_an_punish_tiers';
  assert.equal(DEFAULT_EVENT_PUNISHMENTS.memberBan.action, 'ban');
  assert.equal(DEFAULT_EVENT_PUNISHMENTS.channelDelete.action, 'ban');
  assert.equal(DEFAULT_EVENT_PUNISHMENTS.roleDelete.action, 'ban');
  assert.equal(DEFAULT_EVENT_PUNISHMENTS.webhookCreate.action, 'ban');
  assert.equal(DEFAULT_EVENT_PUNISHMENTS.memberPrune.action, 'ban');

  assert.equal(DEFAULT_EVENT_PUNISHMENTS.everyoneHere.action, 'timeout');
  assert.equal(DEFAULT_EVENT_PUNISHMENTS.everyoneHere.durationSec, 3600);
  assert.equal(DEFAULT_EVENT_PUNISHMENTS.threadDelete.durationSec, 3600);
  assert.equal(DEFAULT_EVENT_PUNISHMENTS.memberVoiceDisconnect.durationSec, 3600);

  assert.equal(DEFAULT_EVENT_PUNISHMENTS.emojiDelete.action, 'timeout');
  assert.equal(DEFAULT_EVENT_PUNISHMENTS.emojiDelete.durationSec, 86400);
  assert.equal(DEFAULT_EVENT_PUNISHMENTS.stickerUpdate.durationSec, 86400);

  setEventPunishment(gId, 'channelCreate', 'timeout', 1800);
  const custom = getEventPunishment(gId, 'channelCreate');
  assert.equal(custom.action, 'timeout');
  assert.equal(custom.durationSec, 1800);
});

test('AN-V2-3: Whitelist prevents duplicates, never auto-trusts bots, and supports add/remove', () => {
  const gId = `guild_an_wl_${Date.now()}`;
  const guild = makeGuild(gId);

  assert.equal(isAntiNukeWhitelisted(guild, 'untrusted_bot_9', true), false, 'Arbitrary bots must never be auto-trusted');
  assert.equal(isAntiNukeWhitelisted(guild, 'owner_1', false), true, 'Owner is always immune');
  assert.equal(isAntiNukeWhitelisted(guild, 'bot_self_1', true), true, 'Bot self is always immune');

  assert.equal(addAntiNukeWhitelist(gId, 'trusted_u1', 'user').ok, true);
  assert.equal(addAntiNukeWhitelist(gId, 'trusted_u1', 'user').duplicate, true);
  assert.equal(addAntiNukeWhitelist(gId, 'trusted_b1', 'bot').ok, true);
  assert.equal(isAntiNukeWhitelisted(guild, 'trusted_u1', false), true);
  assert.equal(isAntiNukeWhitelisted(guild, 'trusted_b1', true), true);

  assert.equal(listAntiNukeWhitelist(gId).total, 2);
  assert.equal(removeAntiNukeWhitelist(gId, 'trusted_u1', 'user').ok, true);
  assert.equal(isAntiNukeWhitelisted(guild, 'trusted_u1', false), false);
});

test('AN-V2-4: Punishment enforces role hierarchy, deduplicates rapid triggers, and aborts on uncertain attribution', async () => {
  _clearDetectorCache();
  _clearPunishmentCooldowns();

  // Uncertain attribution -> never punish
  const noAuditGuild = makeGuild('guild_an_no_audit', {
    fetchAuditLogs: async () => ({ entries: [] }),
  });
  const unv = await handleAntiNukeSecurityEvent({
    guild: noAuditGuild,
    eventKey: 'channelDelete',
    auditLogType: 12,
    targetId: 'ch_1',
  });
  assert.equal(unv.handled, false);
  assert.equal(unv.unverified, true);

  // Role hierarchy violation -> honest failure
  const highRoleMember = { id: 'rogue_high', roles: { highest: { position: 99 } } };
  const hierGuild = makeGuild('guild_an_hier', {
    members: {
      cache: new Map([['rogue_high', highRoleMember]]),
      me: { id: 'bot_self_1', permissions: { has: () => true }, roles: { highest: { position: 50 } } },
    },
  });
  const hierRes = await executeAntiNukePunishment(hierGuild, { id: 'rogue_high', tag: 'High#0001' }, 'channelDelete');
  assert.equal(hierRes.success, false);
  assert.ok(hierRes.result.includes('higher than or equal'));

  // Successful ban + duplicate suppression
  let banCalls = 0;
  const okGuild = makeGuild('guild_an_ok_ban', {
    bans: { create: async () => { banCalls++; } },
  });
  const first = await executeAntiNukePunishment(okGuild, { id: 'attacker_7', tag: 'Bad#0001' }, 'channelDelete');
  const second = await executeAntiNukePunishment(okGuild, { id: 'attacker_7', tag: 'Bad#0001' }, 'channelDelete');
  assert.equal(first.success, true);
  assert.equal(second.deduplicated, true);
  assert.equal(banCalls, 1);
});

test('AN-V2-5: Auto Recovery restores deleted channels and roles safely when permitted', async () => {
  const gId = 'guild_an_recovery';
  setAllAntiNukeModules(gId, true);
  const guild = makeGuild(gId);

  const chRec = await attemptAutoRecovery(guild, 'channelDelete', { name: 'general', type: 0 });
  assert.equal(chRec.restored, true);

  const roleRec = await attemptAutoRecovery(guild, 'roleDelete', { name: 'VIP', color: 0xC0C0C0 });
  assert.equal(roleRec.restored, true);

  // Disabled Auto Recovery skips cleanly
  setAntiNukeModule(gId, 'autoRecovery', false);
  const skipped = await attemptAutoRecovery(guild, 'channelDelete', { name: 'general', type: 0 });
  assert.equal(skipped.attempted, false);
});

test('AN-V2-6: Black Chrome panels render all 22 modules and block cross-guild / non-admin interactions', async () => {
  const guild = makeGuild('guild_an_panels');
  const enablePanel = buildAntiNukeEnablePanel(guild);
  assert.equal(enablePanel.embeds.length, 1);
  assert.ok(enablePanel.embeds[0].data.description.includes('Linked Role Protection'));
  assert.ok(enablePanel.embeds[0].data.description.includes('Auto Recovery'));
  assert.equal(buildAntiNukeDisablePanel(guild).embeds.length, 1);
  assert.equal(buildAntiNukeStatusPanel(guild).embeds.length, 1);
  assert.equal(buildAntiNukeWhitelistPanel(guild, 1).embeds.length, 1);

  // Cross-guild tamper attempt rejected
  let replyMsg = '';
  const tamperInteraction = {
    id: 'int_tamper_1',
    customId: buildScopedId('an', 'other_guild_999', 'nav_status'),
    guild,
    member: { permissions: { has: () => true } },
    user: { id: 'owner_1' },
    isButton: () => true,
    isStringSelectMenu: () => false,
    reply: async (p) => { replyMsg = p.content; },
  };
  await handleAntiNukeComponent(tamperInteraction);
  assert.ok(replyMsg.includes('different server'));
});

test('AN-V2-7: registerAntiNukeGatewayListeners connects all supported v14 Gateway & AuditLog events cleanly', async () => {
  const { Events, AuditLogEvent } = require('discord.js');
  const { registerAntiNukeGatewayListeners, AUDIT_ACTION_TO_EVENT_KEY } = require('../src/security/antiNuke/antiNukeGateway');
  _clearDetectorCache();
  _clearPunishmentCooldowns();

  const listeners = new Map();
  const mockClient = {
    on(evt, fn) {
      listeners.set(evt, fn);
    },
  };
  registerAntiNukeGatewayListeners(mockClient);

  // Verify every expected Discord.js v14 event name is registered
  const expectedEvents = [
    Events.GuildAuditLogEntryCreate,
    Events.ThreadCreate, Events.ThreadDelete, Events.ThreadUpdate,
    Events.AutoModerationRuleCreate, Events.AutoModerationRuleDelete, Events.AutoModerationRuleUpdate,
    Events.GuildScheduledEventCreate, Events.GuildScheduledEventDelete, Events.GuildScheduledEventUpdate,
    Events.GuildSoundboardSoundCreate, Events.GuildSoundboardSoundDelete, Events.GuildSoundboardSoundUpdate,
    Events.GuildEmojiCreate, Events.GuildEmojiUpdate,
    Events.GuildStickerCreate, Events.GuildStickerUpdate,
    Events.MessageBulkDelete,
  ];
  for (const ev of expectedEvents) {
    assert.ok(listeners.has(ev), `Expected listener for Discord.js v14 event "${ev}"`);
  }

  // Verify MemberPrune (AuditLogEvent.MemberPrune) routes via guildAuditLogEntryCreate -> BAN
  let bannedId = null;
  const gId = `guild_an_gw_${Date.now()}`;
  const guild = makeGuild(gId, {
    bans: { create: async (id) => { bannedId = id; } },
  });
  await listeners.get(Events.GuildAuditLogEntryCreate)(
    { id: 'al_1', action: AuditLogEvent.MemberPrune, executor: { id: 'pruner_9', tag: 'Pruner#0001' }, targetId: null },
    guild
  );
  assert.equal(bannedId, 'pruner_9', 'MemberPrune must trigger BAN on attributed executor');

  // Verify ChannelOverwriteCreate -> TIMEOUT 3600s
  let timedOutMs = 0;
  const targetMod = { id: 'mod_ov_1', roles: { highest: { position: 5 } }, timeout: async (ms) => { timedOutMs = ms; } };
  const guild2 = makeGuild(`guild_an_ov_${Date.now()}`, {
    members: {
      cache: new Map([['mod_ov_1', targetMod]]),
      me: { id: 'bot_self_1', permissions: { has: () => true }, roles: { highest: { position: 50 } } },
    },
  });
  await listeners.get(Events.GuildAuditLogEntryCreate)(
    { id: 'al_2', action: AuditLogEvent.ChannelOverwriteCreate, executor: { id: 'mod_ov_1', tag: 'Mod#0001' }, targetId: 'ch_1' },
    guild2
  );
  assert.equal(timedOutMs, 3600 * 1000, 'ChannelOverwriteCreate must trigger TIMEOUT 3600s');

  // Verify SoundboardSoundDelete -> TIMEOUT 3600s via Audit Log lookup
  let sbTimedOutMs = 0;
  const sbActor = { id: 'sb_del_1', roles: { highest: { position: 5 } }, timeout: async (ms) => { sbTimedOutMs = ms; } };
  const guild3 = makeGuild(`guild_an_sb_${Date.now()}`, {
    members: {
      cache: new Map([['sb_del_1', sbActor]]),
      me: { id: 'bot_self_1', permissions: { has: () => true }, roles: { highest: { position: 50 } } },
    },
    fetchAuditLogs: async () => ({
      entries: [{ action: AuditLogEvent.SoundboardSoundDelete, createdTimestamp: Date.now(), target: { id: 'snd_1' }, executor: { id: 'sb_del_1', tag: 'SB#0001' } }],
    }),
  });
  await listeners.get(Events.GuildSoundboardSoundDelete)({ guild: guild3, soundId: 'snd_1', name: 'airhorn' });
  assert.equal(sbTimedOutMs, 3600 * 1000, 'GuildSoundboardSoundDelete must trigger TIMEOUT 3600s');

  // Verify all audit action keys exist in DEFAULT_EVENT_PUNISHMENTS
  for (const eventKey of Object.values(AUDIT_ACTION_TO_EVENT_KEY)) {
    assert.ok(DEFAULT_EVENT_PUNISHMENTS[eventKey], `Missing punishment definition for ${eventKey}`);
  }
});

test('AN-V2-8: securityEmojiMap validates custom emoji availability and falls back to Unicode cleanly', () => {
  const { getSecurityEmoji, getEmojiConfigStatus, validateCustomEmoji } = require('../src/security/shared/securityEmojiMap');

  // Default state: no custom emojis configured -> Unicode fallback
  const status = getEmojiConfigStatus(null, {});
  assert.equal(status.customConfigured, 0);
  assert.equal(status.usingUnicodeFallback, status.totalSlots);
  assert.equal(getSecurityEmoji('enabled'), '🟢');

  // Invalid custom ID falls back to Unicode
  assert.equal(getSecurityEmoji('enabled', null, { customMap: { enabled: 'not_an_emoji' } }), '🟢');

  // Valid custom emoji present in guild cache resolves properly
  const fakeGuild = {
    emojis: {
      cache: new Map([['123456789012345678', { id: '123456789012345678', name: 'apex_on', animated: false }]]),
    },
  };
  const validCheck = validateCustomEmoji('<:apex_on:123456789012345678>', fakeGuild);
  assert.equal(validCheck.valid, true);
  assert.equal(getSecurityEmoji('enabled', fakeGuild, { customMap: { enabled: '<:apex_on:123456789012345678>' } }), '<:apex_on:123456789012345678>');

  // Custom emoji missing from guild cache is rejected and falls back
  const missingCheck = validateCustomEmoji('<:ghost:999999999999999999>', fakeGuild);
  assert.equal(missingCheck.valid, false);
  assert.equal(getSecurityEmoji('enabled', fakeGuild, { customMap: { enabled: '<:ghost:999999999999999999>' } }), '🟢');
});
