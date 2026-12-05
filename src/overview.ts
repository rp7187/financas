import { addMonths, monthDiff, monthOf, thisMonth, todayISO } from "./dates";
import { balanceByMonth, byPurpose, cashItems, currentBalance, investIds, investNetAt, monthTotals, type Data } from "./engine";
import { health, LIQUID, TARGETS, withoutInvest, type Health } from "./health";
import { assetClassOf, isCard, isInvestAccount } from "./model";

/*
 * Resumo das Análises: "como estou agora" e "como vou estar". Sempre com todas as contas e na visão de caixa
 * (quando o dinheiro sai). Imóveis e veículos não entram no patrimônio (o app não sabe o valor deles).
 */

export type Now = {
  /** Contas − faturas em aberto. */
  available: number; cash: number; cardDebt: number;
  /** Investimentos pelo líquido (quando informado). */
  invest: number;
  /** Patrimônio financeiro = disponível + investimentos. */
  wealth: number;
  /** Mês atual: recebido e gasto até agora (pagos) e o resultado previsto do mês (sobra livre). */
  month: { income: number; spent: number; health: Health };
  /** Indicadores do último mês fechado (ou do mês atual, sem histórico). */
  ref: { months: string[]; label: string; health: Health; closed: boolean };
};

export function nowSummary(d: Data): Now {
  const cur = thisMonth();
  const today = todayISO();
  const cash = currentBalance(d);
  const cardDebt = Math.max(0, -d.accounts.filter(isCard).reduce((s, a) => s + currentBalance(d, a.id), 0));
  const invest = d.accounts.filter((a) => isInvestAccount(a) && !a.archived).reduce((s, a) => s + investNetAt(d, a.id, today).net, 0);
  const available = cash - cardDebt;
  const its = cashItems(d, cur);
  const tot = monthTotals(its);
  const first = [...d.txns.map((t) => monthOf(t.date)), ...d.rules.map((r) => r.startMonth)].sort()[0] ?? cur;
  const prev = addMonths(cur, -1);
  const closed = prev >= first;
  const refMonths = closed ? [prev] : [cur];
  return {
    available, cash, cardDebt, invest, wealth: available + invest,
    month: { income: tot.incomePaid, spent: tot.expensePaid, health: health(d, [cur]) },
    ref: { months: refMonths, label: refMonths[0], health: health(d, refMonths), closed },
  };
}

/** Marco à frente. `amount` sempre positivo; `flow` diz se é entrada ou saída; `monthly` = valor por mês que começa/termina. */
export type Milestone = { date: string; kind: "once" | "end" | "start"; flow: "income" | "expense"; text: string; amount: number; monthly?: boolean; /** categoria de investimento */ invest?: boolean };

export type Future = {
  horizon: number;
  /** Fim de cada mês: saldo em contas e patrimônio financeiro (saldo + investimentos + aportes previstos, sem rendimento). */
  series: { month: string; balance: number; wealth: number }[];
  low: { month: string; balance: number };
  end: { month: string; balance: number; wealth: number };
  /** Média por mês nos próximos meses (até 12): renda, custos, investimentos e sobra livre. */
  avg: { income: number; cost: number; invest: number; free: number };
  milestones: Milestone[];
  /** Grandes saídas logo depois do horizonte (até 12 meses), para não serem surpresa. */
  after: Milestone[];
  /** Soma no horizonte inteiro: renda, custos, investimentos e o que sobra (renda − custos [− investimentos]). */
  total: { income: number; cost: number; invest: number; free: number };
};

/**
 * Projeção dos próximos `horizon` meses (a partir do mês atual). `ignoreInvest`: só renda × custos — as despesas de
 * investimento (aportes, parcelas e reforços de imóvel) a partir deste mês voltam para o saldo e saem dos marcos.
 */
export function futureSummary(d: Data, horizon: number, investNow: number, ignoreInvest = false): Future {
  const cur = thisMonth();
  const last = addMonths(cur, horizon - 1);
  const bal = balanceByMonth(d, cur, last);
  // aportes em investimento financeiro (categoria de investimento sem imóvel) somam ao patrimônio
  let aportes = 0, allInvest = 0;
  const total = { income: 0, cost: 0, invest: 0, free: 0 };
  const series = bal.map(({ month, balance }) => {
    const its = cashItems(d, month);
    const tt = monthTotals(its);
    const iv = byPurpose(d, its).investment;
    total.income += tt.income; total.invest += iv; total.cost += tt.expense + tt.estimate - iv;
    aportes += byPurpose(d, its.filter((it) => !it.txn.propertyId)).investment;
    allInvest += byPurpose(d, its).investment;
    const b = ignoreInvest ? balance + allInvest : balance;
    return { month, balance: b, wealth: ignoreInvest ? b + investNow : balance + investNow + aportes };
  });
  const low = series.reduce((a, b) => (b.balance < a.balance ? b : a), series[0]);
  const end = series[series.length - 1];

  const n = Math.min(12, horizon);
  const sum = { income: 0, cost: 0, invest: 0 };
  for (let i = 0; i < n; i++) {
    const its = cashItems(d, addMonths(cur, i));
    const t = monthTotals(its);
    const inv = byPurpose(d, its).investment;
    sum.income += t.income; sum.invest += inv; sum.cost += t.expense + t.estimate - inv;
  }
  if (ignoreInvest) sum.invest = 0;
  const avg = { income: Math.round(sum.income / n), cost: Math.round(sum.cost / n), invest: Math.round(sum.invest / n), free: Math.round((sum.income - sum.cost - sum.invest) / n) };
  total.free = total.income - total.cost - (ignoreInvest ? 0 : total.invest);
  const ms = milestones(d, cur, last, avg.income);
  const after = milestones(d, addMonths(last, 1), addMonths(last, 12), avg.income)
    .filter((m) => m.flow === "expense" && m.kind !== "end").sort((a, b) => (b.monthly ? b.amount * 6 : b.amount) - (a.monthly ? a.amount * 6 : a.amount)).slice(0, 3)
    .sort((a, b) => a.date.localeCompare(b.date));
  return { horizon, series, low: { month: low.month, balance: low.balance }, end: { month: end.month, balance: end.balance, wealth: end.wealth }, avg, milestones: ms, after, total };
}

/**
 * Marcos à frente, do que já está cadastrado: fim de parcelamentos mensais (libera a parcela), parcelas/lançamentos grandes
 * (reforços, compras), recorrentes que começam ou terminam.
 */
function milestones(d: Data, from: string, to: string, avgIncome: number): Milestone[] {
  const today = todayISO();
  const inv = investIds(d);
  const isInv = (c?: string) => !!c && inv.has(c);
  const out: Milestone[] = [];
  const big = Math.max(500_000, Math.round(avgIncome * 0.25)); // "grande": ≥ R$ 5 mil ou ≥ 25% da renda média
  const inRange = (date: string) => date > today && monthOf(date) >= from && monthOf(date) <= to;
  for (const p of d.plans) {
    if (p.noStats) continue;
    const parts = d.txns.filter((t) => t.planId === p.id).sort((a, b) => a.date.localeCompare(b.date));
    if (!parts.length) continue;
    const lastP = parts[parts.length - 1];
    const monthly = !p.dates && (p.every ?? 1) === 1 && parts.length > 1;
    if (monthly) {
      if (inRange(lastP.date)) out.push({ date: lastP.date, kind: "end", flow: p.type, monthly: true, amount: lastP.amount, text: `Última parcela de ${p.description}`, invest: isInv(p.categoryId) });
      // parcela mensal grande: marca só o começo, se for no futuro
      if (parts[0].amount >= big && inRange(parts[0].date)) out.push({ date: parts[0].date, kind: "start", flow: p.type, monthly: true, amount: parts[0].amount, text: `Começam ${parts.length} parcelas de ${p.description}`, invest: isInv(p.categoryId) });
    } else {
      for (const t of parts) if (t.amount >= big && inRange(t.date)) out.push({ date: t.date, kind: "once", flow: p.type, amount: t.amount, text: `${p.description} (${t.installment}/${p.count})`, invest: isInv(p.categoryId) });
    }
  }
  // lançamentos únicos grandes já agendados
  for (const t of d.txns) {
    if (t.planId || t.ruleId || t.noStats || t.type === "transfer" || t.amount < big || !inRange(t.date)) continue;
    out.push({ date: t.date, kind: "once", flow: t.type, amount: t.amount, text: t.description, invest: isInv(t.categoryId) });
  }
  // recorrentes que começam ou terminam no horizonte
  for (const r of d.rules) {
    if (r.noStats) continue;
    if (r.startMonth > from && r.startMonth <= to) out.push({ date: `${r.startMonth}-01`, kind: "start", flow: r.type, monthly: true, amount: r.amount, text: `Começa ${r.description}`, invest: isInv(r.categoryId) });
    if (r.endMonth && r.endMonth >= from && r.endMonth < to) out.push({ date: `${addMonths(r.endMonth, 1)}-01`, kind: "end", flow: r.type, monthly: true, amount: r.amount, text: `Termina ${r.description}`, invest: isInv(r.categoryId) });
  }
  // fins de parcelas pequenas: um marco por mês somando o que libera (só se fizer diferença)
  const small = Math.max(100_000, Math.round(avgIncome * 0.03));
  const isSmall = (m: Milestone) => m.kind === "end" && m.flow === "expense" && m.amount < small && !m.invest;
  const kept = out.filter((m) => !isSmall(m));
  const byMonth = new Map<string, Milestone[]>();
  for (const m of out) if (isSmall(m)) byMonth.set(monthOf(m.date), [...(byMonth.get(monthOf(m.date)) ?? []), m]);
  for (const [month, ms] of byMonth) {
    const total = ms.reduce((s, m) => s + m.amount, 0);
    if (total < 30_000) continue;
    kept.push({ date: `${month}-28`, kind: "end", flow: "expense", monthly: true, amount: total,
      text: ms.length === 1 ? ms[0].text : `Terminam ${ms.length} parcelas menores (${ms.slice(0, 2).map((m) => m.text.replace(/^Última parcela de /, "")).join(", ")}${ms.length > 2 ? "…" : ""})` });
  }
  return kept.sort((a, b) => a.date.localeCompare(b.date) || b.amount - a.amount);
}

/** Meses entre hoje e a data (para "daqui a N meses"). */
export const monthsFromNow = (date: string) => monthDiff(thisMonth(), monthOf(date));

/**
 * Fluxo para o gráfico do Panorama: meses realizados (até 6, desde o 1º lançamento) + o horizonte previsto.
 * Receitas e despesas na visão de caixa (despesas incluem a estimativa de variáveis); `ignoreInvest` tira as despesas de
 * investimento e devolve ao saldo a partir deste mês. Horizonte longo (> 24 linhas) vira um ponto por ano.
 */
export function flowRows(d: Data, horizon: number, ignoreInvest: boolean): { month: string; income: number; expense: number; balance: number; label?: string; future?: boolean }[] {
  const cur = thisMonth();
  const first = [...d.txns.map((t) => monthOf(t.date)), ...d.rules.map((r) => r.startMonth)].sort()[0] ?? cur;
  const start = [addMonths(cur, -6), first].sort()[1] > cur ? cur : [addMonths(cur, -6), first].sort()[1];
  const last = addMonths(cur, horizon - 1);
  const bal = balanceByMonth(d, start, last);
  let addBack = 0;
  const monthly = bal.map(({ month, balance }) => {
    const its = cashItems(d, month);
    const t = monthTotals(its);
    const inv = byPurpose(d, its).investment;
    if (ignoreInvest && month >= cur) addBack += inv;
    const expense = t.expense + t.estimate - (ignoreInvest ? inv : 0);
    return { month, income: t.income, expense, balance: balance + addBack };
  });
  if (monthly.length <= 24) return monthly;
  // por ano: soma de receitas/despesas e saldo no fim do último mês do ano (ano atual: realizado + previsto)
  const years = new Map<string, typeof monthly>();
  for (const r of monthly) years.set(r.month.slice(0, 4), [...(years.get(r.month.slice(0, 4)) ?? []), r]);
  return [...years.entries()].map(([y, rs]) => ({
    month: rs[0].month, label: y, future: rs[0].month > cur,
    income: rs.reduce((s, r) => s + r.income, 0), expense: rs.reduce((s, r) => s + r.expense, 0), balance: rs[rs.length - 1].balance,
  }));
}

/**
 * Saúde prevista no horizonte (do mês atual até `horizon` meses): investido, sobra livre e comprometido pela soma dos meses;
 * fôlego = saldo previsto no fim do horizonte (+ investimentos de resgate rápido de hoje, se considerados) ÷ custo médio
 * por mês no horizonte. `endBalance` vem de `futureSummary` (já sem investimentos, se for o caso).
 */
export function futureHealth(d: Data, horizon: number, ignoreInvest: boolean, endBalance: number): Health {
  const cur = thisMonth();
  const months = Array.from({ length: horizon }, (_, i) => addMonths(cur, i));
  let h = health(d, months);
  if (ignoreInvest) h = withoutInvest(h);
  const today = todayISO();
  const liquidInvest = ignoreInvest ? 0 : d.accounts.filter((a) => isInvestAccount(a) && !a.archived && LIQUID.has(assetClassOf(a))).reduce((s, a) => s + investNetAt(d, a.id, today).net, 0);
  const avgCost = Math.round(h.cost / months.length);
  const liquid = endBalance + liquidInvest;
  const m = avgCost > 0 ? Math.max(0, liquid) / avgCost : null;
  const runway = {
    months: m, liquid, cash: endBalance, cardDebt: 0, liquidInvest, avgCost, costMonths: months, forecast: true,
    level: m === null ? null : m >= TARGETS.runway.good ? "good" : m >= TARGETS.runway.warn ? "warn" : "bad",
  } as Health["runway"];
  return { ...h, runway };
}
