'use strict';

const { resolveAuditExecutor } = require('./antiNukeAudit');
const { evaluateAntiNukeTrigger } = require('./antiNukeDetector');
const { executeAntiNukePunishment } = require('./antiNukePunishment');
const { attemptAutoRecovery } = require('./antiNukeRecovery');
const { dispatchSecurityLog } = require('../shared/securityLogger');

/**
 * Central AntiNuke Security Engine entry point.
 * Orchestrates: Audit Attribution -> Detection/Whitelist -> Punishment -> Auto Recovery.
 */
async function handleAntiNukeSecurityEvent({
  guild,
  eventKey,
  auditLogType = null,
  targetId = null,
  executor = null,
  details = '',
  recoverySnapshot = null,
  eventId = null,
}) {
  if (!guild?.id || !eventKey) {
    return { handled: false, reason: 'Missing guild or eventKey' };
  }

  let resolvedExecutor = executor;
  if (!resolvedExecutor && auditLogType !== null && auditLogType !== undefined) {
    const audit = await resolveAuditExecutor(guild, auditLogType, targetId);
    resolvedExecutor = audit.executor;
    if (!resolvedExecutor) {
      dispatchSecurityLog(guild, 'antiNuke', {
        title: 'UNVERIFIED ANTINUKE EVENT (NO PUNISHMENT)',
        severity: 'warning',
        description:
          `**Event:** \`${eventKey}\`\n` +
          `**Details:** ${details || 'None'}\n` +
          `**Attribution:** Uncertain (${audit.reason || 'audit log unavailable'}). No member was punished.`,
      });
      return { handled: false, unverified: true, reason: audit.reason || 'Unverified executor' };
    }
  }

  const evalRes = evaluateAntiNukeTrigger({
    guild,
    eventKey,
    executor: resolvedExecutor,
    targetId,
    eventId,
  });

  if (!evalRes.trigger) {
    return { handled: false, skipped: true, reason: evalRes.reason, duplicate: Boolean(evalRes.duplicate) };
  }

  const punishment = await executeAntiNukePunishment(guild, resolvedExecutor, eventKey, details);

  let recovery = null;
  if (recoverySnapshot) {
    recovery = await attemptAutoRecovery(guild, eventKey, recoverySnapshot);
  }

  return {
    handled: true,
    eventKey,
    moduleKey: evalRes.moduleKey,
    executorId: resolvedExecutor.id,
    punishment,
    recovery,
  };
}

module.exports = {
  handleAntiNukeSecurityEvent,
};
