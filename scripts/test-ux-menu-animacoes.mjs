// UX 30/12/2026: fluxo guiado, menu com ícones/tooltip e animações.
// Lógica pura do avanço + conferência estática do que foi ligado na tela.
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { pickNextIndex } from '../src/guidedFlow.js';

let n = 0;
const ok = (name) => { n += 1; console.log(`ok ${n} - ${name}`); };

// Avança para o próximo item elegível.
assert.equal(pickNextIndex([true, true, true], 0), 1);
assert.equal(pickNextIndex([true, false, true], 0), 2, 'pula desabilitado/oculto');
assert.equal(pickNextIndex([true, true], 1), -1, 'sem próximo: foco fica, sem prender');
assert.equal(pickNextIndex([], -1), -1);
assert.equal(pickNextIndex([false, true], -1), 1, 'primeiro elegível');
ok('fluxo guiado: próximo item, pula inelegível, não prende no fim');

const app = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
const budget = readFileSync(new URL('../src/BudgetProposal.jsx', import.meta.url), 'utf8');

// Menu: ícone por seção, tooltip e estado recolhido lembrado.
assert.match(app, /navGroups=\[\['INÍCIO',Home,/);
assert.match(app, /nav-tooltip/);
assert.match(app, /meton-sidebar-collapsed/);
assert.match(app, /showNavTip\(e,label\)/);
assert.match(app, /aria-label=\{label/);
ok('menu: ícone por seção/módulo, tooltip no recolhido, estado lembrado');

// Animações: cards flutuantes, cascata, reduced-motion e impressão limpa.
assert.match(css, /ux-card-in/);
assert.match(css, /translateY\(-4px\)/);
assert.match(css, /prefers-reduced-motion:reduce\)\{\s*\n\s*html\{scroll-behavior:auto\}/);
assert.match(css, /@media print\{\s*\n\s*\.content :is\(\.metric/);
ok('animações: cascata + flutuação, reduced-motion desliga, print limpo');

// Avanço só em opção definida: seletores do orçamento avançam; texto livre não.
assert.match(budget, /set\('natureza',e\.target\.value\);advanceFrom/);
assert.doesNotMatch(budget, /set\('observacoes',e\.target\.value\);advanceFrom/);
assert.doesNotMatch(budget, /set\('beneficio',e\.target\.value\);advanceFrom/);
ok('avanço automático só em opção definida, nunca em texto livre');

// Marca: M em hexágono no menu/login/páginas públicas, favicon igual,
// nome acessível no recolhido e animação desligável.
const brand = readFileSync(new URL('../src/BrandMark.jsx', import.meta.url), 'utf8');
const icon = readFileSync(new URL('../public/icon.svg', import.meta.url), 'utf8');
assert.match(brand, /brand-mark-hex/);
assert.match(brand, /aria-hidden="true"/);
assert.match(app, /<BrandMark\/>/);
assert.match(app, /aria-label="MetOn Fiscal Inteligente"/);
assert.match(app, /showNavTip\(e,'MetOn Fiscal Inteligente'\)/);
assert.doesNotMatch(app, /<span className="brand-mark">M<\/span>/);
assert.match(icon, /M256 18 462 137v238L256 494 50 375V137Z/);
assert.match(css, /\.brand-mark\{display:inline-grid/);
assert.match(css, /prefers-reduced-motion:reduce\)\{[\s\S]*\.brand-mark\{animation:none!important/);
ok('marca M em hexágono: menu/login/favicon, nome acessível, reduced-motion');

console.log(`total UX menu/animações: ${n} testes passaram.`);
