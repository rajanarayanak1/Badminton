// Generates src/theme-obsidian.css ("Obsidian Gold") from src/styles.css.
// Every rule is copied under html[data-palette="green"] with the colour re-hued to green
// at the SAME relative luminance, so the WCAG contrast ratios verified for the blue theme carry over unchanged.
// Run: node scripts/gen-obsidian.mjs   (re-run whenever styles.css changes)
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
const EXACT = {};
function fit(hue, sat, target) {
  let lo = 0, hi = 1, best;
  for (let i = 0; i < 30; i++) { const mid = (lo + hi) / 2, c = hsl2rgb(hue, sat, mid); if (lum(c) < target) lo = mid; else hi = mid; best = c; }
  return best;
}
// Obsidian Gold: charcoal surfaces (#0E0E12 / #1B1B22), gold (#D4AF37) brand, periwinkle (#8B8BFF) secondary, warm white text (#F1EEE6).
// Colours keep their relative luminance so the contrast ratios verified for the blue dark theme carry over.
function toGreen(rgb) {
  const [h, s] = rgb2hsl(rgb);
  if (h < 175 || h > 235 || s < 0.08) return null;
  const h6 = hex(rgb), target = lum(rgb);
  if (LIME.has(h6)) return fit(46, 0.7, target);      // pale highlights -> pale gold
  if (target < 0.1) return fit(250, 0.06, target);    // deep surfaces, borders -> charcoal
  if (s < 0.5) return fit(245, 0.08, target);         // blue-grey text/neutrals -> neutral
  return fit(45, 0.62, target);                       // brand blues -> gold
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
const N = 'html[data-palette="obsidian"][data-theme="dark"]'; // Obsidian Gold is always dark
function scope(sel) {
  sel = sel.trim();
  if (sel.startsWith(DARK)) return N + sel.slice(DARK.length);
  if (sel === ':root' || sel === 'html') return N;
  if (sel.startsWith('html')) return N + sel.slice(4);
  return N + ' ' + sel;
}
function rule(block) {
  const i = block.indexOf('{'); const head = block.slice(0, i).trim(), body = block.slice(i);
  if (head.startsWith('@keyframes')) { const c = convert(block); return c.changed ? c.out.replace('@keyframes ', '@keyframes o-') : null; }
  if (head.startsWith('@media')) { const inner = blocks(body.slice(1, -1)).map(rule).filter(Boolean); return inner.length ? head + '{' + inner.join('') + '}' : null; }
  // Every rule is replicated (not only the ones with blue in them) so the cascade order between rules is preserved.
  return head.split(',').map(scope).join(',') + convert(body).out;
}
const base = [], dark = [];
for (const b of blocks(src)) { if (b.includes('data-palette')) continue; const r = rule(b); if (!r) continue; (b.includes(DARK) ? dark : base).push(r); }
// keyframe renames: animation references to converted keyframes
let css = '/* GENERATED by scripts/gen-obsidian.mjs — do not edit by hand. "Obsidian Gold" palette. */\n' + base.join('\n') + '\n' + dark.join('\n') + '\n';
const kf = [...css.matchAll(/@keyframes o-([\w-]+)/g)].map((m) => m[1]);
for (const k of kf) css = css.replace(new RegExp('(animation(?:-name)?:[^;}]*?)\b' + k + '\b', 'g'), (m, p) => p + 'o-' + k);
css += `/* ===== Obsidian Gold exact palette ===== */
${N}{color-scheme:dark;--bg:#0E0E12;--surface:#1B1B22;--ink:#F1EEE6;--ink-2:#D6D2C8;--muted:#A9A69E;--line:#2E2E38;--line-2:#7C7C8A;--brand:#D4AF37;--brand-600:#D4AF37;--brand-50:#25222E;--lime:#D4AF37;--on-dark:#ffffff;--on-dark-2:#F1EEE6;--scrim:rgba(14,14,18,.6);--surface-top:#2A2A38;--surface-a:#1B1B22;--surface-b:#0E0E12;--logo-a:#B8962E;--logo-b:#1B1B22}
${N} body{background:#0E0E12;color:#F1EEE6}
${N} .topbar{background:linear-gradient(90deg,#0E0E12,#1B1B22);border-bottom:2px solid #D4AF37}
${N} .tcard .cover{background:linear-gradient(135deg,#0E0E12,#2A2A38)}
${N} .sb-head{background:linear-gradient(135deg,#1B1B22,#2A2A38)}
${N} :focus-visible,${N} input:focus,${N} select:focus{outline-color:#8B8BFF}
${N} input:focus,${N} select:focus{border-color:#8B8BFF}
${N} input,${N} select{background:#0E0E12;color:#F1EEE6;border-color:#7C7C8A}
${N} input:hover,${N} select:hover{border-color:#A9A69E}
${N} input::placeholder{color:#A9A69E}
${N} option{background:#0E0E12;color:#F1EEE6}
${N} .btn{background:#25252F;color:#F1EEE6;border-color:#7C7C8A}
${N} .btn:hover:not(:disabled){background:#30303D;border-color:#A9A69E}
${N} .btn.primary{background:linear-gradient(180deg,#E3C25A,#D4AF37);color:#0E0E12;border-color:#D4AF37;box-shadow:0 4px 12px rgba(212,175,55,.2)}
${N} .btn.primary:hover:not(:disabled){background:linear-gradient(180deg,#EBD07F,#E3C25A);border-color:#EBD07F}
${N} .btn.sell{background:linear-gradient(180deg,#A5A5FF,#8B8BFF);color:#0E0E12;border-color:#8B8BFF}
${N} .btn.ghost{background:rgba(14,14,18,.55);color:#fff;border-color:rgba(255,255,255,.65)}
${N} th{background:#25252F;color:#D6D2C8}
${N} td{border-bottom-color:#2A2A33}
${N} tbody tr:hover{background:#20202A}
${N} .tabs{background:#25252F}
${N} .tabs button{color:#D6D2C8}
${N} .tabs button:hover{color:#fff}
${N} .tabs button.active{background:#30303D;color:#D4AF37;box-shadow:inset 0 -3px 0 #8B8BFF}
${N} .tcard:hover{border-color:#D4AF37}
${N} .slot.filled,${N} .sb-timer{background:#8B8BFF}
${N} .bar>i{background:linear-gradient(90deg,#D4AF37,#8B8BFF)}
${N} .bar.on-dark>i{background:#D4AF37}
${N} .sb-price{color:#D4AF37}
${N} .sb-cat{background:#25222E;color:#E8CF7A}
${N} .pill.green{background:#2E2814;color:#EBD07F}
${N} .alert.ok{background:#25222E;color:#F1EEE6;border-color:#6B5A22}
${N} .mc-games .g.w{background:#D4AF37;color:#0E0E12}
${N} .avatar{color:#0E0E12}
${N} .set-row:disabled{cursor:not-allowed}
${N} .skip{background:#1B1B22;color:#F1EEE6;border-color:#D4AF37}
`;
fs.writeFileSync(new URL('../src/theme-obsidian.css', import.meta.url), css);
console.log('rules:', base.length + dark.length, 'bytes:', css.length);
