'use strict';

const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder,
} = require('discord.js');
const {
  AUTOMOD_MODULES,
  VALID_AUTOMOD_ACTIONS,
  getAutoModConfig,
  saveAutoModConfig,
  setAutoModModule,
  setAllAutoModModules,
  setAutoModPunishment,
  resetAutoModPunishment,
} = require('./autoModConfig');
const { listAutoModWhitelist, removeAutoModWhitelist } = require('./autoModWhitelist');
const { listAutoModIgnores, resetAutoModIgnores } = require('./autoModIgnore');
const { logAutoModConfigChange } = require('./autoModAudit');
const { getGuildConfig } = require('../../config/guildConfig');
const { THEME_COLORS, THEME_SYMBOLS, createSecurityEmbed } = require('../../utils/embedTheme');
const { buildScopedId, validateSecurityInteraction, safeComponentReply } = require('../shared/securityInteraction');
const {
  getStrictCustomEmoji,
  formatStrictEmojiText,
  applyStrictButtonEmoji,
  withStrictOptionEmoji,
} = require('../shared/securityEmojiMap');

const PREFIX = 'am';
const SETUP_DEFAULT_TIMEOUT_SEC = 3600; // 60-minute default timeout for newly activated setup protections

const ACTION_LABELS = Object.freeze({
  warn: 'Warn',
  delete: 'Delete',
  timeout: 'Timeout',
  kick: 'Kick',
  ban: 'Ban',
  timeout_delete: 'Timeout + Delete',
});

const ACTION_DESCRIPTIONS = Object.freeze({
  warn: 'Issues an official warning without removing the member.',
  delete: 'Deletes the offending message immediately.',
  timeout: 'Temporarily mutes the member for the configured duration.',
  kick: 'Removes the member from the server.',
  ban: 'Permanently bans the member from the server.',
  timeout_delete: 'Deletes the offending message and times out the member.',
});

const ACTION_EMOJI_KEYS = Object.freeze({
  warn: 'warning',
  delete: 'trash',
  timeout: 'timeout',
  kick: 'kick',
  ban: 'ban',
  timeout_delete: 'punish',
});

const TIMEOUT_DURATION_PRESETS = Object.freeze([
  { seconds: 60, label: '1 Minute (60s)' },
  { seconds: 120, label: '2 Minutes (120s)' },
  { seconds: 180, label: '3 Minutes (180s)' },
  { seconds: 300, label: '5 Minutes (300s)' },
  { seconds: 600, label: '10 Minutes (600s)' },
  { seconds: 900, label: '15 Minutes (900s)' },
  { seconds: 1800, label: '30 Minutes (1800s)' },
  { seconds: 3600, label: '1 Hour (3600s)' },
  { seconds: 21600, label: '6 Hours (21600s)' },
  { seconds: 43200, label: '12 Hours (43200s)' },
  { seconds: 86400, label: '24 Hours (86400s)' },
  { seconds: 604800, label: '7 Days (604800s)' },
  { seconds: 2419200, label: '28 Days (2419200s)' },
]);

function isTimeoutAction(action) {
  return action === 'timeout' || action === 'timeout_delete';
}

function formatDurationLabel(seconds) {
  const sec = Number(seconds);
  if (!Number.isFinite(sec) || sec <= 0) return '0s';
  if (sec % 86400 === 0) return `${sec / 86400}d`;
  if (sec % 3600 === 0) return `${sec / 3600}h`;
  if (sec % 60 === 0) return `${sec / 60}m`;
  return `${sec}s`;
}

function renderAutoModLines(cfg, guild = null, { customEmojiMap = null } = {}) {
  const emojiOpts = { customMap: customEmojiMap };
  const eOn = getStrictCustomEmoji('enabled', guild, emojiOpts);
  const eOff = getStrictCustomEmoji('disabled', guild, emojiOpts);
  return AUTOMOD_MODULES.map((m, idx) => {
    const active = Boolean(cfg.modules?.[m.key]);
    const p = cfg.punishments?.[m.key] || { action: m.defaultAction, timeoutSec: m.defaultTimeoutSec };
    const pLabel = ACTION_LABELS[p.action] || p.action;
    const statusBadge = active ? (eOn ? `${eOn} ON` : 'ON') : (eOff ? `${eOff} OFF` : 'OFF');
    return `\`${String(idx + 1).padStart(2, '0')}.\` **${m.label}** — ${statusBadge} ${THEME_SYMBOLS.DOT} \`${pLabel}\``;
  }).join('\n');
}

function buildModuleToggleMenu(guild, cfg, mode = 'toggle', { customEmojiMap = null } = {}) {
  const emojiOpts = { customMap: customEmojiMap };
  return new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId(buildScopedId(PREFIX, guild.id, mode === 'disable' ? 'sel_disable' : 'sel_toggle'))
      .setPlaceholder(mode === 'disable' ? 'Select AutoMod protection to disable...' : 'Toggle individual AutoMod protection...')
      .addOptions(
        AUTOMOD_MODULES.map(m => {
          const active = Boolean(cfg.modules?.[m.key]);
          return withStrictOptionEmoji({
            label: m.label,
            value: m.key,
            description: mode === 'disable'
              ? (active ? 'Click to disable this protection' : 'Already disabled')
              : (active ? 'Currently ACTIVE — click to toggle OFF' : 'Currently OFF — click to toggle ON'),
          }, active ? 'enabled' : 'disabled', guild, emojiOpts);
        })
      )
  );
}

function buildAutoModEnablePanel(guild, { customEmojiMap = null } = {}) {
  const cfg = getAutoModConfig(guild.id, guild.name);
  const emojiOpts = { customMap: customEmojiMap };
  const eOn = getStrictCustomEmoji('enabled', guild, emojiOpts);
  const eOff = getStrictCustomEmoji('disabled', guild, emojiOpts);

  const protectionLines = AUTOMOD_MODULES.map((m) => {
    const active = Boolean(cfg.modules?.[m.key]);
    const indicator = active ? (eOn || '[ON]') : (eOff || '[OFF]');
    return `${indicator} **${m.label}**`;
  }).join('\n');

  const headerLine = formatStrictEmojiText('shield', '**THOR APEX AutoMod setup**', guild, emojiOpts);
  const infoLine = formatStrictEmojiText(
    'settings',
    'Choose the protections you want to enable below, or activate all 19 protections at once. Newly enabled protections default to a **60-minute timeout**.',
    guild,
    emojiOpts
  );

  const embed = createSecurityEmbed(
    'THOR APEX AutoMod setup',
    `${headerLine}\n` +
    `${infoLine}\n` +
    `${THEME_SYMBOLS.DIVIDER}\n` +
    `${protectionLines}\n` +
    `${THEME_SYMBOLS.DIVIDER}`,
    {
      color: THEME_COLORS.OBSIDIAN,
      footer: `THOR APEX • AutoMod Setup • ${guild.name}`,
    }
  );

  const rowSelect = new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId(buildScopedId(PREFIX, guild.id, 'setup_select'))
      .setPlaceholder('Select protections to enable...')
      .setMinValues(1)
      .setMaxValues(AUTOMOD_MODULES.length)
      .addOptions(
        AUTOMOD_MODULES.map(m => {
          const active = Boolean(cfg.modules?.[m.key]);
          return withStrictOptionEmoji({
            label: m.label,
            value: m.key,
            description: active ? 'Active — select to keep enabled' : 'Select to enable (60-minute timeout default)',
          }, active ? 'enabled' : 'disabled', guild, emojiOpts);
        })
      )
  );

  const rowButtons = new ActionRowBuilder().addComponents(
    applyStrictButtonEmoji(
      new ButtonBuilder()
        .setCustomId(buildScopedId(PREFIX, guild.id, 'setup_enable_all'))
        .setLabel('Enable for All Events')
        .setStyle(ButtonStyle.Success),
      'confirm', guild, emojiOpts
    ),
    applyStrictButtonEmoji(
      new ButtonBuilder()
        .setCustomId(buildScopedId(PREFIX, guild.id, 'setup_cancel'))
        .setLabel('Cancel')
        .setStyle(ButtonStyle.Danger),
      'cancel', guild, emojiOpts
    ),
  );

  return { embeds: [embed], components: [rowSelect, rowButtons] };
}

function buildAutoModSuccessPanel(guild, enabledKeys = null, { customEmojiMap = null } = {}) {
  const cfg = getAutoModConfig(guild.id, guild.name);
  const emojiOpts = { customMap: customEmojiMap };
  const eOn = getStrictCustomEmoji('enabled', guild, emojiOpts);

  const targetMods = Array.isArray(enabledKeys) && enabledKeys.length > 0
    ? AUTOMOD_MODULES.filter(m => enabledKeys.includes(m.key))
    : AUTOMOD_MODULES.filter(m => Boolean(cfg.modules?.[m.key]));

  const statusLines = targetMods.length > 0
    ? targetMods.map(m => {
        const p = cfg.punishments?.[m.key] || { action: 'timeout', timeoutSec: SETUP_DEFAULT_TIMEOUT_SEC };
        const pLabel = ACTION_LABELS[p.action] || p.action;
        const dur = isTimeoutAction(p.action) ? ` (${formatDurationLabel(p.timeoutSec)})` : '';
        return `${eOn || '[ON]'} **${m.label}** ${THEME_SYMBOLS.DOT} \`${pLabel}${dur}\``;
      }).join('\n')
    : '*No protections enabled.*';

  const banner = formatStrictEmojiText('confirm', `**Automod Enabled Successfully** (${targetMods.length}/${AUTOMOD_MODULES.length} active)`, guild, emojiOpts);

  const embed = createSecurityEmbed(
    'Automod Enabled Successfully',
    `${banner}\n` +
    `${THEME_SYMBOLS.DIVIDER}\n` +
    `${statusLines}\n` +
    `${THEME_SYMBOLS.DIVIDER}`,
    {
      color: THEME_COLORS.SUCCESS,
      footer: `THOR APEX • AutoMod Active • ${guild.name}`,
    }
  );

  const row = new ActionRowBuilder().addComponents(
    applyStrictButtonEmoji(
      new ButtonBuilder()
        .setCustomId(buildScopedId(PREFIX, guild.id, 'show_rules'))
        .setLabel('Show Rules')
        .setStyle(ButtonStyle.Secondary),
      'list', guild, emojiOpts
    ),
  );

  return { embeds: [embed], components: [row] };
}

function buildAutoModCancelledPanel(guild, { customEmojiMap = null } = {}) {
  const emojiOpts = { customMap: customEmojiMap };
  const msg = formatStrictEmojiText('cancel', 'AutoMod setup was cancelled. No changes were applied.', guild, emojiOpts);
  const embed = createSecurityEmbed(
    'THOR APEX AutoMod setup',
    `${THEME_SYMBOLS.DIVIDER}\n${msg}\n${THEME_SYMBOLS.DIVIDER}`,
    {
      color: THEME_COLORS.MUTED_SILVER,
      footer: `THOR APEX • Setup Cancelled • ${guild.name}`,
    }
  );
  return { embeds: [embed], components: [] };
}

function buildAutoModDisablePanel(guild, { customEmojiMap = null } = {}) {
  const cfg = getAutoModConfig(guild.id, guild.name);
  const emojiOpts = { customMap: customEmojiMap };
  const activeCount = AUTOMOD_MODULES.filter(m => cfg.modules?.[m.key]).length;
  const warnText = formatStrictEmojiText('warning', '*Disabling filters reduces automated chat protection. AntiNuke remains unaffected.*', guild, emojiOpts);

  const embed = createSecurityEmbed(
    `AUTOMOD DISABLE PANEL — ${guild.name}`,
    `${THEME_SYMBOLS.DIVIDER}\n` +
    `**ENGINE STATUS:** \`${cfg.enabled ? 'ACTIVE' : 'DISABLED'}\` ${THEME_SYMBOLS.DOT} **ACTIVE MODULES:** \`${activeCount}/${AUTOMOD_MODULES.length}\`\n` +
    `${THEME_SYMBOLS.DIVIDER}\n` +
    `${renderAutoModLines(cfg, guild, emojiOpts)}\n` +
    `${THEME_SYMBOLS.DIVIDER}\n` +
    `${warnText}`,
    { color: THEME_COLORS.WARNING }
  );

  const row1 = buildModuleToggleMenu(guild, cfg, 'disable', emojiOpts);
  const row2 = new ActionRowBuilder().addComponents(
    applyStrictButtonEmoji(new ButtonBuilder().setCustomId(buildScopedId(PREFIX, guild.id, 'confirm_disable_all')).setLabel('Disable All').setStyle(ButtonStyle.Danger), 'disabled', guild, emojiOpts),
    applyStrictButtonEmoji(new ButtonBuilder().setCustomId(buildScopedId(PREFIX, guild.id, 'confirm_enable_all')).setLabel('Enable All').setStyle(ButtonStyle.Success), 'enabled', guild, emojiOpts),
    applyStrictButtonEmoji(new ButtonBuilder().setCustomId(buildScopedId(PREFIX, guild.id, 'nav_disable')).setLabel('Refresh').setStyle(ButtonStyle.Secondary), 'refresh', guild, emojiOpts),
    applyStrictButtonEmoji(new ButtonBuilder().setCustomId(buildScopedId(PREFIX, guild.id, 'nav_status')).setLabel('Status').setStyle(ButtonStyle.Secondary), 'shield', guild, emojiOpts),
  );

  return { embeds: [embed], components: [row1, row2] };
}

function buildAutoModStatusPanel(guild, { customEmojiMap = null } = {}) {
  const cfg = getAutoModConfig(guild.id, guild.name);
  const fullCfg = getGuildConfig(guild.id, guild.name);
  const wl = listAutoModWhitelist(guild.id);
  const ig = listAutoModIgnores(guild.id);
  const emojiOpts = { customMap: customEmojiMap };

  const enabledList = AUTOMOD_MODULES.filter(m => cfg.modules?.[m.key]).map(m => m.label);
  const disabledList = AUTOMOD_MODULES.filter(m => !cfg.modules?.[m.key]).map(m => m.label);
  const recent = (fullCfg.incidents || []).filter(i => i.system === 'autoMod').slice(0, 5);
  const incidentLines = recent.length > 0
    ? recent.map(i => `${THEME_SYMBOLS.BULLET} \`${i.moduleKey}\` — ${i.result} (<t:${Math.floor(i.timestamp / 1000)}:R>)`).join('\n')
    : '*No recent AutoMod enforcements recorded.*';

  const embed = createSecurityEmbed(
    `AUTOMOD CONTROL CENTER — ${guild.name}`,
    `${THEME_SYMBOLS.DIVIDER}\n` +
    `**ENGINE:** \`${cfg.enabled ? 'ACTIVE' : 'DISABLED'}\` ${THEME_SYMBOLS.DOT} **ACTIVE MODULES:** \`${enabledList.length}/${AUTOMOD_MODULES.length}\`\n` +
    `**WHITELIST:** \`${wl.users.length} USER(S) ${THEME_SYMBOLS.DOT} ${wl.bots.length} BOT(S)\`\n` +
    `**IGNORED:** \`${ig.channels.length} CHANNEL(S) ${THEME_SYMBOLS.DOT} ${ig.roles.length} ROLE(S)\`\n` +
    `${THEME_SYMBOLS.DIVIDER}`,
    {
      color: cfg.enabled ? THEME_COLORS.OBSIDIAN : THEME_COLORS.DANGER,
      fields: [
        { name: formatStrictEmojiText('enabled', `Enabled (${enabledList.length})`, guild, emojiOpts), value: enabledList.join(', ') || 'None', inline: false },
        { name: formatStrictEmojiText('disabled', `Disabled (${disabledList.length})`, guild, emojiOpts), value: disabledList.join(', ') || 'None', inline: false },
        { name: formatStrictEmojiText('list', 'Recent AutoMod Incidents', guild, emojiOpts), value: incidentLines, inline: false },
      ],
    }
  );

  const row = new ActionRowBuilder().addComponents(
    applyStrictButtonEmoji(new ButtonBuilder().setCustomId(buildScopedId(PREFIX, guild.id, 'nav_enable')).setLabel('Setup Panel').setStyle(ButtonStyle.Secondary), 'settings', guild, emojiOpts),
    applyStrictButtonEmoji(new ButtonBuilder().setCustomId(buildScopedId(PREFIX, guild.id, 'nav_punish', 'antiSpam')).setLabel('Punishments').setStyle(ButtonStyle.Secondary), 'punish', guild, emojiOpts),
    applyStrictButtonEmoji(new ButtonBuilder().setCustomId(buildScopedId(PREFIX, guild.id, 'wl_page', '1')).setLabel('Whitelist').setStyle(ButtonStyle.Secondary), 'list', guild, emojiOpts),
    applyStrictButtonEmoji(new ButtonBuilder().setCustomId(buildScopedId(PREFIX, guild.id, 'nav_status')).setLabel('Refresh').setStyle(ButtonStyle.Secondary), 'refresh', guild, emojiOpts),
  );

  return { embeds: [embed], components: [row] };
}

function buildAutoModPunishmentPanel(guild, selectedKey = 'antiSpam', { notice = null, customEmojiMap = null } = {}) {
  const cfg = getAutoModConfig(guild.id, guild.name);
  const mod = AUTOMOD_MODULES.find(m => m.key === selectedKey) || AUTOMOD_MODULES[0];
  const current = cfg.punishments?.[mod.key] || { action: mod.defaultAction, timeoutSec: mod.defaultTimeoutSec };
  const usesTimeout = isTimeoutAction(current.action);
  const isModActive = Boolean(cfg.modules?.[mod.key]);
  const emojiOpts = { customMap: customEmojiMap };

  const eOn = getStrictCustomEmoji('enabled', guild, emojiOpts);
  const eOff = getStrictCustomEmoji('disabled', guild, emojiOpts);
  const eSelected = getStrictCustomEmoji('selected', guild, emojiOpts);

  const moduleLines = AUTOMOD_MODULES.map((m, idx) => {
    const active = Boolean(cfg.modules?.[m.key]);
    const p = cfg.punishments?.[m.key] || { action: m.defaultAction, timeoutSec: m.defaultTimeoutSec };
    const pLabel = ACTION_LABELS[p.action] || p.action;
    const durSuffix = isTimeoutAction(p.action) ? ` ${formatDurationLabel(p.timeoutSec)}` : '';
    const statusBadge = active ? (eOn ? `${eOn} ON` : 'ON') : (eOff ? `${eOff} OFF` : 'OFF');
    const marker = m.key === mod.key ? `${eSelected || THEME_SYMBOLS.ARROW} ` : '';
    return `\`${String(idx + 1).padStart(2, '0')}\` ${marker}**${m.label}** ${THEME_SYMBOLS.DOT} ${statusBadge} ${THEME_SYMBOLS.DOT} \`${pLabel}${durSuffix}\``;
  }).join('\n');

  const activeCount = AUTOMOD_MODULES.filter(m => cfg.modules?.[m.key]).length;
  const noticeBlock = notice ? `${notice}\n` : '';
  const selectedStatusText = isModActive
    ? formatStrictEmojiText('enabled', 'ACTIVE', guild, emojiOpts)
    : formatStrictEmojiText('disabled', 'OFF', guild, emojiOpts);
  const headerBanner = formatStrictEmojiText('punish', `**AUTOMOD PUNISHMENT MATRIX** ${THEME_SYMBOLS.DOT} \`${activeCount}/${AUTOMOD_MODULES.length} ACTIVE\``, guild, emojiOpts);

  const embed = createSecurityEmbed(
    `AUTOMOD PUNISHMENT MATRIX — ${guild.name}`,
    `${noticeBlock}${headerBanner}\n` +
    `${THEME_SYMBOLS.DIVIDER}\n` +
    `**ENGINE:** ${cfg.enabled ? formatStrictEmojiText('enabled', '`ACTIVE`', guild, emojiOpts) : formatStrictEmojiText('disabled', '`DISABLED`', guild, emojiOpts)} ${THEME_SYMBOLS.DOT} **SELECTED:** \`${mod.label}\`\n` +
    `${THEME_SYMBOLS.DIVIDER}\n` +
    `${moduleLines}\n` +
    `${THEME_SYMBOLS.DIVIDER}`,
    {
      color: THEME_COLORS.SILVER,
      fields: [
        {
          name: formatStrictEmojiText('settings', 'Selected Module', guild, emojiOpts),
          value: `**${mod.label}** (${selectedStatusText})`,
          inline: true,
        },
        {
          name: formatStrictEmojiText('punish', 'Current Punishment', guild, emojiOpts),
          value: `\`${ACTION_LABELS[current.action] || current.action}\``,
          inline: true,
        },
        {
          name: formatStrictEmojiText('timeout', 'Timeout Duration', guild, emojiOpts),
          value: usesTimeout
            ? `\`${formatDurationLabel(current.timeoutSec)}\` (\`${current.timeoutSec}s\`)`
            : '`N/A` *(Timeout only)*',
          inline: true,
        },
        {
          name: formatStrictEmojiText('shield', 'Action Behavior & Default', guild, emojiOpts),
          value: `${ACTION_DESCRIPTIONS[current.action] || 'Custom enforcement policy.'}\nDefault: \`${ACTION_LABELS[mod.defaultAction]}\`${isTimeoutAction(mod.defaultAction) ? ` (\`${formatDurationLabel(mod.defaultTimeoutSec)}\`)` : ''}`,
          inline: false,
        },
      ],
      footer: 'THOR APEX • AutoMod Punishment Matrix • Changes persist automatically',
    }
  );

  const rowModule = new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId(buildScopedId(PREFIX, guild.id, 'pun_sel_mod'))
      .setPlaceholder('Select an AutoMod module (19 total)...')
      .addOptions(
        AUTOMOD_MODULES.map(m => {
          const p = cfg.punishments?.[m.key] || { action: m.defaultAction, timeoutSec: m.defaultTimeoutSec };
          const durText = isTimeoutAction(p.action) ? ` (${formatDurationLabel(p.timeoutSec)})` : '';
          return withStrictOptionEmoji({
            label: m.label,
            value: m.key,
            description: `Current: ${ACTION_LABELS[p.action] || p.action}${durText}`,
            default: m.key === mod.key,
          }, 'punish', guild, emojiOpts);
        })
      )
  );

  const rowAction = new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId(buildScopedId(PREFIX, guild.id, 'pun_sel_act', mod.key))
      .setPlaceholder('Select punishment action...')
      .addOptions(
        VALID_AUTOMOD_ACTIONS.map(act => withStrictOptionEmoji({
          label: ACTION_LABELS[act],
          value: act,
          description: `Set ${mod.label} punishment to ${ACTION_LABELS[act]}`,
          default: act === current.action,
        }, ACTION_EMOJI_KEYS[act], guild, emojiOpts))
      )
  );

  const durationChoices = TIMEOUT_DURATION_PRESETS.some(p => p.seconds === current.timeoutSec)
    ? TIMEOUT_DURATION_PRESETS
    : [{ seconds: current.timeoutSec, label: `Custom (${formatDurationLabel(current.timeoutSec)} / ${current.timeoutSec}s)` }, ...TIMEOUT_DURATION_PRESETS];

  const rowDuration = new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId(buildScopedId(PREFIX, guild.id, 'pun_sel_dur', mod.key))
      .setPlaceholder(
        usesTimeout
          ? `Select timeout duration (current: ${formatDurationLabel(current.timeoutSec)})...`
          : 'Timeout duration (applicable to Timeout / Timeout + Delete)'
      )
      .setDisabled(!usesTimeout)
      .addOptions(
        durationChoices.map(preset => withStrictOptionEmoji({
          label: preset.label,
          value: String(preset.seconds),
          description: `Timeout ${mod.label} offenders for ${preset.label}`,
          default: preset.seconds === current.timeoutSec,
        }, 'timeout', guild, emojiOpts))
      )
  );

  const rowButtons = new ActionRowBuilder().addComponents(
    applyStrictButtonEmoji(
      new ButtonBuilder().setCustomId(buildScopedId(PREFIX, guild.id, 'pun_save', mod.key)).setLabel('Save').setStyle(ButtonStyle.Success),
      'confirm', guild, emojiOpts
    ),
    applyStrictButtonEmoji(
      new ButtonBuilder().setCustomId(buildScopedId(PREFIX, guild.id, 'pun_reset', mod.key)).setLabel('Reset Default').setStyle(ButtonStyle.Danger),
      'refresh', guild, emojiOpts
    ),
    applyStrictButtonEmoji(
      new ButtonBuilder().setCustomId(buildScopedId(PREFIX, guild.id, 'nav_punish', mod.key)).setLabel('Refresh').setStyle(ButtonStyle.Secondary),
      'refresh', guild, emojiOpts
    ),
    applyStrictButtonEmoji(
      new ButtonBuilder().setCustomId(buildScopedId(PREFIX, guild.id, 'nav_status')).setLabel('Back').setStyle(ButtonStyle.Secondary),
      'shield', guild, emojiOpts
    ),
  );

  return { embeds: [embed], components: [rowModule, rowAction, rowDuration, rowButtons] };
}

function buildAutoModWhitelistPanel(guild, page = 1, { customEmojiMap = null } = {}) {
  const wl = listAutoModWhitelist(guild.id);
  const emojiOpts = { customMap: customEmojiMap };
  const combined = [
    ...wl.users.map(id => ({ id, type: 'user', display: formatStrictEmojiText('verified', `<@${id}> (\`${id}\`) — **User**`, guild, emojiOpts) })),
    ...wl.bots.map(id => ({ id, type: 'bot', display: formatStrictEmojiText('shield', `<@${id}> (\`${id}\`) — **Bot**`, guild, emojiOpts) })),
  ];
  const perPage = 8;
  const totalPages = Math.max(1, Math.ceil(combined.length / perPage));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const slice = combined.slice((safePage - 1) * perPage, safePage * perPage);

  const embed = createSecurityEmbed(
    `AUTOMOD WHITELIST — ${guild.name}`,
    `${THEME_SYMBOLS.DIVIDER}\n` +
    `**TRUSTED USERS:** \`${wl.users.length}\` ${THEME_SYMBOLS.DOT} **TRUSTED BOTS:** \`${wl.bots.length}\`\n` +
    `${THEME_SYMBOLS.DIVIDER}\n` +
    (slice.length > 0 ? slice.map((item, i) => `\`${(safePage - 1) * perPage + i + 1}.\` ${item.display}`).join('\n') : '*No AutoMod whitelist entries configured.*'),
    {
      color: THEME_COLORS.SILVER,
      footer: `THOR APEX • AutoMod Whitelist Page ${safePage}/${totalPages}`,
    }
  );

  const rows = [];
  if (slice.length > 0) {
    rows.push(
      new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId(buildScopedId(PREFIX, guild.id, 'wl_confirm_rm'))
          .setPlaceholder('Select entry to remove (with confirmation)...')
          .addOptions(
            slice.map(item => withStrictOptionEmoji({
              label: `${item.type === 'bot' ? 'Bot' : 'User'}: ${item.id}`,
              value: `${item.type}:${item.id}`,
              description: `Remove ${item.type} ${item.id} from AutoMod whitelist`,
            }, 'trash', guild, emojiOpts))
          )
      )
    );
  }
  rows.push(
    new ActionRowBuilder().addComponents(
      applyStrictButtonEmoji(new ButtonBuilder().setCustomId(buildScopedId(PREFIX, guild.id, 'wl_page', String(Math.max(1, safePage - 1)))).setLabel('Prev').setStyle(ButtonStyle.Secondary).setDisabled(safePage <= 1), 'previous', guild, emojiOpts),
      applyStrictButtonEmoji(new ButtonBuilder().setCustomId(buildScopedId(PREFIX, guild.id, 'wl_page', String(Math.min(totalPages, safePage + 1)))).setLabel('Next').setStyle(ButtonStyle.Secondary).setDisabled(safePage >= totalPages), 'next', guild, emojiOpts),
      applyStrictButtonEmoji(new ButtonBuilder().setCustomId(buildScopedId(PREFIX, guild.id, 'nav_status')).setLabel('Back to Status').setStyle(ButtonStyle.Secondary), 'shield', guild, emojiOpts),
    )
  );
  return { embeds: [embed], components: rows };
}

function buildAutoModConfirmation(guildId, title, text, confirmAction, cancelAction, arg = '', guild = null) {
  const embed = createSecurityEmbed(title, `${THEME_SYMBOLS.DIVIDER}\n${text}`, { color: THEME_COLORS.WARNING });
  const row = new ActionRowBuilder().addComponents(
    applyStrictButtonEmoji(new ButtonBuilder().setCustomId(buildScopedId(PREFIX, guildId, confirmAction, arg)).setLabel('Confirm').setStyle(ButtonStyle.Danger), 'confirm', guild),
    applyStrictButtonEmoji(new ButtonBuilder().setCustomId(buildScopedId(PREFIX, guildId, cancelAction)).setLabel('Cancel').setStyle(ButtonStyle.Secondary), 'cancel', guild),
  );
  return { embeds: [embed], components: [row] };
}

async function handleAutoModComponent(interaction) {
  const check = await validateSecurityInteraction(interaction, PREFIX);
  if (!check.ok) return true;

  const { guild, user } = interaction;
  const { action, arg } = check.parsed;

  try {
    if (action === 'setup_select' && interaction.isStringSelectMenu()) {
      const validKeys = (interaction.values || []).filter(k => AUTOMOD_MODULES.some(m => m.key === k));
      if (validKeys.length === 0) {
        return safeComponentReply(interaction, formatStrictEmojiText('warning', 'Please select at least one valid AutoMod protection.', guild));
      }
      const cfg = getAutoModConfig(guild.id, guild.name);
      cfg.enabled = true;
      for (const modKey of validKeys) {
        const wasEnabled = Boolean(cfg.modules?.[modKey]);
        cfg.modules[modKey] = true;
        if (!wasEnabled || !cfg.punishments?.[modKey]) {
          cfg.punishments[modKey] = { action: 'timeout', timeoutSec: SETUP_DEFAULT_TIMEOUT_SEC };
        }
      }
      saveAutoModConfig(guild.id, cfg);
      logAutoModConfigChange(guild, user.id, `AutoMod setup enabled ${validKeys.length} protection(s): ${validKeys.join(', ')}`, 'success');
      return safeComponentReply(interaction, buildAutoModSuccessPanel(guild, validKeys), { preferUpdate: true });
    }

    if (action === 'setup_enable_all') {
      const cfg = getAutoModConfig(guild.id, guild.name);
      cfg.enabled = true;
      const allKeys = [];
      for (const mod of AUTOMOD_MODULES) {
        const wasEnabled = Boolean(cfg.modules?.[mod.key]);
        cfg.modules[mod.key] = true;
        if (!wasEnabled || !cfg.punishments?.[mod.key]) {
          cfg.punishments[mod.key] = { action: 'timeout', timeoutSec: SETUP_DEFAULT_TIMEOUT_SEC };
        }
        allKeys.push(mod.key);
      }
      saveAutoModConfig(guild.id, cfg);
      logAutoModConfigChange(guild, user.id, 'AutoMod setup enabled ALL 19 protections', 'success');
      return safeComponentReply(interaction, buildAutoModSuccessPanel(guild, allKeys), { preferUpdate: true });
    }

    if (action === 'setup_cancel') {
      return safeComponentReply(interaction, buildAutoModCancelledPanel(guild), { preferUpdate: true });
    }

    if (action === 'show_rules') {
      return safeComponentReply(interaction, buildAutoModStatusPanel(guild), { preferUpdate: true });
    }

    if (action === 'sel_toggle' && interaction.isStringSelectMenu()) {
      const modKey = interaction.values[0];
      const cfg = getAutoModConfig(guild.id, guild.name);
      const res = setAutoModModule(guild.id, modKey, !cfg.modules?.[modKey]);
      if (!res.ok) return safeComponentReply(interaction, formatStrictEmojiText('warning', res.reason, guild));
      logAutoModConfigChange(guild, user.id, `Module \`${modKey}\` → **${res.config.modules[modKey] ? 'ENABLED' : 'DISABLED'}**`);
      return safeComponentReply(interaction, buildAutoModEnablePanel(guild), { preferUpdate: true });
    }

    if (action === 'sel_disable' && interaction.isStringSelectMenu()) {
      const modKey = interaction.values[0];
      setAutoModModule(guild.id, modKey, false);
      logAutoModConfigChange(guild, user.id, `Module \`${modKey}\` → **DISABLED**`, 'warning');
      return safeComponentReply(interaction, buildAutoModDisablePanel(guild), { preferUpdate: true });
    }

    if (action === 'confirm_enable_all') {
      return safeComponentReply(interaction, buildAutoModConfirmation(guild.id, 'CONFIRM: ENABLE ALL AUTOMOD MODULES', 'Enable all **19 AutoMod detection modules**?', 'exec_enable_all', 'nav_enable'), { preferUpdate: true });
    }
    if (action === 'confirm_disable_all') {
      return safeComponentReply(interaction, buildAutoModConfirmation(guild.id, 'CONFIRM: DISABLE ALL AUTOMOD MODULES', formatStrictEmojiText('warning', 'Disable all **19 AutoMod detection modules**? (AntiNuke remains unaffected)', guild), 'exec_disable_all', 'nav_disable', '', guild), { preferUpdate: true });
    }
    if (action === 'exec_enable_all') {
      setAllAutoModModules(guild.id, true);
      logAutoModConfigChange(guild, user.id, 'Enabled ALL 19 AutoMod modules', 'success');
      return safeComponentReply(interaction, buildAutoModEnablePanel(guild), { preferUpdate: true });
    }
    if (action === 'exec_disable_all') {
      setAllAutoModModules(guild.id, false);
      logAutoModConfigChange(guild, user.id, 'Disabled ALL 19 AutoMod modules', 'warning');
      return safeComponentReply(interaction, buildAutoModDisablePanel(guild), { preferUpdate: true });
    }
    if (action === 'save') {
      saveAutoModConfig(guild.id, getAutoModConfig(guild.id, guild.name));
      return safeComponentReply(interaction, formatStrictEmojiText('confirm', '**AutoMod configuration saved to persistent storage.**', guild));
    }
    if (action === 'nav_enable') return safeComponentReply(interaction, buildAutoModEnablePanel(guild), { preferUpdate: true });
    if (action === 'nav_disable') return safeComponentReply(interaction, buildAutoModDisablePanel(guild), { preferUpdate: true });
    if (action === 'nav_status') return safeComponentReply(interaction, buildAutoModStatusPanel(guild), { preferUpdate: true });
    if (action === 'nav_punish') {
      const validKey = AUTOMOD_MODULES.some(m => m.key === arg) ? arg : 'antiSpam';
      return safeComponentReply(interaction, buildAutoModPunishmentPanel(guild, validKey), { preferUpdate: true });
    }

    if (action === 'pun_sel_mod' && interaction.isStringSelectMenu()) {
      const selectedMod = interaction.values?.[0];
      if (!AUTOMOD_MODULES.some(m => m.key === selectedMod)) {
        return safeComponentReply(interaction, formatStrictEmojiText('warning', 'Invalid AutoMod module selection.', guild));
      }
      return safeComponentReply(interaction, buildAutoModPunishmentPanel(guild, selectedMod), { preferUpdate: true });
    }
    if (action === 'pun_sel_act' && interaction.isStringSelectMenu()) {
      const modKey = arg || 'antiSpam';
      const newAct = interaction.values?.[0];
      if (!AUTOMOD_MODULES.some(m => m.key === modKey) || !VALID_AUTOMOD_ACTIONS.includes(newAct)) {
        return safeComponentReply(interaction, formatStrictEmojiText('warning', 'Invalid module or punishment action selected.', guild));
      }
      const res = setAutoModPunishment(guild.id, modKey, newAct);
      if (!res.ok) return safeComponentReply(interaction, formatStrictEmojiText('warning', res.reason, guild));
      const modMeta = AUTOMOD_MODULES.find(m => m.key === modKey);
      logAutoModConfigChange(guild, user.id, `Punishment for \`${modKey}\` → \`${newAct}\``);
      const notice = formatStrictEmojiText(
        'confirm',
        `Updated **${modMeta?.label || modKey}** punishment to \`${ACTION_LABELS[newAct]}\`${isTimeoutAction(newAct) ? ` (\`${formatDurationLabel(res.punishment.timeoutSec)}\`)` : ''}.`,
        guild
      );
      return safeComponentReply(interaction, buildAutoModPunishmentPanel(guild, modKey, { notice }), { preferUpdate: true });
    }
    if (action === 'pun_sel_dur' && interaction.isStringSelectMenu()) {
      const modKey = arg || 'antiSpam';
      const parsedSec = parseInt(interaction.values?.[0], 10);
      if (!AUTOMOD_MODULES.some(m => m.key === modKey)) {
        return safeComponentReply(interaction, formatStrictEmojiText('warning', 'Invalid AutoMod module.', guild));
      }
      if (!Number.isInteger(parsedSec) || parsedSec < 10 || parsedSec > 28 * 86400) {
        return safeComponentReply(interaction, formatStrictEmojiText('warning', 'Invalid timeout duration selected (must be between 10s and 28 days).', guild));
      }
      const cfg = getAutoModConfig(guild.id, guild.name);
      const current = cfg.punishments?.[modKey];
      if (!current || !isTimeoutAction(current.action)) {
        return safeComponentReply(interaction, formatStrictEmojiText('warning', 'Timeout duration only applies when the punishment action is Timeout or Timeout + Delete.', guild));
      }
      const res = setAutoModPunishment(guild.id, modKey, current.action, parsedSec);
      if (!res.ok) return safeComponentReply(interaction, formatStrictEmojiText('warning', res.reason, guild));
      const modMeta = AUTOMOD_MODULES.find(m => m.key === modKey);
      logAutoModConfigChange(guild, user.id, `Timeout duration for \`${modKey}\` → \`${parsedSec}s\``);
      const notice = formatStrictEmojiText(
        'confirm',
        `Updated **${modMeta?.label || modKey}** timeout duration to \`${formatDurationLabel(res.punishment.timeoutSec)}\` (\`${res.punishment.timeoutSec}s\`).`,
        guild
      );
      return safeComponentReply(interaction, buildAutoModPunishmentPanel(guild, modKey, { notice }), { preferUpdate: true });
    }
    if (action === 'pun_save') {
      const modKey = AUTOMOD_MODULES.some(m => m.key === arg) ? arg : 'antiSpam';
      saveAutoModConfig(guild.id, getAutoModConfig(guild.id, guild.name));
      const notice = formatStrictEmojiText('confirm', 'AutoMod punishment configuration saved to persistent storage.', guild);
      return safeComponentReply(interaction, buildAutoModPunishmentPanel(guild, modKey, { notice }), { preferUpdate: true });
    }
    if (action === 'pun_reset') {
      const targetMod = arg && AUTOMOD_MODULES.some(m => m.key === arg) ? arg : 'antiSpam';
      const res = resetAutoModPunishment(guild.id, targetMod);
      if (!res.ok) return safeComponentReply(interaction, formatStrictEmojiText('warning', res.reason, guild));
      const modMeta = AUTOMOD_MODULES.find(m => m.key === targetMod);
      logAutoModConfigChange(guild, user.id, `Reset punishment for \`${targetMod}\` to default`);
      const notice = formatStrictEmojiText('confirm', `Reset **${modMeta?.label || targetMod}** punishment to default.`, guild);
      return safeComponentReply(interaction, buildAutoModPunishmentPanel(guild, targetMod, { notice }), { preferUpdate: true });
    }
    if (action === 'wl_page') {
      return safeComponentReply(interaction, buildAutoModWhitelistPanel(guild, parseInt(arg, 10) || 1), { preferUpdate: true });
    }
    if (action === 'wl_confirm_rm' && interaction.isStringSelectMenu()) {
      const val = interaction.values[0];
      return safeComponentReply(interaction, buildAutoModConfirmation(guild.id, 'CONFIRM AUTOMOD WHITELIST REMOVAL', `Remove \`${val}\` from AutoMod whitelist?`, 'wl_exec_rm', 'wl_page', val), { preferUpdate: true });
    }
    if (action === 'wl_exec_rm') {
      const [type, targetId] = arg.split(':');
      removeAutoModWhitelist(guild.id, targetId, type);
      logAutoModConfigChange(guild, user.id, `Removed ${type} \`${targetId}\` from AutoMod whitelist`);
      return safeComponentReply(interaction, buildAutoModWhitelistPanel(guild, 1), { preferUpdate: true });
    }
    if (action === 'ignore_exec_reset') {
      resetAutoModIgnores(guild.id);
      logAutoModConfigChange(guild, user.id, 'Reset all AutoMod ignored channels and roles', 'warning');
      return safeComponentReply(interaction, formatStrictEmojiText('confirm', '**All AutoMod ignored channels and roles have been reset.**', guild), { preferUpdate: true });
    }
  } catch (err) {
    console.error(`[AutoModPanel] Component error: ${err?.message || err}`);
    return safeComponentReply(interaction, formatStrictEmojiText('warning', 'An error occurred while processing this AutoMod action. Please try again.', guild));
  }

  return true;
}

module.exports = {
  ACTION_LABELS,
  TIMEOUT_DURATION_PRESETS,
  SETUP_DEFAULT_TIMEOUT_SEC,
  buildAutoModEnablePanel,
  buildAutoModSuccessPanel,
  buildAutoModCancelledPanel,
  buildAutoModDisablePanel,
  buildAutoModStatusPanel,
  buildAutoModPunishmentPanel,
  buildAutoModWhitelistPanel,
  buildAutoModConfirmation,
  handleAutoModComponent,
};
