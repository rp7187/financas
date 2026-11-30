import { Fragment } from "preact";
import { useState } from "preact/hooks";
import type { Store } from "../app";
import { monthLong, monthShort, thisMonth } from "../dates";
import { health, overall, TARGETS, type Health, type Level } from "../health";
import { money, money as fmtMoney, moneyShort } from "../model";
import { CardHead } from "./stats";

type Key = "savings" | "committed" | "runway" | "low";
const STATUS: Record<Level, string> = { good: "ok", warn: "atenção", bad: "alerta" };
const pct = (r: number) => `${Math.round(r * 100)}%`;
const fmtMonths = (m: number) => (m >= 24 ? "24+" : m.toLocaleString("pt-BR", { maximumFractionDigits: m < 10 ? 1 : 0 }));

/** Cartão "Saúde financeira": frase-resumo, 4 indicadores em semáforo e o saldo dos próximos 12 meses. */
export function HealthCard({ store, months, periodLabel }: { store: Store; months: string[]; periodLabel: string }) {
  const { data } = store;
  const h = health(data, months);
  const [open, setOpen] = useState<Key | null>(null);
  const lvl = overall(h);
  const head = lvl === "good" ? "Finanças saudáveis" : lvl === "warn" ? "Saudável, com pontos de atenção" : "Precisa de atenção";

  const tiles: { k: Key; label: string; when: string; value: string; target: string; level: Level | null }[] = [
    { k: "savings", label: "Poupança", when: periodLabel, level: h.savings.level,
      value: h.savings.rate === null ? "—" : pct(h.savings.rate), target: `meta ≥ ${pct(TARGETS.savings.good)}` },
    { k: "committed", label: "Comprometido", when: periodLabel, level: h.committed.level,
      value: h.committed.rate === null ? "—" : pct(h.committed.rate), target: `meta ≤ ${pct(TARGETS.committed.good)}` },
    { k: "runway", label: "Fôlego", when: "hoje", level: h.runway.level,
      value: h.runway.months === null ? "—" : `${fmtMonths(h.runway.months)} ${h.runway.months >= 0.95 && h.runway.months < 1.05 ? "mês" : "meses"}`, target: `meta ≥ ${TARGETS.runway.good} meses` },
    { k: "low", label: "Ponto mais baixo", when: "próx. 12 meses", level: h.low.level,
      value: moneyShort(h.low.balance), target: monthShort(h.low.month) },
  ];

  return (
    <section class="card health">
      <CardHead icon="sparkle" tone="brand" title="Saúde financeira" sub="Pelo dinheiro que sai · todas as contas" />
      <div class={`health-verdict ${lvl}`}>
        <span class={`dot ${lvl}`} aria-hidden="true" />
        <div><b>{head}</b><p>{sentence(h, periodLabel)}</p></div>
      </div>
      <div class="health-grid">
        {tiles.map((t) => (
          <button key={t.k} type="button" class={`health-tile ${t.level ?? "none"} ${open === t.k ? "on" : ""}`} aria-expanded={open === t.k}
            onClick={() => setOpen(open === t.k ? null : t.k)}>
            <span class="ht-label">{t.label}<small>{t.when}</small></span>
            <b class="num">{t.value}</b>
            <span class="ht-foot">
              {t.level ? <span class={`ht-status ${t.level}`}><i class={`dot ${t.level}`} />{STATUS[t.level]}</span> : <span class="ht-status">sem dados</span>}
              <small>{t.target}</small>
            </span>
          </button>
        ))}
      </div>
      {open && <Explain k={open} h={h} periodLabel={periodLabel} onClose={() => setOpen(null)} />}
      <Outlook h={h} />
    </section>
  );
}

function sentence(h: Health, periodLabel: string): string {
  const money = (c: number) => fmtMoney(c).replace(/\s/g, "\u00a0").replace(/^-/, "\u2212"); // valor não quebra linha
  const parts: string[] = [];
  if (h.savings.rate !== null) parts.push(h.savings.saved >= 0 ? `você poupa ${pct(h.savings.rate)} da renda (${periodLabel})` : `os custos passam a renda em ${money(-h.savings.saved)} (${periodLabel})`);
  if (h.runway.months !== null) parts.push(`tem ${fmtMonths(h.runway.months)} ${h.runway.months >= 0.95 && h.runway.months < 1.05 ? "mês" : "meses"} de fôlego`);
  parts.push(h.low.balance < 0
    ? `o saldo fica negativo em ${monthShort(h.low.month)} (${money(h.low.balance)})`
    : `o saldo mais baixo nos próximos 12 meses é ${money(h.low.balance)}, em ${monthShort(h.low.month)}`);
  const s = parts.length > 1 ? `${parts.slice(0, -1).join(", ")} e ${parts[parts.length - 1]}.` : `${parts[0]}.`;
  return s[0].toUpperCase() + s.slice(1);
}

function Explain({ k, h, periodLabel, onClose }: { k: Key; h: Health; periodLabel: string; onClose: () => void }) {
  const r = h.runway;
  return (
    <div class="health-explain">
      {k === "savings" && <>
        <b>Poupança · {periodLabel}</b>
        <p>Quanto da renda sobra depois dos custos. Investir conta como poupar.</p>
        <dl>
          <dt>Receitas</dt><dd class="num">{money(h.income)}</dd>
          <dt>Custos (despesas sem investimentos)</dt><dd class="num">−{money(h.cost)}</dd>
          <dt>Sobra + investido</dt><dd class="num">{money(h.savings.saved)}</dd>
        </dl>
        <p class="muted small">Meta: {pct(TARGETS.savings.good)} ou mais (amarelo de {pct(TARGETS.savings.warn)} a {pct(TARGETS.savings.good)}).</p>
      </>}
      {k === "committed" && <>
        <b>Comprometido · {periodLabel}</b>
        <p>Parte da renda que já está presa antes do mês começar: recorrentes (fixas) e parcelas, sem contar investimentos.</p>
        <dl>
          <dt>Fixas + parcelas</dt><dd class="num">{money(h.committed.amount)}</dd>
          <dt>Receitas</dt><dd class="num">{money(h.income)}</dd>
        </dl>
        <p class="muted small">Meta: até {pct(TARGETS.committed.good)} (amarelo até {pct(TARGETS.committed.warn)}).</p>
      </>}
      {k === "runway" && <>
        <b>Fôlego · hoje</b>
        <p>Quantos meses você se manteria sem nenhuma receita, com o custo de vida atual.</p>
        <dl>
          <dt>Saldo em contas</dt><dd class="num">{money(r.cash)}</dd>
          {r.cardDebt > 0 && <><dt>Faturas em aberto</dt><dd class="num">−{money(r.cardDebt)}</dd></>}
          <dt>Investimentos de resgate rápido</dt><dd class="num">+{money(r.liquidInvest)}</dd>
          <dt>Disponível</dt><dd class="num">{money(r.liquid)}</dd>
          <dt>Custo médio por mês</dt><dd class="num">{money(r.avgCost)}</dd>
        </dl>
        <p class="muted small">Resgate rápido = renda fixa, Tesouro e poupança (previdência, ações, fundos e cripto ficam de fora).
          Custo médio de {r.costMonths.map(monthShort).join(", ")}{r.forecast ? " (previsto, ainda sem meses fechados)" : ""}. Meta: {TARGETS.runway.good} meses ou mais.</p>
      </>}
      {k === "low" && <>
        <b>Ponto mais baixo · {monthLong(h.low.month)}</b>
        <p>Menor saldo em contas previsto no fim de um mês, nos próximos 12 meses (inclui recorrentes, parcelas, faturas e a estimativa de variáveis).</p>
        {h.low.top.length > 0 && <>
          <p class="muted small">Maiores saídas desse mês:</p>
          <dl>{h.low.top.map((it) => <Fragment key={it.txn.id}><dt>{it.txn.description}</dt><dd class="num">−{money(it.txn.amount)}</dd></Fragment>)}</dl>
        </>}
        <p class="muted small">Vermelho se ficar negativo; amarelo se ficar abaixo de 1 mês de custo ({money(r.avgCost)}).</p>
      </>}
      <button type="button" class="link" onClick={onClose}>Fechar</button>
    </div>
  );
}

/** Saldo em contas no fim de cada mês, próximos 12 meses: zona negativa em vermelho e ponto mais baixo marcado. */
function Outlook({ h }: { h: Health }) {
  const rows = h.low.series;
  const cur = thisMonth();
  const W = 340, left = 44, right = 10, top = 18, ch = 96, bottom = 20;
  const H = top + ch + bottom;
  const vals = rows.map((r) => r.balance);
  const lo = Math.min(0, ...vals), hi = Math.max(0, ...vals);
  const span = hi - lo || 100_00;
  const pad = span * 0.08;
  const y0 = lo - (lo < 0 ? pad : 0), y1 = hi + pad;
  const Y = (v: number) => top + (1 - (v - y0) / (y1 - y0)) * ch;
  const slot = (W - left - right) / rows.length;
  const X = (i: number) => left + i * slot + slot / 2;
  const line = rows.map((r, i) => `${i ? "L" : "M"}${X(i).toFixed(1)},${Y(r.balance).toFixed(1)}`).join("");
  const li = rows.findIndex((r) => r.month === h.low.month);
  const zero = Y(0);
  return (
    <figure class="chart outlook">
      <figcaption>Saldo em contas no fim do mês · próximos 12 meses</figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={rows.map((r) => `${monthShort(r.month)}: ${money(r.balance)}`).join("; ")}>
        {lo < 0 && <rect x={left} y={zero} width={W - left - right} height={top + ch - zero} class="neg-zone" />}
        <line x1={left} x2={W - right} y1={zero} y2={zero} class="zero" />
        <text x={left - 6} y={zero + 3.5} class="tick" text-anchor="end">0</text>
        <text x={left - 6} y={Y(hi) + 3.5} class="tick" text-anchor="end">{moneyShort(hi)}</text>
        {lo < 0 && Y(lo) - zero > 12 && <text x={left - 6} y={Y(lo) + 3.5} class="tick" text-anchor="end">{moneyShort(lo)}</text>}
        <path d={line} class="line" />
        {rows.map((r, i) => <circle key={r.month} cx={X(i)} cy={Y(r.balance)} r={i === li ? 5 : 3} class={`pt ${r.balance < 0 ? "neg" : ""} ${i === li ? "low" : ""}`} />)}
        {li >= 0 && (() => {
          // rótulo ao lado do ponto (direita, ou esquerda perto da borda), sem cobrir a linha
          const x = X(li), y = Y(rows[li].balance), toLeft = x > W - right - 110;
          return <text x={toLeft ? x - 10 : x + 10} y={y + 4} class={`low-label ${rows[li].balance < 0 ? "neg" : ""}`} text-anchor={toLeft ? "end" : "start"}>mais baixo · {moneyShort(rows[li].balance)}</text>;
        })()}
        {rows.map((r, i) => (i % 2 === 0 || rows.length <= 6) && (
          <text key={`x${r.month}`} x={X(i)} y={H - 5} class={`tick ${r.month === cur ? "now" : ""}`} text-anchor="middle">{monthShort(r.month).slice(0, 3)}</text>
        ))}
      </svg>
    </figure>
  );
}
