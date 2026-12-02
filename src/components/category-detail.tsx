import { TagPills } from "./tag-input";
import type { Store } from "../app";
import { dayMonth, monthLong } from "../dates";
import { isOutlier, type Data, type Item, type Nature } from "../engine";
import { NATURE_LABEL } from "./charts";
import { PROPERTY_KIND, VEHICLE_KIND, colorOf, money } from "../model";
import { Sheet } from "./sheet";

/**
 * Detalhe de uma categoria nas Análises: os lançamentos que formam o total (mesmo período e conta da tela).
 * Inclui recorrentes previstos (entram no total). Tocar num lançamento abre a edição.
 */
export function CategoryDetail({ store, categoryId, propertyId, vehicleId, nature, estimate = 0, items, period, onClose }: {
  store: Store; categoryId?: string; propertyId?: string; vehicleId?: string;
  /** Detalhe de fixas/parceladas/variáveis (Fixas × variáveis): mostra a categoria em cada linha. */
  nature?: Nature;
  /** Estimativa de variáveis ainda não lançados no período (só informada no resumo). */
  estimate?: number;
  items: Item[]; period: string; onClose: () => void;
}) {
  const { data } = store;
  const cat = categoryId !== undefined ? data.categories.find((c) => c.id === categoryId) : undefined;
  const property = propertyId ? data.properties.find((p) => p.id === propertyId) : undefined;
  const vehicle = vehicleId ? data.vehicles.find((v) => v.id === vehicleId) : undefined;
  // imóvel/veículo: cabeçalho com o emoji do tipo e a categoria de cada despesa na linha
  const prop = property ? { ...property, emoji: PROPERTY_KIND[property.kind].emoji } : vehicle ? { ...vehicle, emoji: VEHICLE_KIND[vehicle.kind].emoji } : undefined;
  const showCat = !!prop || !!nature;
  const list = [...items].sort((a, b) => b.txn.date.localeCompare(a.txn.date) || b.txn.amount - a.txn.amount);
  const total = list.reduce((s, it) => s + it.txn.amount, 0);
  const months = new Map<string, Item[]>();
  for (const it of list) { const m = it.txn.date.slice(0, 7); months.set(m, [...(months.get(m) ?? []), it]); }
  const multi = months.size > 1;
  const sign = cat?.type === "income" ? "+" : "−";

  return (
    <Sheet title={nature
        ? <span class="cat-title"><i class={`sw big ${nature}`} aria-hidden="true" />{NATURE_LABEL[nature]}</span>
        : prop
        ? <span class="cat-title"><span class={`avatar ${colorOf(prop)}`} aria-hidden="true">{prop.emoji}</span>{prop.name}</span>
        : <span class="cat-title"><span class={`avatar ${colorOf({ id: categoryId ?? "", color: cat?.color })}`} aria-hidden="true">{cat?.emoji ?? "•"}</span>{cat?.name ?? "Sem categoria"}</span>}
      onClose={onClose} onSubmit={(e) => { e.preventDefault(); onClose(); }}
      actions={<button type="submit" class="btn primary">Fechar</button>}>
      <div class="cat-sum">
        <span>{period} · {list.length} lançamento{list.length === 1 ? "" : "s"}</span>
        <b class="num">{money(total)}</b>
      </div>
      {estimate > 0 && <p class="muted small hint">Além disso, {money(estimate)} de gastos variáveis estimados (ainda não lançados) entram no total do período.</p>}
      {nature === "variable" && list.some((it) => isOutlier(data, it.txn)) && <p class="muted small hint">“fora da média” = gasto pontual: conta nas análises, mas não na estimativa usada nas previsões.</p>}
      {[...months.entries()].map(([m, its]) => (
        <section key={m}>
          {multi && (
            <div class="day-head bank-head"><span>{monthLong(m)}</span><span class="num">{money(its.reduce((s, it) => s + it.txn.amount, 0))}</span></div>
          )}
          <ul class="group cat-list">
            {its.map((it) => {
              const t = it.txn;
              const acc = data.accounts.find((a) => a.id === t.accountId);
              const c = showCat ? data.categories.find((x) => x.id === t.categoryId) : undefined;
              const extra = (c ? ` · ${c.emoji} ${c.name}` : "") + (it.plan ? ` · ${t.installment}/${it.plan.count}` : it.rule ? " · mensal" : "");
              return (
                <li key={t.id}>
                  <button type="button" class="row-main cat-row" onClick={() => { onClose(); store.openTxn(it); }}>
                    <span class="cat-date num">{dayMonth(t.date)}</span>
                    <span class="what">
                      <span class="desc">{t.description}</span>
                      <span class="sub">{acc?.name ?? "?"}{extra}</span>
                    </span>
                    <span class="right">
                      <span class={`amount num ${t.type}`}>{sign}{money(t.amount)}</span>
                      <AssetTags data={data} t={t} skip={propertyId ?? vehicleId} />
                      {nature === "variable" && isOutlier(data, t) && <span class="pill out">fora da média</span>}
                      {it.virtual ? <span class="pill">previsto</span> : !t.paid && !data.cards.has(t.accountId) ? <span class="pill">pendente</span> : null}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {!list.length && <p class="muted small">Nenhum lançamento no período.</p>}
    </Sheet>
  );
}

/** Etiquetas do imóvel e do veículo do lançamento (a do próprio detalhe aberto é omitida). */
export function AssetTags({ data, t, skip }: { data: Data; t: { propertyId?: string; vehicleId?: string; tags?: string[] }; skip?: string }) {
  const p = t.propertyId && t.propertyId !== skip ? data.properties.find((x) => x.id === t.propertyId) : undefined;
  const v = t.vehicleId && t.vehicleId !== skip ? data.vehicles.find((x) => x.id === t.vehicleId) : undefined;
  if (!p && !v && !t.tags?.length) return null;
  return (
    <span class="asset-tags">
      {p && <span class="pill prop">{PROPERTY_KIND[p.kind].emoji} {p.name}</span>}
      {v && <span class="pill prop">{VEHICLE_KIND[v.kind].emoji} {v.name}</span>}
      <TagPills tags={t.tags} />
    </span>
  );
}
