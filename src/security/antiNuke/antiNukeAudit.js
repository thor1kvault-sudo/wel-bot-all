'use strict';

const { hasAuditLogPermission } = require('../shared/securityPermissions');
const { redactSecrets } = require('../../utils/helpers');

/**
 * Resolves the responsible executor from Discord Audit Logs with bounded retries,
 * strict action-type matching, target-ID matching, and recency window enforcement.
 * Never returns an arbitrary/uncertain user.
 */
async function resolveAuditExecutor(guild, auditLogType, targetId = null, {
  maxAgeMs = 8000,
  maxRetries = 2,
  retryDelayMs = 350,
} = {}) {
  if (!guild || typeof guild.fetchAuditLogs !== 'function') {
    return { executor: null, entry: null, reason: 'Guild audit log API unavailable' };
  }
  if (!hasAuditLogPermission(guild)) {
    return { executor: null, entry: null, reason: 'Bot lacks ViewAuditLog permission' };
  }

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const logs = await guild.fetchAuditLogs({ type: auditLogType, limit: 5 });
      const entries = logs?.entries;
      if (entries) {
        const now = Date.now();
        const iter = typeof entries.values === 'function' ? entries.values() : entries;
        for (const entry of iter) {
          if (!entry) continue;
          if (entry.action !== auditLogType) continue;
          const age = now - (entry.createdTimestamp || 0);
          if (age > maxAgeMs || age < -2000) continue;
          if (targetId && entry.target?.id && entry.target.id !== targetId) continue;
          if (!entry.executor?.id) continue;
          return { executor: entry.executor, entry, reason: null };
        }
      }
    } catch (err) {
      if (attempt === maxRetries) {
        return { executor: null, entry: null, reason: redactSecrets(err?.message || String(err)) };
      }
    }

    if (attempt < maxRetries) {
      await new Promise(r => setTimeout(r, retryDelayMs * (attempt + 1)));
    }
  }

  return { executor: null, entry: null, reason: 'No matching recent audit log entry found' };
}

module.exports = {
  resolveAuditExecutor,
};
