import { addMonths, dateInMonth, daysInMonth, monthDiff, monthOf, thisMonth, todayISO } from "./dates";
import { VAR_LIMIT_DEFAULT, isCard, isInvestAccount, type Prefs, type Account, type Category, type Plan, type Property, type Rec, type Vehicle, type Rule, type Txn, type Valuation } from "./model";

/** Registros vivos (sem os excluídos), separados por tipo. */
export type Data = {
  accounts: Account[];
  categories: Category[];
  txns: Txn[];
  rules: Rule[];
  plans: Plan[];
  properties: Property[];
  vehicles: Vehicle[];
  /** `${ruleId}|${mês}` já materializado (inclusive excluído = mês pulado). */
  ruleDone: Set<string>;
  /** Ids das contas que são cartão de crédito. */
  cards: Set<string>;
  /** Ids dos investimentos (aplicações e poupança): ficam fora do "disponível". */
  investments: Set<string>;
  /** Saldos informados dos investimentos, por data. */
  valuations: Valuation[];
  /** Preferências da família (registro `prefs`; ausente = padrões). */
  prefs: Prefs | null;
  /** Estimativa de gastos variáveis por mês usada nas projeções (ver `variableAverage`). */
  variable: Variable;
};

/** Como a estimativa de gastos variáveis foi formada. */
export type Variable = {
  /** Valor por mês usado nas projeções (0 = sem estimativa). */
  avg: number;
  /** Quantos meses fechados entraram na média (modo automático). */
  months: number;
  mode: "auto" | "fixed" | "off";
  /** Meses usados na média (do mais antigo ao mais recente). */
  base: string[];
  /** Limite de gasto pontual (centavos; 0 = sem limite). */
  limit: number;
  /** Média sem tirar nada (para comparação). */
  rawAvg: number;
  /** Gastos deixados fora da média nos meses-base (acima do limite ou marcados como extraordinários). */
  outliers: Txn[];
};

export function indexData(records: Rec[]): Data {
  const d: Data = { accounts: [], categories: [], txns: [], rules: [], plans: [], properties: [], vehicles: [], ruleDone: new Set(), cards: new Set(), investments: new Set(), valuations: [], prefs: null, variable: NO_VARIABLE };
  for (const r of records) {
    if (r.t === "txn" && r.ruleId && r.ruleMonth) d.ruleDone.add(`${r.ruleId}|${r.ruleMonth}`);
    if (r.deleted) continue;
    if (r.t === "account") d.accounts.push(r);
    else if (r.t === "category") d.categories.push(r);
    else if (r.t === "txn") d.txns.push(r);
    else if (r.t === "rule") d.rules.push(r);
    else if (r.t === "plan") d.plans.push(r);
    else if (r.t === "property") d.properties.push(r);
    else if (r.t === "vehicle") d.vehicles.push(r);
    else if (r.t === "valuation") d.valuations.push(r);
    else if (r.t === "prefs") d.prefs = r;
  }
  d.valuations.sort((a, b) => a.date.localeCompare(b.date) || a.month.localeCompare(b.month));
  d.accounts.sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.name.localeCompare(b.name, "pt-BR"));
  for (const a of d.accounts) { if (isCard(a)) d.cards.add(a.id); if (isInvestAccount(a)) d.investments.add(a.id); }
  d.variable = variableAverage(d);
  d.categories.sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
  d.properties.sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
  d.vehicles.sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
  return d;
}

/**
 * Um item na lista do mês: lançamento gravado, previsto de um recorrente (ainda não confirmado), fatura de cartão a pagar
 * ou estimativa de gastos variáveis (meses atual e futuros).
 */
export type Item = {
  txn: Txn; virtual: boolean; rule?: Rule; plan?: Plan; bill?: Bill; estimate?: boolean;
  /** Visão de caixa: compra no cartão movida para o mês de vencimento da fatura (e se essa fatura já foi paga). */
  cashMonth?: string; cashPaid?: boolean;
};

/** Mês em que o item conta: o do vencimento da fatura (visão de caixa) ou o da data do lançamento. */
export const monthKey = (it: Item) => it.cashMonth ?? it.txn.date.slice(0, 7);

/* ---------------- Estimativa de gastos variáveis ---------------- */

/** Meses fechados usados na média de gastos variáveis. */
export const VARIABLE_MONTHS = 3;

/** Gasto variável = despesa única (não recorrente, não parcela) de categoria que não é investimento. */
export function isVariableSpend(t: Txn, invest: Set<string>): boolean {
  return t.type === "expense" && !t.noStats && !t.ruleId && !t.planId && !(t.categoryId && invest.has(t.categoryId));
}
export const investIds = (d: Data) => new Set(d.categories.filter((c) => c.purpose === "investment").map((c) => c.id));

const NO_VARIABLE: Variable = { avg: 0, months: 0, mode: "auto", base: [], limit: VAR_LIMIT_DEFAULT, rawAvg: 0, outliers: [] };

/** Limite de gasto pontual em vigor (centavos; 0 = sem limite). */
export const varLimitOf = (d: Data) => d.prefs?.varLimit ?? VAR_LIMIT_DEFAULT;

/** Gasto pontual: fica fora da média (marcado como extraordinário ou acima do limite). */
export function isOutlier(d: Data, t: Txn, limit = varLimitOf(d)): boolean {
  return !!t.unusual || (limit > 0 && t.amount > limit);
}

/** Meses fechados que entram na média: os últimos `VARIABLE_MONTHS`, só desde o 1º lançamento. */
export function variableBaseMonths(d: Data): string[] {
  const cur = thisMonth();
  const first = [...d.txns.map((t) => monthOf(t.date)), ...d.rules.map((r) => r.startMonth)].sort()[0];
  if (!first) return [];
  return Array.from({ length: VARIABLE_MONTHS }, (_, i) => addMonths(cur, -(VARIABLE_MONTHS - i))).filter((m) => m >= first);
}

/**
 * Estimativa mensal de gastos variáveis: média dos últimos meses fechados sem os gastos pontuais
 * (modo automático), um valor fixo escolhido pela família ou nenhuma.
 */
export function variableAverage(d: Data, prefs: Partial<Prefs> | null = d.prefs): Variable {
  const limit = prefs?.varLimit ?? VAR_LIMIT_DEFAULT;
  const mode = prefs?.varMode ?? "auto";
  const base = variableBaseMonths(d);
  const set = new Set(base);
  const invest = investIds(d);
  const spend = d.txns.filter((t) => set.has(monthOf(t.date)) && isVariableSpend(t, invest));
  const outliers = spend.filter((t) => isOutlier(d, t, limit)).sort((a, b) => b.amount - a.amount);
  const total = spend.reduce((s, t) => s + t.amount, 0);
  const kept = total - outliers.reduce((s, t) => s + t.amount, 0);
  const n = base.length;
  const auto = n ? Math.round(kept / n) : 0;
  const avg = mode === "off" ? 0 : mode === "fixed" ? Math.max(0, prefs?.varFixed ?? 0) : auto;
  return { avg, months: n, mode, base, limit, rawAvg: n ? Math.round(total / n) : 0, outliers };
}

/**
 * Quanto da estimativa ainda falta no mês (estimativa − variáveis já lançados no mês); 0 em meses passados.
 * Gastos pontuais do mês não "consomem" a estimativa (são extras).
 */
export function estimateFor(d: Data, month: string): { amount: number; spent: number } {
  if (month < thisMonth() || d.variable.avg <= 0) return { amount: 0, spent: 0 };
  const invest = investIds(d);
  const spent = d.txns.filter((t) => monthOf(t.date) === month && isVariableSpend(t, invest) && !isOutlier(d, t)).reduce((s, t) => s + t.amount, 0);
  return { amount: Math.max(0, d.variable.avg - spent), spent };
}

/** Item da estimativa: despesa prevista sem conta (entra no saldo total, não no de uma conta), no fim do mês. */
function estimateTxn(month: string, amount: number): Txn {
  return {
    id: `est:${month}`, t: "txn", updatedAt: 0, type: "expense", amount, date: `${month}-${String(daysInMonth(month)).padStart(2, "0")}`,
    description: "Gastos variáveis (estimativa)", accountId: "", paid: false,
  };
}

const ruleActive = (r: Rule, month: string) => month >= r.startMonth && (!r.endMonth || month <= r.endMonth);

/** Lançamento previsto de um recorrente num mês (não gravado). No cartão já conta como feito (entra na fatura). */
export function virtualTxn(r: Rule, month: string, onCard = false): Txn {
  return {
    id: `v:${r.id}:${month}`, t: "txn", updatedAt: 0, type: r.type, amount: r.amount, date: dateInMonth(month, r.day),
    description: r.description, categoryId: r.categoryId, accountId: r.accountId, paid: onCard, ruleId: r.id, ruleMonth: month,
    ...(r.propertyId ? { propertyId: r.propertyId } : {}),
    ...(r.vehicleId ? { vehicleId: r.vehicleId } : {}),
    ...(r.noStats ? { noStats: true } : {}),
    ...(r.tags?.length ? { tags: r.tags } : {}),
    ...(r.paidBy ? { paidBy: r.paidBy } : {}),
  };
}

/** Todos os itens do mês (gravados + previstos), em ordem de data. */
export function monthItems(d: Data, month: string): Item[] {
  const rules = new Map(d.rules.map((r) => [r.id, r]));
  const plans = new Map(d.plans.map((p) => [p.id, p]));
  const items: Item[] = d.txns
    .filter((t) => monthOf(t.date) === month)
    .map((t) => ({ txn: t, virtual: false, rule: t.ruleId ? rules.get(t.ruleId) : undefined, plan: t.planId ? plans.get(t.planId) : undefined }));
  for (const r of d.rules) {
    if (ruleActive(r, month) && !d.ruleDone.has(`${r.id}|${month}`)) items.push({ txn: virtualTxn(r, month, d.cards.has(r.accountId)), virtual: true, rule: r });
  }
  for (const card of d.accounts) {
    const b = bill(d, card, month);
    if (b && b.remaining > 0) items.push({ txn: billTxn(b), virtual: true, bill: b });
  }
  const est = estimateFor(d, month);
  if (est.amount > 0) items.push({ txn: estimateTxn(month, est.amount), virtual: true, estimate: true });
  return items.sort((a, b) => a.txn.date.localeCompare(b.txn.date) || a.txn.description.localeCompare(b.txn.description, "pt-BR"));
}

/** Tags em uso (lançamentos, recorrentes e parcelados), das mais usadas para as menos. */
export function allTags(d: Data): string[] {
  const count = new Map<string, number>();
  for (const r of [...d.txns, ...d.rules, ...d.plans]) for (const t of r.tags ?? []) count.set(t, (count.get(t) ?? 0) + 1);
  return [...count.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "pt-BR")).map(([t]) => t);
}

/** Itens do mês para as análises (Painel e Relatórios): sem os marcados "fora das estatísticas". */
export function statsItems(d: Data, month: string): Item[] {
  return memo(statsMemo, d, month, () => monthItems(d, month).filter((it) => !it.txn.noStats));
}

/**
 * Itens do mês na visão de caixa ("quando o dinheiro sai"): compras no cartão contam no mês de vencimento
 * da fatura em que caem (podem vir de até 2 meses antes); o resto, como em `statsItems`.
 * Cartão sem fechamento/vencimento configurados continua no mês da compra.
 */
export function cashItems(d: Data, month: string): Item[] {
  return memo(cashMemo, d, month, () => {
    const cards = new Map(d.accounts.filter(hasCycle).map((c) => [c.id, c]));
    const out: Item[] = [];
    for (let k = -2; k <= 0; k++) {
      for (const it of statsItems(d, addMonths(month, k))) {
        const c = !it.bill && !it.estimate && it.txn.type !== "transfer" ? cards.get(it.txn.accountId) : undefined;
        if (!c) { if (k === 0) out.push(it); continue; }
        if (billMonthOf(c, it.txn.date) !== month) continue;
        out.push({ ...it, cashMonth: month, cashPaid: (bill(d, c, month)?.remaining ?? 0) <= 0 });
      }
    }
    return out;
  });
}

/** Visão das análises: caixa (padrão) ou data da compra. */
export type Basis = "cash" | "purchase";
export const itemsFor = (basis: Basis) => (basis === "cash" ? cashItems : statsItems);

// Cache por versão dos dados (Data é recriado a cada mudança): o Painel pede o mesmo mês várias vezes.
const statsMemo = new WeakMap<Data, Map<string, Item[]>>();
const cashMemo = new WeakMap<Data, Map<string, Item[]>>();
function memo(cache: WeakMap<Data, Map<string, Item[]>>, d: Data, month: string, f: () => Item[]): Item[] {
  let m = cache.get(d);
  if (!m) { m = new Map(); cache.set(d, m); }
  let v = m.get(month);
  if (!v) { v = f(); m.set(month, v); }
  return v;
}

/* ---------------- Cartão de crédito ---------------- */

/** Fatura de um cartão, identificada pelo mês do vencimento. Ciclo = [start, close): do fechamento anterior até o dia antes do fechamento. */
export type Bill = {
  card: Account;
  month: string; // "AAAA-MM" do vencimento
  start: string;
  close: string;
  due: string;
  total: number; // compras − estornos do ciclo
  paid: number; // pagamentos registrados para esta fatura (transferências com billFor)
  remaining: number;
};

const hasCycle = (c: Account) => isCard(c) && !!c.closingDay && !!c.dueDay;
const closeIn = (c: Account, month: string) => dateInMonth(month, c.closingDay!);
/** Mês de fechamento → mês de vencimento (vencimento depois do fechamento no mesmo mês, senão no seguinte). */
const dueMonthOfClose = (c: Account, closeMonth: string) => (c.dueDay! > c.closingDay! ? closeMonth : addMonths(closeMonth, 1));

/** Mês de vencimento da fatura em que cai uma compra feita em `date`. */
export function billMonthOf(c: Account, date: string): string {
  const m = monthOf(date);
  return dueMonthOfClose(c, date < closeIn(c, m) ? m : addMonths(m, 1));
}

/** Compras/estornos lançados no cartão com data em [start, end) — gravados e recorrentes previstos. */
function cardCharges(d: Data, cardId: string, start: string, end: string): Txn[] {
  const out = d.txns.filter((t) => t.accountId === cardId && t.type !== "transfer" && t.date >= start && t.date < end);
  for (const r of d.rules) {
    if (r.accountId !== cardId) continue;
    for (let m = monthOf(start); m <= monthOf(end); m = addMonths(m, 1)) {
      if (!ruleActive(r, m) || d.ruleDone.has(`${r.id}|${m}`)) continue;
      const v = virtualTxn(r, m, true);
      if (v.date >= start && v.date < end) out.push(v);
    }
  }
  return out;
}

/** Fatura do cartão com vencimento em `month` (null se não é cartão, sem datas configuradas ou sem movimento). */
export function bill(d: Data, card: Account, month: string): Bill | null {
  if (!hasCycle(card)) return null;
  const closeMonth = card.dueDay! > card.closingDay! ? month : addMonths(month, -1);
  const start = closeIn(card, addMonths(closeMonth, -1));
  const close = closeIn(card, closeMonth);
  const total = cardCharges(d, card.id, start, close).reduce((s, t) => s + (t.type === "income" ? -t.amount : t.amount), 0);
  const paid = d.txns.filter((t) => t.type === "transfer" && t.toAccountId === card.id && t.billFor === month).reduce((s, t) => s + t.amount, 0);
  if (total <= 0 && paid <= 0) return null;
  return { card, month, start, close, due: dateInMonth(month, card.dueDay!), total, paid, remaining: Math.max(0, total - paid) };
}

/** Compras e estornos que formam a fatura (gravados e recorrentes previstos), com recorrente/parcelado de cada um. */
export function billItems(d: Data, b: Bill): Item[] {
  const rules = new Map(d.rules.map((r) => [r.id, r]));
  const plans = new Map(d.plans.map((p) => [p.id, p]));
  return cardCharges(d, b.card.id, b.start, b.close)
    .map((t) => ({ txn: t, virtual: t.id.startsWith("v:"), rule: t.ruleId ? rules.get(t.ruleId) : undefined, plan: t.planId ? plans.get(t.planId) : undefined }))
    .sort((a, b2) => b2.txn.date.localeCompare(a.txn.date) || b2.txn.amount - a.txn.amount);
}

/** Item "a pagar" da fatura: transferência prevista da conta de pagamento para o cartão, no vencimento. */
export function billTxn(b: Bill): Txn {
  return {
    id: `bill:${b.card.id}:${b.month}`, t: "txn", updatedAt: 0, type: "transfer", amount: b.remaining, date: b.due,
    description: `Fatura ${b.card.name}`, accountId: b.card.payFromId ?? "", toAccountId: b.card.id, paid: false, billFor: b.month,
  };
}

/** Parcelas futuras já lançadas no cartão: comprometem o limite antes de entrar no saldo. */
export function cardFutureCharges(d: Data, cardId: string): number {
  const today = todayISO();
  return d.txns.filter((t) => t.accountId === cardId && t.type !== "transfer" && t.date > today).reduce((s, t) => s + (t.type === "income" ? -t.amount : t.amount), 0);
}

/** Primeiro mês com movimento no cartão (para somar faturas antigas ainda não pagas). */
function firstCardMonth(d: Data, cardId: string): string | null {
  let first: string | null = null;
  for (const t of d.txns) if (t.accountId === cardId && t.type !== "transfer" && (!first || t.date < first)) first = t.date;
  for (const r of d.rules) if (r.accountId === cardId && (!first || `${r.startMonth}-01` < first)) first = `${r.startMonth}-01`;
  return first && monthOf(first);
}

/**
 * Efeito do lançamento no saldo de uma conta, ou no SALDO EM CONTAS (caixa) se `accountId` ausente.
 * Com `d`, o total exclui investimentos e cartões: aplicar = sai; resgatar = entra;
 * compra no cartão não mexe no saldo — o dinheiro sai no pagamento da fatura (transferência para o cartão).
 */
export function effect(t: Txn, accountId?: string, d?: Data): number {
  const out = (id?: string) => !!id && !!d && (d.investments.has(id) || d.cards.has(id));
  if (t.type === "transfer") {
    if (!accountId) return (out(t.accountId) ? t.amount : 0) - (out(t.toAccountId) ? t.amount : 0); // entre contas do dia a dia: 0
    return (t.toAccountId === accountId ? t.amount : 0) - (t.accountId === accountId ? t.amount : 0);
  }
  if (accountId ? t.accountId !== accountId : out(t.accountId)) return 0;
  return t.type === "income" ? t.amount : -t.amount;
}

/** Saldo inicial das contas (sem investimentos nem cartões) ou de uma conta. */
const initialOf = (d: Data, accountId?: string) =>
  d.accounts.filter((a) => (accountId ? a.id === accountId : !d.investments.has(a.id) && !d.cards.has(a.id))).reduce((s, a) => s + a.initialBalance, 0);

export type Totals = {
  income: number; expense: number; incomePaid: number; expensePaid: number; pending: number; overdue: number;
  /** Faturas de cartão a pagar no mês (o que falta de cada uma). */
  bills: number;
  /** Estimativa de gastos variáveis ainda não lançados (fora de `expense`). */
  estimate: number;
};

/**
 * Receitas e despesas do mês (transferências não entram), opcionalmente de uma conta.
 * Compras no cartão contam como despesa do mês da compra (já feitas); o dinheiro sai na fatura, que entra em `bills`.
 */
export function monthTotals(items: Item[], accountId?: string): Totals {
  const today = todayISO();
  const tot: Totals = { income: 0, expense: 0, incomePaid: 0, expensePaid: 0, pending: 0, overdue: 0, bills: 0, estimate: 0 };
  for (const { txn: t, bill: b, estimate } of items) {
    if (estimate) { if (!accountId) tot.estimate += t.amount; continue; }
    if (b) {
      if (accountId && accountId !== t.accountId && accountId !== t.toAccountId) continue;
      tot.bills += t.amount; tot.pending++; if (t.date < today) tot.overdue++;
      continue;
    }
    if (t.type === "transfer" || (accountId && t.accountId !== accountId)) continue;
    if (t.type === "income") { tot.income += t.amount; if (t.paid) tot.incomePaid += t.amount; }
    else { tot.expense += t.amount; if (t.paid) tot.expensePaid += t.amount; }
    if (!t.paid) { tot.pending++; if (t.date < today) tot.overdue++; }
  }
  return tot;
}

/** Saldo realizado agora (só o que está pago/recebido; no cartão, também os recorrentes previstos até hoje). */
export function currentBalance(d: Data, accountId?: string): number {
  if (accountId && d.investments.has(accountId)) return investBalanceAt(d, accountId, todayISO());
  const initial = initialOf(d, accountId);
  const today = todayISO();
  // compras no cartão com data futura (parcelas) ainda não aconteceram: entram no limite, não no saldo
  const happened = (t: Txn) => t.paid && (t.type === "transfer" || !d.cards.has(t.accountId) || t.date <= today);
  let bal = d.txns.filter(happened).reduce((s, t) => s + effect(t, accountId, d), initial);
  for (const r of d.rules) {
    if (!d.cards.has(r.accountId) || (accountId && r.accountId !== accountId)) continue;
    for (let m = r.startMonth; m <= monthOf(today) && ruleActive(r, m); m = addMonths(m, 1)) {
      const v = virtualTxn(r, m, true);
      if (v.date <= today && !d.ruleDone.has(`${r.id}|${m}`)) bal += effect(v, accountId, d);
    }
  }
  return bal;
}

/**
 * Saldo previsto ao fim de cada mês, de `from` a `to` (inclui pendentes e recorrentes previstos).
 * Começa do saldo inicial das contas e soma tudo que tem data até o fim de cada mês.
 */
export function balanceByMonth(d: Data, from: string, to: string, accountId?: string): { month: string; balance: number }[] {
  const initial = initialOf(d, accountId);
  const before = d.txns.filter((t) => monthOf(t.date) < from).reduce((s, t) => s + effect(t, accountId, d), initial);
  // recorrentes previstos antes de `from` (meses não confirmados)
  let running = before;
  for (const r of d.rules) {
    for (let m = r.startMonth; m < from && (!r.endMonth || m <= r.endMonth); m = addMonths(m, 1)) {
      if (!d.ruleDone.has(`${r.id}|${m}`)) running += effect(virtualTxn(r, m), accountId, d);
      if (monthDiff(r.startMonth, m) > 600) break;
    }
  }
  // estimativa de variáveis dos meses entre o atual e `from` (só no total; não tem conta)
  if (!accountId) for (let m = thisMonth(); m < from; m = addMonths(m, 1)) running -= estimateFor(d, m).amount;
  // faturas de cartão vencidas antes de `from` e não pagas (ainda vão sair da conta de pagamento)
  {
    for (const card of d.accounts) {
      if (accountId ? card.id !== accountId && card.payFromId !== accountId : !d.cards.has(card.id)) continue;
      const first = firstCardMonth(d, card.id);
      for (let m = first ?? from; m < from; m = addMonths(m, 1)) {
        const b = bill(d, card, m);
        if (b && b.remaining > 0) running += effect(billTxn(b), accountId, d);
      }
    }
  }
  const out: { month: string; balance: number }[] = [];
  for (let m = from; m <= to; m = addMonths(m, 1)) {
    running += monthItems(d, m).reduce((s, it) => s + effect(it.txn, accountId, d), 0);
    out.push({ month: m, balance: running });
  }
  return out;
}

/** Natureza da despesa: fixa (recorrente mensal), parcelada ou variável (lançamento único). */
export type Nature = "fixed" | "installment" | "variable";
export const natureOf = (t: Txn): Nature => (t.ruleId ? "fixed" : t.planId ? "installment" : "variable");

/** Despesas do mês separadas em fixas / parceladas / variáveis. */
export function expenseByNature(items: Item[], accountId?: string): Record<Nature, number> {
  const out: Record<Nature, number> = { fixed: 0, installment: 0, variable: 0 };
  for (const { txn: t, estimate } of items) {
    if (estimate) continue;
    if (t.type !== "expense" || (accountId && t.accountId !== accountId)) continue;
    out[natureOf(t)] += t.amount;
  }
  return out;
}

/** Gasto pontual entre os itens de categoria: despesa avulsa acima do limite ou marcada como extraordinária. */
export const isPontual = (d: Data, t: Txn) => t.type === "expense" && !t.ruleId && !t.planId && isOutlier(d, t);

/**
 * Média mensal por categoria nos últimos meses fechados antes de `month` (até `VARIABLE_MONTHS`, só desde o 1º lançamento),
 * na data da compra e sem gastos pontuais. Com menos histórico usa o que houver; `months` = quantos entraram.
 */
export function categoryAverages(d: Data, month: string, type: "income" | "expense", accountId?: string): { avg: Map<string, number>; months: string[] } {
  const first = [...d.txns.map((t) => monthOf(t.date)), ...d.rules.map((r) => r.startMonth)].sort()[0];
  const cur = thisMonth();
  const months = first ? Array.from({ length: VARIABLE_MONTHS }, (_, i) => addMonths(month, -(VARIABLE_MONTHS - i))).filter((m) => m >= first && m < cur) : [];
  const sum = new Map<string, number>();
  for (const m of months) {
    for (const { txn: t, estimate, bill: b } of statsItems(d, m)) {
      if (estimate || b || t.type !== type || (accountId && t.accountId !== accountId) || isPontual(d, t)) continue;
      const k = t.categoryId ?? "";
      sum.set(k, (sum.get(k) ?? 0) + t.amount);
    }
  }
  const avg = new Map([...sum].map(([k, v]) => [k, Math.round(v / months.length)]));
  return { avg, months };
}

/** Despesas por imóvel nos itens dados (só lançamentos associados a imóvel). */
/** Custo por veículo (despesas com veículo associado). */
export function byVehicle(items: Item[]) {
  const map = new Map<string, number>();
  for (const { txn: t } of items) {
    if (t.type !== "expense" || !t.vehicleId) continue;
    map.set(t.vehicleId, (map.get(t.vehicleId) ?? 0) + t.amount);
  }
  return map;
}

export function byProperty(items: Item[]) {
  const map = new Map<string, number>();
  for (const { txn: t } of items) {
    if (t.type !== "expense" || !t.propertyId) continue;
    map.set(t.propertyId, (map.get(t.propertyId) ?? 0) + t.amount);
  }
  return map;
}

/** Despesas (ou receitas) do mês por categoria, maior primeiro. */
export function byCategory(items: Item[], type: "income" | "expense", accountId?: string) {
  const map = new Map<string, number>();
  for (const { txn: t, estimate } of items) {
    if (estimate) continue;
    if (t.type !== type || (accountId && t.accountId !== accountId)) continue;
    const k = t.categoryId ?? "";
    map.set(k, (map.get(k) ?? 0) + t.amount);
  }
  return [...map.entries()].map(([categoryId, amount]) => ({ categoryId, amount })).sort((a, b) => b.amount - a.amount);
}

/** Despesas separadas em custo e investimento (pela classificação da categoria; sem a estimativa). */
export function byPurpose(d: Data, items: Item[], accountId?: string): { cost: number; investment: number } {
  const invest = investIds(d);
  const out = { cost: 0, investment: 0 };
  for (const { txn: t, estimate } of items) {
    if (estimate || t.type !== "expense" || (accountId && t.accountId !== accountId)) continue;
    if (t.categoryId && invest.has(t.categoryId)) out.investment += t.amount;
    else out.cost += t.amount;
  }
  return out;
}

/** Fixas + parcelas por mês, separadas em custo e investimento (comprometimento da renda). */
export function committedByPurpose(d: Data, items: Item[]): { cost: number; investment: number } {
  return byPurpose(d, items.filter((it) => it.rule || it.plan || it.txn.ruleId || it.txn.planId));
}

/* ---------------- Investimentos ---------------- */

/** Saldo de um investimento numa data: último saldo informado até a data + movimentos depois dele. */
export function investBalanceAt(d: Data, accountId: string, date: string): number {
  const acc = d.accounts.find((a) => a.id === accountId);
  let last: Valuation | undefined;
  for (const v of d.valuations) if (v.accountId === accountId && v.date <= date) last = v;
  const base = last ? last.balance : acc?.initialBalance ?? 0;
  return d.txns
    .filter((t) => t.paid && t.date <= date && (!last || t.date > last.date) && (t.accountId === accountId || t.toAccountId === accountId))
    .reduce((s, t) => s + effect(t, accountId), base);
}

/**
 * Saldo líquido (após IR/taxas) numa data: o bruto menos o desconto informado no último saldo com líquido
 * (o desconto fica constante até a próxima atualização). Sem líquido informado = igual ao bruto.
 */
export function investNetAt(d: Data, accountId: string, date: string): { net: number; informed: boolean } {
  const gross = investBalanceAt(d, accountId, date);
  let last: Valuation | undefined;
  for (const v of d.valuations) if (v.accountId === accountId && v.date <= date) last = v;
  if (!last || last.net === undefined) return { net: gross, informed: false };
  return { net: gross - (last.balance - last.net), informed: true };
}

/** Aportes − resgates (e outros lançamentos) no investimento no intervalo (from, to]. */
export function investFlows(d: Data, accountId: string, from: string, to: string): number {
  return d.txns
    .filter((t) => t.paid && t.date > from && t.date <= to && (t.accountId === accountId || t.toAccountId === accountId))
    .reduce((s, t) => s + effect(t, accountId), 0);
}

export type InvestMonth = {
  month: string;
  start: number; // saldo no início (fim do mês anterior, ou 1º saldo informado)
  end: number; // saldo no fim do mês (ou hoje, no mês atual)
  flows: number; // aportes − resgates
  yield: number; // rendimento = fim − início − aportes líquidos
  pct: number | null; // rendimento ÷ base
  updated: boolean; // houve saldo informado no mês (senão o rendimento é 0 por falta de dado)
};

const lastDay = (m: string) => `${m}-${String(daysInMonth(m)).padStart(2, "0")}`;

/** Rendimento de um investimento num mês (null antes do 1º saldo informado). */
export function investMonth(d: Data, accountId: string, month: string): InvestMonth | null {
  const vals = d.valuations.filter((v) => v.accountId === accountId);
  if (!vals.length) return null;
  const first = vals[0];
  const today = todayISO();
  const endDate = month === monthOf(today) ? today : lastDay(month);
  if (endDate < first.date || month > monthOf(today)) return null;
  const prevEnd = lastDay(addMonths(month, -1));
  const startDate = prevEnd > first.date ? prevEnd : first.date;
  const start = investBalanceAt(d, accountId, startDate);
  const end = investBalanceAt(d, accountId, endDate);
  const flows = investFlows(d, accountId, startDate, endDate);
  const y = end - start - flows;
  const base = start > 0 ? start + Math.max(0, flows) : Math.max(0, flows);
  const updated = vals.some((v) => v.date > startDate && v.date <= endDate);
  return { month, start, end, flows, yield: y, pct: base > 0 ? y / base : null, updated };
}

/** Soma de vários investimentos num mês (meses sem dados contam zero). */
export function investTotalMonth(d: Data, ids: string[], month: string): InvestMonth {
  const out: InvestMonth = { month, start: 0, end: 0, flows: 0, yield: 0, pct: null, updated: false };
  let base = 0;
  for (const id of ids) {
    const r = investMonth(d, id, month);
    if (!r) continue;
    out.start += r.start; out.end += r.end; out.flows += r.flows; out.yield += r.yield;
    out.updated ||= r.updated;
    // % só sobre quem tinha saldo informado no período (quem ainda não começou não dilui)
    if (r.updated) base += r.start > 0 ? r.start + Math.max(0, r.flows) : Math.max(0, r.flows);
  }
  out.pct = base > 0 ? out.yield / base : null;
  return out;
}
