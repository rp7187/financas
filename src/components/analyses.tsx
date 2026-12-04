import { useState } from "preact/hooks";
import type { Store } from "../app";
import type { Basis } from "../engine";
import { Reports } from "./reports";
import { Stats } from "./stats";
import { Summary } from "./summary";

let remembered: "summary" | "panel" | "reports" = "summary"; // volta para a mesma visão ao trocar de aba

const BASIS_KEY = "financas:basis";
function loadBasis(): Basis {
  try { return localStorage.getItem(BASIS_KEY) === "purchase" ? "purchase" : "cash"; } catch { return "cash"; }
}

/** Aba Análises: resumo (agora e futuro), detalhes (painel do período) ou relatórios (consultas com filtros). */
export function Analyses({ store }: { store: Store }) {
  const [mode, setModeState] = useState(remembered);
  const [basis, setBasisState] = useState<Basis>(loadBasis);
  const setMode = (m: typeof mode) => { remembered = m; setModeState(m); window.scrollTo(0, 0); };
  const setBasis = (b: Basis) => { setBasisState(b); try { localStorage.setItem(BASIS_KEY, b); } catch { /* sem armazenamento */ } };
  const switcher = (
      <div class="seg wide an-switch" role="group" aria-label="Visão">
        <button type="button" class={mode === "summary" ? "on" : ""} aria-pressed={mode === "summary"} onClick={() => setMode("summary")}>Resumo</button>
        <button type="button" class={mode === "panel" ? "on" : ""} aria-pressed={mode === "panel"} onClick={() => setMode("panel")}>Detalhes</button>
        <button type="button" class={mode === "reports" ? "on" : ""} aria-pressed={mode === "reports"} onClick={() => setMode("reports")}>Relatórios</button>
      </div>
  );
  const top = (
    <>
      {switcher}
      <div class="basis">
        <div class="seg basis-seg" role="group" aria-label="Cartão de crédito conta">
          <button type="button" class={basis === "cash" ? "on" : ""} aria-pressed={basis === "cash"} onClick={() => setBasis("cash")}>Quando o dinheiro sai</button>
          <button type="button" class={basis === "purchase" ? "on" : ""} aria-pressed={basis === "purchase"} onClick={() => setBasis("purchase")}>Quando comprei</button>
        </div>
        <p class="basis-hint">{basis === "cash"
          ? "Compras no cartão contam no mês em que a fatura vence."
          : "Compras no cartão contam no mês da compra (a fatura não entra)."}</p>
      </div>
    </>
  );
  if (mode === "summary") return <Summary store={store} top={switcher} />;
  return mode === "panel" ? <Stats store={store} top={top} basis={basis} /> : <Reports store={store} top={top} basis={basis} />;
}
