'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const {
  AUTOMOD_MODULES,
  VALID_AUTOMOD_ACTIONS,
  getAutoModConfig,
  setAutoModPunishment,
} = require('../src/security/autoMod/autoModConfig');
const {
  buildAutoModPunishmentPanel,
  handleAutoModComponent,
} = require('../src/security/autoMod/autoModPanels');
const {
  buildAntiNukeWhitelistPanel,
  handleAntiNukeComponent,
} = require('../src/security/antiNuke/antiNukePanels');
const {
  listAntiNukeWhitelist,
  addAntiNukeWhitelist,
} = require('../src/security/antiNuke/antiNukeWhitelist');
const {
  buildScopedId,
  safeComponentReply,
} = require('../src/security/shared/securityInteraction');
const {
  THOR_APPLICATION_EMOJIS,
  getStrictCustomEmoji,
  formatStrictEmojiText,
  getConfiguredCustomEmojis,
} = require('../src/security/shared/securityEmojiMap');
const { buildApplicationCommands, validateCommandPayload } = require('../src/commands/commandRegistry');
const { THEME_COLORS } = require('../src/utils/embedTheme');

const GUILDS_DIR = path.join(__dirname, '..', 'data', 'guilds');
const createdGuildIds = [];

// Regex that detects any Unicode pictorial/emoji character (excludes geometric/box-drawing theme symbols like ◈ ━ ▪ • ▸)
const UNICODE_EMOJI_RE = /\p{Extended_Pictographic}/u;

function cleanupGuildFile(guildId) {
  try {
    const file = path.join(GUILDS_DIR, `${guildId}.json`);
    if (fs.existsSync(file)) fs.unlinkSync(file);
  } catch (_) {}
}

function makeGuild(id, overrides = {}) {
  createdGuildIds.push(id);
  return {
    id,
    name: 'THOR APEX Panel Guild',
    ownerId: '100000000000000001',
    client: {
      user: { id: '100000000000000002' },
      emojis: { cache: new Map() },
    },
    emojis: { cache: new Map() },
    members: {
      cache: new Map(),
      me: {
        id: '100000000000000002',
        permissions: { has: () => true },
        roles: { highest: { position: 50 } },
      },
    },
    ...overrides,
  };
}

function collectPanelTextAndEmojis(panel) {
  const texts = [];
  const componentEmojis = [];
  for (const embed of panel.embeds || []) {
    const d = embed.toJSON ? embed.toJSON() : embed.data;
    if (d.title) texts.push(d.title);
    if (d.description) texts.push(d.description);
    if (d.footer?.text) texts.push(d.footer.text);
    for (const f of d.fields || []) {
      if (f.name) texts.push(f.name);
      if (f.value) texts.push(f.value);
    }
  }
  for (const row of panel.components || []) {
    const rj = row.toJSON ? row.toJSON() : row;
    for (const comp of rj.components || []) {
      if (comp.label) texts.push(comp.label);
      if (comp.placeholder) texts.push(comp.placeholder);
      if (comp.emoji) componentEmojis.push(comp.emoji);
      for (const opt of comp.options || []) {
        if (opt.label) texts.push(opt.label);
        if (opt.description) texts.push(opt.description);
        if (opt.emoji) componentEmojis.push(opt.emoji);
      }
    }
  }
  return { texts, componentEmojis };
}

test.after(() => {
  for (const id of createdGuildIds) {
    cleanupGuildFile(id);
  }
});

test('SP-1: AutoMod punishment panel displays all 19 modules with Black Chrome styling and valid Discord components', () => {
  const gId = `sp_am_render_${Date.now()}`;
  const guild = makeGuild(gId);
  const panel = buildAutoModPunishmentPanel(guild, 'antiLink');

  assert.equal(panel.embeds.length, 1);
  const embedJson = panel.embeds[0].toJSON();
  assert.equal(embedJson.color, THEME_COLORS.SILVER);
  for (const mod of AUTOMOD_MODULES) {
    assert.ok(embedJson.description.includes(mod.label), `Embed must display module ${mod.label}`);
  }

  // 4 action rows: module select, action select, timeout duration select, buttons (<= 5 Discord max)
  assert.equal(panel.components.length, 4);
  const modMenu = panel.components[0].toJSON().components[0];
  const actMenu = panel.components[1].toJSON().components[0];
  const durMenu = panel.components[2].toJSON().components[0];
  const btnRow = panel.components[3].toJSON().components;

  assert.equal(modMenu.options.length, 19);
  assert.equal(actMenu.options.length, 6);
  assert.equal(durMenu.disabled, false, 'Duration menu should be enabled for timeout action');
  assert.ok(btnRow.length <= 5);
});

test('SP-2: AutoMod punishment panel handles every punishment action, timeout duration, and JSON persistence', async () => {
  const gId = `sp_am_actions_${Date.now()}`;
  const guild = makeGuild(gId);
  const adminMember = { permissions: { has: () => true } };

  for (let i = 0; i < VALID_AUTOMOD_ACTIONS.length; i++) {
    const act = VALID_AUTOMOD_ACTIONS[i];
    let updatedPayload = null;
    await handleAutoModComponent({
      id: `int_am_act_${gId}_${i}`,
      customId: buildScopedId('am', gId, 'pun_sel_act', 'antiLink'),
      guild,
      member: adminMember,
      user: { id: guild.ownerId },
      values: [act],
      isButton: () => false,
      isStringSelectMenu: () => true,
      update: async (p) => { updatedPayload = p; },
    });

    assert.ok(updatedPayload, `Panel must update after selecting ${act}`);
    assert.equal(getAutoModConfig(gId).punishments.antiLink.action, act);

    const durMenu = updatedPayload.components[2].toJSON().components[0];
    const shouldEnableDur = act === 'timeout' || act === 'timeout_delete';
    assert.equal(Boolean(durMenu.disabled), !shouldEnableDur, `Duration menu disabled state mismatch for ${act}`);
  }

  // Now action is timeout_delete -> configure timeout duration to 1800s
  let durUpdated = null;
  await handleAutoModComponent({
    id: `int_am_dur_${gId}`,
    customId: buildScopedId('am', gId, 'pun_sel_dur', 'antiLink'),
    guild,
    member: adminMember,
    user: { id: guild.ownerId },
    values: ['1800'],
    isButton: () => false,
    isStringSelectMenu: () => true,
    update: async (p) => { durUpdated = p; },
  });
  assert.ok(durUpdated);
  assert.equal(getAutoModConfig(gId).punishments.antiLink.timeoutSec, 1800);

  // Verify JSON persistence on disk
  const diskPath = path.join(GUILDS_DIR, `${gId}.json`);
  assert.ok(fs.existsSync(diskPath), 'Per-guild JSON file must exist on disk');
  const persisted = JSON.parse(fs.readFileSync(diskPath, 'utf8'));
  assert.equal(persisted.autoMod.punishments.antiLink.action, 'timeout_delete');
  assert.equal(persisted.autoMod.punishments.antiLink.timeoutSec, 1800);

  // Custom non-preset timeout duration renders dynamically with default: true
  setAutoModPunishment(gId, 'antiSpam', 'timeout', 450);
  const customPanel = buildAutoModPunishmentPanel(guild, 'antiSpam');
  const durOpts = customPanel.components[2].toJSON().components[0].options;
  assert.ok(durOpts.some(o => o.value === '450' && o.default === true));
});

test('SP-3: AntiNuke whitelist panel supports interactive user-select add, duplicate prevention, select remove, and JSON persistence', async () => {
  const gId = `sp_an_wl_${Date.now()}`;
  const targetUserId = '222333444555666777';
  const targetBotId = '333444555666777888';
  const guild = makeGuild(gId);
  const adminMember = { permissions: { has: () => true } };

  // Initial panel has UserSelectMenuBuilder (type 5) for adding users
  const initialPanel = buildAntiNukeWhitelistPanel(guild, 1);
  assert.equal(initialPanel.embeds.length, 1);
  assert.equal(initialPanel.components[0].toJSON().components[0].type, 5, 'Row 1 must be a UserSelectMenu (type 5)');

  // 1. Add user via UserSelectMenu
  let addPayload = null;
  await handleAntiNukeComponent({
    id: `int_an_add1_${gId}`,
    customId: buildScopedId('an', gId, 'wl_add_user'),
    guild,
    member: adminMember,
    user: { id: guild.ownerId },
    values: [targetUserId],
    users: new Map([[targetUserId, { id: targetUserId, bot: false }]]),
    isButton: () => false,
    isStringSelectMenu: () => false,
    isUserSelectMenu: () => true,
    update: async (p) => { addPayload = p; },
  });
  assert.ok(addPayload);
  assert.deepEqual(listAntiNukeWhitelist(gId).users, [targetUserId]);

  // 2. Duplicate add prevented cleanly
  let dupPayload = null;
  await handleAntiNukeComponent({
    id: `int_an_add2_${gId}`,
    customId: buildScopedId('an', gId, 'wl_add_user'),
    guild,
    member: adminMember,
    user: { id: guild.ownerId },
    values: [targetUserId],
    users: new Map([[targetUserId, { id: targetUserId, bot: false }]]),
    isButton: () => false,
    isStringSelectMenu: () => false,
    isUserSelectMenu: () => true,
    update: async (p) => { dupPayload = p; },
  });
  assert.ok(dupPayload);
  assert.equal(listAntiNukeWhitelist(gId).users.length, 1, 'Duplicate user must not be added');
  assert.ok(dupPayload.embeds[0].toJSON().description.includes('already in the AntiNuke whitelist'));

  // 3. Invalid snowflake rejected
  let invalidReply = '';
  await handleAntiNukeComponent({
    id: `int_an_badid_${gId}`,
    customId: buildScopedId('an', gId, 'wl_add_user'),
    guild,
    member: adminMember,
    user: { id: guild.ownerId },
    values: ['not_a_snowflake'],
    isButton: () => false,
    isStringSelectMenu: () => false,
    isUserSelectMenu: () => true,
    reply: async (p) => { invalidReply = p.content; },
  });
  assert.ok(invalidReply.includes('Invalid user ID'));

  // 4. Add bot and verify JSON persistence
  await handleAntiNukeComponent({
    id: `int_an_addbot_${gId}`,
    customId: buildScopedId('an', gId, 'wl_add_user'),
    guild,
    member: adminMember,
    user: { id: guild.ownerId },
    values: [targetBotId],
    users: new Map([[targetBotId, { id: targetBotId, bot: true }]]),
    isButton: () => false,
    isStringSelectMenu: () => false,
    isUserSelectMenu: () => true,
    update: async () => {},
  });
  const persisted = JSON.parse(fs.readFileSync(path.join(GUILDS_DIR, `${gId}.json`), 'utf8'));
  assert.deepEqual(persisted.antiNuke.whitelist.users, [targetUserId]);
  assert.deepEqual(persisted.antiNuke.whitelist.bots, [targetBotId]);

  // 5. Remove user via StringSelectMenu
  let rmPayload = null;
  await handleAntiNukeComponent({
    id: `int_an_rm_${gId}`,
    customId: buildScopedId('an', gId, 'wl_rm_select'),
    guild,
    member: adminMember,
    user: { id: guild.ownerId },
    values: [`user:${targetUserId}`],
    isButton: () => false,
    isStringSelectMenu: () => true,
    isUserSelectMenu: () => false,
    update: async (p) => { rmPayload = p; },
  });
  assert.ok(rmPayload);
  assert.deepEqual(listAntiNukeWhitelist(gId).users, []);
  assert.deepEqual(listAntiNukeWhitelist(gId).bots, [targetBotId]);
});

test('SP-4: Permission enforcement blocks non-admins on both AutoMod punishment and AntiNuke whitelist panels', async () => {
  const gId = `sp_perm_${Date.now()}`;
  const guild = makeGuild(gId);
  const nonAdmin = { permissions: { has: () => false } };

  let amReply = '';
  await handleAutoModComponent({
    id: `int_perm_am_${gId}`,
    customId: buildScopedId('am', gId, 'pun_sel_act', 'antiSpam'),
    guild,
    member: nonAdmin,
    user: { id: '999888777666555444' },
    values: ['ban'],
    isButton: () => false,
    isStringSelectMenu: () => true,
    reply: async (p) => { amReply = p.content; },
  });
  assert.ok(amReply.includes('Access Denied'));
  assert.equal(UNICODE_EMOJI_RE.test(amReply), false, 'Access Denied message must not contain Unicode emojis');
  assert.equal(getAutoModConfig(gId).punishments.antiSpam.action, 'timeout', 'Unauthorized user must not mutate config');

  let anReply = '';
  await handleAntiNukeComponent({
    id: `int_perm_an_${gId}`,
    customId: buildScopedId('an', gId, 'wl_add_user'),
    guild,
    member: nonAdmin,
    user: { id: '999888777666555444' },
    values: ['222333444555666777'],
    isButton: () => false,
    isStringSelectMenu: () => false,
    isUserSelectMenu: () => true,
    reply: async (p) => { anReply = p.content; },
  });
  assert.ok(anReply.includes('Access Denied'));
  assert.equal(listAntiNukeWhitelist(gId).total, 0, 'Unauthorized user must not modify whitelist');
});

test('SP-5: Strict custom emoji mode uses real THOR APEX Application Emojis by default and falls back to text-only when missing', () => {
  const prevEnv = process.env.THOR_CUSTOM_EMOJIS;
  try {
    delete process.env.THOR_CUSTOM_EMOJIS;

    // A) Default mode -> uses real verified THOR APEX Application Emojis, ZERO Unicode emojis
    const gIdDefault = `sp_emoji_default_${Date.now()}`;
    const guildDefault = makeGuild(gIdDefault);
    addAntiNukeWhitelist(gIdDefault, '444555666777888999', 'user');

    assert.equal(getStrictCustomEmoji('shield', guildDefault), THOR_APPLICATION_EMOJIS.shield);
    assert.ok(Object.keys(getConfiguredCustomEmojis(guildDefault)).length >= 16);

    const amDefaultPanel = buildAutoModPunishmentPanel(guildDefault, 'antiSpam');
    const anDefaultPanel = buildAntiNukeWhitelistPanel(guildDefault, 1);

    for (const panel of [amDefaultPanel, anDefaultPanel]) {
      const { texts, componentEmojis } = collectPanelTextAndEmojis(panel);
      for (const t of texts) {
        assert.equal(UNICODE_EMOJI_RE.test(t), false, `Found disallowed Unicode emoji in default panel text: ${t}`);
      }
      assert.ok(componentEmojis.length > 0, 'Real THOR APEX Application Emojis must be attached to components');
      for (const em of componentEmojis) {
        assert.ok(/^\d{17,20}$/.test(em.id), `Component emoji must be a custom snowflake ID, got: ${JSON.stringify(em)}`);
      }
    }
    assert.ok(amDefaultPanel.embeds[0].toJSON().description.includes(THOR_APPLICATION_EMOJIS.enabled));
    assert.ok(anDefaultPanel.embeds[0].toJSON().description.includes(THOR_APPLICATION_EMOJIS.verified));

    // B) Explicitly missing/unavailable custom emojis -> ZERO Unicode emojis anywhere, text-only labels, zero component emojis
    const gIdMissing = `sp_emoji_missing_${Date.now()}`;
    const guildMissing = makeGuild(gIdMissing);
    addAntiNukeWhitelist(gIdMissing, '555666777888999000', 'user');

    assert.equal(getStrictCustomEmoji('shield', guildMissing, { customMap: {} }), null);
    assert.equal(formatStrictEmojiText('shield', 'Status', guildMissing, { customMap: {} }), 'Status');
    assert.deepEqual(getConfiguredCustomEmojis(guildMissing, {}), {});

    for (const panel of [
      buildAutoModPunishmentPanel(guildMissing, 'antiSpam', { customEmojiMap: {} }),
      buildAntiNukeWhitelistPanel(guildMissing, 1, { customEmojiMap: {} }),
    ]) {
      const { texts, componentEmojis } = collectPanelTextAndEmojis(panel);
      for (const t of texts) {
        assert.equal(UNICODE_EMOJI_RE.test(t), false, `Found disallowed Unicode emoji in text-only panel: ${t}`);
      }
      assert.equal(componentEmojis.length, 0, 'Components must omit emoji completely when custom emojis are unavailable');
    }
  } finally {
    if (prevEnv === undefined) delete process.env.THOR_CUSTOM_EMOJIS;
    else process.env.THOR_CUSTOM_EMOJIS = prevEnv;
  }
});

test('SP-6: Expired interaction and Discord API errors are handled safely without throwing', async () => {
  const gId = `sp_expired_${Date.now()}`;
  const guild = makeGuild(gId);
  const adminMember = { permissions: { has: () => true } };

  const expiredErr = Object.assign(new Error('Unknown interaction'), { code: 10062 });
  const res = await safeComponentReply({
    replied: false,
    deferred: false,
    update: async () => { throw expiredErr; },
  }, { content: 'test' }, { preferUpdate: true });

  assert.equal(res.ok, false);
  assert.equal(res.expired, true);

  // Full handler path with expired interaction does not reject
  await assert.doesNotReject(async () => {
    await handleAutoModComponent({
      id: `int_exp_am_${gId}`,
      customId: buildScopedId('am', gId, 'pun_sel_mod'),
      guild,
      member: adminMember,
      user: { id: guild.ownerId },
      values: ['antiLink'],
      isButton: () => false,
      isStringSelectMenu: () => true,
      update: async () => { throw expiredErr; },
    });
  });

  // Duplicate interaction ID is silently ignored without mutating twice
  let updateCalls = 0;
  const dupId = `int_dup_${gId}`;
  const mkInt = () => ({
    id: dupId,
    customId: buildScopedId('an', gId, 'wl_page', '1'),
    guild,
    member: adminMember,
    user: { id: guild.ownerId },
    isButton: () => true,
    isStringSelectMenu: () => false,
    isUserSelectMenu: () => false,
    update: async () => { updateCalls++; },
  });
  await handleAntiNukeComponent(mkInt());
  await handleAntiNukeComponent(mkInt());
  assert.equal(updateCalls, 1, 'Duplicate interaction ID must be ignored');
});

test('SP-7: Every advertised button on both panels executes cleanly with single acknowledgement', async () => {
  const gId = `sp_all_btns_${Date.now()}`;
  const guild = makeGuild(gId);
  const adminMember = { permissions: { has: () => true } };

  // Seed 9 whitelist entries so pagination (Prev/Next) is active
  for (let i = 1; i <= 9; i++) {
    addAntiNukeWhitelist(gId, `70000000000000000${i}`, 'user');
  }

  const runBtn = async (handler, customId, id) => {
    let ackCount = 0;
    let payload = null;
    await handler({
      id,
      customId,
      guild,
      member: adminMember,
      user: { id: guild.ownerId },
      isButton: () => true,
      isStringSelectMenu: () => false,
      isUserSelectMenu: () => false,
      update: async (p) => { ackCount++; payload = p; },
      reply: async (p) => { ackCount++; payload = p; },
    });
    assert.equal(ackCount, 1, `Button ${customId} must acknowledge exactly once`);
    assert.ok(payload && payload.embeds?.length === 1, `Button ${customId} must render an embed`);
    return payload;
  };

  // AutoMod Punishment Panel buttons: Save, Reset Default, Refresh, Back
  setAutoModPunishment(gId, 'antiLink', 'ban');
  const amSave = await runBtn(handleAutoModComponent, buildScopedId('am', gId, 'pun_save', 'antiLink'), `b_am_save_${gId}`);
  assert.ok(amSave.embeds[0].toJSON().description.includes('saved to persistent storage'));

  const amReset = await runBtn(handleAutoModComponent, buildScopedId('am', gId, 'pun_reset', 'antiLink'), `b_am_reset_${gId}`);
  assert.equal(getAutoModConfig(gId).punishments.antiLink.action, 'timeout');
  assert.ok(amReset.embeds[0].toJSON().description.includes('Reset'));

  const amRefresh = await runBtn(handleAutoModComponent, buildScopedId('am', gId, 'nav_punish', 'antiLink'), `b_am_ref_${gId}`);
  assert.ok(amRefresh.embeds[0].toJSON().title.includes('AUTOMOD PUNISHMENT MATRIX'));

  const amBack = await runBtn(handleAutoModComponent, buildScopedId('am', gId, 'nav_status'), `b_am_back_${gId}`);
  assert.ok(amBack.embeds[0].toJSON().title.includes('AUTOMOD CONTROL CENTER'));

  // AntiNuke Whitelist Panel buttons: Next, Prev, Save, Refresh, Back (5 buttons on Row 3)
  const wlPanel = buildAntiNukeWhitelistPanel(guild, 1);
  const wlButtons = wlPanel.components[wlPanel.components.length - 1].toJSON().components;
  assert.equal(wlButtons.length, 5, 'AntiNuke whitelist row must have 5 buttons (Prev, Next, Save, Refresh, Back)');

  const anNext = await runBtn(handleAntiNukeComponent, buildScopedId('an', gId, 'wl_page', '2'), `b_an_next_${gId}`);
  assert.ok(anNext.embeds[0].toJSON().footer.text.includes('Page 2/2'));

  const anPrev = await runBtn(handleAntiNukeComponent, buildScopedId('an', gId, 'wl_page', '1'), `b_an_prev_${gId}`);
  assert.ok(anPrev.embeds[0].toJSON().footer.text.includes('Page 1/2'));

  const anSave = await runBtn(handleAntiNukeComponent, buildScopedId('an', gId, 'wl_save', '1'), `b_an_save_${gId}`);
  assert.ok(anSave.embeds[0].toJSON().description.includes('saved to persistent storage'));

  const anBack = await runBtn(handleAntiNukeComponent, buildScopedId('an', gId, 'nav_status'), `b_an_back_${gId}`);
  assert.ok(anBack.embeds[0].toJSON().title.includes('SECURITY CONTROL CENTER'));
});

test('SP-8: Invalid selections are rejected safely without mutating configuration', async () => {
  const gId = `sp_invalid_${Date.now()}`;
  const guild = makeGuild(gId);
  const adminMember = { permissions: { has: () => true } };

  const replies = [];
  const mkSel = (customId, value, id) => ({
    id,
    customId,
    guild,
    member: adminMember,
    user: { id: guild.ownerId },
    values: [value],
    isButton: () => false,
    isStringSelectMenu: () => true,
    isUserSelectMenu: () => false,
    reply: async (p) => { replies.push(p.content); },
    update: async (p) => { replies.push(p.embeds?.[0]?.toJSON?.()?.description || ''); },
  });

  // Invalid AutoMod module
  await handleAutoModComponent(mkSel(buildScopedId('am', gId, 'pun_sel_mod'), 'nonExistentMod', `inv_1_${gId}`));
  // Invalid AutoMod action
  await handleAutoModComponent(mkSel(buildScopedId('am', gId, 'pun_sel_act', 'antiSpam'), 'nuke_server', `inv_2_${gId}`));
  // Out-of-range timeout duration
  await handleAutoModComponent(mkSel(buildScopedId('am', gId, 'pun_sel_dur', 'antiSpam'), '5', `inv_3_${gId}`));
  // Timeout duration when action is ban
  setAutoModPunishment(gId, 'antiCaps', 'ban');
  await handleAutoModComponent(mkSel(buildScopedId('am', gId, 'pun_sel_dur', 'antiCaps'), '600', `inv_4_${gId}`));
  // Malformed AntiNuke whitelist remove value
  await handleAntiNukeComponent(mkSel(buildScopedId('an', gId, 'wl_rm_select'), 'badformat', `inv_5_${gId}`));
  // Removing non-existent whitelist entry
  await handleAntiNukeComponent(mkSel(buildScopedId('an', gId, 'wl_rm_select'), 'user:999999999999999999', `inv_6_${gId}`));

  assert.equal(replies.length, 6);
  assert.equal(getAutoModConfig(gId).punishments.antiSpam.action, 'timeout');
  assert.equal(getAutoModConfig(gId).punishments.antiCaps.action, 'ban');
  for (const r of replies) {
    assert.equal(UNICODE_EMOJI_RE.test(r), false, `Error reply must not contain Unicode emoji: ${r}`);
  }
});

test('SP-9: Configuration persists across a full Node.js process restart (cold JSON reload)', () => {
  const gId = `sp_restart_${Date.now()}`;
  makeGuild(gId); // registers for cleanup

  setAutoModPunishment(gId, 'antiPhishing_invalid', 'ban'); // ignored
  setAutoModPunishment(gId, 'antiLink', 'timeout_delete', 3600);
  addAntiNukeWhitelist(gId, '811111111111111111', 'user');
  addAntiNukeWhitelist(gId, '822222222222222222', 'bot');

  // Spawn a completely fresh Node process with an empty in-memory cache
  const script = `
    const { getAutoModConfig } = require('./src/security/autoMod/autoModConfig');
    const { listAntiNukeWhitelist } = require('./src/security/antiNuke/antiNukeWhitelist');
    const am = getAutoModConfig(${JSON.stringify(gId)});
    const wl = listAntiNukeWhitelist(${JSON.stringify(gId)});
    console.log(JSON.stringify({ action: am.punishments.antiLink.action, timeoutSec: am.punishments.antiLink.timeoutSec, users: wl.users, bots: wl.bots }));
  `;
  const stdout = execFileSync(process.execPath, ['-e', script], {
    cwd: path.join(__dirname, '..'),
    encoding: 'utf8',
  }).trim();

  const reloaded = JSON.parse(stdout);
  assert.equal(reloaded.action, 'timeout_delete');
  assert.equal(reloaded.timeoutSec, 3600);
  assert.deepEqual(reloaded.users, ['811111111111111111']);
  assert.deepEqual(reloaded.bots, ['822222222222222222']);
});

test('SP-10: Discord API errors and concurrent multi-admin interactions are handled safely', async () => {
  const gId = `sp_concurrent_${Date.now()}`;
  const guild = makeGuild(gId);
  const adminA = { id: '100000000000000001', member: { permissions: { has: () => true } } };
  const adminB = { id: '100000000000000099', member: { permissions: { has: () => true } } };

  // Discord API 50013 error caught gracefully
  const apiErr = Object.assign(new Error('Missing Permissions'), { code: 50013 });
  await assert.doesNotReject(async () => {
    await handleAntiNukeComponent({
      id: `api_err_${gId}`,
      customId: buildScopedId('an', gId, 'wl_save', '1'),
      guild,
      member: adminA.member,
      user: { id: adminA.id },
      isButton: () => true,
      isStringSelectMenu: () => false,
      isUserSelectMenu: () => false,
      update: async () => { throw apiErr; },
    });
  });

  // Two admins interacting simultaneously on AutoMod + AntiNuke panels
  let ackA = 0;
  let ackB = 0;
  let ackC = 0;
  let ackD = 0;
  await Promise.all([
    handleAutoModComponent({
      id: `conc_a_${gId}`,
      customId: buildScopedId('am', gId, 'pun_sel_act', 'antiSpam'),
      guild,
      member: adminA.member,
      user: { id: adminA.id },
      values: ['kick'],
      isButton: () => false,
      isStringSelectMenu: () => true,
      update: async () => { ackA++; },
    }),
    handleAutoModComponent({
      id: `conc_b_${gId}`,
      customId: buildScopedId('am', gId, 'pun_sel_act', 'antiCaps'),
      guild,
      member: adminB.member,
      user: { id: adminB.id },
      values: ['delete'],
      isButton: () => false,
      isStringSelectMenu: () => true,
      update: async () => { ackB++; },
    }),
    handleAntiNukeComponent({
      id: `conc_c_${gId}`,
      customId: buildScopedId('an', gId, 'wl_add_user'),
      guild,
      member: adminA.member,
      user: { id: adminA.id },
      values: ['911111111111111111'],
      users: new Map([['911111111111111111', { id: '911111111111111111', bot: false }]]),
      isButton: () => false,
      isStringSelectMenu: () => false,
      isUserSelectMenu: () => true,
      update: async () => { ackC++; },
    }),
    handleAntiNukeComponent({
      id: `conc_d_${gId}`,
      customId: buildScopedId('an', gId, 'wl_add_user'),
      guild,
      member: adminB.member,
      user: { id: adminB.id },
      values: ['922222222222222222'],
      users: new Map([['922222222222222222', { id: '922222222222222222', bot: false }]]),
      isButton: () => false,
      isStringSelectMenu: () => false,
      isUserSelectMenu: () => true,
      update: async () => { ackD++; },
    }),
  ]);

  assert.equal(ackA, 1);
  assert.equal(ackB, 1);
  assert.equal(ackC, 1);
  assert.equal(ackD, 1);
  assert.equal(getAutoModConfig(gId).punishments.antiSpam.action, 'kick');
  assert.equal(getAutoModConfig(gId).punishments.antiCaps.action, 'delete');
  const wl = listAntiNukeWhitelist(gId);
  assert.ok(wl.users.includes('911111111111111111'));
  assert.ok(wl.users.includes('922222222222222222'));
});

test('SP-11: index.js registers a single interactionCreate listener routing buttons, string selects, and user selects without duplicates', () => {
  const indexSrc = fs.readFileSync(path.join(__dirname, '..', 'index.js'), 'utf8');
  const interactionListeners = indexSrc.match(/client\.on\(['"]interactionCreate['"]/g) || [];
  assert.equal(interactionListeners.length, 1, 'Expected exactly one interactionCreate listener in index.js');

  const anRoutes = indexSrc.match(/handleAntiNukeComponent\(interaction\)/g) || [];
  const amRoutes = indexSrc.match(/handleAutoModComponent\(interaction\)/g) || [];
  assert.equal(anRoutes.length, 1, 'Expected exactly one AntiNuke component handler route');
  assert.equal(amRoutes.length, 1, 'Expected exactly one AutoMod component handler route');
  assert.ok(indexSrc.includes('isUserSelectMenu'), 'index.js must route UserSelectMenu interactions for AntiNuke whitelist');
});

test('SP-12: /automod punishment and /antinuke whitelist register with ZERO slash-command options and no duplicates', () => {
  const cmds = buildApplicationCommands().map(c => c.toJSON());
  const validation = validateCommandPayload(cmds);
  assert.equal(validation.valid, true, `Command payload validation failed: ${validation.errors?.join('; ')}`);

  const names = cmds.map(c => c.name);
  assert.equal(new Set(names).size, names.length, 'Command registry must not contain duplicate command names');

  const automodCmd = cmds.find(c => c.name === 'automod');
  assert.ok(automodCmd, 'Expected /automod command');
  const punishSub = (automodCmd.options || []).find(o => o.name === 'punishment');
  assert.ok(punishSub, 'Expected /automod punishment subcommand');
  assert.equal((punishSub.options || []).length, 0, '/automod punishment must have ZERO slash-command input options');

  const antinukeCmd = cmds.find(c => c.name === 'antinuke');
  assert.ok(antinukeCmd, 'Expected /antinuke command');
  const wlSub = (antinukeCmd.options || []).find(o => o.name === 'whitelist');
  assert.ok(wlSub, 'Expected /antinuke whitelist subcommand');
  assert.equal((wlSub.options || []).length, 0, '/antinuke whitelist must have ZERO slash-command input options');
});

