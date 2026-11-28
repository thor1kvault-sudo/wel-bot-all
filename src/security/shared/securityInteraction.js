'use strict';

const { isSecurityAdmin } = require('./securityPermissions');
const { formatStrictEmojiText } = require('./securityEmojiMap');
const { redactSecrets } = require('../../utils/helpers');

// Duplicate submission guard: Map<interactionId, timestamp>
const processedInteractions = new Map();
const _interactionSweeper = setInterval(() => {
  const now = Date.now();
  for (const [id, ts] of processedInteractions.entries()) {
    if (now - ts > 60_000) processedInteractions.delete(id);
  }
}, 60_000);
if (_interactionSweeper.unref) _interactionSweeper.unref();

/**
 * Builds a guild-scoped component customId: `<prefix>:<guildId>:<action>[:<arg>]`
 */
function buildScopedId(prefix, guildId, action, arg = '') {
  const base = `${prefix}:${guildId}:${action}`;
  const full = arg ? `${base}:${arg}` : base;
  return full.slice(0, 100);
}

/**
 * Parses and validates a guild-scoped customId.
 */
function parseScopedId(customId, expectedPrefix) {
  if (!customId || typeof customId !== 'string') return null;
  const parts = customId.split(':');
  if (parts.length < 3 || parts[0] !== expectedPrefix) return null;
  return {
    prefix: parts[0],
    guildId: parts[1],
    action: parts[2],
    arg: parts.slice(3).join(':') || '',
  };
}

/**
 * Validates guild scope, administrator permission, and duplicate submission guard.
 */
async function validateSecurityInteraction(interaction, expectedPrefix) {
  if (!interaction) return { ok: false, reason: 'Missing interaction' };

  if (interaction.id && processedInteractions.has(interaction.id)) {
    return { ok: false, reason: 'Duplicate interaction ignored', silent: true };
  }
  if (interaction.id) processedInteractions.set(interaction.id, Date.now());

  if (!interaction.guild) {
    await safeComponentReply(interaction, formatStrictEmojiText('cancel', 'Security controls can only be used inside a server.'));
    return { ok: false, reason: 'No guild' };
  }

  const parsed = parseScopedId(interaction.customId, expectedPrefix);
  if (!parsed) {
    return { ok: false, reason: 'Invalid customId', silent: true };
  }

  // Cross-guild tamper protection
  if (parsed.guildId !== interaction.guild.id) {
    await safeComponentReply(interaction, formatStrictEmojiText('cancel', 'This security panel belongs to a different server.', interaction.guild));
    return { ok: false, reason: 'Cross-guild mismatch' };
  }

  if (!isSecurityAdmin(interaction.guild, interaction.member, interaction.user?.id)) {
    await safeComponentReply(interaction, formatStrictEmojiText('cancel', '**Access Denied:** Only the Server Owner or an Administrator can operate THOR APEX Security panels.', interaction.guild));
    return { ok: false, reason: 'Unauthorized' };
  }

  return { ok: true, parsed };
}

/**
 * Safely responds to a component interaction (update vs reply vs editReply) without throwing on expired tokens.
 */
async function safeComponentReply(interaction, payload, { preferUpdate = false } = {}) {
  if (!interaction) return null;
  const normalized = typeof payload === 'string' ? { content: payload, ephemeral: true } : payload;
  try {
    if (preferUpdate && !interaction.replied && !interaction.deferred && typeof interaction.update === 'function') {
      const { ephemeral, ...updatePayload } = normalized;
      return await interaction.update(updatePayload);
    }
    if (interaction.deferred && !interaction.replied && typeof interaction.editReply === 'function') {
      const { ephemeral, ...editPayload } = normalized;
      return await interaction.editReply(editPayload);
    }
    if (interaction.replied && typeof interaction.followUp === 'function') {
      return await interaction.followUp({ ...normalized, ephemeral: normalized.ephemeral ?? true });
    }
    if (typeof interaction.reply === 'function') {
      return await interaction.reply({ ...normalized, ephemeral: normalized.ephemeral ?? true });
    }
  } catch (err) {
    const code = err?.code;
    const msg = String(err?.message || err);
    const isExpired = code === 10062 || code === 40060 || /unknown interaction|already been acknowledged|expired/i.test(msg);
    console.error(redactSecrets(`[SecurityInteraction] Reply error${isExpired ? ' (expired/acknowledged)' : ''}: ${msg}`));
    return { ok: false, expired: isExpired, error: msg };
  }
  return null;
}

module.exports = {
  buildScopedId,
  parseScopedId,
  validateSecurityInteraction,
  safeComponentReply,
};
