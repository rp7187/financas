/**
 * Espaços: conjuntos de dados separados no mesmo aparelho (ex.: "Casa", compartilhada com a família, e
 * "Pessoal", só seu). Cada espaço tem o SEU banco local e, se sincronizar, a SUA chave/família na nuvem:
 * quem não tem o convite de um espaço não vê nem sabe que ele existe.
 *
 * A Casa é o banco de sempre ("financas"): os dados que já existiam continuam exatamente onde estavam.
 * Os outros espaços usam "financas-<id>". A lista de espaços e o espaço aberto ficam só neste aparelho
 * (localStorage); trocar de espaço recarrega o app (banco e sincronização começam do zero no outro espaço).
 */
export type Space = { id: string; name: string; emoji: string; /** família na nuvem (quando sincroniza) */ fid?: string };

export const CASA = "casa";
const LIST = "financas-espacos";
const CUR = "financas-espaco-atual";
const PAYER = "financas-quem-pagou";
const PENDING = "financas-convite-pendente";

const ls = {
  get(k: string): string | null { try { return localStorage.getItem(k); } catch { return null; } },
  set(k: string, v: string | null) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* sem armazenamento */ } },
};

/** Nome do banco local de um espaço. A Casa usa o nome original (não mudar: dados dos aparelhos). */
export const dbNameOf = (id: string) => (id === CASA ? "financas" : `financas-${id}`);

export function spaces(): Space[] {
  let list: Space[] = [];
  try { list = JSON.parse(ls.get(LIST) ?? "[]"); } catch { /* lista corrompida: recomeça */ }
  if (!Array.isArray(list)) list = [];
  list = list.filter((s) => s && typeof s.id === "string" && /^[a-z0-9-]{1,40}$/.test(s.id));
  if (!list.some((s) => s.id === CASA)) list.unshift({ id: CASA, name: "Casa", emoji: "🏠" });
  return list;
}

const save = (list: Space[]) => ls.set(LIST, JSON.stringify(list));

export function currentId(): string {
  const id = ls.get(CUR);
  return id && spaces().some((s) => s.id === id) ? id : CASA;
}
export const current = (): Space => spaces().find((s) => s.id === currentId())!;
export const isCasa = () => currentId() === CASA;

/** Abre outro espaço (recarrega o app, sem o trecho #… do endereço). */
export function switchTo(id: string) {
  ls.set(CUR, id === CASA ? null : id);
  location.replace(location.pathname + location.search);
}

export function createSpace(name: string, emoji = "👤", fid?: string): Space {
  // getRandomValues (e não randomUUID): randomUUID só existe em https, e o teste local é http
  const id = [...crypto.getRandomValues(new Uint8Array(4))].map((b) => b.toString(16).padStart(2, "0")).join("");
  const s: Space = { id, name: name.trim() || "Pessoal", emoji, ...(fid ? { fid } : {}) };
  save([...spaces(), s]);
  return s;
}

export function updateSpace(id: string, patch: Partial<Omit<Space, "id">>) {
  save(spaces().map((s) => (s.id === id ? { ...s, ...patch } : s)));
}

/** Tira o espaço deste aparelho (apaga o banco local dele). A Casa não pode ser removida. */
export async function removeSpace(id: string) {
  if (id === CASA) return;
  await new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase(dbNameOf(id));
    req.onsuccess = req.onerror = req.onblocked = () => resolve();
  });
  save(spaces().filter((s) => s.id !== id));
}

/**
 * Espaços cujo banco existe mas sumiram da lista (ex.: localStorage limpo): volta a listá-los.
 * Sem `indexedDB.databases()` (navegadores antigos) não faz nada.
 */
export async function recoverSpaces() {
  try {
    const dbs = (await indexedDB.databases?.()) ?? [];
    const list = spaces();
    const known = new Set(list.map((s) => dbNameOf(s.id)));
    const lost = dbs.map((d) => d.name ?? "").filter((n) => /^financas-[a-z0-9-]{1,40}$/.test(n) && !known.has(n));
    if (!lost.length) return;
    save([...list, ...lost.map((n, i) => ({ id: n.slice("financas-".length), name: lost.length > 1 ? `Espaço ${i + 1}` : "Pessoal", emoji: "👤" }))]);
  } catch { /* sem suporte */ }
}

/** Última pessoa escolhida em "Quem pagou" neste aparelho, por espaço (já vem marcada no próximo lançamento). */
export const lastPayer = () => ls.get(`${PAYER}-${currentId()}`) ?? "";
export const setLastPayer = (n: string) => ls.set(`${PAYER}-${currentId()}`, n || null);

// ---- Convites ----
// Casa: "#familia=<id>.<chave>" (formato de sempre). Outros espaços: "#espaco=<id>.<chave>.<nome>":
// versões antigas do app ignoram esse formato, então nunca misturam um espaço pessoal com a Casa.

const b64u = (s: string) => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = (s: string) => decodeURIComponent(escape(atob(s.replace(/-/g, "+").replace(/_/g, "/"))));

export type Invite = { familyId: string; key: string; space?: { name: string } };

export function parseAnyInvite(text: string): Invite | null {
  const t = text.trim();
  const e = t.match(/espaco=([0-9a-f-]{36})\.([A-Za-z0-9_-]{43})(?:\.([A-Za-z0-9_-]*))?/i);
  if (e) {
    let name = "Pessoal";
    try { if (e[3]) name = unb64u(e[3]).slice(0, 40) || name; } catch { /* nome ilegível */ }
    return { familyId: e[1].toLowerCase(), key: e[2], space: { name } };
  }
  const f = t.match(/familia=([0-9a-f-]{36})\.([A-Za-z0-9_-]{43})/i);
  return f ? { familyId: f[1].toLowerCase(), key: f[2] } : null;
}

/** Convite já lido, de volta em texto (para entrar com joinFamily). */
export const inviteText = (i: Invite) => (i.space ? `espaco=${i.familyId}.${i.key}.${b64u(i.space.name)}` : `familia=${i.familyId}.${i.key}`);

export function inviteFor(familyId: string, key: string): string {
  const base = `${location.origin}${location.pathname}`;
  return isCasa() ? `${base}#familia=${familyId}.${key}` : `${base}#espaco=${familyId}.${key}.${b64u(current().name)}`;
}

/**
 * Leva o convite para o espaço certo. Devolve true se trocou de espaço (o app recarrega e o convite é
 * aplicado lá, sem perguntar de novo); false se o convite é deste espaço e pode ser aplicado aqui.
 */
export function routeInvite(inv: Invite): boolean {
  const list = spaces();
  const here = currentId();
  let target: string;
  if (!inv.space) target = CASA;
  else target = list.find((s) => s.id !== CASA && s.fid === inv.familyId)?.id ?? createSpace(inv.space.name, "👤", inv.familyId).id;
  if (target === here) return false;
  try { sessionStorage.setItem(PENDING, JSON.stringify(inv)); } catch { /* sem armazenamento */ }
  switchTo(target);
  return true;
}

/** Convite trazido de outro espaço (ver routeInvite), para aplicar ao abrir. */
export function takePending(): Invite | null {
  try {
    const raw = sessionStorage.getItem(PENDING);
    sessionStorage.removeItem(PENDING);
    return raw ? (JSON.parse(raw) as Invite) : null;
  } catch { return null; }
}
