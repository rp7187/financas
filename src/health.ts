import { addMonths, thisMonth, todayISO } from "./dates";
import { investNetAt, balanceByMonth, byPurpose, cashItems, committedByPurpose, currentBalance, monthTotals, type Data, type Item } from "./engine";
import { assetClassOf, isCard, isInvestAccount, type AssetClass } from "./model";

/*
 * Saúde financeira: 5 indicadores com meta e semáforo, sempre na visão de caixa ("quando o dinheiro sai")
 * e com todas as contas. Investido, sobra livre e comprometido usam o período do Painel; fôlego é hoje; ponto mais baixo
 * olha os próximos 12 meses.
 */

export type Level = "good" | "warn" | "bad";

/** Metas (faixas): verde / amarelo / vermelho. */
export const TARGETS = {
  invested: { good: 0.15, warn: 0.05 }, // investe ≥ 15% da renda verde; 5–15% amarelo
  free: { good: 0.05, warn: 0 }, // sobra livre ≥ 5% verde; 0–5% amarelo; negativa vermelho
  committed: { good: 0.5, warn: 0.7 }, // comprometido ≤ 50% verde; até 70% amarelo
  runway: { good: 6, warn: 3 }, // meses de fôlego ≥ 6 verde; 3–6 amarelo
};

/** Aplicações de resgate rápido (entram no fôlego). Previdência, ações, fundos, cripto etc. ficam de fora. */
export const LIQUID: ReadonlySet<AssetClass> = new Set<AssetClass>(["fixed", "treasury", "savings"]);

export type Health = {
  income: number; cost: number;
  /** Investimentos do período (categoria de investimento); `property` = parte ligada a imóvel. */
  invested: { amount: number; property: number; rate: number | null; level: Level | null };
  /** Sobra livre = renda − custos − investimentos (o que fica no caixa). */
  free: { amount: number; rate: number | null; level: Level | null };
  /** Fixas + parcelas (inclusive aportes e parcelas de investimento) sobre a renda. */
  committed: { rate: number | null; amount: number; invest: number; level: Level | null };
  runway: {
    months: number | null; level: Level | null;
    liquid: number; cash: number; cardDebt: number; liquidInvest: number;
    avgCost: number; costMonths: string[]; forecast: boolean;
  };
  low: { month: string; balance: number; level: Level; top: Item[]; series: { month: string; balance: number }[] };
};

const costOf = (d: Data, items: Item[]) => {
  const tot = monthTotals(items);
  return tot.expense + tot.estimate - byPurpose(d, items).investment;
};

export function health(d: Data, months: string[]): Health {
  const cur = thisMonth();
  const items = months.flatMap((m) => cashItems(d, m));
  const tot = monthTotals(items);
  const inv = byPurpose(d, items).investment;
  const cost = tot.expense + tot.estimate - inv;
  const income = tot.income;
  const investIds = new Set(d.categories.filter((c) => c.purpose === "investment").map((c) => c.id));
  const invProperty = items.filter((it) => !it.estimate && it.txn.type === "expense" && it.txn.propertyId && investIds.has(it.txn.categoryId ?? "")).reduce((s, it) => s + it.txn.amount, 0);
  const rate = (v: number) => (income > 0 ? v / income : null);

  // 1. Investido: quanto da renda foi para investimentos (bom para o futuro, mas sai do caixa)
  const iRate = rate(inv);
  const invested = { amount: inv, property: invProperty, rate: iRate, level: iRate === null ? null : iRate >= TARGETS.invested.good ? "good" : iRate >= TARGETS.invested.warn ? "warn" : "bad" } as Health["invested"];

  // 2. Sobra livre: o que fica no caixa depois dos custos e dos investimentos
  const freeAmt = income - cost - inv;
  const fRate = rate(freeAmt);
  const free = { amount: freeAmt, rate: fRate, level: fRate === null ? (freeAmt < 0 ? "bad" : null) : fRate >= TARGETS.free.good ? "good" : fRate >= TARGETS.free.warn ? "warn" : "bad" } as Health["free"];

  // 3. Comprometido: fixas + parcelas sobre a renda (aportes fixos e parcelas de investimento também prendem o caixa)
  const cp = committedByPurpose(d, items);
  const comm = cp.cost + cp.investment;
  const cRate = rate(comm);
  const committed = { rate: cRate, amount: comm, invest: cp.investment, level: cRate === null ? null : cRate <= TARGETS.committed.good ? "good" : cRate <= TARGETS.committed.warn ? "warn" : "bad" } as Health["committed"];

  // 3. Fôlego: dinheiro disponível hoje ÷ custo médio mensal
  const cash = currentBalance(d);
  const cardDebt = Math.max(0, -d.accounts.filter(isCard).reduce((s, a) => s + currentBalance(d, a.id), 0));
  const liquidInvest = d.accounts.filter((a) => isInvestAccount(a) && !a.archived && LIQUID.has(assetClassOf(a))).reduce((s, a) => s + investNetAt(d, a.id, todayISO()).net, 0); // líquido (após IR), se informado
  const liquid = cash - cardDebt + liquidInvest;
  const firstData = [...d.txns.map((t) => t.date.slice(0, 7)), ...d.rules.map((r) => r.startMonth)].sort()[0] ?? cur;
  let costMonths = [-3, -2, -1].map((k) => addMonths(cur, k)).filter((m) => m >= firstData);
  const forecast = costMonths.length === 0; // sem meses fechados: usa a previsão dos próximos 3
  if (forecast) costMonths = [0, 1, 2].map((k) => addMonths(cur, k));
  const avgCost = Math.round(costMonths.reduce((s, m) => s + costOf(d, cashItems(d, m)), 0) / costMonths.length);
  const rMonths = avgCost > 0 ? Math.max(0, liquid) / avgCost : null;
  const runway = {
    months: rMonths, liquid, cash, cardDebt, liquidInvest, avgCost, costMonths, forecast,
    level: rMonths === null ? null : rMonths >= TARGETS.runway.good ? "good" : rMonths >= TARGETS.runway.warn ? "warn" : "bad",
  } as Health["runway"];

  // 4. Ponto mais baixo do saldo em contas nos próximos 12 meses (fim de cada mês)
  const series = balanceByMonth(d, cur, addMonths(cur, 11));
  const lowP = series.reduce((a, b) => (b.balance < a.balance ? b : a), series[0]);
  const lowLevel: Level = lowP.balance < 0 ? "bad" : avgCost > 0 && lowP.balance < avgCost ? "warn" : "good";
  const top = cashItems(d, lowP.month)
    .filter((it) => !it.estimate && !it.bill && it.txn.type === "expense")
    .sort((a, b) => b.txn.amount - a.txn.amount).slice(0, 4);

  return { income, cost, invested, free, committed, runway, low: { ...lowP, level: lowLevel, top, series } };
}

/** Situação geral: pior nível entre os indicadores calculados. */
export function overall(h: Health): Level {
  const ls = [h.invested.level, h.free.level, h.committed.level, h.runway.level, h.low.level].filter((l): l is Level => !!l);
  return ls.includes("bad") ? "bad" : ls.includes("warn") ? "warn" : "good";
}

/**
 * Visão "sem investimentos" (Resumo com a chave ligada): investimentos não contam como saída nem como reserva.
 * Sobra livre = renda − custos; comprometido sem aportes/parcelas de investimento; fôlego só com o dinheiro em conta.
 */
export function withoutInvest(h: Health): Health {
  const income = h.income;
  const rate = (v: number) => (income > 0 ? v / income : null);
  const freeAmt = income - h.cost;
  const fRate = rate(freeAmt);
  const free = { amount: freeAmt, rate: fRate, level: fRate === null ? (freeAmt < 0 ? "bad" : null) : fRate >= TARGETS.free.good ? "good" : fRate >= TARGETS.free.warn ? "warn" : "bad" } as Health["free"];
  const commAmt = h.committed.amount - h.committed.invest;
  const cRate = rate(commAmt);
  const committed = { rate: cRate, amount: commAmt, invest: 0, level: cRate === null ? null : cRate <= TARGETS.committed.good ? "good" : cRate <= TARGETS.committed.warn ? "warn" : "bad" } as Health["committed"];
  const r = h.runway;
  const liquid = r.cash - r.cardDebt;
  const months = r.avgCost > 0 ? Math.max(0, liquid) / r.avgCost : null;
  const runway = { ...r, liquid, liquidInvest: 0, months, level: months === null ? null : months >= TARGETS.runway.good ? "good" : months >= TARGETS.runway.warn ? "warn" : "bad" } as Health["runway"];
  return { ...h, invested: { amount: 0, property: 0, rate: null, level: null }, free, committed, runway };
}
