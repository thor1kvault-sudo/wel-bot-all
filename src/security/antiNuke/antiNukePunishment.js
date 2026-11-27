'use strict';

const { PermissionsBitField } = require('discord.js');
const { getEventPunishment } = require('./antiNukeConfig');
const { isImmuneActor, checkBotTargetManageable } = require('../shared/securityPermissions');
const { recordSecurityIncident, dispatchSecurityLog } = require('../shared/securityLogger');
const { redactSecrets } = require('../../utils/helpers');

// Per-guild per-actor punishment deduplication cooldown (15s)
const punishmentCooldowns = new Map();
const COOLDOWN_MS = 15_000;

const _punishSweeper = setInterval(() => {
  const now = Date.now();
  for (const [key, ts] of punishmentCooldowns.entries()) {
    if (now - ts > COOLDOWN_MS * 2) punishmentCooldowns.delete(key);
  }
}, 60_000);
if (_punishSweeper.unref) _punishSweeper.unref();

/**
 * Executes the configured AntiNuke punishment on an attributed executor.
 * Enforces owner/bot immunity, hierarchy checks, deduplication, and honest error reporting.
 */
async function executeAntiNukePunishment(guild, executor, eventKey, details = '') {
  if (!guild || !executor?.id) {
    return { executed: false, success: false, reason: 'Uncertain executor attribution — aborted safely' };
  }

  if (isImmuneActor(guild, executor.id)) {
    return { executed: false, success: false, reason: 'Target is strictly immune (owner/bot)' };
  }

  const cdKey = `${guild.id}:${executor.id}:${eventKey}`;
  const last = punishmentCooldowns.get(cdKey);
  if (last && (Date.now() - last) < COOLDOWN_MS) {
    return { executed: false, deduplicated: true, success: false, reason: 'Duplicate punishment suppressed (cooldown active)' };
  }
  punishmentCooldowns.set(cdKey, Date.now());

  const policy = getEventPunishment(guild.id, eventKey);
  const reasonText = `THOR APEX AntiNuke [${eventKey}]${details ? ` — ${details}` : ''}`;

  let targetMember = guild.members?.cache?.get?.(executor.id) || null;
  if (!targetMember && typeof guild.members?.fetch === 'function') {
    targetMember = await guild.members.fetch(executor.id).catch(() => null);
  }

  let success = false;
  let resultSummary = '';

  try {
    if (policy.action === 'ban') {
      const check = checkBotTargetManageable(guild, targetMember, PermissionsBitField.Flags.BanMembers);
      if (!check.ok) {
        resultSummary = `Ban Failed: ${check.reason}`;
      } else {
        await guild.bans.create(executor.id, { reason: reasonText });
        success = true;
        resultSummary = 'Banned executor';
      }
    } else if (policy.action === 'timeout') {
      const durationSec = Math.min(28 * 86400, Math.max(10, policy.durationSec || 3600));
      const check = checkBotTargetManageable(guild, targetMember, PermissionsBitField.Flags.ModerateMembers);
      if (!targetMember) {
        resultSummary = 'Timeout Failed: Target member is no longer in server';
      } else if (!check.ok) {
        resultSummary = `Timeout Failed: ${check.reason}`;
      } else {
        await targetMember.timeout(durationSec * 1000, reasonText);
        success = true;
        resultSummary = `Timed out executor for ${durationSec}s`;
      }
    } else if (policy.action === 'kick') {
      const check = checkBotTargetManageable(guild, targetMember, PermissionsBitField.Flags.KickMembers);
      if (!targetMember) {
        resultSummary = 'Kick Failed: Target member not in server';
      } else if (!check.ok) {
        resultSummary = `Kick Failed: ${check.reason}`;
      } else {
        await targetMember.kick(reasonText);
        success = true;
        resultSummary = 'Kicked executor';
      }
    } else {
      success = true;
      resultSummary = 'Alert logged (no punitive action configured)';
    }
  } catch (err) {
    const isRateLimit = err?.status === 429 || err?.code === 429;
    resultSummary = `${policy.action.toUpperCase()} Failed${isRateLimit ? ' (Discord Rate Limited)' : ''}: ${redactSecrets(err?.message || String(err))}`;
  }

  recordSecurityIncident(guild, {
    system: 'antiNuke',
    eventKey,
    actorId: executor.id,
    actorTag: executor.tag || executor.username || executor.id,
    action: policy.action,
    durationSec: policy.durationSec || 0,
    success,
    result: resultSummary,
  });

  dispatchSecurityLog(guild, 'antiNuke', {
    title: success ? 'ANTINUKE ENFORCEMENT EXECUTED' : 'ANTINUKE ENFORCEMENT FAILED',
    severity: success ? 'danger' : 'warning',
    description:
      `**Event:** \`${eventKey}\`\n` +
      `**Executor:** ${executor.tag || executor.username || executor.id} (\`${executor.id}\`)\n` +
      `**Action:** \`${policy.action}${policy.durationSec ? ` (${policy.durationSec}s)` : ''}\`\n` +
      `**Result:** ${resultSummary}`,
  });

  return {
    executed: true,
    success,
    action: policy.action,
    durationSec: policy.durationSec || 0,
    result: resultSummary,
  };
}

function _clearPunishmentCooldowns() {
  punishmentCooldowns.clear();
}

module.exports = {
  executeAntiNukePunishment,
  _clearPunishmentCooldowns,
};
