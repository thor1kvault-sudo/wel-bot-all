'use strict';

const { getAutoModConfig, saveAutoModConfig } = require('./autoModConfig');
const { isImmuneActor } = require('../shared/securityPermissions');

const DISCORD_SNOWFLAKE_RE = /^\d{17,20}$/;

function isValidSnowflake(id) {
  return typeof id === 'string' && DISCORD_SNOWFLAKE_RE.test(id.trim());
}

function isAutoModWhitelisted(guild, userId, isBot = false) {
  if (!guild?.id || !userId) return false;
  if (isImmuneActor(guild, userId)) return true;
  const cfg = getAutoModConfig(guild.id, guild.name);
  if (isBot) return cfg.whitelist.bots.includes(userId);
  return cfg.whitelist.users.includes(userId) || cfg.whitelist.bots.includes(userId);
}

function addAutoModWhitelist(guildId, targetId, type = 'user') {
  if (!guildId || !isValidSnowflake(targetId)) {
    return { ok: false, invalidId: true, reason: 'Invalid Discord snowflake ID.' };
  }
  const cleanId = targetId.trim();
  const normalizedType = type === 'bot' ? 'bot' : 'user';
  const cfg = getAutoModConfig(guildId);
  if (cfg.whitelist.users.includes(cleanId) || cfg.whitelist.bots.includes(cleanId)) {
    return { ok: false, duplicate: true, reason: `ID \`${cleanId}\` is already in the AutoMod whitelist.` };
  }
  const key = normalizedType === 'bot' ? 'bots' : 'users';
  cfg.whitelist[key].push(cleanId);
  saveAutoModConfig(guildId, cfg);
  return { ok: true, count: cfg.whitelist[key].length, type: normalizedType, config: cfg };
}

function removeAutoModWhitelist(guildId, targetId, type = 'user') {
  if (!guildId || !isValidSnowflake(targetId)) {
    return { ok: false, invalidId: true, reason: 'Invalid Discord snowflake ID.' };
  }
  const cleanId = targetId.trim();
  const cfg = getAutoModConfig(guildId);
  const key = type === 'bot' ? 'bots' : 'users';
  const before = cfg.whitelist[key].length;
  cfg.whitelist[key] = cfg.whitelist[key].filter(id => id !== cleanId);
  if (cfg.whitelist[key].length === before) {
    return { ok: false, notFound: true, reason: `ID \`${cleanId}\` was not found in the AutoMod ${type} whitelist.` };
  }
  saveAutoModConfig(guildId, cfg);
  return { ok: true, count: cfg.whitelist[key].length, config: cfg };
}

function listAutoModWhitelist(guildId) {
  const cfg = getAutoModConfig(guildId);
  return {
    users: [...cfg.whitelist.users],
    bots: [...cfg.whitelist.bots],
    total: cfg.whitelist.users.length + cfg.whitelist.bots.length,
  };
}

module.exports = {
  isValidSnowflake,
  isAutoModWhitelisted,
  addAutoModWhitelist,
  removeAutoModWhitelist,
  listAutoModWhitelist,
};
