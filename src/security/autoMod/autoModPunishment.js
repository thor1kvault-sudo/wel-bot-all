'use strict';

const { PermissionsBitField } = require('discord.js');
const { getAutoModConfig } = require('./autoModConfig');
const { isImmuneActor, checkBotTargetManageable } = require('../shared/securityPermissions');
const { recordSecurityIncident, dispatchSecurityLog } = require('../shared/securityLogger');
const { getGuildConfig, saveGuildConfigAsync } = require('../../config/guildConfig');
const { redactSecrets } = require('../../utils/helpers');

async function executeAutoModPunishment(message, moduleKey, reason) {
  const guild = message?.guild;
  const member = message?.member;
  const author = message?.author;
  if (!guild || !author?.id) return { executed: false, success: false, result: 'Missing guild or author' };
  if (isImmuneActor(guild, author.id)) return { executed: false, success: false, result: 'Author is strictly immune' };

  const cfg = getAutoModConfig(guild.id, guild.name);
  const policy = cfg.punishments?.[moduleKey] || { action: 'timeout', timeoutSec: 300 };
  const action = policy.action || 'timeout';
  const timeoutSec = Math.min(28 * 86400, Math.max(10, policy.timeoutSec || 300));
  const auditReason = `THOR APEX AutoMod [${moduleKey}]: ${reason}`;

  let success = false;
  const steps = [];

  try {
    if (action === 'delete' || action === 'timeout_delete') {
      if (typeof message.delete === 'function') {
        await message.delete();
        steps.push('Message deleted');
        if (action === 'delete') success = true;
      } else {
        steps.push('Delete unavailable');
      }
    }

    if (action === 'warn') {
      const gCfg = getGuildConfig(guild.id, guild.name);
      if (!gCfg.warnings) gCfg.warnings = {};
      if (!gCfg.warnings[author.id]) gCfg.warnings[author.id] = [];
      gCfg.warnings[author.id].push({
        id: `AM-${Date.now().toString(36).toUpperCase()}`,
        reason: `[AutoMod: ${moduleKey}] ${reason}`,
        mod: 'THOR APEX AutoMod',
        modId: guild.client?.user?.id || 'system',
        timestamp: Date.now(),
      });
      saveGuildConfigAsync(guild.id, gCfg);
      success = true;
      steps.push(`Warning issued (total: ${gCfg.warnings[author.id].length})`);
    } else if (action === 'timeout' || action === 'timeout_delete') {
      const check = checkBotTargetManageable(guild, member, PermissionsBitField.Flags.ModerateMembers);
      if (!member || typeof member.timeout !== 'function') {
        steps.push('Timeout Failed: Member unavailable');
      } else if (!check.ok) {
        steps.push(`Timeout Failed: ${check.reason}`);
      } else {
        await member.timeout(timeoutSec * 1000, auditReason);
        success = true;
        steps.push(`Timed out for ${timeoutSec}s`);
      }
    } else if (action === 'kick') {
      const check = checkBotTargetManageable(guild, member, PermissionsBitField.Flags.KickMembers);
      if (!member || typeof member.kick !== 'function') {
        steps.push('Kick Failed: Member unavailable');
      } else if (!check.ok) {
        steps.push(`Kick Failed: ${check.reason}`);
      } else {
        await member.kick(auditReason);
        success = true;
        steps.push('Kicked member');
      }
    } else if (action === 'ban') {
      const check = checkBotTargetManageable(guild, member, PermissionsBitField.Flags.BanMembers);
      if (!check.ok) {
        steps.push(`Ban Failed: ${check.reason}`);
      } else {
        await guild.bans.create(author.id, { reason: auditReason });
        success = true;
        steps.push('Banned member');
      }
    }
  } catch (err) {
    steps.push(`Error: ${redactSecrets(err?.message || String(err))}`);
  }

  const result = steps.join(' • ') || 'No action executed';

  recordSecurityIncident(guild, {
    system: 'autoMod',
    moduleKey,
    actorId: author.id,
    actorTag: author.tag || author.username || author.id,
    action,
    durationSec: (action === 'timeout' || action === 'timeout_delete') ? timeoutSec : 0,
    success,
    result,
  });

  dispatchSecurityLog(guild, 'autoMod', {
    title: success ? 'AUTOMOD ACTION ENFORCED' : 'AUTOMOD ACTION INCOMPLETE',
    severity: success ? 'danger' : 'warning',
    description:
      `**Module:** \`${moduleKey}\`\n` +
      `**Member:** ${author.tag || author.username || author.id} (<@${author.id}>)\n` +
      `**Channel:** <#${message.channel?.id || 'unknown'}>\n` +
      `**Reason:** ${reason}\n` +
      `**Result:** ${result}`,
  });

  return { executed: true, success, action, timeoutSec, result };
}

module.exports = {
  executeAutoModPunishment,
};
