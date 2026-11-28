'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
  AUTOMOD_MODULES,
  getAutoModConfig,
  setAllAutoModModules,
} = require('../src/security/autoMod/autoModConfig');
const {
  SETUP_DEFAULT_TIMEOUT_SEC,
  buildAutoModEnablePanel,
  buildAutoModSuccessPanel,
  buildAutoModDisablePanel,
  buildAutoModStatusPanel,
  buildAutoModWhitelistPanel,
  handleAutoModComponent,
} = require('../src/security/autoMod/autoModPanels');
const {
  THOR_APPLICATION_EMOJIS,
  resetApplicationEmojiState,
} = require('../src/security/shared/securityEmojiMap');
const { buildScopedId } = require('../src/security/shared/securityInteraction');
const { THEME_COLORS } = require('../src/utils/embedTheme');

const GUILDS_DIR = path.join(__dirname, '..', 'data', 'guilds');
const UNICODE_EMOJI_RE = /\p{Extended_Pictographic}/u;
const tempGuilds = [];

function makeGuild(id) {
  tempGuilds.push(id);
  return {
    id,
    name: 'THOR APEX Setup Guild',
    ownerId: '100000000000000001',
    emojis: { cache: new Map() },
    client: {
      user: { id: '100000000000000002' },
      emojis: { cache: new Map() },
      application: { emojis: { cache: new Map() } },
    },
  };
}

function inspectPanel(panel) {
  const texts = [];
  const componentEmojis = [];
  for (const e of panel.embeds || []) {
    const j = e.toJSON ? e.toJSON() : e.data;
    if (j.title) texts.push(j.title);
    if (j.description) texts.push(j.description);
    if (j.footer?.text) texts.push(j.footer.text);
    for (const f of j.fields || []) {
      if (f.name) texts.push(f.name);
      if (f.value) texts.push(f.value);
    }
  }
  for (const row of panel.components || []) {
    const rj = row.toJSON ? row.toJSON() : row;
    for (const c of rj.components || []) {
      if (c.label) texts.push(c.label);
      if (c.placeholder) texts.push(c.placeholder);
      if (c.emoji) componentEmojis.push(c.emoji);
      for (const o of c.options || []) {
        if (o.label) texts.push(o.label);
        if (o.description) texts.push(o.description);
        if (o.emoji) componentEmojis.push(o.emoji);
      }
    }
  }
  return { texts, componentEmojis };
}

test.beforeEach(() => {
  resetApplicationEmojiState();
});

test.after(() => {
  resetApplicationEmojiState();
  for (const id of tempGuilds) {
    try {
      const f = path.join(GUILDS_DIR, `${id}.json`);
      if (fs.existsSync(f)) fs.unlinkSync(f);
    } catch (_) {}
  }
});

test('AMS-1: Setup panel renders Black Chrome header, 60-minute timeout note, all 19 protections, dropdown, Enable for All Events, and Cancel', () => {
  const gId = `ams_render_${Date.now()}`;
  const guild = makeGuild(gId);
  const panel = buildAutoModEnablePanel(guild);

  assert.equal(panel.embeds.length, 1);
  const embedJson = panel.embeds[0].toJSON();
  assert.equal(embedJson.color, THEME_COLORS.OBSIDIAN);
  assert.ok(embedJson.title.includes('THOR APEX AutoMod setup'));
  assert.ok(embedJson.description.includes('60-minute timeout'));

  for (const mod of AUTOMOD_MODULES) {
    assert.ok(embedJson.description.includes(mod.label), `Missing protection "${mod.label}" in setup panel`);
  }

  assert.equal(panel.components.length, 2);
  const selectMenu = panel.components[0].toJSON().components[0];
  assert.equal(selectMenu.options.length, 19);
  assert.equal(selectMenu.max_values, 19);

  const buttons = panel.components[1].toJSON().components;
  assert.equal(buttons.length, 2);
  assert.equal(buttons[0].label, 'Enable for All Events');
  assert.equal(buttons[1].label, 'Cancel');
});

test('AMS-2: Zero Unicode emojis across all AutoMod panels; real animated THOR APEX Application Emojis used throughout', () => {
  const gId = `ams_emojis_${Date.now()}`;
  const guild = makeGuild(gId);

  const panels = [
    buildAutoModEnablePanel(guild),
    buildAutoModSuccessPanel(guild, ['antiSpam', 'antiLink']),
    buildAutoModDisablePanel(guild),
    buildAutoModStatusPanel(guild),
    buildAutoModWhitelistPanel(guild, 1),
  ];

  for (const panel of panels) {
    const { texts, componentEmojis } = inspectPanel(panel);
    for (const t of texts) {
      assert.equal(UNICODE_EMOJI_RE.test(t), false, `Disallowed Unicode emoji found in AutoMod panel text: ${t}`);
    }
    assert.ok(componentEmojis.length > 0, 'Expected real custom application emojis on components');
    for (const em of componentEmojis) {
      assert.match(String(em.id), /^\d{17,20}$/, `Expected custom emoji ID, got ${JSON.stringify(em)}`);
      assert.equal(em.animated, true, `Expected animated flag true for THOR APEX app emoji ${JSON.stringify(em)}`);
    }
  }

  const setupDesc = panels[0].embeds[0].toJSON().description;
  assert.ok(setupDesc.includes(THOR_APPLICATION_EMOJIS.shield));
  assert.ok(setupDesc.includes(THOR_APPLICATION_EMOJIS.enabled));
});

test('AMS-3: Dropdown selection activates chosen protections with 60-minute default timeout, persists JSON, and shows Success panel with Show Rules', async () => {
  const gId = `ams_select_${Date.now()}`;
  const guild = makeGuild(gId);
  const adminMember = { permissions: { has: () => true } };

  // Start with all modules disabled so newly enabled protections receive 60-minute (3600s) timeout default
  setAllAutoModModules(gId, false);

  let successPayload = null;
  await handleAutoModComponent({
    id: `int_ams_sel_${gId}`,
    customId: buildScopedId('am', gId, 'setup_select'),
    guild,
    member: adminMember,
    user: { id: guild.ownerId },
    values: ['antiSpam', 'antiFakeNitroLinks', 'antiImageScam'],
    isButton: () => false,
    isStringSelectMenu: () => true,
    update: async (p) => { successPayload = p; },
  });

  assert.ok(successPayload);
  const sJson = successPayload.embeds[0].toJSON();
  assert.ok(sJson.title.includes('Automod Enabled Successfully'));
  assert.ok(sJson.description.includes('Anti Spam'));
  assert.ok(sJson.description.includes('Anti Fake Nitro Links'));
  assert.ok(sJson.description.includes('Anti Image Scam'));

  const showRulesBtn = successPayload.components[0].toJSON().components[0];
  assert.equal(showRulesBtn.label, 'Show Rules');

  const cfg = getAutoModConfig(gId);
  assert.equal(cfg.enabled, true);
  assert.equal(cfg.modules.antiSpam, true);
  assert.equal(cfg.modules.antiFakeNitroLinks, true);
  assert.equal(cfg.modules.antiImageScam, true);
  assert.equal(cfg.punishments.antiSpam.timeoutSec, SETUP_DEFAULT_TIMEOUT_SEC);
  assert.equal(cfg.punishments.antiFakeNitroLinks.timeoutSec, SETUP_DEFAULT_TIMEOUT_SEC);
  assert.equal(cfg.modules.antiCaps, false, 'Unselected protection must remain disabled');

  // Verify JSON persisted on disk
  const disk = JSON.parse(fs.readFileSync(path.join(GUILDS_DIR, `${gId}.json`), 'utf8'));
  assert.equal(disk.autoMod.modules.antiSpam, true);
  assert.equal(disk.autoMod.punishments.antiSpam.timeoutSec, 3600);

  // Clicking Show Rules opens Status/Rules panel cleanly
  let rulesPayload = null;
  await handleAutoModComponent({
    id: `int_ams_rules_${gId}`,
    customId: buildScopedId('am', gId, 'show_rules'),
    guild,
    member: adminMember,
    user: { id: guild.ownerId },
    isButton: () => true,
    isStringSelectMenu: () => false,
    update: async (p) => { rulesPayload = p; },
  });
  assert.ok(rulesPayload);
  assert.ok(rulesPayload.embeds[0].toJSON().title.includes('AUTOMOD CONTROL CENTER'));
});

test('AMS-4: Enable for All Events activates all 19 protections; Cancel aborts cleanly; non-admins are denied', async () => {
  const gId = `ams_all_${Date.now()}`;
  const guild = makeGuild(gId);
  const adminMember = { permissions: { has: () => true } };
  const nonAdmin = { permissions: { has: () => false } };

  setAllAutoModModules(gId, false);

  // Non-admin denied
  let denyMsg = '';
  await handleAutoModComponent({
    id: `int_ams_deny_${gId}`,
    customId: buildScopedId('am', gId, 'setup_enable_all'),
    guild,
    member: nonAdmin,
    user: { id: '999000111222333444' },
    isButton: () => true,
    isStringSelectMenu: () => false,
    reply: async (p) => { denyMsg = p.content; },
  });
  assert.ok(denyMsg.includes('Access Denied'));
  assert.equal(getAutoModConfig(gId).enabled, false);

  // Cancel leaves config untouched
  let cancelPayload = null;
  await handleAutoModComponent({
    id: `int_ams_cancel_${gId}`,
    customId: buildScopedId('am', gId, 'setup_cancel'),
    guild,
    member: adminMember,
    user: { id: guild.ownerId },
    isButton: () => true,
    isStringSelectMenu: () => false,
    update: async (p) => { cancelPayload = p; },
  });
  assert.ok(cancelPayload);
  assert.equal(cancelPayload.components.length, 0);
  assert.equal(getAutoModConfig(gId).enabled, false);

  // Enable for All Events activates all 19 protections with 60-minute default timeout
  let allPayload = null;
  await handleAutoModComponent({
    id: `int_ams_enable_all_${gId}`,
    customId: buildScopedId('am', gId, 'setup_enable_all'),
    guild,
    member: adminMember,
    user: { id: guild.ownerId },
    isButton: () => true,
    isStringSelectMenu: () => false,
    update: async (p) => { allPayload = p; },
  });
  assert.ok(allPayload);
  assert.ok(allPayload.embeds[0].toJSON().title.includes('Automod Enabled Successfully'));
  assert.equal(allPayload.components[0].toJSON().components[0].label, 'Show Rules');

  const cfg = getAutoModConfig(gId);
  assert.equal(cfg.enabled, true);
  for (const mod of AUTOMOD_MODULES) {
    assert.equal(cfg.modules[mod.key], true, `${mod.key} must be enabled`);
    assert.equal(cfg.punishments[mod.key].timeoutSec, 3600, `${mod.key} must default to 60-minute timeout`);
  }
});

