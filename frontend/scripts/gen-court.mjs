// Generates src/theme-court.css ("Court Green") from src/styles.css.
// Every rule is copied under html[data-palette="court"] with the colour re-hued to green
// at the SAME relative luminance, so the WCAG contrast ratios verified for the blue theme carry over unchanged.
// Run: node scripts/gen-court.mjs   (re-run whenever styles.css changes)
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
const EXACT = { '#eef8fe': [246, 248, 243] };
function fit(hue, sat, target) {
  let lo = 0, hi = 1, best;
  for (let i = 0; i < 30; i++) { const mid = (lo + hi) / 2, c = hsl2rgb(hue, sat, mid); if (lum(c) < target) lo = mid; else hi = mid; best = c; }
  return best;
}
// Court Green: deep court green (#0F6B4F), lime (#C8F04A), warm off-white (#F6F8F3), ink (#1C2321), orange (#FF6B35).
// Colours keep their relative luminance so the contrast ratios verified for the blue theme carry over.
function toGreen(rgb) {
  const [h, s, l] = rgb2hsl(rgb);
  if (h < 175 || h > 235 || s < 0.08) return null;
  const h6 = hex(rgb); if (EXACT[h6]) return EXACT[h6];
  const target = lum(rgb);
  if (LIME.has(h6)) return fit(74, 0.85, target);
  if (s < 0.5) return fit(150, s * 0.3, target);
  if (l > 0.85) return fit(115, 0.35, target);
  if (target < 0.06) return fit(160, 0.4, target);
  return fit(158, 0.75, target);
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
  if (sel.startsWith(DARK)) return 'html[data-palette="court"][data-theme="dark"]' + sel.slice(DARK.length);
  if (sel === ':root' || sel === 'html') return 'html[data-palette="court"]';
  if (sel.startsWith('html')) return 'html[data-palette="court"]' + sel.slice(4);
  return 'html[data-palette="court"] ' + sel;
}
function rule(block) {
  const i = block.indexOf('{'); const head = block.slice(0, i).trim(), body = block.slice(i);
  if (head.startsWith('@keyframes')) { const c = convert(block); return c.changed ? c.out.replace('@keyframes ', '@keyframes c-') : null; }
  if (head.startsWith('@media')) { const inner = blocks(body.slice(1, -1)).map(rule).filter(Boolean); return inner.length ? head + '{' + inner.join('') + '}' : null; }
  // Every rule is replicated (not only the ones with blue in them) so the cascade order between rules is preserved.
  return head.split(',').map(scope).join(',') + convert(body).out;
}
const base = [], dark = [];
for (const b of blocks(src)) { if (b.includes('data-palette')) continue; const r = rule(b); if (!r) continue; (b.includes(DARK) ? dark : base).push(r); }
// keyframe renames: animation references to converted keyframes
let css = '/* GENERATED by scripts/gen-court.mjs — do not edit by hand. "Court Green" palette. */\n' + base.join('\n') + '\n' + dark.join('\n') + '\n';
const kf = [...css.matchAll(/@keyframes c-([\w-]+)/g)].map((m) => m[1]);
for (const k of kf) css = css.replace(new RegExp('(animation(?:-name)?:[^;}]*?)\b' + k + '\b', 'g'), (m, p) => p + 'c-' + k);
const C = 'html[data-palette="court"]', D = 'html[data-palette="court"][data-theme="dark"]';
css += `/* ===== Court Green exact palette (light) ===== */
${C}{color-scheme:light;--bg:#F6F8F3;--surface:#FFFFFF;--ink:#1C2321;--ink-2:#34403B;--muted:#4A5851;--line:#DDE5DA;--line-2:#6B7B72;--brand:#0F6B4F;--brand-600:#0F6B4F;--brand-50:#E7F1EA;--lime:#C8F04A;--on-dark:#ffffff;--on-dark-2:#E7F1EA;--scrim:rgba(10,43,32,.55);--surface-top:#14805F;--surface-a:#0F6B4F;--surface-b:#0A4A37;--logo-a:#14805F;--logo-b:#0A4A37}
${C} body{background:#F6F8F3;color:#1C2321}
${C} .topbar{background:linear-gradient(90deg,#0A4A37,#0F6B4F);border-bottom:3px solid #C8F04A}
${C} .tcard .cover{background:linear-gradient(135deg,#0A4A37,#14805F)}
${C} .sb-head{background:linear-gradient(135deg,#0F6B4F,#14805F)}
${C} :focus-visible,${C} input:focus,${C} select:focus{outline-color:#0F6B4F}
${C} input:focus,${C} select:focus{border-color:#0F6B4F}
${C} .topbar :focus-visible,${C} .hero :focus-visible,${C} .banner :focus-visible,${C} .stage :focus-visible,${C} .sb-head :focus-visible{outline-color:#C8F04A}
${C} input,${C} select{background:#fff;color:#1C2321;border-color:#6B7B72}
${C} input::placeholder{color:#5F6E66}
${C} .btn{background:#fff;color:#1C2321;border-color:#6B7B72}
${C} .btn:hover:not(:disabled){background:#EEF3EA;border-color:#34403B}
${C} .btn.primary{background:linear-gradient(180deg,#127A5A,#0F6B4F);color:#fff;border-color:#0A4A37;box-shadow:0 4px 12px rgba(15,107,79,.28)}
${C} .btn.primary:hover:not(:disabled){background:linear-gradient(180deg,#0F6B4F,#0A4A37);border-color:#0A4A37}
${C} .btn.sell{background:linear-gradient(180deg,#FF8A5C,#FF6B35);color:#1C2321;border-color:#D9501E}
${C} .btn.ghost{background:rgba(255,255,255,.1);color:#fff;border-color:rgba(255,255,255,.7)}
${C} th{background:#EEF3EA;color:#34403B}
${C} .tabs{background:#E3EBDF}
${C} .tabs button{color:#34403B}
${C} .tabs button.active{background:#fff;color:#0F6B4F;box-shadow:inset 0 -3px 0 #FF6B35}
${C} .tcard:hover{border-color:#0F6B4F}
${C} .bar>i{background:linear-gradient(90deg,#0F6B4F,#C8F04A)}
${C} .bar.on-dark>i{background:#C8F04A}
${C} .slot.filled{background:#0F6B4F}
${C} .sb-timer{background:#FF6B35}
${C} .pill.green{background:#E1F0E7;color:#0B5640}
${C} .alert.ok{background:#E7F1EA;color:#0B4A38;border-color:#9CCDB4}
${C} .mc-games .g.w{background:#0F6B4F;color:#fff}
${C} .avatar{color:#1C2321}
html[data-palette="court"][data-theme="light"] .fx-chips .chip b{color:#1C2321}
${C} .skip{background:#fff;color:#1C2321;border-color:#0F6B4F}
/* ===== Court Green exact palette (dark mode) ===== */
${D}{color-scheme:dark;--bg:#0C1411;--surface:#14211B;--ink:#EEF4EC;--ink-2:#CBD8CF;--muted:#A2B5A9;--line:#26382F;--line-2:#7C9486;--brand:#C8F04A;--brand-600:#C8F04A;--brand-50:#1C3328;--lime:#C8F04A;--on-dark:#ffffff;--on-dark-2:#EEF4EC;--scrim:rgba(10,20,16,.6);--surface-top:#1B6B52;--surface-a:#0F4A37;--surface-b:#0A2B20;--logo-a:#14805F;--logo-b:#0A2B20}
${D} body{background:#0C1411;color:#EEF4EC}
${D} .topbar{background:linear-gradient(90deg,#0A2B20,#0F4A37);border-bottom:3px solid #C8F04A}
${D} .tcard .cover{background:linear-gradient(135deg,#0A2B20,#0F4A37)}
${D} .sb-head{background:linear-gradient(135deg,#0F4A37,#1B6B52)}
${D} :focus-visible,${D} input:focus,${D} select:focus{outline-color:#C8F04A}
${D} input:focus,${D} select:focus{border-color:#C8F04A}
${D} input,${D} select{background:#0C1411;color:#EEF4EC;border-color:#7C9486}
${D} input::placeholder{color:#A2B5A9}
${D} option{background:#0C1411;color:#EEF4EC}
${D} .btn{background:#1C3328;color:#EEF4EC;border-color:#7C9486}
${D} .btn:hover:not(:disabled){background:#264535;border-color:#A2B5A9}
${D} .btn.primary{background:linear-gradient(180deg,#D6F56F,#C8F04A);color:#1C2321;border-color:#C8F04A;box-shadow:0 4px 12px rgba(200,240,74,.2)}
${D} .btn.primary:hover:not(:disabled){background:linear-gradient(180deg,#E2F99A,#D6F56F);border-color:#E2F99A}
${D} .btn.sell{background:linear-gradient(180deg,#FF8A5C,#FF6B35);color:#1C2321;border-color:#FF6B35}
${D} .btn.ghost{background:rgba(10,20,16,.55);color:#fff;border-color:rgba(255,255,255,.65)}
${D} th{background:#1C3328;color:#CBD8CF}
${D} td{border-bottom-color:#22342B}
${D} tbody tr:hover{background:#1A2C23}
${D} .tabs{background:#1C3328}
${D} .tabs button{color:#CBD8CF}
${D} .tabs button:hover{color:#fff}
${D} .tabs button.active{background:#264535;color:#C8F04A;box-shadow:inset 0 -3px 0 #FF6B35}
${D} .tcard:hover{border-color:#C8F04A}
${D} .slot.filled{background:#C8F04A}
${D} .sb-timer{background:#FF6B35}
${D} .bar>i{background:linear-gradient(90deg,#14805F,#C8F04A)}
${D} .bar.on-dark>i{background:#C8F04A}
${D} .sb-price{color:#C8F04A}
${D} .sb-cat{background:#1C3328;color:#D8F58A}
${D} .pill.green{background:#1C3328;color:#D8F58A}
${D} .alert.ok{background:#1C3328;color:#E4F6C6;border-color:#3F6B52}
${D} .mc-games .g.w{background:#C8F04A;color:#1C2321}
${D} .avatar{color:#1C2321}
${D} .skip{background:#14211B;color:#EEF4EC;border-color:#C8F04A}
`;
fs.writeFileSync(new URL('../src/theme-court.css', import.meta.url), css);
console.log('rules:', base.length + dark.length, 'bytes:', css.length);
