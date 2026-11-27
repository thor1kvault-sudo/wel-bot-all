const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, '..', '..', 'data');
const GUILDS_DIR = path.join(DATA_DIR, 'guilds');
const LEGACY_CONFIG_PATH = path.join(DATA_DIR, 'config.json');

// Ensure storage directories exist
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
if (!fs.existsSync(GUILDS_DIR)) fs.mkdirSync(GUILDS_DIR, { recursive: true });

// In-memory cache for ultra-fast, zero-latency retrieval during security events
const configCache = new Map();

/**
 * Returns default schema for a server
 */
function getDefaultGuildConfig(guildId, guildName = 'Server') {
  return {
    guildId: guildId || '',
    guildName: guildName,
    welcome: {
      enabled: true,
      channelId: '',
      rulesChannelId: '',
      funChannelId: '',
      editingChannelId: '',
      gamingChannelId: '',
      generalChannelId: '',
      rolesChannelId: '',
      embedColor: '#FF0000',
      title: 'THOR APEX !',
      greetingPrefix: 'HEY BUDDY!',
      welcomeSubtitle: 'Welcome To THOR APEX !',
      outroText: 'Thanks For Joining. Hope You Have A\nGreat Time Here!',
      bannerUrl: '',
      logoUrl: '',
      thumbnailMode: 'icon',
      useEmbed: true,
      autoRoleId: '',
    },
    goodbye: {
      enabled: true,
      channelId: '',
      embedColor: '#ED4245',
      message: 'Goodbye **{username}**! We now have **{membercount}** members.',
      useEmbed: true,
    },
    security: {
      action: 'strip_and_ban', // 'alert' | 'quarantine' | 'kick' | 'ban' | 'strip_and_ban'
      trustedUsers: [],
      trustedRoles: [],
      protectedRoles: [],
      lockdown: false,
      emergencyQuarantine: false,
    },
    logging: {
      categoryChannelId: '',
      channels: {
        member: '',
        message: '',
        moderation: '',
        security: '',
        antiNuke: '',
        automod: '',
        role: '',
        channel: '',
        voice: '',
        serverSettings: '',
        invite: '',
        webhook: '',
        bot: '',
        welcome: '',
        drag: '',
      },
    },
    warnings: {},
    incidents: [],
    afk: {},
    badges: {},
    birthdays: {},
    birthdayChannel: '',
    points: {},
    nightmode: { enabled: false, startTime: '23:00', endTime: '07:00', slowmodeSeconds: 15 },
    modules: {
      automod: true,
      security: true,
      music: true,
      welcome: true,
      logging: true,
      economy: true,
      birthday: true,
      integrations: true,
    },
    maintenanceMode: { enabled: false, reason: '' },
    appeals: {},
    appealChannel: '',
    serverStats: { enabled: false, memberChannelId: '', botChannelId: '', boostChannelId: '', categoryId: '' },
    integrations: [],
    raidmode: { active: false, originalSlowmodes: {} },
    music247: {
      enabled: false,
      channelId: '',
      textChannelId: '',
      reconnectAttempts: 0,
      lastError: null,
    },
    voiceAssistant: {
      enabled: false,
      channelId: '',
    },
    musicFavorites: {},
    mentionDMs: {
      enabled: true,
    },
  };
}

/**
 * Deep merge utility to populate missing default fields in existing configs
 */
function deepMerge(target, source) {
  const output = { ...target };
  if (!source || typeof source !== 'object') return output;

  for (const key of Object.keys(source)) {
    if (source[key] instanceof Object && !Array.isArray(source[key])) {
      if (!(key in target) || !(target[key] instanceof Object) || Array.isArray(target[key])) {
        output[key] = { ...source[key] };
      } else {
        output[key] = deepMerge(target[key], source[key]);
      }
    } else {
      if (!(key in target) || target[key] === undefined) {
        output[key] = source[key];
      }
    }
  }
  return output;
}

/**
 * Safe JSON stringify helper that handles BigInt without throwing
 */
function safeStringify(data) {
  return JSON.stringify(data, (key, value) => {
    return typeof value === 'bigint' ? value.toString() : value;
  }, 2);
}

/**
 * Atomically writes JSON to disk using a temporary file to prevent corruption
 */
function writeAtomic(filePath, data) {
  const tempPath = `${filePath}.tmp.${Date.now()}.${Math.random().toString(36).slice(2, 6)}`;
  try {
    fs.writeFileSync(tempPath, safeStringify(data), 'utf8');
    fs.renameSync(tempPath, filePath);
  } catch (err) {
    // Windows file locking / OneDrive sync fallback
    try {
      fs.writeFileSync(filePath, safeStringify(data), 'utf8');
      if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
    } catch (_) {
      if (fs.existsSync(tempPath)) {
        try { fs.unlinkSync(tempPath); } catch (__) {}
      }
      throw err;
    }
  }
}

/**
 * Migrate legacy global config if needed
 */
function loadLegacyConfigFallback() {
  if (fs.existsSync(LEGACY_CONFIG_PATH)) {
    try {
      return JSON.parse(fs.readFileSync(LEGACY_CONFIG_PATH, 'utf8'));
    } catch (_) {}
  }
  return null;
}

/**
 * Retrieves configuration for a guild. Cached in memory for sub-millisecond access.
 */
function getGuildConfig(guildId, guildName = '') {
  if (!guildId) return getDefaultGuildConfig('global', guildName);

  if (configCache.has(guildId)) {
    return configCache.get(guildId);
  }

  const filePath = path.join(GUILDS_DIR, `${guildId}.json`);
  let config = null;

  if (fs.existsSync(filePath)) {
    try {
      config = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    } catch (err) {
      console.error(`Failed to read guild config for ${guildId}:`, err.message);
    }
  }

  if (!config) {
    config = getDefaultGuildConfig(guildId, guildName);
    // If legacy config exists, migrate its values as starting point
    const legacy = loadLegacyConfigFallback();
    if (legacy) {
      if (legacy.welcomeChannelId) config.welcome.channelId = legacy.welcomeChannelId;
      if (legacy.leaveChannelId) config.goodbye.channelId = legacy.leaveChannelId;
      if (legacy.rulesChannelId) config.welcome.rulesChannelId = legacy.rulesChannelId;
      if (legacy.rolesChannelId) config.welcome.rolesChannelId = legacy.rolesChannelId;
      if (legacy.generalChannelId) config.welcome.chillChannelId = legacy.generalChannelId;
      if (legacy.embedColor) config.welcome.embedColor = legacy.embedColor;
      if (legacy.autoRoleId) config.welcome.autoRoleId = legacy.autoRoleId;
      if (legacy.logChannelId) config.logging.channels.moderation = legacy.logChannelId;
      if (legacy.voiceLogChannelId) config.logging.channels.voice = legacy.voiceLogChannelId;
      if (legacy.roleLogChannelId) config.logging.channels.role = legacy.roleLogChannelId;
      if (legacy.memberLogChannelId) config.logging.channels.member = legacy.memberLogChannelId;
      if (legacy.security) {
        if (legacy.security.whitelistedUsers) config.security.trustedUsers = legacy.security.whitelistedUsers;
        if (legacy.security.whitelistedRoles) config.security.trustedRoles = legacy.security.whitelistedRoles;
        if (legacy.security.lockdown !== undefined) config.security.lockdown = legacy.security.lockdown;
      }
    }
    saveGuildConfig(guildId, config);
  } else {
    // Fill in any new fields added in newer versions
    const defaults = getDefaultGuildConfig(guildId, guildName || config.guildName);
    config = deepMerge(config, defaults);
  }

  if (guildName && config.guildName !== guildName) {
    config.guildName = guildName;
  }

  configCache.set(guildId, config);
  return config;
}

/**
 * Async write queue to decouple real-time security events from disk I/O
 */
const pendingWrites = new Map(); // guildId -> { data, timer }
const activeWrites = new Set();  // guildId
const activeWritePromises = new Map(); // guildId -> Promise

async function flushGuildConfig(guildId) {
  const item = pendingWrites.get(guildId);
  if (!item || activeWrites.has(guildId)) return;

  activeWrites.add(guildId);
  pendingWrites.delete(guildId);

  const filePath = path.join(GUILDS_DIR, `${guildId}.json`);
  const tempPath = `${filePath}.tmp.${Date.now()}.${Math.random().toString(36).slice(2, 6)}`;

  const writePromise = (async () => {
    try {
      await fs.promises.writeFile(tempPath, safeStringify(item.data), 'utf8');
      await fs.promises.rename(tempPath, filePath);
    } catch (err) {
      try {
        await fs.promises.writeFile(filePath, safeStringify(item.data), 'utf8');
        if (fs.existsSync(tempPath)) await fs.promises.unlink(tempPath).catch(() => {});
      } catch (fallbackErr) {
        console.error(`Failed to async persist config for guild ${guildId}:`, fallbackErr.message);
        if (fs.existsSync(tempPath)) await fs.promises.unlink(tempPath).catch(() => {});
      }
    } finally {
      activeWrites.delete(guildId);
      activeWritePromises.delete(guildId);
      if (pendingWrites.has(guildId)) {
        setImmediate(() => flushGuildConfig(guildId));
      }
    }
  })();

  activeWritePromises.set(guildId, writePromise);
  return writePromise;
}

/**
 * Saves guild configuration asynchronously without blocking the event loop.
 * Updates in-memory cache instantly (0ms) and schedules non-blocking write.
 */
function saveGuildConfigAsync(guildId, config, delayMs = 150) {
  if (!guildId) return;
  configCache.set(guildId, config);

  const existing = pendingWrites.get(guildId);
  if (existing?.timer) clearTimeout(existing.timer);

  const timer = setTimeout(() => {
    flushGuildConfig(guildId).catch(err => {
      console.error(`flushGuildConfig error for ${guildId}:`, err.message);
    });
  }, delayMs);

  pendingWrites.set(guildId, { data: config, timer });
}

/**
 * Saves guild configuration to disk and updates cache.
 */
function saveGuildConfig(guildId, config) {
  if (!guildId) return;
  const filePath = path.join(GUILDS_DIR, `${guildId}.json`);
  configCache.set(guildId, config);
  try {
    writeAtomic(filePath, config);
  } catch (err) {
    console.error(`Failed to save config for guild ${guildId}:`, err.message);
  }
}

/**
 * Updates a guild configuration with a callback function or partial object.
 */
function updateGuildConfig(guildId, mutatorOrPatch, guildName = '') {
  const current = getGuildConfig(guildId, guildName);
  if (typeof mutatorOrPatch === 'function') {
    mutatorOrPatch(current);
  } else if (mutatorOrPatch && typeof mutatorOrPatch === 'object') {
    for (const [key, val] of Object.entries(mutatorOrPatch)) {
      if (key.includes('.')) {
        const parts = key.split('.');
        let target = current;
        for (let i = 0; i < parts.length - 1; i++) {
          if (!target[parts[i]] || typeof target[parts[i]] !== 'object') {
            target[parts[i]] = {};
          }
          target = target[parts[i]];
        }
        target[parts[parts.length - 1]] = val;
      } else if (val && typeof val === 'object' && !Array.isArray(val) && current[key] && typeof current[key] === 'object') {
        current[key] = { ...current[key], ...val };
      } else {
        current[key] = val;
      }
    }
  }
  saveGuildConfig(guildId, current);
  return current;
}

/**
 * Flushes all pending debounced async writes and awaits any in-flight writes (used during graceful shutdown).
 */
async function flushAllPendingWrites() {
  let safetyCounter = 0;
  while ((pendingWrites.size > 0 || activeWritePromises.size > 0) && safetyCounter < 20) {
    safetyCounter++;
    if (activeWritePromises.size > 0) {
      await Promise.allSettled([...activeWritePromises.values()]);
    }
    const guildIds = [...pendingWrites.keys()];
    for (const guildId of guildIds) {
      const item = pendingWrites.get(guildId);
      if (item?.timer) clearTimeout(item.timer);
      await flushGuildConfig(guildId).catch(() => {});
    }
  }
}

/**
 * Invalidate cache if needed
 */
function invalidateCache(guildId) {
  if (guildId) configCache.delete(guildId);
  else configCache.clear();
}

module.exports = {
  getDefaultGuildConfig,
  getGuildConfig,
  saveGuildConfig,
  saveGuildConfigAsync,
  flushAllPendingWrites,
  updateGuildConfig,
  invalidateCache,
};
