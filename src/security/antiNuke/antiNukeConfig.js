'use strict';

const { getSecuritySection, saveSecuritySection } = require('../shared/securityConfigStore');

/**
 * All 22 AntiNuke Protection Entries (Linked Role Protection is ALWAYS ON).
 */
const ANTINUKE_MODULES = Object.freeze([
  { key: 'antiBan',               label: 'Anti Ban',                            alwaysOn: false, defaultEnabled: true },
  { key: 'antiUnban',             label: 'Anti Unban',                          alwaysOn: false, defaultEnabled: true },
  { key: 'antiKick',              label: 'Anti Kick',                           alwaysOn: false, defaultEnabled: true },
  { key: 'antiBot',               label: 'Anti Bot',                            alwaysOn: false, defaultEnabled: true },
  { key: 'antiChannelCreate',     label: 'Anti Channel Create',                 alwaysOn: false, defaultEnabled: true },
  { key: 'antiChannelDelete',     label: 'Anti Channel Delete',                 alwaysOn: false, defaultEnabled: true },
  { key: 'antiChannelUpdate',     label: 'Anti Channel Update',                 alwaysOn: false, defaultEnabled: true },
  { key: 'antiEveryoneHere',      label: 'Anti Everyone/Here',                  alwaysOn: false, defaultEnabled: true },
  { key: 'antiRoleCreate',        label: 'Anti Role Create',                    alwaysOn: false, defaultEnabled: true },
  { key: 'antiRoleDelete',        label: 'Anti Role Delete',                    alwaysOn: false, defaultEnabled: true },
  { key: 'antiRoleUpdate',        label: 'Anti Role Update',                    alwaysOn: false, defaultEnabled: true },
  { key: 'antiRoleBearingInvite', label: 'Anti Role-Bearing Invite',            alwaysOn: false, defaultEnabled: true },
  { key: 'antiMemberUpdate',      label: 'Anti Member Update',                  alwaysOn: false, defaultEnabled: true },
  { key: 'antiGuildUpdate',       label: 'Anti Guild Update',                   alwaysOn: false, defaultEnabled: true },
  { key: 'antiIntegration',       label: 'Anti Integration',                    alwaysOn: false, defaultEnabled: true },
  { key: 'antiWebhookCreate',     label: 'Anti Webhook Create',                 alwaysOn: false, defaultEnabled: true },
  { key: 'antiWebhookDelete',     label: 'Anti Webhook Delete',                 alwaysOn: false, defaultEnabled: true },
  { key: 'antiWebhookUpdate',     label: 'Anti Webhook Update',                 alwaysOn: false, defaultEnabled: true },
  { key: 'antiEmojiSticker',      label: 'Anti Emoji & Sticker C/D/U',          alwaysOn: false, defaultEnabled: true },
  { key: 'antiPrune',             label: 'Anti Prune',                          alwaysOn: false, defaultEnabled: true },
  { key: 'linkedRoleProtection',  label: 'Linked Role Protection (Always ON)',  alwaysOn: true,  defaultEnabled: true },
  { key: 'autoRecovery',          label: 'Auto Recovery',                       alwaysOn: false, defaultEnabled: true },
]);

/**
 * Exact default punishment matrix per AntiNuke event key.
 */
const DEFAULT_EVENT_PUNISHMENTS = Object.freeze({
  // BAN
  memberBan:              { action: 'ban', durationSec: 0,     moduleKey: 'antiBan' },
  memberUnban:            { action: 'ban', durationSec: 0,     moduleKey: 'antiUnban' },
  memberKick:             { action: 'ban', durationSec: 0,     moduleKey: 'antiKick' },
  memberPrune:            { action: 'ban', durationSec: 0,     moduleKey: 'antiPrune' },
  botAdd:                 { action: 'ban', durationSec: 0,     moduleKey: 'antiBot' },
  guildUpdate:            { action: 'ban', durationSec: 0,     moduleKey: 'antiGuildUpdate' },
  dangerousMemberRole:    { action: 'ban', durationSec: 0,     moduleKey: 'antiMemberUpdate' },
  linkedRoleTamper:       { action: 'ban', durationSec: 0,     moduleKey: 'linkedRoleProtection' },
  channelCreate:          { action: 'ban', durationSec: 0,     moduleKey: 'antiChannelCreate' },
  channelDelete:          { action: 'ban', durationSec: 0,     moduleKey: 'antiChannelDelete' },
  channelUpdate:          { action: 'ban', durationSec: 0,     moduleKey: 'antiChannelUpdate' },
  roleCreate:             { action: 'ban', durationSec: 0,     moduleKey: 'antiRoleCreate' },
  roleDelete:             { action: 'ban', durationSec: 0,     moduleKey: 'antiRoleDelete' },
  roleUpdate:             { action: 'ban', durationSec: 0,     moduleKey: 'antiRoleUpdate' },
  roleBearingInvite:      { action: 'ban', durationSec: 0,     moduleKey: 'antiRoleBearingInvite' },
  webhookCreate:          { action: 'ban', durationSec: 0,     moduleKey: 'antiWebhookCreate' },
  webhookDelete:          { action: 'ban', durationSec: 0,     moduleKey: 'antiWebhookDelete' },
  webhookUpdate:          { action: 'ban', durationSec: 0,     moduleKey: 'antiWebhookUpdate' },
  integrationUpdate:      { action: 'ban', durationSec: 0,     moduleKey: 'antiIntegration' },

  // TIMEOUT 3600 SECONDS (1 hour)
  everyoneHere:           { action: 'timeout', durationSec: 3600, moduleKey: 'antiEveryoneHere' },
  threadCreate:           { action: 'timeout', durationSec: 3600, moduleKey: 'antiChannelCreate' },
  threadDelete:           { action: 'timeout', durationSec: 3600, moduleKey: 'antiChannelDelete' },
  threadUpdate:           { action: 'timeout', durationSec: 3600, moduleKey: 'antiChannelUpdate' },
  autoModRuleCreate:      { action: 'timeout', durationSec: 3600, moduleKey: 'antiGuildUpdate' },
  autoModRuleDelete:      { action: 'timeout', durationSec: 3600, moduleKey: 'antiGuildUpdate' },
  autoModRuleUpdate:      { action: 'timeout', durationSec: 3600, moduleKey: 'antiGuildUpdate' },
  scheduledEventCreate:   { action: 'timeout', durationSec: 3600, moduleKey: 'antiGuildUpdate' },
  scheduledEventDelete:   { action: 'timeout', durationSec: 3600, moduleKey: 'antiGuildUpdate' },
  scheduledEventUpdate:   { action: 'timeout', durationSec: 3600, moduleKey: 'antiGuildUpdate' },
  soundboardCreate:       { action: 'timeout', durationSec: 3600, moduleKey: 'antiGuildUpdate' },
  soundboardDelete:       { action: 'timeout', durationSec: 3600, moduleKey: 'antiGuildUpdate' },
  soundboardUpdate:       { action: 'timeout', durationSec: 3600, moduleKey: 'antiGuildUpdate' },
  messageDeleteMod:       { action: 'timeout', durationSec: 3600, moduleKey: 'antiChannelUpdate' },
  messageBulkDelete:      { action: 'timeout', durationSec: 3600, moduleKey: 'antiChannelUpdate' },
  inviteDelete:           { action: 'timeout', durationSec: 3600, moduleKey: 'antiRoleBearingInvite' },
  channelOverwriteCreate: { action: 'timeout', durationSec: 3600, moduleKey: 'antiChannelUpdate' },
  channelOverwriteUpdate: { action: 'timeout', durationSec: 3600, moduleKey: 'antiChannelUpdate' },
  channelOverwriteDelete: { action: 'timeout', durationSec: 3600, moduleKey: 'antiChannelUpdate' },
  memberNickname:         { action: 'timeout', durationSec: 3600, moduleKey: 'antiMemberUpdate' },
  memberTimeout:          { action: 'timeout', durationSec: 3600, moduleKey: 'antiMemberUpdate' },
  memberVoiceDisconnect:  { action: 'timeout', durationSec: 3600, moduleKey: 'antiMemberUpdate' },
  memberVoiceMove:        { action: 'timeout', durationSec: 3600, moduleKey: 'antiMemberUpdate' },

  // TIMEOUT 86400 SECONDS (24 hours)
  emojiCreate:            { action: 'timeout', durationSec: 86400, moduleKey: 'antiEmojiSticker' },
  emojiDelete:            { action: 'timeout', durationSec: 86400, moduleKey: 'antiEmojiSticker' },
  emojiUpdate:            { action: 'timeout', durationSec: 86400, moduleKey: 'antiEmojiSticker' },
  stickerCreate:          { action: 'timeout', durationSec: 86400, moduleKey: 'antiEmojiSticker' },
  stickerDelete:          { action: 'timeout', durationSec: 86400, moduleKey: 'antiEmojiSticker' },
  stickerUpdate:          { action: 'timeout', durationSec: 86400, moduleKey: 'antiEmojiSticker' },
});

function getDefaultAntiNukeConfig() {
  const modules = {};
  for (const mod of ANTINUKE_MODULES) {
    modules[mod.key] = mod.alwaysOn ? true : mod.defaultEnabled;
  }
  return {
    enabled: true,
    modules,
    punishments: {}, // Optional per-event overrides: { [eventKey]: { action, durationSec } }
    whitelist: {
      users: [],
      bots: [],
    },
    updatedAt: Date.now(),
  };
}

function getAntiNukeConfig(guildId, guildName = '') {
  const cfg = getSecuritySection(guildId, 'antiNuke', getDefaultAntiNukeConfig, guildName);
  // Enforce invariant: Linked Role Protection is ALWAYS enabled
  if (!cfg.modules) cfg.modules = getDefaultAntiNukeConfig().modules;
  cfg.modules.linkedRoleProtection = true;
  if (!cfg.whitelist) cfg.whitelist = { users: [], bots: [] };
  if (!Array.isArray(cfg.whitelist.users)) cfg.whitelist.users = [];
  if (!Array.isArray(cfg.whitelist.bots)) cfg.whitelist.bots = [];
  if (!cfg.punishments || typeof cfg.punishments !== 'object') cfg.punishments = {};
  return cfg;
}

function saveAntiNukeConfig(guildId, cfg) {
  if (!cfg.modules) cfg.modules = getDefaultAntiNukeConfig().modules;
  cfg.modules.linkedRoleProtection = true;
  cfg.updatedAt = Date.now();
  return saveSecuritySection(guildId, 'antiNuke', cfg, { immediate: true });
}

function setAntiNukeModule(guildId, moduleKey, enabled) {
  const def = ANTINUKE_MODULES.find(m => m.key === moduleKey);
  if (!def) return { ok: false, reason: `Unknown AntiNuke module: ${moduleKey}` };
  if (def.alwaysOn && !enabled) {
    return { ok: false, reason: `${def.label} is always-on and cannot be disabled.` };
  }
  const cfg = getAntiNukeConfig(guildId);
  cfg.modules[moduleKey] = Boolean(enabled);
  if (enabled) cfg.enabled = true;
  saveAntiNukeConfig(guildId, cfg);
  return { ok: true, config: cfg };
}

function setAllAntiNukeModules(guildId, enabled) {
  const cfg = getAntiNukeConfig(guildId);
  cfg.enabled = Boolean(enabled);
  for (const mod of ANTINUKE_MODULES) {
    cfg.modules[mod.key] = mod.alwaysOn ? true : Boolean(enabled);
  }
  saveAntiNukeConfig(guildId, cfg);
  return cfg;
}

function getEventPunishment(guildId, eventKey) {
  const cfg = getAntiNukeConfig(guildId);
  const base = DEFAULT_EVENT_PUNISHMENTS[eventKey] || { action: 'ban', durationSec: 0, moduleKey: 'antiGuildUpdate' };
  const override = cfg.punishments?.[eventKey];
  if (override && override.action) {
    return {
      action: override.action,
      durationSec: override.durationSec ?? base.durationSec,
      moduleKey: base.moduleKey,
    };
  }
  return { ...base };
}

function setEventPunishment(guildId, eventKey, action, durationSec = 0) {
  if (!DEFAULT_EVENT_PUNISHMENTS[eventKey]) {
    return { ok: false, reason: `Unknown event key: ${eventKey}` };
  }
  const cfg = getAntiNukeConfig(guildId);
  cfg.punishments[eventKey] = { action, durationSec: Number(durationSec) || 0 };
  saveAntiNukeConfig(guildId, cfg);
  return { ok: true, config: cfg };
}

module.exports = {
  ANTINUKE_MODULES,
  DEFAULT_EVENT_PUNISHMENTS,
  getDefaultAntiNukeConfig,
  getAntiNukeConfig,
  saveAntiNukeConfig,
  setAntiNukeModule,
  setAllAntiNukeModules,
  getEventPunishment,
  setEventPunishment,
};
