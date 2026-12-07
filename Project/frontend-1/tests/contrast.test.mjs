// Member area colour tokens must stay readable (WCAG AA, 4.5:1 for normal text) in every mode and palette.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildTokens, contrast, PALETTES } from '../src/member/theme/appearance.js';

const mix = (fg, bg, a) => {
  const h = (x) => [1, 3, 5].map((i) => parseInt(x.slice(i, i + 2), 16));
  const [f, b] = [h(fg), h(bg)];
  return '#' + f.map((c, i) => Math.round(c * a + b[i] * (1 - a)).toString(16).padStart(2, '0')).join('');
};

for (const mode of ['light', 'dark', 'night']) {
  test(`${mode}: text tokens reach 4.5:1 on cards, panels and the page`, () => {
    const { vars } = buildTokens(mode, '#1f5bff', '#49b6ff');
    for (const surface of ['--mb-card', '--mb-raised', '--mb-background']) {
      for (const ink of ['--mb-text', '--mb-muted', '--mb-faint']) {
        const c = contrast(vars[ink], vars[surface]);
        assert.ok(c >= 4.5, `${ink} on ${surface} is ${c.toFixed(2)}:1`);
      }
    }
  });
  for (const p of PALETTES) {
    test(`${mode} / ${p.label}: accent text reads on cards and on its own soft tint`, () => {
      const { vars } = buildTokens(mode, p.hex, p.alt);
      const text = vars['--mb-primary-text'];
      const soft = mode === 'light' ? 0.1 : 0.18;
      for (const bg of [vars['--mb-card'], vars['--mb-raised'], mix(vars['--mb-primary'], vars['--mb-card'], soft)]) {
        assert.ok(contrast(text, bg) >= 4.5, `${text} on ${bg} is ${contrast(text, bg).toFixed(2)}:1`);
      }
      assert.ok(contrast(vars['--mb-on-primary'], vars['--mb-primary']) >= 4.5, 'button text on the accent');
    });
  }
}
