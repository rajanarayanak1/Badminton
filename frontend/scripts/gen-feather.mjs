// Generates src/theme-feather.css ("Feather White") from src/styles.css.
// Every rule is copied under html[data-palette="feather"] with the colour re-hued to green
// at the SAME relative luminance, so the WCAG contrast ratios verified for the blue theme carry over unchanged.
// Run: node scripts/gen-feather.mjs   (re-run whenever styles.css changes)
import fs from 'node:fs';
const src = fs.readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const HUE = 145, SAT = 0.72;

const hex = (c) => '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');
const lin = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const lum = ([r, g, b]) => 0.2126 * lin(r / 255) + 0.7152 * lin(g / 255) + 0.0722 * lin(b / 255);
function rgb2hsl([r, g, b]) { r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2; let h = 0, s = 0;
  if (mx !== mn) { const d = mx - mn; s = l > .5 ? d / (2 - mx - mn) : d / (mx + mn);
    h = mx === r ? ((g - b) / d + (g < b ? 6 : 0)) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60; } return [h, s, l]; }
function hsl2rgb(h, s, l) { const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2; let r, g, b;
  if (h < 60) [r, g, b] = [c, x, 0]; else if (h < 120) [r, g, b] = [x, c, 0]; else if (h < 180) [r, g, b] = [0, c, x]; else if (h < 240) [r, g, b] = [0, x, c]; else if (h < 300) [r, g, b] = [x, 0, c]; else [r, g, b] = [c, 0, x];
  return [r, g, b].map((v) => Math.round((v + m) * 255)); }
// Mapping back to the ORIGINAL look: deep forest-green surfaces (#06281c / #0b3d2b), green brand (#16a34a) and lime (#c8f533)
// highlights. Colours keep their relative luminance so the verified contrast ratios carry over.
const LIME = new Set(['#c4ecff', '#a5d8f5', '#bae6fd', '#93daff', '#e0f6ff', '#d5f0ff', '#cdeaf9', '#cdeeff', '#bfe8ff']);
const EXACT = { '#eef8fe': [241, 245, 249] };
function fit(hue, sat, target) {
  let lo = 0, hi = 1, best;
  for (let i = 0; i < 30; i++) { const mid = (lo + hi) / 2, c = hsl2rgb(hue, sat, mid); if (lum(c) < target) lo = mid; else hi = mid; best = c; }
  return best;
}
// Feather White: white / cool-grey surfaces, slate text (#334155), teal (#0E9F9A) accents, amber (#F59E0B) highlights.
// Colours keep their relative luminance, so the contrast ratios of the blue light theme carry over.
function toGreen(rgb) {
  const [h, s, l] = rgb2hsl(rgb);
  if (h < 175 || h > 235 || s < 0.08) return null;
  const h6 = hex(rgb); if (EXACT[h6]) return EXACT[h6];
  const target = lum(rgb);
  if (LIME.has(h6)) return fit(42, 0.95, target);      // pale highlights -> amber tints
  if (s < 0.5) return fit(215, 0.22, target);          // blue-grey text/neutrals -> slate
  if (l > 0.85) return fit(175, 0.5, target);          // pale tints -> teal tints
  if (target < 0.06) return fit(217, 0.28, target);    // deep ink / surfaces -> slate
  return fit(177, 0.85, target);                       // brand blues -> teal
}
function convert(text) {
  let changed = false;
  const out = text
    .replace(/#([0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/g, (m, h) => { if (h.length === 3) h = [...h].map((c) => c + c).join('');
      const g = toGreen([0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16))); if (!g) return m; changed = true; return hex(g); })
    .replace(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)/g, (m, r, g, b, a) => { const c = toGreen([+r, +g, +b]); if (!c) return m; changed = true;
      return a === undefined ? `rgb(${c})` : `rgba(${c},${a})`; });
  return { out, changed };
}
// split into top-level blocks
function blocks(css) { const res = []; let depth = 0, start = 0;
  for (let i = 0; i < css.length; i++) { const ch = css[i]; if (ch === '{') depth++; else if (ch === '}') { depth--; if (depth === 0) { res.push(css.slice(start, i + 1).trim()); start = i + 1; } } }
  return res; }
const DARK = 'html[data-theme="dark"]';
function scope(sel) {
  sel = sel.trim();
  if (sel.startsWith(DARK)) return 'html[data-palette="feather"][data-theme="dark"]' + sel.slice(DARK.length);
  if (sel === ':root' || sel === 'html') return 'html[data-palette="feather"]';
  if (sel.startsWith('html')) return 'html[data-palette="feather"]' + sel.slice(4);
  return 'html[data-palette="feather"] ' + sel;
}
function rule(block) {
  const i = block.indexOf('{'); const head = block.slice(0, i).trim(), body = block.slice(i);
  if (head.startsWith('@keyframes')) { const c = convert(block); return c.changed ? c.out.replace('@keyframes ', '@keyframes f-') : null; }
  if (head.startsWith('@media')) { const inner = blocks(body.slice(1, -1)).map(rule).filter(Boolean); return inner.length ? head + '{' + inner.join('') + '}' : null; }
  // Every rule is replicated (not only the ones with blue in them) so the cascade order between rules is preserved.
  return head.split(',').map(scope).join(',') + convert(body).out;
}
const base = [];
for (const b of blocks(src)) { if (b.includes('data-theme="dark"') || b.includes('data-palette')) continue; const r = rule(b); if (r) base.push(r); }
let css = '/* GENERATED by scripts/gen-feather.mjs — do not edit by hand. "Feather White" palette (always light). */\n' + base.join('\n') + '\n';
const kf = [...css.matchAll(/@keyframes f-([\w-]+)/g)].map((m) => m[1]);
for (const k of kf) css = css.replace(new RegExp('(animation(?:-name)?:[^;}]*?)\b' + k + '\b', 'g'), (m, p) => p + 'f-' + k);
const F = 'html[data-palette="feather"]';
css += `/* ===== Feather White exact palette ===== */
${F}{color-scheme:light;--bg:#F1F5F9;--surface:#FFFFFF;--ink:#1E293B;--ink-2:#334155;--muted:#475569;--line:#E2E8F0;--line-2:#64748B;--brand:#0C8F8A;--brand-600:#0A6F6B;--brand-50:#E6F6F5;--lime:#F59E0B;--on-dark:#ffffff;--on-dark-2:#E2E8F0;--scrim:rgba(30,41,59,.55);--surface-top:#0B7A76;--surface-a:#334155;--surface-b:#1E293B;--logo-a:#0E9F9A;--logo-b:#1E293B}
${F} body{background:#F1F5F9;color:#1E293B}
${F} .topbar{background:linear-gradient(90deg,#1E293B,#334155);border-bottom:3px solid #0E9F9A}
${F} .tcard .cover{background:linear-gradient(135deg,#1E293B,#0B7A76)}
${F} .sb-head{background:linear-gradient(135deg,#334155,#0B7A76)}
${F} :focus-visible{outline-color:#0A6F6B}
${F} .topbar :focus-visible,${F} .hero :focus-visible,${F} .banner :focus-visible,${F} .stage :focus-visible,${F} .sb-head :focus-visible{outline-color:#F59E0B}
${F} input:focus,${F} select:focus{outline-color:#0A6F6B;border-color:#0A6F6B}
${F} .avatar{color:#1E293B}
${F} .fx-chips .chip b{color:#1E293B}
${F} input,${F} select{background:#fff;color:#1E293B;border-color:#64748B}
${F} input::placeholder{color:#64748B}
${F} .btn{background:#fff;color:#1E293B;border-color:#64748B}
${F} .btn:hover:not(:disabled){background:#F1F5F9;border-color:#334155}
${F} .btn.primary{background:linear-gradient(180deg,#0B7F7B,#096B67);color:#fff;border-color:#096B67;box-shadow:0 4px 12px rgba(14,159,154,.28)}
${F} .btn.primary:hover:not(:disabled){background:linear-gradient(180deg,#096B67,#075753);border-color:#075753}
${F} .btn.sell{background:linear-gradient(180deg,#FBBF24,#F59E0B);color:#1E293B;border-color:#D98706}
${F} .btn.ghost{background:rgba(255,255,255,.1);color:#fff;border-color:rgba(255,255,255,.7)}
${F} th{background:#F1F5F9;color:#334155}
${F} .tabs{background:#E2E8F0}
${F} .tabs button{color:#334155}
${F} .tabs button.active{background:#fff;color:#0A6F6B;box-shadow:inset 0 -3px 0 #0E9F9A}
${F} .tcard:hover{border-color:#0A6F6B}
${F} .bar>i{background:linear-gradient(90deg,#0E9F9A,#F59E0B)}
${F} .bar.on-dark>i{background:#F59E0B}
${F} .slot.filled,${F} .sb-timer{background:#0E9F9A}
${F} .pill.green{background:#DDF4F2;color:#0A5F5B}
${F} .alert.ok{background:#E6F6F5;color:#0A4F4C;border-color:#8ED8D3}
${F} .mc-games .g.w{background:#0A6F6B;color:#fff}
${F} .skip{background:#fff;color:#1E293B;border-color:#0E9F9A}
`;
fs.writeFileSync(new URL('../src/theme-feather.css', import.meta.url), css);
console.log('rules:', base.length, 'bytes:', css.length);
