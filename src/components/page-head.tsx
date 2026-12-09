import type { ComponentChildren } from "preact";
import type { Store } from "../app";
import * as spaces from "../spaces";
import { Icon } from "./icons";

/** Cabeçalho das telas: título, ações e a engrenagem de Ajustes. Com mais de um espaço, mostra o seletor. */
export function PageHead({ store, title, children }: { store: Store; title: string; children?: ComponentChildren }) {
  return (
    <header class="page-head">
      <div class="head-title">
        <SpacePicker store={store} />
        <h1>{title}</h1>
      </div>
      <div class="head-actions">
        {children}
        <button type="button" class="icon-btn" aria-label="Ajustes" onClick={() => store.go("settings")}><Icon name="gear" /></button>
      </div>
    </header>
  );
}

const MANAGE = "__gerenciar";

/** Espaço aberto (Casa / Pessoal…): seletor nativo; trocar recarrega o app no outro espaço. */
export function SpacePicker({ store }: { store: Store }) {
  const list = spaces.spaces();
  if (list.length < 2) return null;
  const cur = spaces.current();
  return (
    <label class={`space-chip ${cur.id === spaces.CASA ? "" : "personal"}`}>
      <span aria-hidden="true">{cur.emoji}</span>{cur.name}<Icon name="chevD" />
      <select aria-label="Espaço" value={cur.id} onChange={(e) => {
        const v = e.currentTarget.value;
        if (v === MANAGE) { e.currentTarget.value = cur.id; store.go("settings"); return; }
        if (v !== cur.id) spaces.switchTo(v);
      }}>
        {list.map((s) => <option key={s.id} value={s.id}>{s.emoji} {s.name}</option>)}
        <option value={MANAGE}>Gerenciar espaços…</option>
      </select>
    </label>
  );
}
