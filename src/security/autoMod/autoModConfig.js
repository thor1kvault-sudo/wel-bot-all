'use strict';

const { getSecuritySection, saveSecuritySection } = require('../shared/securityConfigStore');

/**
 * All 19 AutoMod Detection Modules (ALL ENABLED BY DEFAULT for new guilds).
 */
const AUTOMOD_MODULES = Object.freeze([
  { key: 'antiSpam',                  label: 'Anti Spam',                  defaultAction: 'timeout',        defaultTimeoutSec: 300 },
  { key: 'antiCaps',                  label: 'Anti Caps',                  defaultAction: 'timeout',        defaultTimeoutSec: 120 },
  { key: 'antiLink',                  label: 'Anti Link',                  defaultAction: 'timeout',        defaultTimeoutSec: 300 },
  { key: 'antiInvites',               label: 'Anti Invites',               defaultAction: 'timeout',        defaultTimeoutSec: 300 },
  { key: 'antiMassMention',           label: 'Anti Mass Mention',          defaultAction: 'timeout',        defaultTimeoutSec: 300 },
  { key: 'antiServerMention',         label: 'Anti Server Mention',        defaultAction: 'timeout',        defaultTimeoutSec: 600 },
  { key: 'antiEmojiSpam',             label: 'Anti Emoji Spam',            defaultAction: 'timeout',        defaultTimeoutSec: 120 },
  { key: 'antiNsfwLink',              label: 'Anti NSFW Link',             defaultAction: 'timeout',        defaultTimeoutSec: 600 },
  { key: 'antiDuplicateMessage',      label: 'Anti Duplicate Message',     defaultAction: 'timeout',        defaultTimeoutSec: 180 },
  { key: 'antiUrlShortener',          label: 'Anti URL Shortener',         defaultAction: 'timeout',        defaultTimeoutSec: 300 },
  { key: 'antiFakeNitroLinks',        label: 'Anti Fake Nitro Links',      defaultAction: 'timeout',        defaultTimeoutSec: 1800 },
  { key: 'antiObfuscatedLinks',       label: 'Anti Obfuscated Links',      defaultAction: 'timeout',        defaultTimeoutSec: 600 },
  { key: 'antiExecutableAttachments', label: 'Anti Executable Attachments',defaultAction: 'timeout',        defaultTimeoutSec: 1800 },
  { key: 'antiAttachmentFlood',       label: 'Anti Attachment Flood',      defaultAction: 'timeout',        defaultTimeoutSec: 300 },
  { key: 'antiCredentialPhishing',    label: 'Anti Credential Phishing',   defaultAction: 'timeout',        defaultTimeoutSec: 3600 },
  { key: 'antiScamGiveaways',         label: 'Anti Scam Giveaways',        defaultAction: 'timeout',        defaultTimeoutSec: 1800 },
  { key: 'antiRepeatedLines',         label: 'Anti Repeated Lines',        defaultAction: 'timeout',        defaultTimeoutSec: 180 },
  { key: 'antiCrossChannelSpam',      label: 'Anti Cross-Channel Spam',    defaultAction: 'timeout',        defaultTimeoutSec: 600 },
  { key: 'antiImageScam',             label: 'Anti Image Scam',            defaultAction: 'timeout_delete', defaultTimeoutSec: 1800 },
]);

const VALID_AUTOMOD_ACTIONS = Object.freeze([
  'warn',
  'delete',
  'timeout',
  'kick',
  'ban',
  'timeout_delete',
]);

function getDefaultAutoModConfig() {
  const modules = {};
  const punishments = {};
  for (const mod of AUTOMOD_MODULES) {
    modules[mod.key] = true; // ALL 19 ENABLED BY DEFAULT
    punishments[mod.key] = {
      action: mod.defaultAction,
      timeoutSec: mod.defaultTimeoutSec,
    };
  }
  return {
    enabled: true,
    modules,
    punishments,
    thresholds: {
      spamCount: 5,
      spamWindowMs: 5000,
      capsPercentage: 70,
      capsMinLength: 10,
      massMentionLimit: 5,
      emojiLimit: 8,
      duplicateCount: 3,
      duplicateWindowMs: 12000,
      attachmentFloodLimit: 5,
      attachmentFloodWindowMs: 10000,
      repeatedLinesLimit: 4,
      crossChannelLimit: 3,
      crossChannelWindowMs: 15000,
    },
    allowedDomains: ['discord.com', 'tenor.com', 'giphy.com', 'youtube.com', 'youtu.be', 'spotify.com'],
    whitelist: {
      users: [],
      bots: [],
    },
    ignore: {
      channels: [],
      roles: [],
    },
    updatedAt: Date.now(),
  };
}

function getAutoModConfig(guildId, guildName = '') {
  const cfg = getSecuritySection(guildId, 'autoMod', getDefaultAutoModConfig, guildName);
  const def = getDefaultAutoModConfig();
  if (!cfg.modules) cfg.modules = def.modules;
  if (!cfg.punishments) cfg.punishments = def.punishments;
  if (!cfg.thresholds) cfg.thresholds = def.thresholds;
  if (!cfg.whitelist) cfg.whitelist = { users: [], bots: [] };
  if (!Array.isArray(cfg.whitelist.users)) cfg.whitelist.users = [];
  if (!Array.isArray(cfg.whitelist.bots)) cfg.whitelist.bots = [];
  if (!cfg.ignore) cfg.ignore = { channels: [], roles: [] };
  if (!Array.isArray(cfg.ignore.channels)) cfg.ignore.channels = [];
  if (!Array.isArray(cfg.ignore.roles)) cfg.ignore.roles = [];
  for (const mod of AUTOMOD_MODULES) {
    if (cfg.modules[mod.key] === undefined) cfg.modules[mod.key] = true;
    if (!cfg.punishments[mod.key]) {
      cfg.punishments[mod.key] = { action: mod.defaultAction, timeoutSec: mod.defaultTimeoutSec };
    }
  }
  return cfg;
}

function saveAutoModConfig(guildId, cfg) {
  cfg.updatedAt = Date.now();
  return saveSecuritySection(guildId, 'autoMod', cfg, { immediate: true });
}

function setAutoModModule(guildId, moduleKey, enabled) {
  if (!AUTOMOD_MODULES.some(m => m.key === moduleKey)) {
    return { ok: false, reason: `Unknown AutoMod module: ${moduleKey}` };
  }
  const cfg = getAutoModConfig(guildId);
  cfg.modules[moduleKey] = Boolean(enabled);
  if (enabled) cfg.enabled = true;
  saveAutoModConfig(guildId, cfg);
  return { ok: true, config: cfg };
}

function setAllAutoModModules(guildId, enabled) {
  const cfg = getAutoModConfig(guildId);
  cfg.enabled = Boolean(enabled);
  for (const mod of AUTOMOD_MODULES) {
    cfg.modules[mod.key] = Boolean(enabled);
  }
  saveAutoModConfig(guildId, cfg);
  return cfg;
}

function setAutoModPunishment(guildId, moduleKey, action, timeoutSec = null) {
  const def = AUTOMOD_MODULES.find(m => m.key === moduleKey);
  if (!def) return { ok: false, reason: `Unknown AutoMod module: ${moduleKey}` };
  if (!VALID_AUTOMOD_ACTIONS.includes(action)) {
    return { ok: false, reason: `Invalid action "${action}". Valid: ${VALID_AUTOMOD_ACTIONS.join(', ')}` };
  }
  const cfg = getAutoModConfig(guildId);
  const current = cfg.punishments[moduleKey] || { action: def.defaultAction, timeoutSec: def.defaultTimeoutSec };
  const clampedTimeout = timeoutSec !== null && timeoutSec !== undefined && !Number.isNaN(Number(timeoutSec))
    ? Math.max(10, Math.min(28 * 86400, Number(timeoutSec)))
    : current.timeoutSec;
  cfg.punishments[moduleKey] = { action, timeoutSec: clampedTimeout };
  saveAutoModConfig(guildId, cfg);
  return { ok: true, punishment: cfg.punishments[moduleKey], config: cfg };
}

function resetAutoModPunishment(guildId, moduleKey = null) {
  const cfg = getAutoModConfig(guildId);
  if (moduleKey) {
    const def = AUTOMOD_MODULES.find(m => m.key === moduleKey);
    if (!def) return { ok: false, reason: `Unknown AutoMod module: ${moduleKey}` };
    cfg.punishments[moduleKey] = { action: def.defaultAction, timeoutSec: def.defaultTimeoutSec };
  } else {
    for (const def of AUTOMOD_MODULES) {
      cfg.punishments[def.key] = { action: def.defaultAction, timeoutSec: def.defaultTimeoutSec };
    }
  }
  saveAutoModConfig(guildId, cfg);
  return { ok: true, config: cfg };
}

module.exports = {
  AUTOMOD_MODULES,
  VALID_AUTOMOD_ACTIONS,
  getDefaultAutoModConfig,
  getAutoModConfig,
  saveAutoModConfig,
  setAutoModModule,
  setAllAutoModModules,
  setAutoModPunishment,
  resetAutoModPunishment,
};
