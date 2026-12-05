import { useState } from "preact/hooks";
import type { ComponentChildren } from "preact";
import type { Store } from "../app";
import { dayMonth, monthLong, monthShort, thisMonth, todayISO } from "../dates";
import { futureSummary, nowSummary, type Future, type Milestone } from "../overview";
import { money, moneyCompact, moneyShort } from "../model";
import { HealthBlock } from "./health-card";
import { withoutInvest } from "../health";
import { PageHead } from "./page-head";
import { CardHead } from "./stats";
import { variableNote } from "./variable-sheet";

const HORIZONS = [
  { n: 3, label: "3m" },
  { n: 6, label: "6m" },
  { n: 12, label: "1 ano" },
  { n: 36, label: "3 anos" },
  { n: 60, label: "5 anos" },
  { n: 120, label: "10 anos" },
] as const;
let rememberedH = 12;
// "Considerar investimentos na análise": desligado por padrão (só renda × despesas); lembrado neste aparelho
const WITH_INVEST_KEY = "financas:comInvestimentos";
const loadWithInvest = () => { try { return localStorage.getItem(WITH_INVEST_KEY) === "1"; } catch { return false; } };

/** Análises → Resumo: "como estou agora" (patrimônio, mês em curso, saúde) e "como vou estar" (projeção e marcos). */
export function Summary({ store, top }: { store: Store; top?: ComponentChildren }) {
  const { data } = store;
  // vale para a aba inteira (agora, saúde e futuro)
  const [withInvest, setWithInvestState] = useState(loadWithInvest);
  const setWithInvest = (v: boolean) => { setWithInvestState(v); try { if (v) localStorage.setItem(WITH_INVEST_KEY, "1"); else localStorage.removeItem(WITH_INVEST_KEY); } catch { /* sem armazenamento */ } };
  const ignore = !withInvest;
  const now = nowSummary(data);
  const cur = thisMonth();
  const mh = ignore ? withoutInvest(now.month.health) : now.month.health;
  const ref = now.ref;
  const refHealth = ignore ? withoutInvest(ref.health) : ref.health;
  const refLabel = ref.closed ? monthShort(ref.label) : `${monthShort(ref.label)} (previsto)`;
  return (
    <>
      <PageHead store={store} title="Análises" />
      {top}

      <label class="toggle fut-toggle sum-toggle">
        <input type="checkbox" checked={withInvest} onChange={(e) => setWithInvest(e.currentTarget.checked)} />
        <span>Considerar investimentos na análise<small class="toggle-hint">{withInvest
          ? "Aportes, parcelas e reforços de imóvel entram como saída, e o saldo investido entra no patrimônio."
          : "Desligado: só renda × despesas. Aportes, parcelas e reforços de imóvel e o saldo investido ficam de fora."}</small></span>
      </label>

      {/* ---------- Agora ---------- */}
      <section class="hero sum-now">
        {ignore ? <>
          <p class="hero-label" style={{ marginTop: 0 }}>Agora · disponível em conta</p>
          <div class="hero-amount num">{money(now.available)}</div>
          <div class="hero-sub">Hoje, {dayMonth(todayISO())} · contas {money(now.cash)}{now.cardDebt ? ` − faturas em aberto ${money(now.cardDebt)}` : ""} · sem investimentos</div>
        </> : <>
          <p class="hero-label" style={{ marginTop: 0 }}>Agora · patrimônio financeiro</p>
          <div class="hero-amount num">{money(now.wealth)}</div>
          <div class="hero-sub">Hoje, {dayMonth(todayISO())} · contas e investimentos (imóveis e veículos não entram)</div>
        </>}
        <div class="hero-tiles">
          {!ignore && <>
          <div class="tile">
            <span class="tile-head">Disponível</span>
            <b class="num">{money(now.available)}</b>
            <small>contas {moneyCompact(now.cash)}{now.cardDebt ? ` − faturas ${moneyCompact(now.cardDebt)}` : ""}</small>
          </div>
          <div class="tile">
            <span class="tile-head">Investimentos</span>
            <b class="num">{money(now.invest)}</b>
            <small>pelo valor líquido</small>
          </div>
          </>}
          <div class="tile wide">
            <span class="tile-head">{monthLong(cur).split(" ")[0]} até agora</span>
            <div class="tile-row">
              <small>recebido <b class="num">{money(now.month.income)}</b> · pago <b class="num">{money(now.month.spent)}</b></small>
            </div>
            <small>{ignore
              ? <>renda {moneyCompact(mh.income)} − despesas {moneyCompact(mh.cost)} = {mh.free.amount >= 0 ? "sobra" : "falta"} de <b class="num">{money(Math.abs(mh.free.amount))}</b> no mês</>
              : mh.free.amount >= 0
              ? <>deve fechar com sobra de <b class="num">{money(mh.free.amount)}</b>{mh.invested.amount ? <> (depois de investir {moneyCompact(mh.invested.amount)})</> : null}</>
              : <>deve faltar <b class="num">{money(-mh.free.amount)}</b> no mês (sai do saldo)</>}</small>
          </div>
        </div>
      </section>

      <section class="card health">
        <CardHead icon="sparkle" tone="brand" title={`Saúde · ${refLabel}`} sub={ref.closed ? "Último mês fechado · pelo dinheiro que sai" : "Ainda sem mês fechado: usando o mês atual"} />
        <HealthBlock key={String(ignore)} h={refHealth} periodLabel={refLabel} keys={ignore ? ["free", "committed", "runway"] : ["invested", "free", "committed", "runway"]} />
      </section>

      <FutureCard store={store} investNow={now.invest} ignore={ignore} />
    </>
  );
}

function FutureCard({ store, investNow, ignore }: { store: Store; investNow: number; ignore: boolean }) {
  const { data } = store;
  const [h, setHState] = useState(rememberedH);
  const setH = (n: number) => { rememberedH = n; setHState(n); };
  const [all, setAll] = useState(false);
  const f = futureSummary(data, h, investNow, ignore);
  const n = Math.min(12, h);
  // sem "ver todos": os 6 de maior impacto (mensal pesa 6×), em ordem de data
  const impact = (m: Milestone) => (m.monthly ? m.amount * 6 : m.amount);
  const shown = all ? f.milestones : [...f.milestones].sort((a, b) => impact(b) - impact(a)).slice(0, 6).sort((a, b) => a.date.localeCompare(b.date));
  const endLabel = monthShort(f.end.month);
  return (
    <section class="card">
      <CardHead icon="trend" tone="brand" title="Futuro" sub="Projeção pelo que está cadastrado · fim de cada mês" />
      <div class="seg wide small" role="group" aria-label="Horizonte" style={{ marginBottom: "12px" }}>
        {HORIZONS.map((x) => <button key={x.n} type="button" class={h === x.n ? "on" : ""} aria-pressed={h === x.n} onClick={() => setH(x.n)}>{x.label}</button>)}
      </div>
      {ignore ? (
        <div class="fut-tiles">
          <div class={`fut-tile ${f.end.balance < 0 ? "bad" : ""}`}><span>Saldo sem investir · {endLabel}</span><b class="num">{moneyShort(f.end.balance)}</b></div>
          <div class={`fut-tile ${f.low.balance < 0 ? "bad" : ""}`}><span>Ponto mais baixo · {monthShort(f.low.month)}</span><b class="num">{moneyShort(f.low.balance)}</b></div>
          <div class="fut-tile"><span>Renda média · próx. {n} meses</span><b class="num">{moneyShort(f.avg.income)}/mês</b></div>
          <div class="fut-tile"><span>Despesas médias · próx. {n} meses</span><b class="num">{moneyShort(f.avg.cost)}/mês</b></div>
          <div class={`fut-tile wide ${f.avg.free < 0 ? "bad" : ""}`}><span>Renda − despesas · média por mês</span><b class="num">{moneyShort(f.avg.free)}/mês{f.avg.income > 0 ? ` · ${Math.round((f.avg.free / f.avg.income) * 100)}% da renda` : ""}</b></div>
        </div>
      ) : (
        <div class="fut-tiles">
          <div class={`fut-tile ${f.end.balance < 0 ? "bad" : ""}`}><span>Saldo em contas · {endLabel}</span><b class="num">{moneyShort(f.end.balance)}</b></div>
          <div class="fut-tile"><span>Patrimônio financeiro · {endLabel}</span><b class="num">{moneyShort(f.end.wealth)}</b></div>
          <div class={`fut-tile ${f.low.balance < 0 ? "bad" : ""}`}><span>Ponto mais baixo · {monthShort(f.low.month)}</span><b class="num">{moneyShort(f.low.balance)}</b></div>
          <div class={`fut-tile ${f.avg.free < 0 ? "bad" : ""}`}><span>Sobra livre média · próx. {n} meses</span><b class="num">{moneyShort(f.avg.free)}/mês</b></div>
        </div>
      )}
      <FutureChart key={String(ignore)} f={f} ignore={ignore} />
      <p class="muted small fut-note">
        Inclui recorrentes, parcelas, faturas e gastos variáveis estimados ({data.variable.avg ? `${moneyCompact(data.variable.avg)}/mês · ${variableNote(data.variable)}` : "sem estimativa"}).
        Recorrentes sem fim continuam valendo. {ignore
          ? "Sem investimentos: as despesas de investimento a partir deste mês voltam para o saldo."
          : "Patrimônio = saldo + investimentos de hoje + aportes previstos (sem imóveis), sem contar rendimentos."}
      </p>

      <div class="sub-head"><span>Marcos à frente</span>
        {f.milestones.length > 6 && <button type="button" class="link" onClick={() => setAll(!all)}>{all ? "ver menos" : `ver todos (${f.milestones.length})`}</button>}</div>
      {!f.milestones.length && <p class="muted small">Nada de grande cadastrado neste horizonte.</p>}
      <ul class="milestones">
        {shown.map((m, i) => <MilestoneRow key={i} m={m} />)}
      </ul>
    </section>
  );
}

function MilestoneRow({ m }: { m: Milestone }) {
  const good = m.kind === "end" ? m.flow === "expense" : m.flow === "income";
  const what = m.kind === "end"
    ? (m.flow === "expense" ? `libera ${money(m.amount)}/mês` : `deixa de entrar ${money(m.amount)}/mês`)
    : m.kind === "start"
      ? (m.flow === "expense" ? `+${money(m.amount)}/mês de saída` : `+${money(m.amount)}/mês de entrada`)
      : `${m.flow === "expense" ? "−" : "+"}${money(m.amount)}`;
  return (
    <li class={`ms ${good ? "good" : "bad"}`}>
      <span class="ms-date num">{monthShort(m.date.slice(0, 7))}</span>
      <span class="ms-dot" aria-hidden="true" />
      <span class="ms-main"><span>{m.text}</span><small class="num">{what}</small></span>
    </li>
  );
}

/** Eixo: "56 mil", "1,3 mi". */
const axis = (c: number) => (Math.abs(c) >= 100_000_000 ? `${c < 0 ? "−" : ""}${(Math.abs(c) / 100_000_000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mi` : moneyShort(c));

/** Saldo em contas ou patrimônio financeiro no fim de cada mês; zona negativa e ponto mais baixo marcados; toque mostra o mês. */
function FutureChart({ f, ignore }: { f: Future; ignore: boolean }) {
  const [selRaw, setSel] = useState<number | null>(null);
  const [viewRaw, setView] = useState<"balance" | "wealth">("balance");
  const view = ignore ? "balance" : viewRaw;
  const rows = f.series;
  const sel = selRaw !== null && selRaw < rows.length ? selRaw : null;
  const W = 340, left = 44, right = 10, top = 14, ch = 120, bottom = 20;
  const H = top + ch + bottom;
  const vals = rows.map((r) => r[view]);
  const lo = Math.min(0, ...vals), hi = Math.max(0, ...vals);
  const span = hi - lo || 100_00;
  const pad = span * 0.06;
  const y0 = lo - (lo < 0 ? pad : 0), y1 = hi + pad;
  const Y = (v: number) => top + (1 - (v - y0) / (y1 - y0)) * ch;
  const slot = (W - left - right) / rows.length;
  const X = (i: number) => left + i * slot + slot / 2;
  const path = (k: "balance" | "wealth") => rows.map((r, i) => `${i ? "L" : "M"}${X(i).toFixed(1)},${Y(r[k]).toFixed(1)}`).join("");
  const li = rows.findIndex((r) => r.month === f.low.month);
  const zero = Y(0);
  const long = rows.length > 12;
  const s = sel !== null ? rows[sel] : null;
  return (
    <figure class="chart outlook fut-chart">
      {!ignore && <div class="seg wide small" role="group" aria-label="Linha do gráfico">
        <button type="button" class={view === "balance" ? "on" : ""} aria-pressed={view === "balance"} onClick={() => setView("balance")}>Saldo em contas</button>
        <button type="button" class={view === "wealth" ? "on" : ""} aria-pressed={view === "wealth"} onClick={() => setView("wealth")}>Patrimônio financeiro</button>
      </div>}
      <p class="chart-detail" aria-live="polite">{s ? <>{monthLong(s.month)}: saldo{ignore ? " sem investir" : ""} {money(s.balance)}{ignore ? "" : <> · patrimônio {money(s.wealth)}</>}</> : "Toque no gráfico para ver um mês."}</p>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Saldo projetado: mais baixo ${money(f.low.balance)} em ${monthShort(f.low.month)}; ${money(f.end.balance)} em ${monthShort(f.end.month)}`}>
        {lo < 0 && <rect x={left} y={zero} width={W - left - right} height={top + ch - zero} class="neg-zone" />}
        <line x1={left} x2={W - right} y1={zero} y2={zero} class="zero" />
        <text x={left - 6} y={zero + 3.5} class="tick" text-anchor="end">0</text>
        <text x={left - 6} y={Y(hi) + 3.5} class="tick" text-anchor="end">{axis(hi)}</text>
        {lo < 0 && Y(lo) - zero > 12 && <text x={left - 6} y={Y(lo) + 3.5} class="tick" text-anchor="end">{axis(lo)}</text>}
        <path d={path(view)} class={`line ${view === "wealth" ? "wealth" : ""}`} />
        {!long && rows.map((r, i) => <circle key={r.month} cx={X(i)} cy={Y(r[view])} r={view === "balance" && i === li ? 5 : 2.5} class={`pt ${view === "wealth" ? "wealth" : ""} ${r[view] < 0 ? "neg" : ""} ${view === "balance" && i === li ? "low" : ""}`} />)}
        {view === "balance" && long && li >= 0 && <circle cx={X(li)} cy={Y(rows[li].balance)} r={4.5} class={`pt low ${rows[li].balance < 0 ? "neg" : ""}`} />}
        {view === "balance" && li >= 0 && (() => {
          // rótulo abaixo do ponto (acima se encostar no eixo), à direita ou à esquerda perto da borda
          const x = X(li), y = Y(rows[li].balance), toLeft = x > W - right - 110;
          const ly = y + 16 < top + ch - 2 ? y + 16 : y - 9; // o ponto mais baixo tem espaço livre embaixo
          return <text x={toLeft ? x - 6 : x + 6} y={ly} class={`low-label ${rows[li].balance < 0 ? "neg" : ""}`} text-anchor={toLeft ? "end" : "start"}>mais baixo · {moneyShort(rows[li].balance)}</text>;
        })()}
        {sel !== null && <line x1={X(sel)} x2={X(sel)} y1={top} y2={top + ch} class="sel-line" />}
        {rows.map((r, i) => {
          const label = long ? r.month.endsWith("-01") && (rows.length <= 60 || Number(r.month.slice(0, 4)) % 2 === 0) ? r.month.slice(0, 4) : null : i % 2 === 0 ? monthShort(r.month).slice(0, 3) : null;
          return label ? <text key={`x${r.month}`} x={X(i)} y={H - 5} class="tick" text-anchor="middle">{label}</text> : null;
        })}
        {rows.map((r, i) => <rect key={`h${r.month}`} x={left + i * slot} y={0} width={slot} height={H} fill="transparent" class="hit" onClick={() => setSel(sel === i ? null : i)} />)}
      </svg>
    </figure>
  );
}
