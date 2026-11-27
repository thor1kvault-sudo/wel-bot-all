'use strict';

const { PermissionsBitField } = require('discord.js');

/**
 * Checks whether a user is strictly immune from automated security punishment
 * (Server Owner, Bot itself, or configured OWNER_ID).
 */
function isImmuneActor(guild, userId) {
  if (!guild || !userId) return false;
  if (userId === guild.ownerId) return true;
  if (guild.client?.user?.id && userId === guild.client.user.id) return true;
  if (process.env.OWNER_ID && userId === process.env.OWNER_ID) return true;
  return false;
}

/**
 * Strict administrator authorization check for security panels, whitelists, and rules.
 */
function isSecurityAdmin(guild, member, userId) {
  if (!guild || !userId) return false;
  if (userId === guild.ownerId) return true;
  if (process.env.OWNER_ID && userId === process.env.OWNER_ID) return true;
  if (!member?.permissions?.has) return false;
  return Boolean(member.permissions.has(PermissionsBitField.Flags.Administrator));
}

/**
 * Checks whether the bot can manage (ban/kick/timeout) a target guild member
 * considering role hierarchy and Discord permissions.
 */
function checkBotTargetManageable(guild, targetMember, requiredFlag = null) {
  if (!guild) return { ok: false, reason: 'Missing guild context' };
  const me = guild.members?.me;
  if (!me) return { ok: false, reason: 'Bot member context unavailable' };

  if (requiredFlag && !me.permissions?.has?.(requiredFlag)) {
    return { ok: false, reason: `Bot lacks required permission` };
  }

  if (targetMember) {
    if (isImmuneActor(guild, targetMember.id)) {
      return { ok: false, reason: 'Target is strictly immune (owner/bot)' };
    }
    const botPos = me.roles?.highest?.position ?? 0;
    const targetPos = targetMember.roles?.highest?.position ?? 0;
    if (targetPos >= botPos) {
      return { ok: false, reason: 'Target role is higher than or equal to bot highest role' };
    }
  }

  return { ok: true, reason: null };
}

/**
 * Checks if the bot has ViewAuditLog permission in the guild.
 */
function hasAuditLogPermission(guild) {
  const me = guild?.members?.me;
  if (!me?.permissions?.has) return false;
  return Boolean(me.permissions.has(PermissionsBitField.Flags.ViewAuditLog));
}

module.exports = {
  isImmuneActor,
  isSecurityAdmin,
  checkBotTargetManageable,
  hasAuditLogPermission,
};
