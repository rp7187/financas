import { useState } from "preact/hooks";
import type { Store } from "../app";
import { dayMonth, todayISO } from "../dates";
import { billItems, billTxn, type Bill, type Item } from "../engine";
import { colorOf, money } from "../model";
import { Sheet } from "./sheet";
import { AssetTags } from "./category-detail";
import type { TxnDraft } from "./txn-sheet";

/**
 * Detalhe de uma fatura de cartão: as compras do ciclo (fechamento anterior até o fechamento), total, pago e o que falta,
 * por data ou por categoria. Tocar numa compra abre a edição; "Pagar fatura" abre o pagamento já preenchido.
 */
export function BillSheet({ store, bill: b, onClose }: { store: Store; bill: Bill; onClose: () => void }) {
  const { data } = store;
  const [by, setBy] = useState<"date" | "category">("date");
  const today = todayISO();
  const items = billItems(data, b);
  const sign = (t: Item["txn"]) => (t.type === "income" ? -t.amount : t.amount);
  const status = today < b.close ? `Aberta · fecha ${dayMonth(b.close)}` : b.remaining <= 0 ? "Paga" : `Fechada em ${dayMonth(b.close)}`;

  const groups = new Map<string, Item[]>();
  for (const it of items) {
    const k = by === "date" ? it.txn.date : it.txn.categoryId ?? "";
    groups.set(k, [...(groups.get(k) ?? []), it]);
  }
  const list = [...groups.entries()].map(([k, its]) => ({ k, its, total: its.reduce((s, it) => s + sign(it.txn), 0) }));
  if (by === "category") list.sort((a, c) => c.total - a.total);

  const pay = () => {
    const t = billTxn(b);
    const draft: TxnDraft = { draft: true, type: "transfer", accountId: t.accountId, toAccountId: t.toAccountId, amount: b.remaining, description: t.description, date: today >= b.close ? today : b.due, billFor: b.month };
    onClose();
    store.openTxn(draft);
  };

  return (
    <Sheet title={`Fatura ${b.card.name}`} onClose={onClose} onSubmit={(e) => { e.preventDefault(); if (b.remaining > 0) pay(); else onClose(); }}
      actions={b.remaining > 0
        ? <><button type="button" class="btn" onClick={onClose}>Fechar</button><button type="submit" class="btn primary">Pagar fatura</button></>
        : <button type="submit" class="btn primary">Fechar</button>}>
      <div class="cat-sum bill-sum">
        <span>Vence {dayMonth(b.due)} · {status}<br />Compras de {dayMonth(b.start)} a {dayMonth(addDay(b.close, -1))} · {items.length} lançamento{items.length === 1 ? "" : "s"}</span>
        <b class="num">{money(b.total)}</b>
      </div>
      {b.paid > 0 && (
        <p class="muted small hint">Já pago <b class="num">{money(b.paid)}</b>{b.remaining > 0 ? <> · falta <b class="num">{money(b.remaining)}</b></> : " · fatura quitada"}</p>
      )}
      <div class="seg wide small" role="group" aria-label="Agrupar" style={{ margin: "10px 0 4px" }}>
        <button type="button" class={by === "date" ? "on" : ""} aria-pressed={by === "date"} onClick={() => setBy("date")}>Por data</button>
        <button type="button" class={by === "category" ? "on" : ""} aria-pressed={by === "category"} onClick={() => setBy("category")}>Por categoria</button>
      </div>
      {list.map(({ k, its, total }) => {
        const cat = by === "category" ? data.categories.find((c) => c.id === k) : undefined;
        return (
          <section key={k}>
            <div class="day-head bank-head">
              <span>{by === "date" ? dayMonth(k) : <>{cat?.emoji ?? "•"} {cat?.name ?? "Sem categoria"}</>}</span>
              <span class="num">{money(total)}</span>
            </div>
            <ul class="group cat-list">
              {its.map((it) => {
                const t = it.txn;
                const c = data.categories.find((x) => x.id === t.categoryId);
                const extra = it.plan ? ` · ${t.installment}/${it.plan.count}` : it.rule ? " · mensal" : "";
                return (
                  <li key={t.id}>
                    <button type="button" class="row-main cat-row" onClick={() => { onClose(); store.openTxn(it); }}>
                      <span class={`avatar sm ${colorOf({ id: t.categoryId ?? "", color: c?.color })}`} aria-hidden="true">{c?.emoji ?? "•"}</span>
                      <span class="what">
                        <span class="desc">{t.description}</span>
                        <span class="sub">{by === "category" ? dayMonth(t.date) : c?.name ?? "Sem categoria"}{extra}</span>
                      </span>
                      <span class="right">
                        <span class={`amount num ${t.type}`}>{t.type === "income" ? "+" : "−"}{money(t.amount)}</span>
                        <AssetTags data={data} t={t} />
                        {it.virtual ? <span class="pill">previsto</span> : t.type === "income" ? <span class="pill">estorno</span> : null}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
      {!items.length && <p class="muted small">Nenhuma compra nesta fatura.</p>}
    </Sheet>
  );
}

const addDay = (iso: string, n: number) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
