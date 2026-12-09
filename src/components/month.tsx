import { TagPills } from "./tag-input";
import { useState, useEffect } from "preact/hooks";
import type { Store } from "../app";
import { addMonths, dayLabel, dayMonth, monthLong, monthShort, thisMonth, todayISO } from "../dates";
import { balanceByMonth, bill, cardFutureCharges, currentBalance, effect, monthItems, monthTotals, type Item } from "../engine";
import { JoinBanner } from "./family-sync";
import { SpacePicker } from "./page-head";
import { variableNote } from "./variable-sheet";
import { MonthCategories } from "./month-categories";
import { SwipeRow, UndoToast, type SwipeAction } from "./swipe";
import { colorOf, money, moneyCompact, signedMoney, uid, type Account, type Txn } from "../model";
import { Icon, AccountBadge } from "./icons";

type View = "all" | "toPay" | "paid" | "income";
const VIEW_LABEL: Record<View, string> = { all: "Tudo", toPay: "Falta pagar", paid: "Pago", income: "Receitas" };

/** Conta/cartão filtrado na aba Mês (o "+" usa como conta do lançamento novo); "" = nenhum. */
let filteredAccount = "";
export const monthFilterAccount = () => filteredAccount;

type Kind = "all" | "income" | "expense";
const KIND_LABEL: Record<Kind, string> = { all: "Tudo", income: "Receitas", expense: "Despesas" };

export function MonthView({ store }: { store: Store }) {
  const { data, month, setMonth } = store;
  const [accountId, setAccountId] = useState<string>("");
  const [view, setView] = useState<View>("all");
  const [openId, setOpenId] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [kind, setKind] = useState<Kind>("all");
  // visão da lista: lançamentos ou totais por categoria; categoria escolhida filtra a lista ("" = sem categoria)
  const [mode, setMode] = useState<"list" | "cats">("list");
  const [catFilter, setCatFilter] = useState<string | null>(null);
  const [toast, setToast] = useState<{ text: string; undo?: () => void; key: number } | null>(null);
  const acc = accountId || undefined;
  filteredAccount = accountId;
  useEffect(() => () => { filteredAccount = ""; }, []); // saiu da aba: volta ao padrão
  const all = monthItems(data, month);
  const items = acc ? all.filter(({ txn: t }) => t.accountId === acc || t.toAccountId === acc) : all;
  const tot = monthTotals(items, acc);
  const projected = balanceByMonth(data, month, month, acc)[0]?.balance ?? 0;
  const now = currentBalance(data, acc);
  // faturas em aberto (compras já feitas no cartão que ainda vão sair da conta)
  // prévia: faturas do próximo mês inteiras (compras feitas + parcelas e recorrentes já agendados no ciclo)
  const nextBills = acc ? 0 : data.accounts.filter((a) => data.cards.has(a.id)).reduce((s, a) => s + (bill(data, a, addMonths(month, 1))?.remaining ?? 0), 0);
  const isCurrent = month === thisMonth();
  const accObj = acc ? data.accounts.find((a) => a.id === acc) : undefined;
  const cardAcc = accObj && data.cards.has(accObj.id) && accObj.closingDay && accObj.dueDay ? accObj : undefined;
  const today = todayISO();
  const ratio = tot.income > 0 ? tot.expense / tot.income : tot.expense > 0 ? 1.01 : 0;
  // resultado do mês: receitas − despesas (inclui a estimativa de variáveis ainda não lançados)
  const result = tot.income - tot.expense - tot.estimate;
  const toPay = tot.expense - tot.expensePaid + tot.bills;
  const paidShare = tot.expense > 0 ? tot.expensePaid / tot.expense : 0;
  const pendingExpItems = items.filter(({ txn: t, bill, estimate }) => !estimate && (!!bill || (t.type === "expense" && !t.paid && (!acc || t.accountId === acc))));
  const pendingExp = pendingExpItems.length;
  const overdueExp = pendingExpItems.filter(({ txn: t }) => t.date < today).length;
  const pendingBills = pendingExpItems.filter((it) => it.bill).length;

  // Filtro pelas caixas do topo: tocar em "Falta pagar" mostra só o que falta pagar etc.
  // Busca: descrição, categoria, conta, imóvel, veículo, tag ou valor (sem acento e sem diferenciar maiúsculas)
  const q = norm(text.trim());
  const amountQ = parseAmountQuery(text);
  const matches = (it: Item) => {
    if (!q) return true;
    if (it.estimate) return false;
    const t = it.txn;
    if (amountQ && t.amount >= amountQ.min && t.amount <= amountQ.max) return true;
    const names = [t.description, data.categories.find((c) => c.id === t.categoryId)?.name, data.accounts.find((a) => a.id === t.accountId)?.name,
      data.accounts.find((a) => a.id === t.toAccountId)?.name, data.properties.find((p) => p.id === t.propertyId)?.name, data.vehicles.find((v) => v.id === t.vehicleId)?.name, ...(t.tags ?? []).flatMap((g) => [g, `#${g}`])];
    return names.some((n) => n && norm(n).includes(q));
  };
  // Tipo: receitas ou despesas (faturas e estimativa contam como despesa; transferências só em "Tudo")
  const ofKind = ({ txn: t, bill, estimate }: Item) => kind === "all" || (kind === "income" ? t.type === "income" && !bill : !!bill || !!estimate || t.type === "expense");
  const ofCat = ({ txn: t, bill, estimate }: Item) => catFilter === null || (!bill && !estimate && t.type !== "transfer" && (t.categoryId ?? "") === catFilter);
  const shown = items.filter((it) => matches(it) && ofKind(it) && ofCat(it)).filter(({ txn: t, bill, estimate }) =>
    view === "all" ? true
    : estimate ? false
    : view === "income" ? t.type === "income"
    : bill ? view === "toPay"
    : t.type === "expense" && (!acc || t.accountId === acc) && (view === "paid" ? t.paid : !t.paid));
  const pick = (v: View) => {
    setView(view === v ? "all" : v);
    requestAnimationFrame(() => document.getElementById("lista")?.scrollIntoView({ behavior: "smooth", block: "start" }));
  };

  const groups = new Map<string, Item[]>();
  for (const it of shown) {
    const g = groups.get(it.txn.date) ?? [];
    g.push(it);
    groups.set(it.txn.date, g);
  }

  const togglePaid = (it: Item) => {
    const t = it.txn;
    if (it.estimate) return;
    // fatura: pagar = transferência da conta de pagamento para o cartão (hoje, se a fatura já fechou; senão no vencimento)
    if (it.bill) {
      store.put([{ ...t, id: uid(), paid: true, date: today >= it.bill.close ? today : it.bill.due } as Txn]);
      return;
    }
    if (data.cards.has(t.accountId) && t.type !== "transfer") return; // compra no cartão: já está na fatura
    // mês previsto de um recorrente: confirmar = gravar o lançamento desse mês
    if (it.virtual) store.put([{ ...t, id: uid(), paid: true } as Txn]);
    else store.put([{ ...t, paid: !t.paid }]);
  };

  // Deslizar para a direita: pago/não pago (fatura: pagar). Compra no cartão e estimativa não têm "pago".
  const payAction = (it: Item): SwipeAction | undefined => {
    const t = it.txn;
    if (it.estimate || (!it.bill && t.type !== "transfer" && data.cards.has(t.accountId))) return undefined;
    if (it.bill) return { label: "Pagar fatura", tone: "pay", run: () => togglePaid(it) };
    const verb = t.type === "income" ? "Recebido" : t.type === "transfer" ? "Realizada" : "Pago";
    return t.paid ? { label: `Não ${verb.toLowerCase()}`, tone: "unpay", run: () => togglePaid(it) } : { label: verb, tone: "pay", run: () => togglePaid(it) };
  };
  // Deslizar para a esquerda: excluir (recorrente = pula só este mês; parcela = só esta parcela), com Desfazer.
  // deslizar para a esquerda: tira (ou devolve) o lançamento das análises; excluir fica só no detalhe
  const statsAction = (it: Item): SwipeAction | undefined => {
    const t = it.txn;
    if (it.estimate || it.bill || t.type === "transfer") return undefined;
    const off = !!t.noStats;
    return {
      label: off ? "Incluir nas análises" : "Tirar das análises", tone: "stats", run: async () => {
        // mês previsto de recorrente: grava o mês (como ao marcar pago) já com a marca
        const base = it.virtual ? ({ ...t, id: uid() } as Txn) : t;
        const { noStats: _n, ...clean } = base;
        const next = (off ? clean : { ...base, noStats: true }) as Txn;
        await store.put([next]);
        setToast({ text: off ? "Voltou para as análises" : "Fora das análises (continua no saldo)", key: Date.now(),
          undo: () => { const { noStats: _x, ...c2 } = next; store.put([(off ? { ...next, noStats: true } : c2) as Txn]); } });
      },
    };
  };

  return (
    <>
      <div class="space-bar"><SpacePicker store={store} /></div>
      <section class="hero">
        <div class="hero-nav">
          <button type="button" class="glass-btn" aria-label="Mês anterior" onClick={() => setMonth(addMonths(month, -1))}><Icon name="chevL" /></button>
          <div>
            <h1>{monthLong(month)}</h1>
            {!isCurrent && <button type="button" class="today-link" onClick={() => setMonth(thisMonth())}>ir para o mês atual</button>}
          </div>
          <button type="button" class="glass-btn" aria-label="Próximo mês" onClick={() => setMonth(addMonths(month, 1))}><Icon name="chevR" /></button>
        </div>
        {cardAcc ? <CardBillHero store={store} card={cardAcc} month={month} /> : (
          <div class="hero-pair">
            {isCurrent ? (
              <div class="hp-card main dual">
                <span>Saldo{accObj ? ` · ${accObj.name}` : ""}</span>
                <div class="hp-row"><em>agora</em><b class="num">{money(now)}</b></div>
                <div class="hp-row"><em>fim do mês</em><b class="num">{money(projected)}</b></div>
              </div>
            ) : (
              <div class="hp-card main">
                <span>{month < thisMonth() ? "Saldo no fim do mês" : "Saldo previsto no fim"}{accObj ? ` · ${accObj.name}` : ""}</span>
                <b class="num">{money(projected)}</b>
              </div>
            )}
            <div class="hp-card main">
              <span>{month >= thisMonth() ? "Resultado previsto" : "Resultado do mês"}</span>
              <b class={`num ${result < 0 ? "neg" : ""}`}>{signedMoney(result)}</b>
              <small>{tot.estimate > 0 ? `inclui ${moneyCompact(tot.estimate)} estimado` : "receitas − despesas"}</small>
            </div>
          </div>
        )}
        <div class="hero-tiles row3">
          <button type="button" class={`tile ${view === "income" ? "active" : ""}`} aria-pressed={view === "income"} onClick={() => pick("income")}>
            <span class="tile-head"><span class="tile-icon in"><Icon name="down" /></span>Receitas</span>
            <b class="num">{moneyCompact(tot.income)}</b>
            <small>{tot.income === 0 ? "nenhuma" : tot.incomePaid === tot.income ? "✓ recebido" : `falta ${moneyCompact(tot.income - tot.incomePaid)}`}</small>
          </button>
          <button type="button" class={`tile ${view === "paid" ? "active" : ""}`} aria-pressed={view === "paid"} onClick={() => pick("paid")}>
            <span class="tile-head"><span class="tile-icon paid"><Icon name="check" /></span>Pago</span>
            <b class="num">{moneyCompact(tot.expensePaid)}</b>
            <small>de {moneyCompact(tot.expense)}</small>
          </button>
          <button type="button" class={`tile ${toPay > 0 ? "due" : ""} ${overdueExp ? "late" : ""} ${view === "toPay" ? "active" : ""}`} aria-pressed={view === "toPay"} onClick={() => pick("toPay")}>
            <span class="tile-head"><span class="tile-icon out"><Icon name="up" /></span>Falta pagar</span>
            <b class="num">{moneyCompact(toPay)}</b>
            <small>{toPay === 0 ? (tot.expense ? "✓ tudo pago" : "nenhuma") : `${plural(pendingExp - pendingBills, "conta", "contas", pendingBills ? "fatura" : "", pendingBills ? "faturas" : "", pendingBills)}${overdueExp ? ` · ${overdueExp} vencida${overdueExp > 1 ? "s" : ""}` : ""}`}</small>
            {isCurrent && !acc && nextBills >= 100 && <small class="tile-next">{monthShort(addMonths(month, 1)).slice(0, 3)}: {moneyCompact(nextBills)} prev.</small>}
          </button>
        </div>
        {tot.expense > 0 && (
          <div class="spend">
            <div class="spend-bar" role="progressbar" aria-valuenow={Math.round(paidShare * 100)} aria-valuemin={0} aria-valuemax={100}
              aria-label="Parte das despesas do mês já paga"><div style={{ width: `${paidShare * 100}%` }} /></div>
            <div class="spend-text">
              <span>{Math.round(paidShare * 100)}% das despesas pagas</span>
              <span>{tot.income > 0 ? `despesas = ${Math.round(ratio * 100)}% das receitas` : ""}</span>
            </div>
          </div>
        )}
      </section>

      <JoinBanner store={store} />

      {data.accounts.filter((a) => !a.archived && !data.investments.has(a.id)).length > 1 && (
        <div class="chips scroll" role="group" aria-label="Conta">
          <button type="button" class={`chip ${!acc ? "on" : ""}`} onClick={() => setAccountId("")}>Todas as contas</button>
          {data.accounts.filter((a) => !a.archived && !data.investments.has(a.id)).map((a) => (
            <button key={a.id} type="button" class={`chip ${acc === a.id ? "on" : ""}`} onClick={() => setAccountId(a.id)}>
              <AccountBadge a={a} />{a.name}
            </button>
          ))}
        </div>
      )}

      <label class="rep-search month-search">
        <Icon name="search" />
        <input type="search" value={text} placeholder="Buscar (descrição, categoria, tag, valor…)" onInput={(e) => setText(e.currentTarget.value)} />
      </label>

      <div class="seg wide small month-kind" role="group" aria-label="Tipo de lançamento">
        {([["all", "Tudo"], ["expense", "Despesas"], ["income", "Receitas"]] as const).map(([k, l]) => (
          <button key={k} type="button" class={`${kind === k ? "on" : ""} ${kind === k && k !== "all" ? k : ""}`} aria-pressed={kind === k} onClick={() => setKind(k)}>{l}</button>
        ))}
      </div>

      <div class="seg wide small month-mode" role="group" aria-label="Visão">
        <button type="button" class={mode === "list" ? "on" : ""} aria-pressed={mode === "list"} onClick={() => setMode("list")}><Icon name="list" />Lançamentos</button>
        <button type="button" class={mode === "cats" ? "on" : ""} aria-pressed={mode === "cats"} onClick={() => { setMode("cats"); setCatFilter(null); }}><Icon name="tag" />Categorias</button>
      </div>

      {mode === "cats" && (
        <MonthCategories store={store} items={items.filter(matches)} month={month} accountId={acc} kind={kind}
          onPick={(id) => { setCatFilter(id); setMode("list"); requestAnimationFrame(() => document.getElementById("lista")?.scrollIntoView({ behavior: "smooth", block: "start" })); }} />
      )}

      {mode === "list" && <>
      {catFilter !== null && (
        <div class="filter-bar" role="status">
          <span><b>{data.categories.find((c) => c.id === catFilter)?.emoji ?? "•"} {data.categories.find((c) => c.id === catFilter)?.name ?? "Sem categoria"}</b> · {shown.length} lançamento{shown.length === 1 ? "" : "s"} · <span class="num">{money(shown.reduce((s, it) => s + it.txn.amount, 0))}</span></span>
          <button type="button" class="link" onClick={() => setMode("cats")}>Categorias</button>
          <button type="button" class="link" onClick={() => setCatFilter(null)}>Limpar</button>
        </div>
      )}
      {tot.overdue > 0 && view !== "toPay" && !q && (
        <button type="button" class="alert" onClick={() => pick("toPay")}><Icon name="alert" />{tot.overdue} lançamento{tot.overdue > 1 ? "s" : ""} pendente{tot.overdue > 1 ? "s" : ""} com data vencida<Icon name="chevR" class="tile-chev" /></button>
      )}

      <div id="lista" />
      {(q || kind !== "all") && view === "all" && (
        <div class="filter-bar" role="status">
          <span><b>{[q ? `“${text.trim()}”` : "", kind !== "all" ? KIND_LABEL[kind] : ""].filter(Boolean).join(" · ")}</b> · {shown.length} lançamento{shown.length === 1 ? "" : "s"} · <span class="num">{signedMoney(shown.reduce((s, it) => s + (it.txn.type === "income" ? it.txn.amount : it.txn.type === "expense" || it.bill ? -it.txn.amount : 0), 0))}</span></span>
          <button type="button" class="link" onClick={() => { setText(""); setKind("all"); }}>Limpar</button>
        </div>
      )}
      {(q || kind !== "all") && view === "all" && !shown.length && <p class="empty muted">Nada encontrado em {monthLong(month).toLowerCase()}.</p>}
      {view !== "all" && (
        <div class="filter-bar" role="status">
          <span><b>{VIEW_LABEL[view]}</b> · {shown.length} lançamento{shown.length === 1 ? "" : "s"} · <span class="num">{money(shown.reduce((s, it) => s + it.txn.amount, 0))}</span></span>
          <button type="button" class="link" onClick={() => setView("all")}>Ver tudo</button>
        </div>
      )}
      {view !== "all" && !shown.length && (
        <p class="empty muted">{view === "toPay" ? "Nada a pagar neste mês. 🎉" : view === "paid" ? "Nenhuma despesa paga ainda neste mês." : "Nenhuma receita neste mês."}</p>
      )}

      {!items.length && view === "all" && !q && (
        <div class="empty muted">
          <p>Nenhum lançamento em {monthLong(month).toLowerCase()}.</p>
          <button type="button" class="btn brand" onClick={() => store.openTxn({ draft: true, ...(accountId ? { accountId } : {}) })}><Icon name="plus" />Novo lançamento</button>
        </div>
      )}
      {[...groups.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([date, list]) => {
        // soma do dia: compras no cartão contam (é o gasto do dia), mesmo sem mexer no saldo em conta
        const net = list.reduce((s, it) => s + (acc || it.txn.type === "transfer" ? effect(it.txn, acc, data) : it.txn.type === "income" ? it.txn.amount : -it.txn.amount), 0);
        return (
          <section key={date}>
            <div class="day-head">
              <span>{dayLabel(date)}{date === today && <span class="today-tag"> · hoje</span>}</span>
              {list.length > 1 && net !== 0 && <span class="num">{signedMoney(net)}</span>}
            </div>
            <ul class="group">
              {list.map((it) => (
                <SwipeRow key={it.txn.id} id={it.txn.id} openId={openId} setOpenId={setOpenId} left={payAction(it)} right={statsAction(it)}>
                  <Row store={store} it={it} accountId={acc} onToggle={() => togglePaid(it)} />
                </SwipeRow>
              ))}
            </ul>
          </section>
        );
      })}
      {shown.length > 0 && <p class="hint-line">Deslize para a direita para marcar como pago · para a esquerda para tirar das análises.</p>}
      </>}
      <UndoToast toast={toast} onDone={() => setToast(null)} />
    </>
  );
}

/**
 * Valor digitado na busca → faixa em centavos. "42" acha de 42,00 a 42,99; "42,9" ou "42.90" acha 42,90;
 * "1.234,56" / "R$ 1234,56" acha o valor exato. Texto que não é número → null (busca só por texto).
 */
export function parseAmountQuery(raw: string): { min: number; max: number } | null {
  const s = raw.replace(/r\$|\s/gi, "");
  if (!/^\d[\d.,]*$/.test(s)) return null;
  let int = s, dec: string | null = null;
  const comma = s.lastIndexOf(",");
  if (comma >= 0) { int = s.slice(0, comma); dec = s.slice(comma + 1); }
  else if (/\.\d{1,2}$/.test(s) && !/\.\d{3}/.test(s)) { const dot = s.lastIndexOf("."); int = s.slice(0, dot); dec = s.slice(dot + 1); }
  int = int.replace(/[.,]/g, "");
  if (dec !== null && !/^\d{0,2}$/.test(dec)) return null;
  const reais = Number(int || "0");
  if (!Number.isFinite(reais)) return null;
  if (dec === null || dec === "") return { min: reais * 100, max: reais * 100 + 99 };
  const cents = reais * 100 + Number(dec.padEnd(2, "0"));
  return dec.length === 1 ? { min: cents, max: cents + 9 } : { min: cents, max: cents };
}

const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

function Row({ store, it, accountId, onToggle }: { store: Store; it: Item; accountId?: string; onToggle: () => void }) {
  const { data } = store;
  const t = it.txn;
  const cat = data.categories.find((c) => c.id === t.categoryId);
  const account = data.accounts.find((a) => a.id === t.accountId);
  const to = data.accounts.find((a) => a.id === t.toAccountId);
  const prop = t.propertyId ? data.properties.find((p) => p.id === t.propertyId) : undefined;
  const veh = t.vehicleId ? data.vehicles.find((v) => v.id === t.vehicleId) : undefined;
  const today = todayISO();
  const late = !t.paid && t.date < today;
  const b = it.bill;
  const onCard = !b && t.type !== "transfer" && data.cards.has(t.accountId);
  const sign = t.type === "income" ? "+" : t.type === "expense" ? "−" : accountId ? (t.toAccountId === accountId ? "+" : "−") : "";
  const verb = t.type === "income" ? "recebido" : t.type === "transfer" ? "realizada" : "pago";
  const extra = it.plan ? `${t.installment}/${it.plan.count}` : it.rule ? "mensal" : null;
  const sub = b ? `${account?.name ?? "conta não definida"} → cartão · ${b.paid ? `já pago ${money(b.paid)} de ${money(b.total)}` : today < b.close ? `fecha ${dayMonth(b.close)}` : "fechada"}`
    : t.type === "transfer" ? `${account?.name ?? "?"} → ${to?.name ?? "?"}${t.billFor ? " · fatura" : ""}`
    : `${cat?.name ?? "Sem categoria"} · ${account?.name ?? "?"}`;
  if (it.estimate) {
    const v = data.variable;
    return (
      <div class="row estimate">
        <span class="avatar est" aria-hidden="true">≈</span>
        <button type="button" class="row-main" onClick={() => store.openVariable()} aria-label="Ver como a estimativa é calculada">
          <span class="what">
            <span class="desc">{t.description}</span>
            <span class="sub">{money(v.avg)}/mês · {variableNote(v)}{v.avg > t.amount ? ` · já lançado ${money(v.avg - t.amount)}` : ""}</span>
          </span>
          <span class="right">
            <span class="amount num expense">−{money(t.amount)}</span>
            <span class="pill">estimativa</span>
          </span>
        </button>
      </div>
    );
  }
  // fatura: abre o detalhe (compras do ciclo); o pagamento sai de lá
  const open = () => (b ? store.openBill(b) : store.openTxn(it));

  return (
    <div class={`row ${t.paid ? "" : "pending"}`}>
      {onCard ? (
        <span class={`avatar oncard ${cat ? colorOf(cat) : t.type}`} title={`No cartão ${account?.name ?? ""}: entra na fatura`}>
          <span aria-hidden="true">{cat?.emoji ?? "•"}</span>
          <span class="badge"><Icon name="card" /></span>
        </span>
      ) : (
        <button type="button" class={`avatar ${t.type === "transfer" ? "transfer" : cat ? colorOf(cat) : t.type} ${t.paid ? "" : "pending"}`} aria-pressed={t.paid}
          aria-label={b ? `${t.description}: pagar ${money(t.amount)}` : t.paid ? `${t.description}: marcar como não ${verb}` : `${t.description}: marcar como ${verb}`} onClick={onToggle}>
          {b || t.billFor ? <Icon name="card" /> : t.type === "transfer" ? <Icon name="swap" /> : <span aria-hidden="true">{cat?.emoji ?? "•"}</span>}
          {t.paid && <span class="badge"><Icon name="check" /></span>}
        </button>
      )}
      <button type="button" class="row-main" onClick={open}>
        <span class="what">
          <span class="desc">{t.description}</span>
          <span class="sub">{sub}{extra ? ` · ${extra}` : ""}</span>
          {(t.noStats || !!t.tags?.length || !!t.paidBy) && <span class="row-tags">{t.paidBy && <span class="pill who">{t.paidBy} pagou</span>}{t.noStats && <span class="pill">fora das análises</span>}<TagPills tags={t.tags} /></span>}
        </span>
        <span class="right">
          <span class={`amount num ${b ? "expense" : t.type}`}>{b ? "−" : sign}{money(t.amount)}</span>
          {late ? <span class="pill late">{b ? "vencida" : "vencido"}</span>
            : b ? <span class="pill card">a pagar</span>
            : prop ? <span class="pill prop">{prop.name}</span>
            : veh ? <span class="pill prop">{veh.name}</span>
            : it.virtual && !(onCard && t.date <= today) ? <span class="pill">previsto</span>
            : !t.paid ? <span class="pill">pendente</span> : null}
        </span>
      </button>
    </div>
  );
}

/** Topo da aba Mês com um cartão filtrado: a fatura que vence no mês (valor, situação e datas), a próxima e o limite. */
function CardBillHero({ store, card, month }: { store: Store; card: Account; month: string }) {
  const { data } = store;
  const today = todayISO();
  const b = bill(data, card, month);
  const next = bill(data, card, addMonths(month, 1));
  const shortName = (m: string) => monthLong(m).split(" ")[0].toLowerCase();
  const debt = -currentBalance(data, card.id) + cardFutureCharges(data, card.id);
  const status = !b ? null
    : today < b.close ? { cls: "", text: `Aberta · fecha ${dayMonth(b.close)} · vence ${dayMonth(b.due)}` }
    : b.remaining <= 0 ? { cls: "ok", text: `✓ Paga · venceu ${dayMonth(b.due)}` }
    : { cls: b.due < today ? "late" : "", text: `Fechada em ${dayMonth(b.close)} · ${b.due < today ? "venceu" : "vence"} ${dayMonth(b.due)}` };
  return (
    <>
      <p class="hero-label">Fatura de {shortName(month)} · {card.name}</p>
      <div class="hero-amount num">{money(b?.total ?? 0)}</div>
      {status ? <div class={`hero-sub bill-status ${status.cls}`}>{status.text}</div> : <div class="hero-sub">Sem compras nesta fatura</div>}
      {b && b.paid > 0 && b.remaining > 0 && <div class="hero-sub">Já pago <b class="num">{money(b.paid)}</b> · falta <b class="num">{money(b.remaining)}</b></div>}
      {next && next.total > 0 && <div class="hero-sub">Próxima fatura ({shortName(next.month)}) <b class="num">{money(next.total)}</b>{today < next.close ? " até agora" : ""} · fecha {dayMonth(next.close)}</div>}
      {card.limit && month === thisMonth() ? <div class="hero-sub">Limite disponível <b class="num">{money(card.limit - debt)}</b> de {money(card.limit)}</div> : null}
      {b && <button type="button" class="hero-link" onClick={() => store.openBill(b)}>Ver lançamentos da fatura ›</button>}
    </>
  );
}

/** "2 contas · 1 fatura" (omite a parte zerada). */
function plural(n: number, one: string, many: string, oneB: string, manyB: string, m: number): string {
  const parts = [n ? `${n} ${n > 1 ? many : one}` : "", m ? `${m} ${m > 1 ? manyB : oneB}` : ""].filter(Boolean);
  return parts.join(" · ");
}
