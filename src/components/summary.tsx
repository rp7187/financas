import { useState } from "preact/hooks";
import type { ComponentChildren } from "preact";
import type { Store } from "../app";
import { dayMonth, monthLong, monthShort, thisMonth, todayISO } from "../dates";
import { flowRows, futureHealth, futureSummary, nowSummary, type Future, type Milestone } from "../overview";
import { FlowBalanceChart } from "./charts";
import { Simulator } from "./simulator";
import { money, moneyCompact, moneyShort } from "../model";
import { HealthBlock } from "./health-card";
import { withoutInvest } from "../health";
import { PageHead } from "./page-head";
import { CardHead } from "./stats";
import { variableNote } from "./variable-sheet";

const HORIZONS = [
  { n: 3, label: "3m", long: "próx. 3 meses" },
  { n: 6, label: "6m", long: "próx. 6 meses" },
  { n: 12, label: "1 ano", long: "próx. 12 meses" },
  { n: 36, label: "3 anos", long: "próx. 3 anos" },
  { n: 60, label: "5 anos", long: "próx. 5 anos" },
  { n: 120, label: "10 anos", long: "próx. 10 anos" },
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
  // horizonte: vale para a saúde prevista e para o futuro
  const [h, setHState] = useState(rememberedH);
  const setH = (n: number) => { rememberedH = n; setHState(n); };
  const hLabel = HORIZONS.find((x) => x.n === h)?.long ?? "";
  const f = futureSummary(data, h, now.invest, ignore);
  const fh = futureHealth(data, h, ignore, f.end.balance);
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

      <div class="seg wide small sum-horizon" role="group" aria-label="Horizonte da previsão">
        {HORIZONS.map((x) => <button key={x.n} type="button" class={h === x.n ? "on" : ""} aria-pressed={h === x.n} onClick={() => setH(x.n)}>{x.label}</button>)}
      </div>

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
        <CardHead icon="sparkle" tone="brand" title="Saúde financeira" sub={`Agora (${ref.closed ? "último mês fechado" : "mês atual"}) → previsto (${hLabel}) · pelo dinheiro que sai`} />
        <HealthBlock key={String(ignore)} h={refHealth} periodLabel={refLabel} future={fh} futureLabel={hLabel} keys={ignore ? ["free", "committed", "runway"] : ["invested", "free", "committed", "runway"]} />
      </section>

      <FutureCard store={store} f={f} h={h} ignore={ignore} />

      <Simulator store={store} />
    </>
  );
}

function FutureCard({ store, f, h, ignore }: { store: Store; f: Future; h: number; ignore: boolean }) {
  const hLabel = HORIZONS.find((x) => x.n === h)?.long ?? "";
  const { data } = store;
  const [all, setAll] = useState(false);
  const flow = flowRows(data, h, ignore);
  const n = Math.min(12, h);
  // sem "ver todos": os 6 de maior impacto (mensal pesa 6×), em ordem de data
  const impact = (m: Milestone) => (m.monthly ? m.amount * 6 : m.amount);
  const shown = all ? f.milestones : [...f.milestones].sort((a, b) => impact(b) - impact(a)).slice(0, 6).sort((a, b) => a.date.localeCompare(b.date));
  const endLabel = monthShort(f.end.month);
  return (
    <section class="card">
      <CardHead icon="trend" tone="brand" title="Futuro" sub="Projeção pelo que está cadastrado · fim de cada mês" />
      {ignore ? (
        <div class="fut-tiles">
          <div class={`fut-tile wide hl ${f.total.free < 0 ? "bad" : ""}`}>
            <span>Potencial de acúmulo · {hLabel} (renda − despesas)</span>
            <b class="num">{moneyShort(f.total.free)}</b>
            <small>≈ {moneyShort(Math.round(f.total.free / h))}/mês{f.total.income > 0 ? ` · ${Math.round((f.total.free / f.total.income) * 100)}% da renda` : ""} · o que dá para poupar ou investir mantendo as despesas atuais</small>
          </div>
          <div class={`fut-tile ${f.end.balance < 0 ? "bad" : ""}`}><span>Saldo previsto · {endLabel}</span><b class="num">{moneyShort(f.end.balance)}</b><small>saldo atual + acúmulo, sem investir</small></div>
          <div class={`fut-tile ${f.low.balance < 0 ? "bad" : ""}`}><span>Ponto mais baixo · {monthShort(f.low.month)}</span><b class="num">{moneyShort(f.low.balance)}</b></div>
          <div class="fut-tile"><span>Renda média · próx. {n} meses</span><b class="num">{moneyShort(f.avg.income)}/mês</b></div>
          <div class="fut-tile"><span>Despesas médias · próx. {n} meses</span><b class="num">{moneyShort(f.avg.cost)}/mês</b></div>
        </div>
      ) : (
        <div class="fut-tiles">
          <div class={`fut-tile ${f.end.balance < 0 ? "bad" : ""}`}><span>Saldo em contas · {endLabel}</span><b class="num">{moneyShort(f.end.balance)}</b></div>
          <div class="fut-tile"><span>Patrimônio financeiro · {endLabel}</span><b class="num">{moneyShort(f.end.wealth)}</b></div>
          <div class={`fut-tile ${f.low.balance < 0 ? "bad" : ""}`}><span>Ponto mais baixo · {monthShort(f.low.month)}</span><b class="num">{moneyShort(f.low.balance)}</b></div>
          <div class={`fut-tile ${f.total.free < 0 ? "bad" : ""}`}><span>Sobra livre · {hLabel}</span><b class="num">{moneyShort(f.total.free)}</b><small>depois de investir · ≈ {moneyShort(Math.round(f.total.free / h))}/mês</small></div>
        </div>
      )}
      <div class="sub-head"><span>{flow.length && flow[0].label ? "Receitas, despesas e saldo · por ano" : "Receitas, despesas e saldo · mês a mês"}</span></div>
      <FlowBalanceChart key={`${h}-${ignore}`} rows={flow} current={thisMonth()} />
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
        {shown.map((m, i) => <MilestoneRow key={i} m={m} ignore={ignore} />)}
      </ul>
      {f.after.length > 0 && <>
        <p class="ms-after-head">Logo depois deste período</p>
        <ul class="milestones after">{f.after.map((m, i) => <MilestoneRow key={i} m={m} ignore={ignore} />)}</ul>
      </>}
    </section>
  );
}

function MilestoneRow({ m, ignore }: { m: Milestone; ignore: boolean }) {
  const good = m.kind === "end" ? m.flow === "expense" : m.flow === "income";
  const what = m.kind === "end"
    ? (m.flow === "expense" ? `libera ${money(m.amount)}/mês` : `deixa de entrar ${money(m.amount)}/mês`)
    : m.kind === "start"
      ? (m.flow === "expense" ? `+${money(m.amount)}/mês de saída` : `+${money(m.amount)}/mês de entrada`)
      : `${m.flow === "expense" ? "−" : "+"}${money(m.amount)}`;
  return (
    <li class={`ms ${good ? "good" : "bad"} ${m.invest ? "inv" : ""}`}>
      <span class="ms-date num">{monthShort(m.date.slice(0, 7))}</span>
      <span class="ms-dot" aria-hidden="true" />
      <span class="ms-main"><span>{m.text}</span><small class="num">{what}{m.invest && <span class="pill ms-tag">{ignore ? "investimento · fora da conta" : "investimento"}</span>}</small></span>
    </li>
  );
}
