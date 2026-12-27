import React, { useMemo, useState } from 'react';
import {
  CalendarDays, ChevronLeft, ChevronRight, ClipboardCheck, FileBadge,
  FolderClosed, Wallet,
} from 'lucide-react';
import { buildDayQueue, calendarMonth, filterDayQueue, shiftISODate, todayISO, FAIXAS } from './dayQueue';
import { dateBR, statusLabel } from './utils';

// Bloco 9: fila única do dia + calendário mensal de tarefas.
// Animação só de transform/opacity (entrada ao trocar de dia/mês),
// desligada por prefers-reduced-motion no styles.css.

const KIND_META = {
  tarefa: { label: 'Tarefa', Icon: ClipboardCheck },
  cobranca: { label: 'Honorários', Icon: Wallet },
  certidao: { label: 'Certidão', Icon: FileBadge },
  coleta: { label: 'Coleta', Icon: FolderClosed },
};

function competenciaBR(value) {
  if (!value) return null;
  const [y, m] = String(value).slice(0, 7).split('-');
  return m && y ? `${m}/${y}` : null;
}

function dayLabel(isoDate) {
  const date = new Date(`${isoDate}T12:00:00`);
  const text = date.toLocaleDateString('pt-BR', {
    weekday: 'long', day: '2-digit', month: 'long', year: 'numeric',
  });
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function relativeLabel(item, ref) {
  if (!item.vencimento) return item.aConfirmar ? 'Prazo a confirmar' : 'Sem prazo';
  const diff = Math.round((Date.parse(`${item.vencimento}T12:00:00`) - Date.parse(`${ref}T12:00:00`)) / 86400000);
  if (diff < 0) return `${Math.abs(diff)} dia(s) em atraso`;
  if (diff === 0) return 'Vence hoje';
  return `Em ${diff} dia(s)`;
}

export function QueueSkeleton() {
  return (
    <section className="panel dq-skeleton" aria-busy="true" aria-label="Carregando a fila do dia">
      <div className="skeleton-line skeleton-title" />
      <div className="skeleton-line" />
      <div className="skeleton-line" />
      <div className="skeleton-line skeleton-short" />
      <span className="sr-only">Carregando dados do escritório…</span>
    </section>
  );
}

export function FilaDoDia({ data, setPage }) {
  const [date, setDate] = useState(() => todayISO());
  const [direction, setDirection] = useState(0);
  const [company, setCompany] = useState('all');
  const [responsavel, setResponsavel] = useState('all');
  const [competencia, setCompetencia] = useState('');
  const [groupByClient, setGroupByClient] = useState(true);

  const queue = useMemo(() => buildDayQueue(data, date), [data, date]);
  const visible = useMemo(
    () => filterDayQueue(queue.items, { company_id: company, responsavel_id: responsavel, competencia }),
    [queue, company, responsavel, competencia],
  );
  const companyName = (id) => data.companies?.find((c) => c.id === id)?.razao_social || 'Escritório / geral';
  const personName = (id) => data.profiles?.find((p) => p.id === id)?.nome || null;
  const isToday = date === todayISO();

  function move(days) {
    setDirection(days > 0 ? 1 : -1);
    setDate((current) => shiftISODate(current, days));
  }
  function goToday() {
    setDirection(0);
    setDate(todayISO());
  }

  function renderItem(item) {
    const { label, Icon } = KIND_META[item.kind] || KIND_META.tarefa;
    const comp = competenciaBR(item.competencia);
    const person = personName(item.responsavel_id);
    return (
      <button
        type="button"
        key={item.id}
        className={`dq-item faixa-${item.faixa}`}
        onClick={() => setPage(item.page)}
        aria-label={`${label}: ${item.titulo}, ${companyName(item.company_id)}, ${relativeLabel(item, date)}`}
      >
        <span className="dq-kind"><Icon size={16} aria-hidden="true" />{label}</span>
        <span className="dq-main">
          <b>{item.titulo}</b>
          <small>
            {companyName(item.company_id)}
            {comp ? ` · Competência ${comp}` : ''}
            {person ? ` · ${person}` : ''}
            {item.detalhe ? ` · ${item.detalhe}` : ''}
            {item.kind === 'cobranca' && item.valor !== null && item.valor !== undefined
              ? ` · ${Number(item.valor).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}`
              : ''}
          </small>
        </span>
        <span className="dq-side">
          <b>{item.vencimento ? dateBR(item.vencimento) : '—'}</b>
          <small>{relativeLabel(item, date)}</small>
        </span>
        <span className="dq-badges">
          {item.aConfirmar && <span className="pill dq-confirmar">Prazo a confirmar</span>}
          {item.prioridade && item.prioridade !== 'normal' && (
            <span className={`pill ${item.prioridade}`}>{statusLabel(item.prioridade)}</span>
          )}
          {item.status && <span className={`pill ${String(item.status).replace(/[^a-z_]/gi, '')}`}>{statusLabel(item.status)}</span>}
        </span>
      </button>
    );
  }

  function renderFaixa(faixa) {
    const items = visible.filter((item) => item.faixa === faixa.key);
    if (!items.length) return null;
    let body;
    if (groupByClient) {
      const groups = new Map();
      for (const item of items) {
        const key = item.company_id || '__geral__';
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(item);
      }
      body = [...groups.entries()].map(([companyId, groupItems]) => (
        <div className="dq-group" key={companyId}>
          <h5>{companyName(companyId === '__geral__' ? null : companyId)}</h5>
          {groupItems.map(renderItem)}
        </div>
      ));
    } else {
      body = items.map(renderItem);
    }
    return (
      <section className={`dq-faixa faixa-${faixa.key}`} key={faixa.key} aria-label={faixa.label}>
        <h4>
          <span className={`dq-dot faixa-${faixa.key}`} aria-hidden="true" />
          {faixa.label} <span className="dq-count">{items.length}</span>
        </h4>
        {body}
      </section>
    );
  }

  return (
    <section className="panel dq" aria-label="Fila única do dia">
      <div className="panel-title dq-head">
        <div>
          <span className="eyebrow">FILA ÚNICA DO DIA</span>
          <h3>{isToday ? 'Hoje' : dayLabel(date)}</h3>
          <p className="muted">
            {isToday ? `${dayLabel(date)} · ` : ''}
            Tarefas, honorários, certidões e coletas numa fila só.
            Prazo sem homologação aparece como a confirmar, nunca como vencido inventado.
          </p>
        </div>
        <div className="dq-nav" role="group" aria-label="Navegação de dia">
          <button type="button" className="icon-button" onClick={() => move(-1)} aria-label="Dia anterior">
            <ChevronLeft size={18} />
          </button>
          <button type="button" className="secondary" onClick={goToday} disabled={isToday}>Hoje</button>
          <button type="button" className="icon-button" onClick={() => move(1)} aria-label="Próximo dia">
            <ChevronRight size={18} />
          </button>
        </div>
      </div>

      <div className="list-controls dq-filters">
        <select value={company} onChange={(e) => setCompany(e.target.value)} aria-label="Filtrar por cliente">
          <option value="all">Todos os clientes</option>
          {(data.companies || []).map((c) => <option key={c.id} value={c.id}>{c.razao_social}</option>)}
        </select>
        <select value={responsavel} onChange={(e) => setResponsavel(e.target.value)} aria-label="Filtrar por responsável">
          <option value="all">Todos os responsáveis</option>
          {(data.profiles || []).map((p) => <option key={p.id} value={p.id}>{p.nome || p.email}</option>)}
        </select>
        <input
          type="month"
          value={competencia}
          onChange={(e) => setCompetencia(e.target.value)}
          aria-label="Filtrar por competência"
        />
        <label className="checklabel">
          <input type="checkbox" checked={groupByClient} onChange={(e) => setGroupByClient(e.target.checked)} />
          Agrupar por cliente
        </label>
        <span>{visible.length} item(ns) na fila</span>
      </div>

      <div
        key={date}
        className={`dq-body ${direction > 0 ? 'dq-enter-right' : direction < 0 ? 'dq-enter-left' : 'dq-enter'}`}
      >
        {visible.length ? FAIXAS.map(renderFaixa) : (
          <p className="muted dq-empty">
            Nada na fila deste dia com os filtros atuais. Vencidas, itens do dia,
            próximos 7 dias e sem prazo confirmado aparecem aqui quando existirem.
          </p>
        )}
      </div>
    </section>
  );
}

const WEEKDAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

export function TaskCalendar({ tasks = [], companies = [], onSelectDay }) {
  const today = todayISO();
  const [cursor, setCursor] = useState(() => ({ ano: Number(today.slice(0, 4)), mes: Number(today.slice(5, 7)) }));
  const [selected, setSelected] = useState(today);
  const [direction, setDirection] = useState(0);

  const calendar = useMemo(
    () => calendarMonth(cursor.ano, cursor.mes, tasks, today),
    [cursor, tasks, today],
  );
  const selectedCell = calendar.cells.find((cell) => cell.date === selected);
  const selectedTasks = selectedCell ? selectedCell.tarefas : tasks.filter((t) => String(t.vencimento || '').slice(0, 10) === selected);
  const monthLabel = new Date(cursor.ano, cursor.mes - 1, 1)
    .toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  const companyName = (id) => companies.find((c) => c.id === id)?.razao_social || 'Escritório / geral';

  function moveMonth(delta) {
    setDirection(delta > 0 ? 1 : -1);
    setCursor((current) => {
      const total = current.ano * 12 + (current.mes - 1) + delta;
      return { ano: Math.floor(total / 12), mes: (total % 12) + 1 };
    });
  }
  function pickDay(date) {
    setSelected(date);
    if (onSelectDay) onSelectDay(date);
  }

  return (
    <div className="task-cal">
      <div className="panel-title">
        <h3><CalendarDays size={17} aria-hidden="true" /> {monthLabel.charAt(0).toUpperCase() + monthLabel.slice(1)}</h3>
        <div className="dq-nav" role="group" aria-label="Navegação de mês">
          <button type="button" className="icon-button" onClick={() => moveMonth(-1)} aria-label="Mês anterior">
            <ChevronLeft size={18} />
          </button>
          <button
            type="button"
            className="secondary"
            onClick={() => { setCursor({ ano: Number(today.slice(0, 4)), mes: Number(today.slice(5, 7)) }); pickDay(today); }}
          >
            Hoje
          </button>
          <button type="button" className="icon-button" onClick={() => moveMonth(1)} aria-label="Próximo mês">
            <ChevronRight size={18} />
          </button>
        </div>
      </div>

      <div
        key={`${cursor.ano}-${cursor.mes}`}
        className={`task-cal-grid ${direction > 0 ? 'dq-enter-right' : direction < 0 ? 'dq-enter-left' : 'dq-enter'}`}
        role="grid"
        aria-label={`Calendário de tarefas de ${monthLabel}`}
      >
        {WEEKDAYS.map((day) => <div className="task-cal-head" key={day} role="columnheader">{day}</div>)}
        {calendar.cells.map((cell) => (
          <button
            type="button"
            key={cell.date}
            role="gridcell"
            aria-pressed={selected === cell.date}
            aria-label={`${dateBR(cell.date)}: ${cell.counts.total} tarefa(s)${cell.counts.vencidas ? `, ${cell.counts.vencidas} vencida(s)` : ''}${cell.counts.aConfirmar ? `, ${cell.counts.aConfirmar} com prazo a confirmar` : ''}`}
            className={[
              'task-cal-cell',
              cell.inMonth ? '' : 'outside',
              cell.isToday ? 'today' : '',
              selected === cell.date ? 'selected' : '',
            ].join(' ')}
            onClick={() => pickDay(cell.date)}
          >
            <span className="task-cal-day">{cell.day}</span>
            {cell.counts.total > 0 && (
              <span className="task-cal-dots" aria-hidden="true">
                {cell.counts.vencidas > 0 && <i className="dq-dot faixa-vencidas" />}
                {cell.counts.aConfirmar > 0 && <i className="dq-dot faixa-semPrazo" />}
                {cell.counts.abertas > cell.counts.vencidas && <i className="dq-dot faixa-hoje" />}
                {cell.counts.concluidas > 0 && <i className="dq-dot faixa-concluida" />}
                <small>{cell.counts.total}</small>
              </span>
            )}
          </button>
        ))}
      </div>
      <p className="muted task-cal-legend">
        <i className="dq-dot faixa-vencidas" aria-hidden="true" /> vencida (prazo homologado)
        {' · '}<i className="dq-dot faixa-semPrazo" aria-hidden="true" /> prazo a confirmar
        {' · '}<i className="dq-dot faixa-hoje" aria-hidden="true" /> aberta
        {' · '}<i className="dq-dot faixa-concluida" aria-hidden="true" /> concluída
      </p>

      <section aria-label={`Tarefas de ${dateBR(selected)}`}>
        <h4>Tarefas de {dateBR(selected)}</h4>
        {selectedTasks.length ? selectedTasks.map((task) => (
          <div className="dq-item static" key={task.id}>
            <span className="dq-main">
              <b>{task.titulo}</b>
              <small>
                {companyName(task.company_id)}
                {task.competencia ? ` · Competência ${competenciaBR(task.competencia)}` : ''}
                {task.prazo_definitivo ? '' : ' · Prazo a confirmar'}
              </small>
            </span>
            <span className="dq-badges">
              <span key={task.status} className={`pill status-pop ${String(task.status || '').replace(/[^a-z_]/gi, '')}`}>
                {statusLabel(task.status)}
              </span>
              {task.prioridade && task.prioridade !== 'normal' && (
                <span className={`pill ${task.prioridade}`}>{statusLabel(task.prioridade)}</span>
              )}
            </span>
          </div>
        )) : <p className="muted">Nenhuma tarefa com vencimento neste dia (nos filtros atuais da lista).</p>}
      </section>
    </div>
  );
}
