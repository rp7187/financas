import { useEffect, useState } from "preact/hooks";
import type { Store } from "../app";
import { addMonths, thisMonth } from "../dates";
import { requestPersist } from "../db";
import { byProperty, byVehicle, statsItems } from "../engine";
import { PROPERTY_KIND, VEHICLE_KIND, colorOf, isInvestment, isRec, money, type Flow } from "../model";
import { Icon } from "./icons";
import { FamilySync } from "./family-sync";
import { SpacesSettings } from "./spaces-settings";
import { variableNote } from "./variable-sheet";
import { current, isCasa } from "../spaces";
import { getTheme, setTheme, type Theme } from "../theme";

export function Settings({ store }: { store: Store }) {
  const [msg, setMsg] = useState<string | null>(null);
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [flow, setFlow] = useState<Flow>("expense");
  const [showArchived, setShowArchived] = useState(false);
  const [theme, setThemeState] = useState<Theme>(getTheme());
  const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
  useEffect(() => { requestPersist().then(setPersisted); }, []);

  const { data } = store;
  const cats = data.categories.filter((c) => c.type === flow);
  const props = data.properties.filter((p) => showArchived || !p.archived);
  const vehicles = data.vehicles.filter((v) => showArchived || !v.archived);
  // custo de cada imóvel nos últimos 12 meses (inclui previstos)
  const cur = thisMonth();
  const year = new Map<string, number>();
  for (let i = 0; i < 12; i++) {
    const its = statsItems(data, addMonths(cur, -i));
    for (const [id, v] of byProperty(its)) year.set(id, (year.get(id) ?? 0) + v);
    for (const [id, v] of byVehicle(its)) year.set(id, (year.get(id) ?? 0) + v);
  }

  async function exportBackup() {
    const name = `financas-backup-${new Date().toISOString().slice(0, 10)}.json`;
    // inclui as marcas de exclusão: o backup é a base completa
    const blob = new Blob([JSON.stringify({ app: "financas", version: 1, exportedAt: new Date().toISOString(), records: store.records })], { type: "application/json" });
    const file = new File([blob], name, { type: "application/json" });
    try {
      if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], title: "Backup finanças" }); setMsg("Backup compartilhado."); return; }
    } catch (e) { if ((e as Error).name === "AbortError") return; }
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setMsg("Backup baixado.");
  }

  async function importBackup(file: File) {
    try {
      const parsed = JSON.parse(await file.text());
      const list: unknown[] = Array.isArray(parsed) ? parsed : parsed?.records;
      if (!Array.isArray(list)) throw new Error("arquivo sem registros");
      const valid = list.filter(isRec);
      if (!valid.length) throw new Error("nenhum registro válido");
      if (!confirm(`Importar ${valid.length} registro(s)? Para cada registro vale a versão mais recente (do arquivo ou deste aparelho).`)) return;
      const n = await store.importRecords(valid);
      setMsg(`${n} registro(s) novo(s) ou atualizado(s).`);
    } catch (e) {
      setMsg(`Não foi possível importar: ${(e as Error).message}`);
    }
  }

  return (
    <>
      <header class="page-head settings-head">
        <button type="button" class="back-btn" onClick={() => store.go(store.from === "settings" ? "month" : store.from)}><Icon name="chevL" />Voltar</button>
        <h1>Ajustes</h1>
      </header>

      <p class="section-label">Espaços</p>
      <SpacesSettings store={store} />

      <p class="section-label">Imóveis</p>
      <ul class="ios-list">
        {props.map((p) => (
          <li key={p.id}>
            <button type="button" class="ios-row" onClick={() => store.openProperty(p)}>
              <span class={`ic avatar ${colorOf(p)}`} style={{ cursor: "inherit", margin: 0 }}>{PROPERTY_KIND[p.kind].emoji}</span>
              <span class="grow"><span>{p.name}{p.archived ? " (arquivado)" : ""}</span><small>{PROPERTY_KIND[p.kind].label}{p.note ? ` · ${p.note}` : ""}</small></span>
              <span class="val num">{money(year.get(p.id) ?? 0)}</span>
              <Icon name="chevR" class="chev" />
            </button>
          </li>
        ))}
        <li>
          <button type="button" class="ios-row add" onClick={() => store.openProperty(null)}>
            <span class="ic"><Icon name="plus" /></span><span class="grow">Adicionar imóvel</span>
          </button>
        </li>
      </ul>
      <p class="muted small" style={{ margin: "-6px 6px 0" }}>
        Valor ao lado = custos dos últimos 12 meses. Ao lançar uma despesa, escolha o imóvel (opcional).
        {data.properties.some((p) => p.archived) && <> <button type="button" class="link" onClick={() => setShowArchived(!showArchived)}>{showArchived ? "Ocultar arquivados" : "Mostrar arquivados"}</button></>}
      </p>

      <p class="section-label">Veículos</p>
      <ul class="ios-list">
        {vehicles.map((v) => (
          <li key={v.id}>
            <button type="button" class="ios-row" onClick={() => store.openVehicle(v)}>
              <span class={`ic avatar ${colorOf(v)}`} style={{ cursor: "inherit", margin: 0 }}>{VEHICLE_KIND[v.kind].emoji}</span>
              <span class="grow"><span>{v.name}{v.archived ? " (arquivado)" : ""}</span><small>{[VEHICLE_KIND[v.kind].label, v.plate, v.note].filter(Boolean).join(" · ")}</small></span>
              <span class="val num">{money(year.get(v.id) ?? 0)}</span>
              <Icon name="chevR" class="chev" />
            </button>
          </li>
        ))}
        <li>
          <button type="button" class="ios-row add" onClick={() => store.openVehicle(null)}>
            <span class="ic"><Icon name="plus" /></span><span class="grow">Adicionar veículo</span>
          </button>
        </li>
      </ul>
      <p class="muted small" style={{ margin: "-6px 6px 0" }}>
        Valor ao lado = custos dos últimos 12 meses. Ao lançar uma despesa, escolha o veículo (opcional).
        {data.vehicles.some((v) => v.archived) && <> <button type="button" class="link" onClick={() => setShowArchived(!showArchived)}>{showArchived ? "Ocultar arquivados" : "Mostrar arquivados"}</button></>}
      </p>

      <p class="section-label">Categorias</p>
      <section class="card">
        <div class="seg wide" role="group" aria-label="Tipo" style={{ marginBottom: "14px" }}>
          <button type="button" class={flow === "expense" ? "on" : ""} onClick={() => setFlow("expense")}>Despesas</button>
          <button type="button" class={flow === "income" ? "on" : ""} onClick={() => setFlow("income")}>Receitas</button>
        </div>
        <div class="chips">
          {cats.map((c) => (
            <button key={c.id} type="button" class={`chip ${c.archived ? "archived" : ""}`} onClick={() => store.openCategory(c)}><i class={`cdot ${colorOf(c)}`} />{c.emoji} {c.name}{isInvestment(c) && <span class="inv-tag" title="Investimento">invest.</span>}</button>
          ))}
          <button type="button" class="chip add" onClick={() => store.openCategory({ type: flow })}>+ nova</button>
        </div>
      </section>

      <p class="section-label">Previsões</p>
      <ul class="ios-list">
        <li>
          <button type="button" class="ios-row" onClick={() => store.openVariable()}>
            <span class="ic" aria-hidden="true">≈</span>
            <span class="grow"><span>Gastos variáveis previstos</span><small>{variableNote(data.variable)}</small></span>
            <span class="val num">{data.variable.avg ? `${money(data.variable.avg)}/mês` : "—"}</span>
            <Icon name="chevR" class="chev" />
          </button>
        </li>
      </ul>

      <p class="section-label">{isCasa() ? "Família e sincronização" : `Sincronização · ${current().name}`}</p>
      <FamilySync store={store} />

      <p class="section-label">Backup</p>
      <ul class="ios-list">
        <li><button type="button" class="ios-row" onClick={exportBackup}><span class="ic"><Icon name="download" /></span><span class="grow">Exportar backup</span><Icon name="chevR" class="chev" /></button></li>
        <li>
          <label class="ios-row btn-file">
            <span class="ic"><Icon name="upload" /></span><span class="grow">Importar backup</span><Icon name="chevR" class="chev" />
            <input type="file" accept="application/json,.json" style={{ display: "none" }} onChange={(e) => { const f = e.currentTarget.files?.[0]; if (f) importBackup(f); e.currentTarget.value = ""; }} />
          </label>
        </li>
      </ul>
      {msg && <p class="note" role="status">{msg}</p>}

      <p class="section-label">Aparência</p>
      <section class="card">
        <div class="seg wide" role="group" aria-label="Tema">
          {([["auto", "Automático"], ["light", "Claro"], ["dark", "Escuro"]] as const).map(([k, l]) => (
            <button key={k} type="button" class={theme === k ? "on" : ""} aria-pressed={theme === k} onClick={() => { setThemeState(k); setTheme(k); }}>{l}</button>
          ))}
        </div>
        <p class="muted small">Automático segue o modo claro/escuro do aparelho. Vale só para este aparelho.</p>
      </section>

      <p class="section-label">Este aparelho</p>
      <section class="card">
        <ul class="facts">
          <li><span class="muted">Lançamentos</span><b>{data.txns.length}</b></li>
          <li><span class="muted">Recorrentes / parcelamentos</span><b>{data.rules.length} / {data.plans.length}</b></li>
          <li><span class="muted">Instalado como app</span><b>{standalone ? "sim" : "não"}</b></li>
          <li><span class="muted">Armazenamento protegido</span><b>{persisted == null ? "—" : persisted ? "sim" : "não"}</b></li>
        </ul>
        {!standalone && <p class="muted small">iPhone: Safari → Compartilhar → Adicionar à Tela de Início. Mac: Safari → Arquivo → Adicionar ao Dock.</p>}
      </section>

      <ul class="ios-list">
        <li>
          <button type="button" class="ios-row danger" onClick={async () => {
            if (confirm("Apagar todos os dados deste aparelho?") && confirm("Tem certeza? Não dá para desfazer.")) await store.clear();
          }}><span class="ic"><Icon name="trash" /></span><span class="grow">Apagar todos os dados</span></button>
        </li>
      </ul>
    </>
  );
}
