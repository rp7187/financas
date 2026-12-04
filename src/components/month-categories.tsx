import type { Store } from "../app";
import { monthShort } from "../dates";
import { categoryAverages, isPontual, type Item } from "../engine";
import { colorOf, money, moneyCompact } from "../model";
import { Icon } from "./icons";

type Row = { id: string; total: number; planned: number; pontual: number };

/**
 * Aba Mês, visão por categoria: quanto foi para cada categoria no mês (data da compra), o que ainda é previsto
 * (tom claro) e a comparação com a média dos últimos meses fechados (sem gastos pontuais). Tocar filtra a lista.
 */
export function MonthCategories({ store, items, month, accountId, kind, onPick }: {
  store: Store; items: Item[]; month: string; accountId?: string; kind: "all" | "income" | "expense"; onPick: (categoryId: string) => void;
}) {
  const { data } = store;
  const flows = kind === "all" ? (["expense", "income"] as const) : ([kind] as const);
  return (
    <>
      {flows.map((flow) => {
        const map = new Map<string, Row>();
        for (const { txn: t, estimate, bill: b, virtual } of items) {
          if (estimate || b || t.type !== flow || t.noStats || (accountId && t.accountId !== accountId)) continue;
          const k = t.categoryId ?? "";
          const r = map.get(k) ?? { id: k, total: 0, planned: 0, pontual: 0 };
          r.total += t.amount;
          // previsto: recorrente ainda não confirmado ou conta a pagar (no cartão a compra já aconteceu)
          if (virtual || (!t.paid && !data.cards.has(t.accountId))) r.planned += t.amount;
          if (isPontual(data, t)) r.pontual += t.amount;
          map.set(k, r);
        }
        const rows = [...map.values()].sort((a, b) => b.total - a.total);
        const total = rows.reduce((s, r) => s + r.total, 0);
        const planned = rows.reduce((s, r) => s + r.planned, 0);
        const { avg, months } = categoryAverages(data, month, flow, accountId);
        const base = months.length === 0 ? "" : months.length === 1 ? monthShort(months[0]) : `média ${monthShort(months[0])}–${monthShort(months[months.length - 1])}`;
        const max = Math.max(1, ...rows.map((r) => r.total));
        return (
          <section key={flow} class="card mcat">
            <div class="mcat-head">
              <span>{flow === "expense" ? "Despesas" : "Receitas"} por categoria</span>
              <b class="num">{money(total)}</b>
            </div>
            <p class="muted small mcat-note">
              {planned > 0 ? <>Inclui <b class="num">{money(planned)}</b> previsto (tom claro). </> : null}
              {base ? `Comparação: ${months.length === 1 ? "vs " : ""}${base}${flow === "expense" ? ", sem gastos pontuais" : ""}.` : "Sem meses anteriores para comparar ainda."}
              {" "}Pela data da compra.
            </p>
            {!rows.length && <p class="muted small">Nada neste mês.</p>}
            <ul class="rank">
              {rows.map((r) => {
                const cat = data.categories.find((c) => c.id === r.id);
                const col = colorOf({ id: r.id, color: cat?.color });
                const a = avg.get(r.id) ?? 0;
                const regular = r.total - r.pontual;
                const diff = regular - a;
                // investir mais (ou receber mais) é bom; gastar mais em custo é alerta
                const good = flow === "income" || cat?.purpose === "investment" ? diff > 0 : diff < 0;
                return (
                  <li key={r.id} class="rank-tap" role="button" tabIndex={0} aria-label={`Ver lançamentos de ${cat?.name ?? "Sem categoria"}`}
                    onClick={() => onPick(r.id)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onPick(r.id); } }}>
                    <span class={`avatar ${col}`} aria-hidden="true">{cat?.emoji ?? "•"}</span>
                    <div class="rank-main">
                      <div class="rank-top"><span class="name">{cat?.name ?? "Sem categoria"}</span><b class="num">{money(r.total)}</b></div>
                      <div class="hbar">
                        <div class={`fill ${col}`} style={{ width: `${((r.total - r.planned) / max) * 100}%` }} />
                        {r.planned > 0 && <div class={`fill ${col} planned`} style={{ width: `${(r.planned / max) * 100}%` }} />}
                      </div>
                      <div class="rank-meta">
                        <span>{total ? Math.round((r.total / total) * 100) : 0}%{r.planned ? ` · ${moneyCompact(r.planned)} previsto` : ""}{r.pontual ? ` · ${moneyCompact(r.pontual)} pontual` : ""}</span>
                        {!base ? null
                          : !a ? <span class="delta new">novo</span>
                          : Math.abs(diff) < 100 ? <span class="delta flat">= {months.length === 1 ? monthShort(months[0]) : "média"}</span>
                          : <span class={`delta ${good ? "good" : "bad"}`}>{diff > 0 ? "▲" : "▼"} {moneyCompact(Math.abs(diff))} {months.length === 1 ? `vs ${monthShort(months[0])}` : "vs média"}</span>}
                      </div>
                    </div>
                    <Icon name="chevR" class="chev mcat-chev" />
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </>
  );
}
