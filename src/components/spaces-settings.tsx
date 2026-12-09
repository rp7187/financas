import { useState } from "preact/hooks";
import type { Store } from "../app";
import * as spaces from "../spaces";
import { Icon } from "./icons";

/**
 * Ajustes → Espaços: Casa (compartilhada com a família) e espaços pessoais, cada um com seus dados e sua
 * própria sincronização. Criar = digitar o nome e pronto (o app já abre o espaço novo).
 */
export function SpacesSettings({ store }: { store: Store }) {
  const list = spaces.spaces();
  const cur = spaces.current();
  const casa = cur.id === spaces.CASA;
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [renaming, setRenaming] = useState(false);
  const [newName, setNewName] = useState(cur.name);

  function create(e: Event) {
    e.preventDefault();
    const s = spaces.createSpace(name || "Pessoal");
    spaces.switchTo(s.id);
  }

  function rename(e: Event) {
    e.preventDefault();
    if (!newName.trim()) return;
    spaces.updateSpace(cur.id, { name: newName.trim().slice(0, 40) });
    location.reload();
  }

  async function remove() {
    const synced = store.sync.status !== "off";
    if (!confirm(`Remover o espaço “${cur.name}” deste aparelho? Os dados dele são apagados DESTE aparelho.${synced ? " A cópia na nuvem continua: dá para trazer de volta com o link de convite." : " Ele não sincroniza: exporte um backup antes se quiser guardar."}`)) return;
    if (!synced && !confirm("Tem certeza? Não dá para desfazer.")) return;
    await spaces.removeSpace(cur.id);
    spaces.switchTo(spaces.CASA);
  }

  return (
    <>
      <ul class="ios-list space-list">
        {list.map((s) => (
          <li key={s.id}>
            <button type="button" class="ios-row" onClick={() => { if (s.id !== cur.id) spaces.switchTo(s.id); }}>
              <span class="ic" aria-hidden="true">{s.emoji}</span>
              <span class="grow"><span>{s.name}</span><small>{s.id === spaces.CASA ? "Compartilhado com a família (convite)" : "Só seu: chave própria, a Casa não vê"}</small></span>
              {s.id === cur.id ? <span class="val"><Icon name="check" /></span> : <Icon name="chevR" class="chev" />}
            </button>
          </li>
        ))}
        <li>
          {creating ? (
            <form class="space-new" onSubmit={create}>
              <input type="text" value={name} placeholder="Nome (ex.: Pessoal, Lari)" maxLength={40} autoFocus aria-label="Nome do novo espaço"
                onInput={(e) => setName(e.currentTarget.value)} />
              <button type="button" class="btn small ghost" onClick={() => { setCreating(false); setName(""); }}>Cancelar</button>
              <button type="submit" class="btn small brand">Criar</button>
            </form>
          ) : (
            <button type="button" class="ios-row add" onClick={() => setCreating(true)}>
              <span class="ic"><Icon name="plus" /></span><span class="grow">Novo espaço pessoal</span>
            </button>
          )}
        </li>
      </ul>
      <p class="muted small family-note">
        Cada espaço tem seus próprios lançamentos, contas e cartões. Você está em <b>{cur.emoji} {cur.name}</b>: a sincronização
        e o convite abaixo valem só para ele.{list.length > 1 && " Troque de espaço pelo seletor no topo das telas."}
      </p>

      {!casa && (
        <ul class="ios-list">
          <li>
            {renaming ? (
              <form class="space-new" onSubmit={rename}>
                <input type="text" value={newName} maxLength={40} autoFocus aria-label="Novo nome do espaço" onInput={(e) => setNewName(e.currentTarget.value)} />
                <button type="button" class="btn small ghost" onClick={() => setRenaming(false)}>Cancelar</button>
                <button type="submit" class="btn small brand">Salvar</button>
              </form>
            ) : (
              <button type="button" class="ios-row" onClick={() => setRenaming(true)}><span class="ic"><Icon name="info" /></span><span class="grow">Renomear este espaço</span><Icon name="chevR" class="chev" /></button>
            )}
          </li>
          <li><button type="button" class="ios-row danger" onClick={remove}><span class="ic"><Icon name="trash" /></span><span class="grow">Remover este espaço deste aparelho</span></button></li>
        </ul>
      )}
    </>
  );
}
