'use strict';

/**
 * THOR APEX — BLACK CHROME (SILVER & BLACK LIQUID GLASS) EMBED DESIGN SYSTEM
 *
 * Centralized visual identity for every Discord.js v14 embed across THOR APEX.
 * Recreates a premium obsidian & liquid-chrome aesthetic within Discord's native
 * embed constraints (dark surfaces, metallic silver accents, crisp dividers,
 * restrained typography, and strict Discord API length compliance).
 */

const { EmbedBuilder } = require('discord.js');

const THEME_COLORS = Object.freeze({
  OBSIDIAN:     0x08090B, // Primary Obsidian Black
  CHARCOAL:     0x111318, // Secondary Deep Charcoal
  SILVER:       0xC0C0C0, // Primary Metallic Silver
  CHROME_WHITE: 0xF2F4F7, // Bright Chrome White
  MUTED_SILVER: 0x858B95, // Muted Silver
  STEEL_BORDER: 0x555B65, // Border Accent Steel
  SUCCESS:      0x8FA89B, // Subtle Silver-Green
  WARNING:      0xC9A66B, // Muted Amber / Brushed Gold
  DANGER:       0x8B2635, // Deep Crimson
  INFO:         0x7E97B0, // Cool Silver-Blue
});

const THEME_HEX = Object.freeze({
  OBSIDIAN:     '#08090B',
  CHARCOAL:     '#111318',
  SILVER:       '#C0C0C0',
  CHROME_WHITE: '#F2F4F7',
  MUTED_SILVER: '#858B95',
  STEEL_BORDER: '#555B65',
  SUCCESS:      '#8FA89B',
  WARNING:      '#C9A66B',
  DANGER:       '#8B2635',
  INFO:         '#7E97B0',
});

const THEME_SYMBOLS = Object.freeze({
  BRAND:      '◈',
  DIVIDER:    '━━━━━━━━━━━━━━━━━━',
  SUBDIVIDER: '──────────────────',
  BULLET:     '▪',
  ARROW:      '▸',
  DOT:        '•',
});

const THEME_FOOTER = 'THOR APEX • BLACK CHROME SECURITY SYSTEM';

/**
 * Safely truncates text to respect Discord's embed character limits.
 */
function clampText(text, maxLen) {
  if (text === null || text === undefined) return '';
  const str = String(text);
  if (str.length <= maxLen) return str;
  return str.slice(0, Math.max(0, maxLen - 1)) + '…';
}

/**
 * Formats an embed title with the restrained Black Chrome diamond glyph.
 */
function formatTitle(title, { raw = false } = {}) {
  if (!title) return null;
  const clean = String(title).trim();
  if (raw || clean.startsWith(THEME_SYMBOLS.BRAND)) {
    return clampText(clean, 256);
  }
  return clampText(`${THEME_SYMBOLS.BRAND} ${clean}`, 256);
}

/**
 * Builds a structured Liquid Glass section block with crisp dividers.
 */
function formatSection(heading, lines = []) {
  const body = Array.isArray(lines) ? lines.filter(Boolean).join('\n') : String(lines || '');
  return `${THEME_SYMBOLS.DIVIDER}\n**${String(heading).toUpperCase()}**\n${THEME_SYMBOLS.DIVIDER}${body ? `\n${body}` : ''}`;
}

/**
 * Formats an aligned status row for dashboards and telemetry panels.
 */
function formatStatusRow(label, value, pad = 16) {
  const padded = String(label).padEnd(pad, ' ');
  return `\`${padded}\` ${value}`;
}

/**
 * Maps legacy bright Discord hex/int colors to the restrained Black Chrome palette.
 */
function mapLegacyColor(color) {
  if (color === null || color === undefined) return THEME_COLORS.SILVER;
  const hex = typeof color === 'number'
    ? `#${color.toString(16).padStart(6, '0').toUpperCase()}`
    : String(color).trim().toUpperCase();

  const MAP = {
    // Primary / Brand / Info blues & purples -> Cool Silver-Blue / Metallic Silver
    '#5865F2': THEME_COLORS.SILVER,
    '#3498DB': THEME_COLORS.INFO,
    '#00B0F4': THEME_COLORS.INFO,
    '#0099FF': THEME_COLORS.INFO,
    '#2F3136': THEME_COLORS.CHARCOAL,
    '#2B2D31': THEME_COLORS.CHARCOAL,
    '#1E1F22': THEME_COLORS.OBSIDIAN,
    '#99AAB5': THEME_COLORS.MUTED_SILVER,
    '#7289DA': THEME_COLORS.INFO,
    '#9B59B6': THEME_COLORS.STEEL_BORDER,
    '#EB459E': THEME_COLORS.MUTED_SILVER,
    '#E91E63': THEME_COLORS.DANGER,
    '#1ABC9C': THEME_COLORS.INFO,
    '#00D26A': THEME_COLORS.SUCCESS,

    // Greens -> Subtle Silver-Green
    '#57F287': THEME_COLORS.SUCCESS,
    '#2ECC71': THEME_COLORS.SUCCESS,
    '#43B581': THEME_COLORS.SUCCESS,
    '#1DB954': THEME_COLORS.SUCCESS,
    '#00FF00': THEME_COLORS.SUCCESS,

    // Yellows / Oranges -> Muted Amber
    '#FEE75C': THEME_COLORS.WARNING,
    '#F1C40F': THEME_COLORS.WARNING,
    '#F39C12': THEME_COLORS.WARNING,
    '#FAA61A': THEME_COLORS.WARNING,
    '#FF9900': THEME_COLORS.WARNING,
    '#FF6600': THEME_COLORS.WARNING,
    '#E67E22': THEME_COLORS.WARNING,
    '#FFA500': THEME_COLORS.WARNING,

    // Reds -> Deep Crimson
    '#ED4245': THEME_COLORS.DANGER,
    '#E74C3C': THEME_COLORS.DANGER,
    '#FF0000': THEME_COLORS.DANGER,
    '#CC0000': THEME_COLORS.DANGER,
    '#992D22': THEME_COLORS.DANGER,
    '#DC2626': THEME_COLORS.DANGER,
  };

  if (MAP[hex] !== undefined) return MAP[hex];
  // If already a Black Chrome color, preserve it
  const chromeVals = Object.values(THEME_COLORS);
  const numeric = parseInt(hex.replace('#', ''), 16);
  if (!Number.isNaN(numeric) && chromeVals.includes(numeric)) return numeric;
  return THEME_COLORS.SILVER;
}

/**
 * Core Black Chrome base embed factory.
 */
function createBaseEmbed({
  title = null,
  description = null,
  color = THEME_COLORS.SILVER,
  footer = THEME_FOOTER,
  footerIcon = null,
  author = null,
  thumbnail = null,
  image = null,
  fields = null,
  timestamp = true,
  rawTitle = false,
} = {}) {
  const embed = new EmbedBuilder().setColor(color);

  if (title) embed.setTitle(formatTitle(title, { raw: rawTitle }));
  if (description) embed.setDescription(clampText(description, 4096));

  if (author && typeof author === 'object') {
    embed.setAuthor(author);
  } else if (typeof author === 'string') {
    embed.setAuthor({ name: clampText(author, 256) });
  }

  if (thumbnail) embed.setThumbnail(thumbnail);
  if (image) embed.setImage(image);

  if (Array.isArray(fields) && fields.length > 0) {
    embed.addFields(
      fields.slice(0, 25).map(f => ({
        name: clampText(f.name || '\u200b', 256),
        value: clampText(f.value || '\u200b', 1024),
        inline: Boolean(f.inline),
      }))
    );
  }

  if (footer) {
    const footerObj = typeof footer === 'string'
      ? { text: clampText(footer, 2048), ...(footerIcon ? { iconURL: footerIcon } : {}) }
      : { ...footer, text: clampText(footer.text || THEME_FOOTER, 2048) };
    embed.setFooter(footerObj);
  }

  if (timestamp) embed.setTimestamp();
  return embed;
}

function createSuccessEmbed(title, description = null, options = {}) {
  return createBaseEmbed({
    title,
    description,
    color: THEME_COLORS.SUCCESS,
    ...options,
  });
}

function createErrorEmbed(title, description = null, options = {}) {
  return createBaseEmbed({
    title,
    description,
    color: THEME_COLORS.DANGER,
    ...options,
  });
}

function createWarningEmbed(title, description = null, options = {}) {
  return createBaseEmbed({
    title,
    description,
    color: THEME_COLORS.WARNING,
    ...options,
  });
}

function createInfoEmbed(title, description = null, options = {}) {
  return createBaseEmbed({
    title,
    description,
    color: THEME_COLORS.INFO,
    ...options,
  });
}

function createSecurityEmbed(title, description = null, options = {}) {
  return createBaseEmbed({
    title,
    description,
    color: options.severity === 'critical'
      ? THEME_COLORS.DANGER
      : options.severity === 'warning'
        ? THEME_COLORS.WARNING
        : THEME_COLORS.OBSIDIAN,
    footer: options.footer || 'THOR APEX • SECURITY CONTROL CENTER',
    ...options,
  });
}

function createMusicEmbed(title, description = null, options = {}) {
  return createBaseEmbed({
    title,
    description,
    color: THEME_COLORS.CHROME_WHITE,
    footer: options.footer || 'THOR APEX • LIQUID CHROME AUDIO ENGINE',
    ...options,
  });
}

function createDashboardEmbed(title, description = null, options = {}) {
  return createBaseEmbed({
    title,
    description,
    color: THEME_COLORS.SILVER,
    footer: options.footer || THEME_FOOTER,
    ...options,
  });
}

function createPaginatedEmbed(title, items = [], page = 1, perPage = 10, options = {}) {
  const totalPages = Math.max(1, Math.ceil(items.length / perPage));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const start = (safePage - 1) * perPage;
  const slice = items.slice(start, start + perPage);
  const header = options.header ? `${options.header}\n${THEME_SYMBOLS.DIVIDER}\n` : '';
  const body = slice.length > 0
    ? slice.join('\n')
    : (options.emptyText || '*No entries available.*');

  return createBaseEmbed({
    title,
    description: `${header}${body}`,
    color: options.color || THEME_COLORS.SILVER,
    footer: `THOR APEX • Page ${safePage}/${totalPages} (${items.length} total)`,
    ...options,
  });
}

/**
 * Applies the Black Chrome palette and restrained footer to any existing EmbedBuilder.
 */
function applyBlackChromeTheme(embed, variant = 'silver') {
  if (!embed || typeof embed.setColor !== 'function') return embed;
  const variantColors = {
    silver: THEME_COLORS.SILVER,
    obsidian: THEME_COLORS.OBSIDIAN,
    charcoal: THEME_COLORS.CHARCOAL,
    chrome: THEME_COLORS.CHROME_WHITE,
    muted: THEME_COLORS.MUTED_SILVER,
    steel: THEME_COLORS.STEEL_BORDER,
    success: THEME_COLORS.SUCCESS,
    warning: THEME_COLORS.WARNING,
    danger: THEME_COLORS.DANGER,
    info: THEME_COLORS.INFO,
  };
  embed.setColor(variantColors[variant] ?? THEME_COLORS.SILVER);
  if (!embed.data?.footer) {
    embed.setFooter({ text: THEME_FOOTER });
  }
  return embed;
}

module.exports = {
  THEME_COLORS,
  THEME_HEX,
  THEME_SYMBOLS,
  THEME_FOOTER,
  clampText,
  formatTitle,
  formatSection,
  formatStatusRow,
  mapLegacyColor,
  createBaseEmbed,
  createSuccessEmbed,
  createErrorEmbed,
  createWarningEmbed,
  createInfoEmbed,
  createSecurityEmbed,
  createMusicEmbed,
  createDashboardEmbed,
  createPaginatedEmbed,
  applyBlackChromeTheme,
};

