import { addMonths, thisMonth } from "./dates";
import { balanceByMonth, byPurpose, cashItems, committedByPurpose, currentBalance, monthTotals, type Data, type Item } from "./engine";
import { assetClassOf, isCard, isInvestAccount, type AssetClass } from "./model";

/*
 * Saúde financeira: 4 indicadores com meta e semáforo, sempre na visão de caixa ("quando o dinheiro sai")
 * e com todas as contas. Poupança e comprometido usam o período do Painel; fôlego é hoje; ponto mais baixo
 * olha os próximos 12 meses.
 */

export type Level = "good" | "warn" | "bad";

/** Metas (faixas): verde / amarelo / vermelho. */
export const TARGETS = {
  savings: { good: 0.2, warn: 0.1 }, // poupa ≥ 20% verde; 10–20% amarelo
  committed: { good: 0.5, warn: 0.7 }, // comprometido ≤ 50% verde; até 70% amarelo
  runway: { good: 6, warn: 3 }, // meses de fôlego ≥ 6 verde; 3–6 amarelo
};

/** Aplicações de resgate rápido (entram no fôlego). Previdência, ações, fundos, cripto etc. ficam de fora. */
export const LIQUID: ReadonlySet<AssetClass> = new Set<AssetClass>(["fixed", "treasury", "savings"]);

export type Health = {
  income: number; cost: number; invested: number;
  savings: { rate: number | null; saved: number; level: Level | null };
  committed: { rate: number | null; amount: number; level: Level | null };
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
  const invested = byPurpose(d, items).investment;
  const cost = tot.expense + tot.estimate - invested;
  const income = tot.income;

  // 1. Poupança: o que sobra da renda depois dos custos (investir conta como poupar)
  const saved = income - cost;
  const sRate = income > 0 ? saved / income : null;
  const savings = { rate: sRate, saved, level: sRate === null ? null : sRate >= TARGETS.savings.good ? "good" : sRate >= TARGETS.savings.warn ? "warn" : "bad" } as Health["savings"];

  // 2. Comprometido: fixas + parcelas (sem investimentos) sobre a renda
  const comm = committedByPurpose(d, items).cost;
  const cRate = income > 0 ? comm / income : null;
  const committed = { rate: cRate, amount: comm, level: cRate === null ? null : cRate <= TARGETS.committed.good ? "good" : cRate <= TARGETS.committed.warn ? "warn" : "bad" } as Health["committed"];

  // 3. Fôlego: dinheiro disponível hoje ÷ custo médio mensal
  const cash = currentBalance(d);
  const cardDebt = Math.max(0, -d.accounts.filter(isCard).reduce((s, a) => s + currentBalance(d, a.id), 0));
  const liquidInvest = d.accounts.filter((a) => isInvestAccount(a) && !a.archived && LIQUID.has(assetClassOf(a))).reduce((s, a) => s + currentBalance(d, a.id), 0);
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

  return { income, cost, invested, savings, committed, runway, low: { ...lowP, level: lowLevel, top, series } };
}

/** Situação geral: pior nível entre os indicadores calculados. */
export function overall(h: Health): Level {
  const ls = [h.savings.level, h.committed.level, h.runway.level, h.low.level].filter((l): l is Level => !!l);
  return ls.includes("bad") ? "bad" : ls.includes("warn") ? "warn" : "good";
}
