import { useState } from "preact/hooks";
import type { Store } from "../app";
import { dayMonth, todayISO } from "../dates";
import { currentBalance, investNetAt } from "../engine";
import { ACCOUNT_COLORS, ASSET_CLASS, BLACK, KIND_LABEL, isInvestAccount, money, uid, type Account, type AccountKind, type AssetClass, type Valuation } from "../model";
import { MoneyInput, Sheet } from "./sheet";

/** Conta existente, nova (null) ou nova de um tipo já escolhido (ex.: botão "+ Cartão"). */
export type AccountTarget = Account | { kind: AccountKind } | null;

const dayOk = (s: string) => { const n = Number(s); return Number.isInteger(n) && n >= 1 && n <= 31; };

export function AccountSheet({ store, account: target, onClose }: { store: Store; account: AccountTarget; onClose: () => void }) {
  const account = target && "id" in target ? target : null;
  const payable = store.data.accounts.filter((a) => a.kind !== "credit" && (!a.archived || a.id === account?.payFromId));
  const [name, setName] = useState(account?.name ?? "");
  const [kind, setKind] = useState<AccountKind>(target?.kind ?? "checking");
  const [initial, setInitial] = useState(Math.abs(account?.initialBalance ?? 0));
  const [negative, setNegative] = useState((account?.initialBalance ?? 0) < 0);
  const [color, setColor] = useState(account?.color ?? ACCOUNT_COLORS[store.data.accounts.length % (ACCOUNT_COLORS.length - 1)]);
  const [payFromId, setPayFromId] = useState(account?.payFromId ?? payable[0]?.id ?? "");
  const [closingDay, setClosingDay] = useState(account?.closingDay ? String(account.closingDay) : "");
  const [dueDay, setDueDay] = useState(account?.dueDay ? String(account.dueDay) : "");
  const [limit, setLimit] = useState(account?.limit ?? 0);
  const banks = store.data.accounts.filter((a) => (a.kind === "checking" || a.kind === "cash") && (!a.archived || a.id === account?.bankId));
  const [bankId, setBankId] = useState(account?.bankId ?? "");
  const [assetClass, setAssetClass] = useState<AssetClass>(account?.assetClass ?? (target?.kind === "savings" ? "savings" : account ? "other" : "fixed"));
  const [defaultPay, setDefaultPay] = useState(!!account?.defaultPay);
  const [startValue, setStartValue] = useState(0); // investimento novo: saldo de hoje (bruto)
  const [startNet, setStartNet] = useState(0); // líquido de hoje (opcional; 0 = não informado)
  // investimento existente: corrigir o último saldo informado (ex.: erro de digitação)
  const lastVal = account ? [...store.data.valuations].filter((v) => v.accountId === account.id).sort((a, b) => a.date.localeCompare(b.date)).pop() : undefined;
  const [fixing, setFixing] = useState(false);
  const [fixBal, setFixBal] = useState(lastVal?.balance ?? 0);
  const [fixNet, setFixNet] = useState(lastVal?.net ?? 0);
  const [error, setError] = useState<string | null>(null);
  const used = account ? store.data.txns.some((t) => t.accountId === account.id || t.toAccountId === account.id) || store.data.rules.some((r) => r.accountId === account.id) : false;
  const card = kind === "credit";
  const invest = isInvestAccount({ kind } as Account);
  const noun = card ? "cartão" : invest ? "investimento" : "conta";

  async function submit(e: Event) {
    e.preventDefault();
    if (!name.trim()) return setError(`Informe o nome do ${noun}.`);
    if (invest && !account && startNet > startValue) return setError("O saldo líquido não pode ser maior que o bruto.");
    if (invest && account && fixing && fixNet > fixBal) return setError("O saldo líquido não pode ser maior que o bruto.");
    if (card) {
      if (!payFromId) return setError("Escolha a conta de onde sai o pagamento da fatura (cadastre uma conta antes).");
      if (!dayOk(closingDay)) return setError("Dia do fechamento: de 1 a 31.");
      if (!dayOk(dueDay)) return setError("Dia do vencimento: de 1 a 31.");
      if (Number(closingDay) === Number(dueDay)) return setError("Fechamento e vencimento precisam ser em dias diferentes.");
    }
    // campos de cartão/investimento só existem nesses tipos (somem se o tipo mudar)
    const { payFromId: _p, closingDay: _c, dueDay: _d, limit: _l, bankId: _b, assetClass: _a, defaultPay: _dp, ...rest } = account ?? ({} as Partial<Account>);
    const rec = {
      ...(account ? rest : { id: uid(), t: "account", order: Math.max(-1, ...store.data.accounts.map((a) => a.order ?? 0)) + 1, updatedAt: 0 }),
      name: name.trim(), kind, color,
      initialBalance: card || invest ? (account?.initialBalance ?? 0) : negative ? -initial : initial, // investimento: saldo vem do valor informado
      ...(card ? { payFromId, closingDay: Number(closingDay), dueDay: Number(dueDay), ...(limit > 0 ? { limit } : {}) } : {}),
      ...(invest ? { assetClass, ...(bankId ? { bankId } : {}) } : {}),
      ...(defaultPay && !invest ? { defaultPay: true } : {}),
    } as Account;
    const recs: (Account | Valuation)[] = [rec];
    // só uma conta padrão: desmarca a anterior
    if (rec.defaultPay) for (const o of store.data.accounts) if (o.defaultPay && o.id !== rec.id) { const { defaultPay: _x, ...r } = o; recs.push(r as Account); }
    // investimento novo: o saldo de hoje vira o 1º saldo informado (ponto de partida do rendimento)
    if (invest && !account && startValue > 0) {
      const today = todayISO();
      recs.push({ id: `val:${rec.id}:${today.slice(0, 7)}`, t: "valuation", accountId: rec.id, month: today.slice(0, 7), date: today, balance: startValue, ...(startNet > 0 ? { net: startNet } : {}), updatedAt: 0 });
    }
    // correção do último saldo informado (mesmo registro; sem saldo ainda = cria o do mês)
    if (invest && account && fixing && (fixBal !== lastVal?.balance || fixNet !== (lastVal?.net ?? 0))) {
      const today = todayISO();
      const base: Valuation = lastVal ?? { id: `val:${account.id}:${today.slice(0, 7)}`, t: "valuation", accountId: account.id, month: today.slice(0, 7), date: today, balance: 0, updatedAt: 0 };
      const { net: _n, ...rest } = base;
      recs.push({ ...rest, balance: fixBal, ...(fixNet > 0 ? { net: fixNet } : {}) });
    }
    await store.put(recs);
    onClose();
  }

  return (
    <Sheet title={account ? `Editar ${noun}` : card ? "Novo cartão" : invest ? "Novo investimento" : "Nova conta"} onClose={onClose} onSubmit={submit}
      actions={<>
        {account && (
          used ? (
            <button type="button" class="btn ghost" onClick={async () => { await store.put([{ ...account, archived: !account.archived }]); onClose(); }}>
              {account.archived ? "Reativar" : "Arquivar"}
            </button>
          ) : (
            <button type="button" class="btn ghost danger" onClick={async () => { if (confirm(`Excluir ${card ? "o cartão" : "a conta"} "${account.name}"?`)) { await store.del([account]); onClose(); } }}>Excluir</button>
          )
        )}
        <button type="button" class="btn ghost" onClick={onClose}>Cancelar</button>
        <button type="submit" class="btn primary">Salvar</button>
      </>}>
      <label>Nome<input type="text" value={name} placeholder={card ? "ex.: Nubank Rafael, Itaú Visa" : "ex.: Nubank, Itaú, Carteira"} onInput={(e) => { setName(e.currentTarget.value); setError(null); }} /></label>
      <label>Tipo
        <select value={kind} onChange={(e) => { setKind(e.currentTarget.value as AccountKind); setError(null); }}>
          {(Object.keys(KIND_LABEL) as AccountKind[]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
        </select>
      </label>
      {invest ? (
        <>
          <label>Tipo de aplicação
            <select value={assetClass} onChange={(e) => setAssetClass(e.currentTarget.value as AssetClass)}>
              {(Object.keys(ASSET_CLASS) as AssetClass[]).map((k) => <option key={k} value={k}>{ASSET_CLASS[k]}</option>)}
            </select>
          </label>
          <label>Banco (conta vinculada)
            <select value={bankId} onChange={(e) => setBankId(e.currentTarget.value)}>
              <option value="">— nenhum —</option>
              {banks.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </label>
          <p class="muted small hint">A conta vinculada é usada nos aportes e resgates, e o saldo aparece junto dela em Contas.</p>
          {!account ? (
            <>
              <div class="two">
                <MoneyInput label="Saldo bruto hoje" value={startValue} onChange={(v) => { setStartValue(v); setError(null); }} />
                <MoneyInput label="Líquido (opcional)" value={startNet} onChange={(v) => { setStartNet(v); setError(null); }} />
              </div>
              <p class="muted small hint">O que o banco mostra: bruto e, se quiser, o líquido (já descontados IR e taxas).{startNet > 0 && startNet <= startValue ? ` IR e taxas: ${money(startValue - startNet)}.` : ""}</p>
            </>
          ) : (
            <div class="invest-actions">
              <p class="muted small">Saldo agora: <b class="num">{money(currentBalance(store.data, account.id))}</b>
                {(() => { const n = investNetAt(store.data, account.id, todayISO()); return n.informed ? <> · líquido <b class="num">{money(n.net)}</b></> : null; })()}</p>
              <div class="two">
                <button type="button" class="btn ghost" onClick={() => { onClose(); store.openTxn({ draft: true, type: "transfer", accountId: account.bankId || banks[0]?.id, toAccountId: account.id, description: `Aplicação ${account.name}` }); }}>Aplicar</button>
                <button type="button" class="btn ghost" onClick={() => { onClose(); store.openTxn({ draft: true, type: "transfer", accountId: account.id, toAccountId: account.bankId || banks[0]?.id, description: `Resgate ${account.name}` }); }}>Resgatar</button>
              </div>
              <button type="button" class="btn ghost wide" onClick={() => { onClose(); store.openValuations(); }}>Atualizar saldo do mês</button>
              {!fixing ? (
                <button type="button" class="link" onClick={() => setFixing(true)}>Corrigir saldo informado{lastVal ? ` em ${dayMonth(lastVal.date)}` : ""}</button>
              ) : (
                <div class="fix-val">
                  <b>{lastVal ? `Saldo informado em ${dayMonth(lastVal.date)}/${lastVal.date.slice(2, 4)}` : "Saldo de hoje"}</b>
                  <div class="two">
                    <MoneyInput label="Bruto" value={fixBal} onChange={(v) => { setFixBal(v); setError(null); }} />
                    <MoneyInput label="Líquido (opcional)" value={fixNet} onChange={(v) => { setFixNet(v); setError(null); }} />
                  </div>
                  <p class="muted small">Corrige o valor digitado (não é um saldo novo). Salve para aplicar; o rendimento é recalculado.</p>
                </div>
              )}
            </div>
          )}
        </>
      ) : card ? (
        <>
          <label>Pagar a fatura com a conta
            <select value={payFromId} onChange={(e) => { setPayFromId(e.currentTarget.value); setError(null); }}>
              {!payable.length && <option value="">— cadastre uma conta antes —</option>}
              {payable.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </label>
          <div class="two">
            <label>Dia do fechamento<input type="number" inputMode="numeric" min="1" max="31" value={closingDay} placeholder="ex.: 3" onInput={(e) => { setClosingDay(e.currentTarget.value); setError(null); }} /></label>
            <label>Dia do vencimento<input type="number" inputMode="numeric" min="1" max="31" value={dueDay} placeholder="ex.: 10" onInput={(e) => { setDueDay(e.currentTarget.value); setError(null); }} /></label>
          </div>
          <p class="muted small hint">Compras a partir do dia do fechamento entram na fatura seguinte.</p>
          <MoneyInput label="Limite (opcional)" value={limit} onChange={setLimit} />
        </>
      ) : (
        <>
          <MoneyInput label="Saldo inicial (quando começou a usar o app)" value={initial} onChange={setInitial} />
          <label class="toggle"><input type="checkbox" checked={negative} onChange={(e) => setNegative(e.currentTarget.checked)} /><span>Saldo inicial negativo</span></label>
        </>
      )}
      {!invest && (
        <label class="toggle">
          <input type="checkbox" checked={defaultPay} onChange={(e) => setDefaultPay(e.currentTarget.checked)} />
          <span>Forma de pagamento padrão<small class="toggle-hint">Já vem escolhid{card ? "o" : "a"} ao criar um lançamento.{!account?.defaultPay && store.data.accounts.some((o) => o.defaultPay && o.id !== account?.id) ? ` Substitui ${store.data.accounts.find((o) => o.defaultPay && o.id !== account?.id)!.name}.` : ""}</small></span>
        </label>
      )}
      <div class="field">
        <span class="label">Cor</span>
        <div class="colors">
          {ACCOUNT_COLORS.map((c) => (
            <button key={c} type="button" class={`color ${color === c ? "on" : ""} ${c === BLACK ? "black" : ""}`} style={{ background: c }} aria-label={c === BLACK ? "Cor preta" : `Cor ${c}`} aria-pressed={color === c} onClick={() => setColor(c)} />
          ))}
        </div>
      </div>
      {account && used && <p class="muted small">{card ? "Cartões" : "Contas"} com lançamentos não são excluídos, só arquivados (somem das listas, mas o histórico continua).</p>}
      {error && <p class="error" role="alert">{error}</p>}
    </Sheet>
  );
}
