'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');

const {
  THEME_COLORS,
  THEME_SYMBOLS,
  THEME_FOOTER,
  formatTitle,
  formatSection,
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
} = require('../src/utils/embedTheme');

test('BC-1: All Black Chrome embed factories return valid EmbedBuilders with restrained palette colors', () => {
  assert.equal(createBaseEmbed({ title: 'Test' }).data.color, THEME_COLORS.SILVER);
  assert.equal(createSuccessEmbed('OK').data.color, THEME_COLORS.SUCCESS);
  assert.equal(createErrorEmbed('Fail').data.color, THEME_COLORS.DANGER);
  assert.equal(createWarningEmbed('Warn').data.color, THEME_COLORS.WARNING);
  assert.equal(createInfoEmbed('Info').data.color, THEME_COLORS.INFO);
  assert.equal(createSecurityEmbed('Sec').data.color, THEME_COLORS.OBSIDIAN);
  assert.equal(createSecurityEmbed('Sec Crit', null, { severity: 'critical' }).data.color, THEME_COLORS.DANGER);
  assert.equal(createMusicEmbed('Music').data.color, THEME_COLORS.CHROME_WHITE);
  assert.equal(createDashboardEmbed('Dash').data.color, THEME_COLORS.SILVER);
});

test('BC-2: Title formatting prepends diamond glyph without double-prefixing and respects Discord 256-char limit', () => {
  assert.equal(formatTitle('THOR APEX'), `${THEME_SYMBOLS.BRAND} THOR APEX`);
  assert.equal(formatTitle(`${THEME_SYMBOLS.BRAND} THOR APEX`), `${THEME_SYMBOLS.BRAND} THOR APEX`);
  assert.equal(formatTitle('A'.repeat(300)).length, 256);
});

test('BC-3: createPaginatedEmbed clamps page bounds and renders consistent footer', () => {
  const items = Array.from({ length: 15 }, (_, i) => `Item ${i + 1}`);
  const p2 = createPaginatedEmbed('Queue', items, 2, 10);
  assert.equal(p2.data.color, THEME_COLORS.SILVER);
  assert.ok(p2.data.footer.text.includes('Page 2/2'));
  assert.ok(p2.data.description.includes('Item 11'));
  assert.ok(!p2.data.description.includes('Item 1\n'));
});

test('BC-4: mapLegacyColor maps bright legacy hex codes to Black Chrome palette', () => {
  assert.equal(mapLegacyColor('#5865F2'), THEME_COLORS.SILVER);
  assert.equal(mapLegacyColor('#57F287'), THEME_COLORS.SUCCESS);
  assert.equal(mapLegacyColor('#FEE75C'), THEME_COLORS.WARNING);
  assert.equal(mapLegacyColor('#ED4245'), THEME_COLORS.DANGER);
  assert.equal(mapLegacyColor('#99AAB5'), THEME_COLORS.MUTED_SILVER);
});

test('BC-5: formatSection produces structured Liquid Glass divider blocks', () => {
  const block = formatSection('Protection Modules', ['Anti-Nuke ACTIVE', 'AutoMod ACTIVE']);
  assert.ok(block.includes(THEME_SYMBOLS.DIVIDER));
  assert.ok(block.includes('**PROTECTION MODULES**'));
  assert.ok(block.includes('Anti-Nuke ACTIVE'));
  assert.ok(THEME_FOOTER.includes('THOR APEX'));
});

