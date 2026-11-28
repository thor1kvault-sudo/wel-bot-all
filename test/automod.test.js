'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  AUTOMOD_MODULES,
  getAutoModConfig,
  setAutoModModule,
  setAllAutoModModules,
  setAutoModPunishment,
  resetAutoModPunishment,
} = require('../src/security/autoMod/autoModConfig');
const { detectAutoModViolation, _resetAutoModTrackers } = require('../src/security/autoMod/autoModDetector');
const { executeAutoModPunishment } = require('../src/security/autoMod/autoModPunishment');
const { processAutoModMessage, _clearProcessedMessages } = require('../src/security/autoMod/autoModEngine');
const { addAutoModWhitelist, removeAutoModWhitelist, isAutoModWhitelisted } = require('../src/security/autoMod/autoModWhitelist');
const { addIgnoredChannel, removeIgnoredChannel, addIgnoredRole, removeIgnoredRole, resetAutoModIgnores, isAutoModIgnored } = require('../src/security/autoMod/autoModIgnore');
const { getAntiNukeConfig } = require('../src/security/antiNuke/antiNukeConfig');
const {
  buildAutoModEnablePanel,
  buildAutoModDisablePanel,
  buildAutoModStatusPanel,
  buildAutoModPunishmentPanel,
  buildAutoModWhitelistPanel,
} = require('../src/security/autoMod/autoModPanels');

function makeMsg({
  guildId = 'guild_am_suite',
  userId = 'member_1',
  channelId = 'ch_1',
  content = '',
  attachments = [],
  mentions = {},
  id = `msg_${Math.random().toString(36).slice(2)}`,
} = {}) {
  return {
    id,
    content,
    attachments,
    mentions: {
      everyone: Boolean(mentions.everyone),
      users: mentions.users || new Map(),
      roles: mentions.roles || new Map(),
    },
    channel: { id: channelId, name: 'general' },
    author: { id: userId, tag: 'User#0001', bot: false },
    member: {
      id: userId,
      permissions: { has: () => false },
      roles: { cache: new Map(), highest: { position: 5 } },
      timeout: async () => ({}),
      kick: async () => ({}),
    },
    guild: {
      id: guildId,
      name: 'AutoMod Guild',
      ownerId: 'owner_999',
      client: { user: { id: 'bot_self' } },
      members: {
        me: { id: 'bot_self', permissions: { has: () => true }, roles: { highest: { position: 50 } } },
      },
      bans: { create: async () => ({}) },
    },
    delete: async () => ({}),
  };
}

test('AM-V2-1: All 19 AutoMod modules are enabled by default with exact default punishments', () => {
  assert.equal(AUTOMOD_MODULES.length, 19);
  const cfg = getAutoModConfig('guild_am_defaults_check');
  assert.equal(cfg.enabled, true);
  for (const mod of AUTOMOD_MODULES) {
    assert.equal(cfg.modules[mod.key], true, `${mod.key} must be enabled by default`);
    const expected = mod.key === 'antiImageScam' ? 'timeout_delete' : 'timeout';
    assert.equal(cfg.punishments[mod.key].action, expected, `${mod.key} default action mismatch`);
  }
});

test('AM-V2-2: Every single one of the 19 AutoMod detectors triggers accurately', () => {
  _resetAutoModTrackers();
  const gId = 'guild_am_all19';
  const cfg = getAutoModConfig(gId);

  // 1. Anti Executable Attachments
  assert.equal(detectAutoModViolation(makeMsg({ guildId: gId, attachments: [{ name: 'payload.exe', contentType: 'application/x-msdownload' }] }), cfg).moduleKey, 'antiExecutableAttachments');
  // 2. Anti Fake Nitro Links
  assert.equal(detectAutoModViolation(makeMsg({ guildId: gId, content: 'claim free nitro at dlscord.gift/promo' }), cfg).moduleKey, 'antiFakeNitroLinks');
  // 3. Anti Credential Phishing
  assert.equal(detectAutoModViolation(makeMsg({ guildId: gId, content: 'Please verify your discord account token here' }), cfg).moduleKey, 'antiCredentialPhishing');
  // 4. Anti Scam Giveaways
  assert.equal(detectAutoModViolation(makeMsg({ guildId: gId, content: 'Free crypto giveaway claim now!' }), cfg).moduleKey, 'antiScamGiveaways');
  // 5. Anti Image Scam (image + scam text)
  assert.equal(detectAutoModViolation(makeMsg({ guildId: gId, content: 'Claim your BTC bonus promo code!', attachments: [{ name: 'promo.png', contentType: 'image/png' }] }), cfg).moduleKey, 'antiImageScam');
  // 6. Anti Obfuscated Links
  assert.equal(detectAutoModViolation(makeMsg({ guildId: gId, content: 'visit evil-site[.]com now' }), cfg).moduleKey, 'antiObfuscatedLinks');
  // 7. Anti NSFW Link
  assert.equal(detectAutoModViolation(makeMsg({ guildId: gId, content: 'check https://pornhub.com/video' }), cfg).moduleKey, 'antiNsfwLink');
  // 8. Anti URL Shortener
  assert.equal(detectAutoModViolation(makeMsg({ guildId: gId, content: 'open https://bit.ly/3xYzAbC' }), cfg).moduleKey, 'antiUrlShortener');
  // 9. Anti Invites
  assert.equal(detectAutoModViolation(makeMsg({ guildId: gId, content: 'join discord.gg/testserver' }), cfg).moduleKey, 'antiInvites');
  // 10. Anti Link
  assert.equal(detectAutoModViolation(makeMsg({ guildId: gId, content: 'visit https://random-external-site.org/page' }), cfg).moduleKey, 'antiLink');
  // 11. Anti Server Mention
  assert.equal(detectAutoModViolation(makeMsg({ guildId: gId, content: 'hello @everyone', mentions: { everyone: true } }), cfg).moduleKey, 'antiServerMention');
  // 12. Anti Mass Mention
  assert.equal(detectAutoModViolation(makeMsg({ guildId: gId, content: '<@1> <@2> <@3> <@4> <@5>' }), cfg).moduleKey, 'antiMassMention');
  // 13. Anti Emoji Spam
  assert.equal(detectAutoModViolation(makeMsg({ guildId: gId, content: '🔥🔥🔥🔥🔥🔥🔥🔥🔥' }), cfg).moduleKey, 'antiEmojiSpam');
  // 14. Anti Caps
  assert.equal(detectAutoModViolation(makeMsg({ guildId: gId, content: 'THIS IS ALL UPPERCASE SHOUTING MESSAGE' }), cfg).moduleKey, 'antiCaps');
  // 15. Anti Repeated Lines
  assert.equal(detectAutoModViolation(makeMsg({ guildId: gId, content: 'spam line\nspam line\nspam line\nspam line' }), cfg).moduleKey, 'antiRepeatedLines');
  // 16. Anti Attachment Flood
  assert.equal(detectAutoModViolation(makeMsg({ guildId: gId, userId: 'u_att', attachments: [{ name: '1.txt' }, { name: '2.txt' }, { name: '3.txt' }, { name: '4.txt' }, { name: '5.txt' }] }), cfg).moduleKey, 'antiAttachmentFlood');
  // 17. Anti Cross-Channel Spam
  const t0 = Date.now();
  detectAutoModViolation(makeMsg({ guildId: gId, userId: 'u_cc', channelId: 'c1', content: 'buy cheap coins today' }), cfg, t0);
  detectAutoModViolation(makeMsg({ guildId: gId, userId: 'u_cc', channelId: 'c2', content: 'buy cheap coins today' }), cfg, t0 + 500);
  assert.equal(detectAutoModViolation(makeMsg({ guildId: gId, userId: 'u_cc', channelId: 'c3', content: 'buy cheap coins today' }), cfg, t0 + 1000).moduleKey, 'antiCrossChannelSpam');
  // 18. Anti Duplicate Message
  detectAutoModViolation(makeMsg({ guildId: gId, userId: 'u_dup', channelId: 'c9', content: 'identical chat spam' }), cfg, t0);
  detectAutoModViolation(makeMsg({ guildId: gId, userId: 'u_dup', channelId: 'c9', content: 'identical chat spam' }), cfg, t0 + 500);
  assert.equal(detectAutoModViolation(makeMsg({ guildId: gId, userId: 'u_dup', channelId: 'c9', content: 'identical chat spam' }), cfg, t0 + 1000).moduleKey, 'antiDuplicateMessage');
  // 19. Anti Spam (5 messages in 5s)
  for (let i = 0; i < 4; i++) {
    detectAutoModViolation(makeMsg({ guildId: gId, userId: 'u_vel', content: `unique msg ${i}` }), cfg, t0 + i * 100);
  }
  assert.equal(detectAutoModViolation(makeMsg({ guildId: gId, userId: 'u_vel', content: 'unique msg 4' }), cfg, t0 + 500).moduleKey, 'antiSpam');
});

test('AM-V2-3: All 6 configurable punishment actions execute and reset to default cleanly', async () => {
  const gId = 'guild_am_actions';
  for (const act of ['warn', 'delete', 'timeout', 'kick', 'ban', 'timeout_delete']) {
    const setRes = setAutoModPunishment(gId, 'antiLink', act, 600);
    assert.equal(setRes.ok, true);
    const execRes = await executeAutoModPunishment(makeMsg({ guildId: gId, content: 'https://evil.org' }), 'antiLink', 'Test link');
    assert.equal(execRes.executed, true);
    assert.equal(execRes.success, true, `Action ${act} should succeed`);
  }
  resetAutoModPunishment(gId, 'antiLink');
  assert.equal(getAutoModConfig(gId).punishments.antiLink.action, 'timeout');
});

test('AM-V2-4: Whitelist & Ignore channels/roles bypass AutoMod without disabling AntiNuke', async () => {
  _clearProcessedMessages();
  const gId = 'guild_am_wl_ig';
  const wlUserId = '888000000000000001';
  const msg = makeMsg({ guildId: gId, userId: wlUserId, channelId: 'ig_ch', content: 'join discord.gg/test' });

  // Whitelist test
  assert.equal(addAutoModWhitelist(gId, wlUserId, 'user').ok, true);
  assert.equal(isAutoModWhitelisted(msg.guild, wlUserId, false), true);
  const resWl = await processAutoModMessage(msg);
  assert.equal(resWl.intercepted, false);
  assert.equal(removeAutoModWhitelist(gId, wlUserId, 'user').ok, true);

  // Ignore channel test
  addIgnoredChannel(gId, 'ig_ch');
  assert.equal(isAutoModIgnored(gId, 'ig_ch', msg.member), true);
  const resIg = await processAutoModMessage(msg);
  assert.equal(resIg.intercepted, false);
  // AntiNuke remains active!
  assert.equal(getAntiNukeConfig(gId).enabled, true);

  removeIgnoredChannel(gId, 'ig_ch');
  addIgnoredRole(gId, 'role_staff');
  assert.equal(removeIgnoredRole(gId, 'role_staff').ok, true);
  resetAutoModIgnores(gId);
});

test('AM-V2-5: Enable All / Disable All and all Black Chrome AutoMod panels render cleanly', () => {
  const guild = { id: 'guild_am_panels', name: 'Panel Guild' };
  setAllAutoModModules(guild.id, false);
  assert.equal(getAutoModConfig(guild.id).enabled, false);
  setAllAutoModModules(guild.id, true);
  assert.equal(getAutoModConfig(guild.id).enabled, true);

  assert.equal(buildAutoModEnablePanel(guild).embeds.length, 1);
  assert.equal(buildAutoModDisablePanel(guild).embeds.length, 1);
  assert.equal(buildAutoModStatusPanel(guild).embeds.length, 1);
  assert.equal(buildAutoModPunishmentPanel(guild, 'antiImageScam').embeds.length, 1);
  assert.equal(buildAutoModWhitelistPanel(guild, 1).embeds.length, 1);
});

test('AM-V2-6: Message edit deduplication inspects clean-to-bad & bad-to-worse edits while suppressing identical replays', async () => {
  _clearProcessedMessages();
  _resetAutoModTrackers();
  const gId = `guild_am_edits_${Date.now()}`;
  setAutoModPunishment(gId, 'antiInvites', 'warn');
  setAutoModPunishment(gId, 'antiFakeNitroLinks', 'timeout', 600);

  const msgId = `msg_edit_ver_${Date.now()}`;

  // 1. Clean initial message -> not intercepted
  const cleanMsg = { ...makeMsg({ guildId: gId, id: msgId, userId: '888000000000000011', content: 'hello friends' }), editedTimestamp: null };
  const r1 = await processAutoModMessage(cleanMsg);
  assert.equal(r1.intercepted, false);

  // 2. Clean-to-bad edit (editedTimestamp = 1000) -> intercepted (antiInvites -> warn)
  const badEdit1 = { ...makeMsg({ guildId: gId, id: msgId, userId: '888000000000000011', content: 'join discord.gg/bad1' }), editedTimestamp: 1000 };
  const r2 = await processAutoModMessage(badEdit1);
  assert.equal(r2.intercepted, true);
  assert.equal(r2.moduleKey, 'antiInvites');

  // 3. Repeated identical replay of same message version (same id + editedTimestamp = 1000) -> suppressed as duplicate
  const dupReplay = { ...makeMsg({ guildId: gId, id: msgId, userId: '888000000000000011', content: 'join discord.gg/bad1' }), editedTimestamp: 1000 };
  const r3 = await processAutoModMessage(dupReplay);
  assert.equal(r3.intercepted, false);
  assert.equal(r3.duplicate, true);

  // 4. Bad-to-worse edit (new editedTimestamp = 2000) -> independently inspected & punished (antiFakeNitroLinks)
  const worseEdit = { ...makeMsg({ guildId: gId, id: msgId, userId: '888000000000000011', content: 'free nitro at dlscord.gift/scam' }), editedTimestamp: 2000 };
  const r4 = await processAutoModMessage(worseEdit);
  assert.equal(r4.intercepted, true);
  assert.equal(r4.moduleKey, 'antiFakeNitroLinks');

  // 5. Repeated identical replay of worse version (same id + editedTimestamp = 2000) -> suppressed as duplicate
  const r5 = await processAutoModMessage({ ...worseEdit });
  assert.equal(r5.intercepted, false);
  assert.equal(r5.duplicate, true);
});

test('AM-V2-7: AutoMod whitelist enforces Discord snowflakes and prevents same-bucket & cross-bucket duplicates', () => {
  const gId = `guild_am_wl_val_${Date.now()}`;
  const userId = '900000000000000001';
  const botId = '900000000000000002';

  // Invalid IDs rejected
  for (const badId of ['', 'not-a-snowflake', '12345', 'abc123456789012345', null]) {
    const res = addAutoModWhitelist(gId, badId, 'user');
    assert.equal(res.ok, false, `Expected invalid ID "${badId}" to be rejected`);
    assert.equal(res.invalidId, true);
  }

  // Valid user add & duplicate user prevention
  assert.equal(addAutoModWhitelist(gId, userId, 'user').ok, true);
  const dupUser = addAutoModWhitelist(gId, userId, 'user');
  assert.equal(dupUser.ok, false);
  assert.equal(dupUser.duplicate, true);

  // Cross-bucket duplicate prevention (user ID cannot also be added as bot)
  const crossUserToBot = addAutoModWhitelist(gId, userId, 'bot');
  assert.equal(crossUserToBot.ok, false);
  assert.equal(crossUserToBot.duplicate, true);

  // Valid bot add, duplicate bot prevention, and cross-bucket bot-to-user prevention
  assert.equal(addAutoModWhitelist(gId, botId, 'bot').ok, true);
  const dupBot = addAutoModWhitelist(gId, botId, 'bot');
  assert.equal(dupBot.ok, false);
  assert.equal(dupBot.duplicate, true);

  const crossBotToUser = addAutoModWhitelist(gId, botId, 'user');
  assert.equal(crossBotToUser.ok, false);
  assert.equal(crossBotToUser.duplicate, true);

  // Existing JSON structure preserved
  const cfg = getAutoModConfig(gId);
  assert.deepEqual(cfg.whitelist.users, [userId]);
  assert.deepEqual(cfg.whitelist.bots, [botId]);

  // Clean removal & invalid remove rejection
  assert.equal(removeAutoModWhitelist(gId, 'invalid', 'user').invalidId, true);
  assert.equal(removeAutoModWhitelist(gId, userId, 'user').ok, true);
  assert.equal(removeAutoModWhitelist(gId, botId, 'bot').ok, true);
});
