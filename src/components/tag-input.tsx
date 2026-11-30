const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
const clean = (s: string) => s.replace(/^#+/, "").replace(/[,;]/g, " ").replace(/\s+/g, " ").trim().slice(0, 40);

/** Junta o texto ainda digitado (sem Enter) às tags; reaproveita a grafia de uma tag existente. */
export function withPending(tags: string[], text: string, known: string[]): string[] {
  const s = clean(text);
  if (!s) return tags;
  const name = known.find((k) => norm(k) === norm(s)) ?? s;
  return tags.some((t) => norm(t) === norm(name)) ? tags : [...tags, name];
}

/** Campo de tags: chips removíveis + texto (Enter ou vírgula adiciona) + sugestões das tags já usadas. */
export function TagInput({ value, onChange, text, onText, known }: {
  value: string[]; onChange: (v: string[]) => void; text: string; onText: (s: string) => void; known: string[];
}) {
  const add = (raw: string) => { onChange(withPending(value, raw, known)); onText(""); };
  const q = norm(clean(text));
  const has = (s: string) => value.some((v) => norm(v) === norm(s));
  const sugg = known.filter((k) => !has(k) && (!q || norm(k).includes(q))).slice(0, 8);
  const isNew = !!q && !known.some((k) => norm(k) === q) && !has(text);
  const keep = (e: Event) => e.preventDefault(); // não tira o foco do campo ao tocar numa sugestão
  return (
    <div class="tag-input">
      <div class="tag-box" onClick={(e) => (e.currentTarget.querySelector("input") as HTMLInputElement | null)?.focus()}>
        {value.map((t) => (
          <span key={t} class="tag-chip">#{t}
            <button type="button" aria-label={`Remover tag ${t}`} onClick={() => onChange(value.filter((x) => x !== t))}>✕</button>
          </span>
        ))}
        <input type="text" value={text} enterKeyHint="done" autoCapitalize="none" placeholder={value.length ? "Mais uma…" : "Ex.: reembolso, presente, viagem"}
          onInput={(e) => { const v = e.currentTarget.value; if (/[,;]/.test(v)) add(v); else onText(v); }}
          onKeyDown={(e) => {
            if (e.key === "Enter") { e.preventDefault(); if (text.trim()) add(text); }
            else if (e.key === "Backspace" && !text && value.length) onChange(value.slice(0, -1));
          }} />
      </div>
      {(isNew || sugg.length > 0) && (
        <div class="tag-sugg">
          {isNew && <button type="button" class="chip" onPointerDown={keep} onMouseDown={keep} onClick={() => add(text)}>+ Criar “{clean(text)}”</button>}
          {sugg.map((s) => <button key={s} type="button" class="chip" onPointerDown={keep} onMouseDown={keep} onClick={() => add(s)}>#{s}</button>)}
        </div>
      )}
    </div>
  );
}

/** Tags do lançamento como pílulas pequenas. */
export function TagPills({ tags }: { tags?: string[] }) {
  if (!tags?.length) return null;
  return <>{tags.map((t) => <span key={t} class="pill tag">#{t}</span>)}</>;
}
