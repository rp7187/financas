import { Fragment } from "preact";
import { useState } from "preact/hooks";
import { monthLong, monthShort } from "../dates";
import { TARGETS, type Health, type Level } from "../health";
import { money, money as fmtMoney, moneyShort } from "../model";

type Key = "invested" | "free" | "committed" | "runway" | "low";
const STATUS: Record<Level, string> = { good: "ok", warn: "atenção", bad: "alerta" };
const pct = (r: number) => `${Math.round(r * 100) < 0 ? "−" : ""}${Math.abs(Math.round(r * 100))}%`;
const fmtMonths = (m: number) => (m >= 24 ? "24+" : m.toLocaleString("pt-BR", { maximumFractionDigits: m < 10 ? 1 : 0 }));

export type HealthKey = Key;

type Tile = { k: Key; label: string; when: string; value: string; target: string; level: Level | null };
function tilesOf(h: Health, periodLabel: string): Tile[] {
  return [
    { k: "invested", label: "Investido", when: periodLabel, level: h.invested.level,
      value: h.invested.rate === null ? "—" : pct(h.invested.rate), target: `meta ≥ ${pct(TARGETS.invested.good)}` },
    { k: "free", label: "Sobra livre", when: periodLabel, level: h.free.level,
      value: h.free.rate === null ? (h.free.amount < 0 ? moneyShort(h.free.amount) : "—") : pct(h.free.rate), target: `meta ≥ ${pct(TARGETS.free.good)}` },
    { k: "committed", label: "Comprometido", when: periodLabel, level: h.committed.level,
      value: h.committed.rate === null ? "—" : pct(h.committed.rate), target: `meta ≤ ${pct(TARGETS.committed.good)}` },
    { k: "runway", label: "Fôlego", when: "hoje", level: h.runway.level,
      value: h.runway.months === null ? "—" : `${fmtMonths(h.runway.months)} ${h.runway.months >= 0.95 && h.runway.months < 1.05 ? "mês" : "meses"}`, target: `meta ≥ ${TARGETS.runway.good} meses` },
    { k: "low", label: "Ponto mais baixo", when: "próx. 12 meses", level: h.low.level,
      value: moneyShort(h.low.balance), target: monthShort(h.low.month) },
  ];
}
const worst = (ls: (Level | null)[]): Level => { const v = ls.filter((l): l is Level => !!l); return v.includes("bad") ? "bad" : v.includes("warn") ? "warn" : "good"; };
const HEAD: Record<Level, string> = { good: "Finanças saudáveis", warn: "Saudável, com pontos de atenção", bad: "Precisa de atenção" };

/**
 * Indicadores de saúde (veredito, para onde foi a renda, semáforos com explicação ao tocar). `keys` escolhe quais
 * aparecem; o veredito considera só esses. Com `future`, cada quadro mostra "agora → previsto" e o veredito tem as duas linhas.
 */
export function HealthBlock({ h, periodLabel, keys, future, futureLabel = "" }: { h: Health; periodLabel: string; keys: Key[]; future?: Health; futureLabel?: string }) {
  const [open, setOpen] = useState<Key | null>(null);
  const tiles = tilesOf(h, periodLabel).filter((t) => keys.includes(t.k));
  const fTiles = future ? tilesOf(future, futureLabel).filter((t) => keys.includes(t.k)) : null;
  const lvl = worst(tiles.map((t) => t.level));
  const fLvl = fTiles ? worst(fTiles.map((t) => t.level)) : null;
  return (
    <>
      {fTiles && future && fLvl ? (
        <div class="health-verdict dual">
          <div class="hv-row"><span class={`dot ${lvl}`} aria-hidden="true" /><div><b>Agora: {HEAD[lvl].toLowerCase()}</b><p>{sentence(h, periodLabel, false)}</p></div></div>
          <div class="hv-row"><span class={`dot ${fLvl}`} aria-hidden="true" /><div><b>Previsto · {futureLabel}: {HEAD[fLvl].toLowerCase()}</b><p>{futureSentence(future, keys.includes("invested"))}</p></div></div>
        </div>
      ) : (
        <div class={`health-verdict ${lvl}`}>
          <span class={`dot ${lvl}`} aria-hidden="true" />
          <div><b>{HEAD[lvl]}</b><p>{sentence(h, periodLabel, keys.includes("low"))}</p></div>
        </div>
      )}
      {future ? <IncomeBar h={future} periodLabel={`previsto · ${futureLabel}`} verb="vai" /> : <IncomeBar h={h} periodLabel={periodLabel} />}
      {fTiles && <div class="hd-legend"><span>Em destaque: previsto <small>({futureLabel})</small></span><span>· em cima: agora <small>({periodLabel}; fôlego de hoje)</small></span></div>}
      <div class={`health-grid ${tiles.length === 3 ? "row3" : ""} ${fTiles ? "dual" : ""}`}>
        {tiles.map((t, i) => {
          const ft = fTiles?.[i];
          return (
            <button key={t.k} type="button" class={`health-tile ${t.level ?? "none"} ${open === t.k ? "on" : ""} ${t.k === "low" ? "wide" : ""}`} aria-expanded={open === t.k}
              onClick={() => setOpen(open === t.k ? null : t.k)}>
              {ft ? <>
                <span class="ht-label">{t.label}</span>
                <span class="ht-now num"><i class={`dot ${t.level ?? ""}`} />agora {t.value}</span>
                <b class="num ht-fut"><i class={`dot ${ft.level ?? ""}`} />{ft.value}</b>
                <span class="ht-foot"><small>{t.target}</small></span>
              </> : <>
                <span class="ht-label">{t.label}<small>{t.when}</small></span>
                <b class="num">{t.value}</b>
                <span class="ht-foot">
                  {t.level ? <span class={`ht-status ${t.level}`}><i class={`dot ${t.level}`} />{STATUS[t.level]}</span> : <span class="ht-status">sem dados</span>}
                  <small>{t.target}</small>
                </span>
              </>}
            </button>
          );
        })}
      </div>
      {open && <Explain k={open} h={h} periodLabel={periodLabel} onClose={() => setOpen(null)} />}
      {open && future && open !== "low" && <Explain k={open} h={future} periodLabel={`previsto · ${futureLabel}`} onClose={() => setOpen(null)} />}
    </>
  );
}

/** Frase da saúde prevista: sobra média, comprometido e fôlego no fim do horizonte. */
function futureSentence(h: Health, withInvest: boolean): string {
  const parts: string[] = [];
  if (h.income > 0) {
    if (withInvest && h.invested.rate !== null) parts.push(`investe ${pct(h.invested.rate)} da renda`);
    parts.push(h.free.amount >= 0 ? `sobram ${pct(h.free.rate ?? 0)} em média` : `faltam ${pct(-(h.free.rate ?? 0))} da renda em média`);
    if (h.committed.rate !== null) parts.push(`${pct(h.committed.rate)} comprometido`);
  }
  if (h.runway.months !== null) parts.push(`fôlego de ${fmtMonths(h.runway.months)} ${h.runway.months >= 0.95 && h.runway.months < 1.05 ? "mês" : "meses"} no fim`);
  const s = parts.length > 1 ? `${parts.slice(0, -1).join(", ")} e ${parts[parts.length - 1]}.` : parts.length ? `${parts[0]}.` : "Sem dados previstos.";
  return s[0].toUpperCase() + s.slice(1);
}

function sentence(h: Health, periodLabel: string, withLow = true): string {
  const money = (c: number) => fmtMoney(c).replace(/\s/g, "\u00a0").replace(/^-/, "\u2212"); // valor não quebra linha
  const parts: string[] = [];
  if (h.invested.rate !== null) {
    const inv = h.invested.amount > 0 ? `você investe ${pct(h.invested.rate)} da renda` : "você não investiu";
    parts.push(h.free.amount >= 0
      ? `${inv} e sobram ${pct(h.free.rate ?? 0)} livres (${periodLabel})`
      : `${inv}, mas custos e investimentos passam a renda em ${money(-h.free.amount)} (${periodLabel})`);
  } else if (h.income > 0) {
    parts.push(h.free.amount >= 0
      ? `sobram ${pct(h.free.rate ?? 0)} da renda depois das despesas (${periodLabel})`
      : `as despesas passam a renda em ${money(-h.free.amount)} (${periodLabel})`);
  } else if (h.free.amount < 0) parts.push(`sem receitas, saem ${money(-h.free.amount)} do saldo (${periodLabel})`);
  if (h.runway.months !== null) parts.push(`tem ${fmtMonths(h.runway.months)} ${h.runway.months >= 0.95 && h.runway.months < 1.05 ? "mês" : "meses"} de fôlego`);
  if (withLow) parts.push(h.low.balance < 0
    ? `o saldo fica negativo em ${monthShort(h.low.month)} (${money(h.low.balance)})`
    : `o saldo mais baixo nos próximos 12 meses é ${money(h.low.balance)}, em ${monthShort(h.low.month)}`);
  const s = parts.length > 1 ? `${parts.slice(0, -1).join(", ")} e ${parts[parts.length - 1]}.` : `${parts[0]}.`;
  return s[0].toUpperCase() + s.slice(1);
}

function Explain({ k, h, periodLabel, onClose }: { k: Key; h: Health; periodLabel: string; onClose: () => void }) {
  const r = h.runway;
  return (
    <div class="health-explain">
      {k === "invested" && <>
        <b>Investido · {periodLabel}</b>
        <p>Quanto da renda foi para investimentos. É bom para o futuro, mas o dinheiro sai do caixa do mês.</p>
        <dl>
          <dt>Investimentos</dt><dd class="num">{money(h.invested.amount)}</dd>
          {h.invested.property > 0 && <><dt>· ligados a imóvel</dt><dd class="num">{money(h.invested.property)}</dd>
            <dt>· aplicações e outros</dt><dd class="num">{money(h.invested.amount - h.invested.property)}</dd></>}
          <dt>Receitas</dt><dd class="num">{money(h.income)}</dd>
        </dl>
        <p class="muted small">Conta tudo da categoria de investimento (inclui parcelas e reforços de imóvel). Meta: {pct(TARGETS.invested.good)} ou mais (amarelo de {pct(TARGETS.invested.warn)} a {pct(TARGETS.invested.good)}).</p>
      </>}
      {k === "free" && <>
        <b>Sobra livre · {periodLabel}</b>
        <p>O que fica de verdade no caixa depois dos custos e dos investimentos: a folga para imprevistos e planos novos.</p>
        <dl>
          <dt>Receitas</dt><dd class="num">{money(h.income)}</dd>
          <dt>Custos</dt><dd class="num">−{money(h.cost)}</dd>
          <dt>Investimentos</dt><dd class="num">−{money(h.invested.amount)}</dd>
          <dt>Sobra livre</dt><dd class={`num ${h.free.amount < 0 ? "expense" : ""}`}>{money(h.free.amount)}</dd>
        </dl>
        <p class="muted small">Meta: {pct(TARGETS.free.good)} ou mais; amarelo entre 0 e {pct(TARGETS.free.good)}; vermelho se negativa (saiu do saldo).</p>
      </>}
      {k === "committed" && <>
        <b>Comprometido · {periodLabel}</b>
        <p>Parte da renda que já está presa antes do mês começar: recorrentes (fixas) e parcelas, inclusive aportes fixos e parcelas de investimento.</p>
        <dl>
          <dt>Fixas + parcelas</dt><dd class="num">{money(h.committed.amount)}</dd>
          {h.committed.invest > 0 && <><dt>· das quais investimento</dt><dd class="num">{money(h.committed.invest)}</dd></>}
          <dt>Receitas</dt><dd class="num">{money(h.income)}</dd>
        </dl>
        <p class="muted small">Meta: até {pct(TARGETS.committed.good)} (amarelo até {pct(TARGETS.committed.warn)}).</p>
      </>}
      {k === "runway" && <>
        <b>Fôlego · {periodLabel.startsWith("previsto") ? `${periodLabel} (no fim)` : "hoje"}</b>
        <p>Quantos meses você se manteria sem nenhuma receita, com o custo de vida atual.</p>
        <dl>
          <dt>{periodLabel.startsWith("previsto") ? "Saldo previsto no fim" : "Saldo em contas"}</dt><dd class="num">{money(r.cash)}</dd>
          {r.cardDebt > 0 && <><dt>Faturas em aberto</dt><dd class="num">−{money(r.cardDebt)}</dd></>}
          {r.liquidInvest > 0 ? <><dt>Investimentos de resgate rápido (líquido)</dt><dd class="num">+{money(r.liquidInvest)}</dd></> : null}
          <dt>Disponível</dt><dd class="num">{money(r.liquid)}</dd>
          <dt>Custo médio por mês</dt><dd class="num">{money(r.avgCost)}</dd>
        </dl>
        <p class="muted small">Resgate rápido = renda fixa, Tesouro e poupança (previdência, ações, fundos e cripto ficam de fora).
          Custo médio de {r.costMonths.length > 3 ? `${monthShort(r.costMonths[0])} a ${monthShort(r.costMonths[r.costMonths.length - 1])}` : r.costMonths.map(monthShort).join(", ")}{r.forecast ? " (previsto)" : ""}. Meta: {TARGETS.runway.good} meses ou mais.</p>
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

/** Para onde foi a renda do período: custos | investido | sobra livre (ou "faltou", se passar da renda). */
function IncomeBar({ h, periodLabel, verb = "foi" }: { h: Health; periodLabel: string; verb?: string }) {
  const out = h.cost + h.invested.amount;
  if (h.income <= 0 && out <= 0) return null;
  const base = Math.max(h.income, out) || 1;
  const w = (v: number) => `${Math.max(0, (v / base) * 100)}%`;
  const short = h.free.amount < 0;
  const p = (v: number) => (h.income > 0 ? ` · ${pct(v / h.income)}` : "");
  return (
    <div class="income-bar">
      <div class="ib-title">{h.income > 0 ? <>Para onde {verb} a renda · {periodLabel} <b class="num">{money(h.income)}</b></> : <>Sem receitas · {periodLabel}</>}</div>
      <div class="ib-bar" role="img" aria-label={`Custos ${money(h.cost)}, investido ${money(h.invested.amount)}, ${short ? `faltou ${money(-h.free.amount)}` : `sobra livre ${money(h.free.amount)}`}`}>
        <span class="ib-seg cost" style={{ width: w(h.cost) }} />
        <span class="ib-seg inv" style={{ width: w(h.invested.amount) }} />
        {!short && <span class="ib-seg free" style={{ width: w(h.free.amount) }} />}
        {short && h.income > 0 && <span class="ib-income" style={{ left: w(h.income) }} />}
        {short && <span class="ib-short" style={{ left: w(h.income), width: w(-h.free.amount) }} />}
      </div>
      <div class="ib-legend">
        <span><i class="sw ib-cost" />Custos <b class="num">{money(h.cost)}</b>{p(h.cost)}</span>
        {(h.invested.amount > 0 || h.invested.rate !== null) && <span><i class="sw ib-inv" />Investido <b class="num">{money(h.invested.amount)}</b>{p(h.invested.amount)}</span>}
        {short
          ? <span class="expense-text"><i class="sw ib-short-sw" />Faltou <b class="num">{money(-h.free.amount)}</b> (saiu do saldo)</span>
          : <span><i class="sw ib-free" />Sobra livre <b class="num">{money(h.free.amount)}</b>{p(h.free.amount)}</span>}
      </div>
    </div>
  );
}
