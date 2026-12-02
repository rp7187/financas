import { useState } from "preact/hooks";
import type { Store } from "../app";
import { dayMonth, monthShort } from "../dates";
import { investIds, isOutlier, isVariableSpend, variableAverage, type Variable } from "../engine";
import { PREFS_ID, colorOf, money, type Prefs } from "../model";
import { MoneyInput, Sheet } from "./sheet";

/** De onde vem a estimativa, em poucas palavras ("média de nov/26 · sem gastos acima de R$ 1.000,00"). */
export function variableNote(v: Variable): string {
  if (v.mode === "off") return "estimativa desligada";
  if (v.mode === "fixed") return "valor fixo definido por você";
  if (!v.months) return "sem histórico ainda";
  const when = v.months === 1 ? `média de ${monthShort(v.base[0])}` : `média de ${monthShort(v.base[0])} a ${monthShort(v.base[v.base.length - 1])}`;
  return `${when}${v.limit > 0 ? ` · sem gastos acima de ${money(v.limit)}` : ""}`;
}

const MODES = [["auto", "Automático"], ["fixed", "Valor fixo"], ["off", "Desligado"]] as const;

/**
 * Gastos variáveis previstos: quanto entra por mês nas projeções, como foi calculado (meses, categorias,
 * o que ficou de fora) e a escolha do modo (média automática com limite, valor fixo ou nenhum).
 */
export function VariableSheet({ store, onClose }: { store: Store; onClose: () => void }) {
  const { data } = store;
  const p = data.prefs;
  const [mode, setMode] = useState<Variable["mode"]>(p?.varMode ?? "auto");
  const [fixed, setFixed] = useState(p?.varFixed ?? data.variable.avg);
  const [limit, setLimit] = useState(data.variable.limit);
  // prévia com o que está na tela (só grava ao salvar)
  const v = variableAverage(data, { varMode: mode, varFixed: fixed, varLimit: limit });
  const auto = variableAverage(data, { varMode: "auto", varLimit: limit });

  // composição da média automática: categorias dos meses-base, sem os gastos pontuais
  const base = new Set(auto.base);
  const invest = investIds(data);
  const kept = data.txns.filter((t) => base.has(t.date.slice(0, 7)) && isVariableSpend(t, invest) && !isOutlier(data, t, limit));
  const byCat = new Map<string, number>();
  for (const t of kept) byCat.set(t.categoryId ?? "", (byCat.get(t.categoryId ?? "") ?? 0) + t.amount);
  const cats = [...byCat.entries()].map(([id, total]) => ({ id, avg: Math.round(total / Math.max(1, auto.months)) })).sort((a, b) => b.avg - a.avg);
  const outTotal = auto.outliers.reduce((s, t) => s + t.amount, 0);

  async function save(e: Event) {
    e.preventDefault();
    const rec: Prefs = { ...(p ?? { id: PREFS_ID, t: "prefs", updatedAt: 0 }), varMode: mode, varFixed: fixed, varLimit: limit };
    await store.put([rec]);
    onClose();
  }

  return (
    <Sheet title="Gastos variáveis previstos" onClose={onClose} onSubmit={save}
      actions={<><button type="button" class="btn" onClick={onClose}>Cancelar</button><button type="submit" class="btn primary">Salvar</button></>}>
      <div class="var-hero">
        <span>Entra nas previsões</span>
        <b class="num">{v.avg ? `${money(v.avg)}/mês` : "nada"}</b>
        <small>{variableNote(v)}</small>
      </div>
      <p class="muted small">
        Gastos do dia a dia que não são fixos nem parcelas (mercado, restaurante, farmácia…). A estimativa entra no mês atual e nos
        próximos (saldo previsto, Painel e saúde financeira); o que você já lançou de variáveis no mês é descontado dela.
      </p>

      <div class="field">
        <span class="label">Como estimar</span>
        <div class="seg wide" role="group" aria-label="Como estimar">
          {MODES.map(([k, l]) => <button key={k} type="button" class={mode === k ? "on" : ""} aria-pressed={mode === k} onClick={() => setMode(k)}>{l}</button>)}
        </div>
      </div>

      {mode === "fixed" && <MoneyInput label="Valor por mês" value={fixed} onChange={setFixed} />}
      {mode === "off" && <p class="muted small hint">Sem estimativa: as previsões só consideram o que está lançado, os recorrentes e as parcelas.</p>}

      {mode !== "off" && (
        <>
          {mode === "auto" && <MoneyInput label="Ignorar gastos avulsos acima de (0 = sem limite)" value={limit} onChange={setLimit} />}
          {mode === "auto" && <p class="muted small hint">Compras grandes e pontuais (carro, móveis, parto…) distorcem a média. Para tirar uma compra menor, marque “Gasto extraordinário” no lançamento.</p>}

          {auto.months > 0 && (
            <>
              <p class="section-label">Média automática{mode === "fixed" ? " (para comparar)" : ""}</p>
              <div class="var-calc">
                <div><span>Variáveis em {auto.months === 1 ? monthShort(auto.base[0]) : `${auto.months} meses`}</span><b class="num">{money(auto.rawAvg * auto.months)}</b></div>
                {outTotal > 0 && <div><span>Gastos pontuais (fora)</span><b class="num">−{money(outTotal)}</b></div>}
                <div class="tot"><span>Média por mês{auto.months > 1 ? ` (÷ ${auto.months})` : ""}</span><b class="num">{money(auto.avg)}</b></div>
              </div>
              {auto.months < 3 && <p class="var-warn">Pouco histórico: só {auto.months === 1 ? "1 mês fechado" : `${auto.months} meses fechados`}. A média fica mais confiável com 3 meses.</p>}

              {cats.length > 0 && (
                <ul class="var-cats">
                  {cats.map((c) => {
                    const cat = data.categories.find((x) => x.id === c.id);
                    return (
                      <li key={c.id}>
                        <span class={`avatar ${colorOf({ id: c.id, color: cat?.color })}`} aria-hidden="true">{cat?.emoji ?? "•"}</span>
                        <span class="grow">{cat?.name ?? "Sem categoria"}</span>
                        <b class="num">{money(c.avg)}{auto.months > 1 ? "/mês" : ""}</b>
                      </li>
                    );
                  })}
                </ul>
              )}

              {auto.outliers.length > 0 && (
                <>
                  <p class="section-label">Ficaram fora da média</p>
                  <ul class="var-cats">
                    {auto.outliers.map((t) => {
                      const cat = data.categories.find((x) => x.id === t.categoryId);
                      return (
                        <li key={t.id}>
                          <span class={`avatar ${colorOf({ id: t.categoryId ?? "", color: cat?.color })}`} aria-hidden="true">{cat?.emoji ?? "•"}</span>
                          <span class="grow">{t.description}<small>{dayMonth(t.date)} · {t.unusual ? "marcado como extraordinário" : "acima do limite"}</small></span>
                          <b class="num">{money(t.amount)}</b>
                        </li>
                      );
                    })}
                  </ul>
                </>
              )}
            </>
          )}
          {auto.months === 0 && mode === "auto" && <p class="var-warn">Ainda não há mês fechado com lançamentos: a média aparece a partir do próximo mês.</p>}
        </>
      )}
    </Sheet>
  );
}
