// Fluxo guiado (pedido de Daniel, 30/12/2026): tocar numa opção já definida
// (aba, seletor, checkbox de checklist) avança para o próximo item, sem
// prender o usuário: voltar e navegar livremente continuam possíveis, e
// campo de preenchimento manual nunca avança sozinho.
//
// A lógica pura (pickNextIndex) é testável sem DOM; advanceFrom usa o DOM
// só no navegador, depois que o React já renderizou o próximo estado.

export const FOCUSABLE_SELECTOR =
  'a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),' +
  'select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

// Índice do próximo item focável depois de `currentIndex`, pulando os
// inelegíveis (desabilitados/ocultos). -1 quando não há próximo: o foco
// fica onde está, sem prender nem pular para fora do fluxo.
export function pickNextIndex(flags, currentIndex) {
  for (let i = currentIndex + 1; i < flags.length; i += 1) {
    if (flags[i]) return i;
  }
  return -1;
}

function isEligible(el) {
  if (!el || el.disabled) return false;
  if (el.getAttribute && el.getAttribute('aria-hidden') === 'true') return false;
  // offsetParent null = oculto (exceto position:fixed, que aqui não é campo).
  return el.offsetParent !== null || el.getClientRects().length > 0;
}

// Avança o foco para o próximo item focável depois de `fromEl`, dentro de
// `root` (padrão: o painel/formulário mais próximo, senão o documento).
// Rola suavemente até ele (respeitando prefers-reduced-motion via CSS
// scroll-behavior) e devolve true se avançou.
export function advanceFrom(fromEl, root) {
  if (typeof document === 'undefined' || !fromEl) return false;
  const scope =
    root ||
    fromEl.closest?.('form,.panel,.budget-form-panel,.content') ||
    document;
  const items = [...scope.querySelectorAll(FOCUSABLE_SELECTOR)];
  const current = items.indexOf(fromEl);
  const next = pickNextIndex(items.map(isEligible), current);
  if (next < 0) return false;
  const target = items[next];
  // Espera a renderização do estado novo (aba trocada, campo liberado).
  requestAnimationFrame(() => {
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  });
  return true;
}

// Para abas: depois de trocar, o "próximo item" é o primeiro campo/botão do
// conteúdo da aba, não a próxima aba. Procura a partir do fim da tablist.
export function advanceIntoTabContent(tabEl) {
  if (typeof document === 'undefined' || !tabEl) return false;
  const list = tabEl.closest?.('[role="tablist"],.segmented,.coleta-tabs') || tabEl;
  const scope = list.closest?.('.content,main') || document;
  const items = [...scope.querySelectorAll(FOCUSABLE_SELECTOR)];
  const listItems = new Set(list.querySelectorAll(FOCUSABLE_SELECTOR));
  const after = items.filter((el) => !listItems.has(el) && el !== tabEl);
  const target = after.find(
    (el) =>
      isEligible(el) &&
      // Só itens depois da tablist na ordem do documento.
      (list.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
  );
  if (!target) return false;
  requestAnimationFrame(() => {
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  });
  return true;
}
