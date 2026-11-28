'use strict';

const { getAntiNukeConfig, saveAntiNukeConfig } = require('./antiNukeConfig');
const { isImmuneActor } = require('../shared/securityPermissions');

const DISCORD_SNOWFLAKE_RE = /^\d{17,20}$/;

function isValidSnowflake(id) {
  return typeof id === 'string' && DISCORD_SNOWFLAKE_RE.test(id.trim());
}

/**
 * Checks whether a user or bot is explicitly whitelisted for AntiNuke.
 * Never automatically trusts arbitrary bots.
 */
function isAntiNukeWhitelisted(guild, userId, isBot = false) {
  if (!guild?.id || !userId) return false;
  if (isImmuneActor(guild, userId)) return true;
  const cfg = getAntiNukeConfig(guild.id, guild.name);
  if (isBot) {
    return cfg.whitelist.bots.includes(userId);
  }
  return cfg.whitelist.users.includes(userId) || cfg.whitelist.bots.includes(userId);
}

function addAntiNukeWhitelist(guildId, targetId, type = 'user') {
  if (!guildId || !targetId || typeof targetId !== 'string' || !targetId.trim()) {
    return { ok: false, reason: 'Invalid guild or target ID' };
  }
  const cleanId = targetId.trim();
  const normalizedType = type === 'bot' ? 'bot' : 'user';
  const cfg = getAntiNukeConfig(guildId);
  if (cfg.whitelist.users.includes(cleanId) || cfg.whitelist.bots.includes(cleanId)) {
    return { ok: false, duplicate: true, reason: `ID \`${cleanId}\` is already in the AntiNuke whitelist.` };
  }
  const bucket = normalizedType === 'bot' ? cfg.whitelist.bots : cfg.whitelist.users;
  bucket.push(cleanId);
  saveAntiNukeConfig(guildId, cfg);
  return { ok: true, count: bucket.length, type: normalizedType, config: cfg };
}

function removeAntiNukeWhitelist(guildId, targetId, type = 'user') {
  if (!guildId || !targetId || typeof targetId !== 'string' || !targetId.trim()) {
    return { ok: false, reason: 'Invalid guild or target ID' };
  }
  const cleanId = targetId.trim();
  const cfg = getAntiNukeConfig(guildId);
  const key = type === 'bot' ? 'bots' : 'users';
  const before = cfg.whitelist[key].length;
  cfg.whitelist[key] = cfg.whitelist[key].filter(id => id !== cleanId);
  if (cfg.whitelist[key].length === before) {
    return { ok: false, notFound: true, reason: `ID \`${cleanId}\` was not found in the AntiNuke ${type} whitelist.` };
  }
  saveAntiNukeConfig(guildId, cfg);
  return { ok: true, count: cfg.whitelist[key].length, config: cfg };
}

function listAntiNukeWhitelist(guildId) {
  const cfg = getAntiNukeConfig(guildId);
  return {
    users: [...cfg.whitelist.users],
    bots: [...cfg.whitelist.bots],
    total: cfg.whitelist.users.length + cfg.whitelist.bots.length,
  };
}

module.exports = {
  isValidSnowflake,
  isAntiNukeWhitelisted,
  addAntiNukeWhitelist,
  removeAntiNukeWhitelist,
  listAntiNukeWhitelist,
};
