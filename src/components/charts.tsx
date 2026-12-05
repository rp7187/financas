import { useState } from "preact/hooks";
import { monthLong, monthShort } from "../dates";
import { money, moneyShort } from "../model";

/*
 * Gráficos em SVG puro. Receita/despesa usam --income/--expense (validadas nos temas claro e escuro,
 * inclusive daltonismo); saldo usa --line. Toque numa coluna mostra os valores na linha de detalhe.
 */

function niceMax(v: number): number {
  if (v <= 0) return 100;
  const p = 10 ** Math.floor(Math.log10(v));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
}

/** Barra com topo arredondado (4px) ancorada na base. */
const barPath = (x: number, w: number, base: number, h: number) => {
  if (h <= 0) return "";
  const r = Math.min(4, w / 2, h);
  return `M${x},${base}V${base - h + r}Q${x},${base - h} ${x + r},${base - h}H${x + w - r}Q${x + w},${base - h} ${x + w},${base - h + r}V${base}Z`;
};

export type NatureRow = { month: string; fixed: number; installment: number; variable: number; /** variáveis estimados ainda não lançados */ estimate: number; /** parte das variáveis que é gasto pontual (fora da média) */ outlier: number };
const NATURE_ORDER = ["fixed", "installment", "variable"] as const;
export const NATURE_LABEL = { fixed: "Fixas", installment: "Parceladas", variable: "Variáveis" } as const;
export type NatureFocus = "all" | (typeof NATURE_ORDER)[number];

/**
 * Evolução das despesas por natureza: colunas empilhadas por mês (fixas embaixo; 2px de respiro), real até o mês
 * atual e previsto depois (colunas mais claras). A estimativa de variáveis aparece hachurada no topo.
 * Com uma natureza em foco, mostra só ela (escala própria) e, nas variáveis, a linha da média usada nas previsões.
 */
export function NatureChart({ rows, current, focus = "all", avg }: { rows: NatureRow[]; current: string; focus?: NatureFocus; avg?: number }) {
  const [selRaw, setSel] = useState<number | null>(null);
  const sel = selRaw !== null && selRaw < rows.length ? selRaw : null;
  const W = 340, H = 150, left = 36, top = 12, bottom = 20, gap = 2;
  const keys = focus === "all" ? NATURE_ORDER : ([focus] as const);
  const withEst = keys.includes("variable" as never);
  const withOut = withEst && rows.some((r) => r.outlier > 0);
  const totals = rows.map((r) => keys.reduce((s, k) => s + r[k], 0) + (withEst ? r.estimate : 0));
  const showAvg = focus === "variable" && !!avg;
  const max = niceMax(Math.max(...totals, showAvg ? avg! : 0));
  const slot = (W - left) / rows.length;
  const bw = Math.min(30, slot - 10);
  const base = H - bottom;
  const scale = (base - top) / max;
  const s = sel !== null ? rows[sel] : null;
  const fut = (m: string) => m > current;
  const detail = (r: NatureRow) => {
    const parts = keys.map((k) => `${NATURE_LABEL[k].toLowerCase()} ${money(r[k])}${k === "variable" && r.outlier ? ` (${money(r.outlier)} pontuais)` : ""}`);
    if (withEst && r.estimate) parts.push(`+ ${money(r.estimate)} estimado`);
    return `${monthLong(r.month)}${fut(r.month) ? " (previsto)" : r.month === current ? " (em andamento)" : ""}: ${parts.join(" · ")}`;
  };
  const avgY = showAvg ? base - avg! * scale : 0;
  return (
    <figure class="chart">
      <div class="legend">
        {keys.map((k) => <span key={k}><i class={`sw ${k}`} />{NATURE_LABEL[k]}</span>)}
        {withOut && <span><i class="sw outlier" />Pontuais</span>}
        {withEst && <span><i class="sw variable hatch" />Estimativa</span>}
        {showAvg && <span><i class="sw dash" />Média nas previsões</span>}
      </div>
      <p class="chart-detail" aria-live="polite">
        {s ? detail(s) : <>Toque num mês para ver os valores.{rows.some((r) => fut(r.month)) ? " Colunas claras = previsão." : ""}</>}
      </p>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={rows.map(detail).join("; ")}>
        <defs>
          <pattern id="nat-hatch" patternUnits="userSpaceOnUse" width="5" height="5" patternTransform="rotate(45)">
            <rect width="5" height="5" style={{ fill: "var(--variable)", opacity: 0.25 }} />
            <rect width="2" height="5" style={{ fill: "var(--variable)" }} />
          </pattern>
        </defs>
        {[0, 0.5, 1].map((f) => (
          <g key={f}>
            <line x1={left} x2={W} y1={base - f * (base - top)} y2={base - f * (base - top)} class="grid" />
            <text x={left - 6} y={base - f * (base - top) + 3.5} class="tick" text-anchor="end">{moneyShort(max * f)}</text>
          </g>
        ))}
        {rows.map((r, i) => {
          const x = left + i * slot + (slot - bw) / 2;
          let y = base;
          const segs: { k: string; h: number }[] = keys.map((k) => ({ k: k as string, h: (k === "variable" ? r[k] - r.outlier : r[k]) * scale }));
          if (withEst) segs.push({ k: "outlier", h: r.outlier * scale });
          if (withEst) segs.push({ k: "est", h: r.estimate * scale });
          const vis = segs.filter((g) => g.h > 0.5);
          return (
            <g key={r.month} class={`hit ${fut(r.month) ? "future" : ""}`} onClick={() => setSel(sel === i ? null : i)}>
              <rect x={left + i * slot} y={0} width={slot} height={H} fill="transparent" />
              {vis.map((g, j) => {
                const last = j === vis.length - 1;
                const h = Math.max(1, g.h - (j > 0 ? gap : 0));
                const yTop = y - (j > 0 ? gap : 0) - h;
                const cls = g.k === "est" ? "bar est" : `bar ${g.k}`;
                const fill = g.k === "est" ? "url(#nat-hatch)" : undefined;
                const el = last
                  ? <path key={g.k} d={barPath(x, bw, yTop + h, h)} class={`${cls} ${sel === i ? "sel" : ""}`} fill={fill} />
                  : <rect key={g.k} x={x} y={yTop} width={bw} height={h} class={`${cls} ${sel === i ? "sel" : ""}`} fill={fill} />;
                y = yTop;
                return el;
              })}
              <text x={left + i * slot + slot / 2} y={H - 5} class={`tick ${r.month === current ? "now" : ""}`} text-anchor="middle">{monthShort(r.month).slice(0, 3)}</text>
            </g>
          );
        })}
        {showAvg && (
          <g class="avg-line">
            <line x1={left} x2={W} y1={avgY} y2={avgY} />
            <text x={W} y={avgY - 4} text-anchor="end">{moneyShort(avg!)}</text>
          </g>
        )}
      </svg>
    </figure>
  );
}

/** Linha do gráfico de fluxo: um mês ou, agrupado, um período (`label`, ex.: "2028"; `future` = previsto). */
export type FlowRow = { month: string; income: number; expense: number; balance: number; label?: string; future?: boolean };

/** Escala com ~3 marcas "redondas" cobrindo [lo, hi]. */
function niceRange(lo: number, hi: number): number[] {
  if (hi === lo) { hi = lo + 100_00; }
  const span = hi - lo;
  const raw = span / 3;
  const p = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => s >= raw) ?? 10 * p;
  const out: number[] = [];
  for (let v = Math.floor(lo / step) * step; v <= Math.ceil(hi / step) * step + 1e-6; v += step) out.push(v);
  return out;
}

/**
 * Fluxo do mês (receitas × despesas, barras) e saldo no fim do mês (linha), em dois painéis
 * alinhados pelo mesmo eixo de meses — sem eixo duplo. Toque num mês destaca a coluna nos dois.
 */
export function FlowBalanceChart({ rows, current }: { rows: FlowRow[]; current: string }) {
  // nenhum mês selecionado = visão do período todo; tocar num mês mostra ele, tocar de novo volta ao todo
  const [selRaw, setSel] = useState<number | null>(null);
  const sel = selRaw !== null && selRaw < rows.length ? selRaw : null;
  const toggle = (i: number) => setSel(sel === i ? null : i);
  const last = rows[rows.length - 1];
  const s = sel !== null ? rows[sel] : { month: "", income: rows.reduce((a, r) => a + r.income, 0), expense: rows.reduce((a, r) => a + r.expense, 0), balance: last.balance };
  const W = 340, left = 40, right = 8;
  const top1 = 28, h1 = 86, gapY = 42, h2 = 76, bottomPad = 20;
  const top2 = top1 + h1 + gapY;
  const H = top2 + h2 + bottomPad;
  const slot = (W - left - right) / rows.length;
  const cx = (i: number) => left + i * slot + slot / 2;
  const bw = Math.max(3, Math.min(14, (slot - 6) / 2 - 1));

  // painel 1: barras a partir de zero
  const max1 = niceMax(Math.max(...rows.flatMap((r) => [r.income, r.expense])));
  const base1 = top1 + h1;
  const y1 = (v: number) => (v / max1) * h1;
  // painel 2: saldo (escala própria, ajustada aos valores)
  const bal = rows.map((r) => r.balance);
  const ticks2 = niceRange(Math.min(...bal), Math.max(...bal)); // escala ajustada aos saldos (painel próprio, sem eixo duplo)
  const lo2 = ticks2[0], hi2 = ticks2[ticks2.length - 1];
  const Y2 = (v: number) => top2 + (1 - (v - lo2) / (hi2 - lo2 || 1)) * h2;
  const isFut = (r: FlowRow) => r.future ?? r.month > current;
  const nameOf = (r: FlowRow) => r.label ?? monthShort(r.month);
  const path = (from: number, to: number) => rows.slice(from, to + 1).map((r, k) => `${k ? "L" : "M"}${cx(from + k).toFixed(1)},${Y2(r.balance).toFixed(1)}`).join("");
  let lastPast = -1;
  rows.forEach((r, i) => { if (!isFut(r)) lastPast = i; });
  const past = lastPast >= 0 ? path(0, lastPast) : "";
  const future = lastPast < rows.length - 1 ? path(Math.max(0, lastPast), rows.length - 1) : "";
  const net = s.income - s.expense;

  return (
    <figure class="chart flow">
      <div class="flow-detail" aria-live="polite">
        <span class="fd-month">
          {sel === null
            ? <>Período todo · {nameOf(rows[0])} – {nameOf(last)}</>
            : <>{rows[sel].label ?? monthLong(s.month)}{isFut(rows[sel]) ? " · previsto" : s.month === current ? " · em andamento" : ""}</>}
          {sel !== null
            ? <button type="button" class="fd-close" onClick={() => setSel(null)}>ver período todo ✕</button>
            : <small class="fd-hint">toque num {rows[0].label ? "ano" : "mês"} para ver só ele</small>}
        </span>
        <div class="fd-grid">
          <span><i class="sw income" />Receitas<b class="num">{money(s.income)}</b></span>
          <span><i class="sw expense" />Despesas<b class="num">{money(s.expense)}</b></span>
          <span>Resultado<b class={`num ${net < 0 ? "expense" : "income"}`}>{net >= 0 ? "+" : "−"}{money(Math.abs(net))}</b></span>
          <span><i class="sw line" />{sel === null ? `Saldo no fim de ${nameOf(last)}` : "Saldo no fim"}<b class="num">{money(s.balance)}</b></span>
        </div>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} role="img"
        aria-label={rows.map((r) => `${nameOf(r)}: receitas ${money(r.income)}, despesas ${money(r.expense)}, saldo no fim ${money(r.balance)}`).join("; ")}>
        {/* coluna selecionada */}
        {sel !== null && <rect x={left + sel * slot + 1} y={top1 - 8} width={slot - 2} height={H - bottomPad - top1 + 8} rx={8} class="sel-band" />}

        {/* painel 1 */}
        <text x={4} y={top1 - 16} class="panel-title">Receitas × despesas</text>
        {[0, 0.5, 1].map((f) => (
          <g key={`a${f}`}>
            <line x1={left} x2={W - right} y1={base1 - f * h1} y2={base1 - f * h1} class="grid" />
            <text x={left - 6} y={base1 - f * h1 + 3.5} class="tick" text-anchor="end">{moneyShort(max1 * f)}</text>
          </g>
        ))}
        {rows.map((r, i) => (
          <g key={`b${r.month}`}>
            <path d={barPath(cx(i) - bw - 1, bw, base1, y1(r.income))} class={`bar income ${isFut(r) ? "future" : ""}`} />
            <path d={barPath(cx(i) + 1, bw, base1, y1(r.expense))} class={`bar expense ${isFut(r) ? "future" : ""}`} />
          </g>
        ))}

        {/* painel 2 */}
        <text x={4} y={top2 - 20} class="panel-title">Saldo no fim do {rows[0].label ? "ano" : "mês"}</text>
        {ticks2.map((t, i) => (
          <g key={`c${i}`}>
            <line x1={left} x2={W - right} y1={Y2(t)} y2={Y2(t)} class={t === 0 ? "zero" : "grid"} />
            <text x={left - 6} y={Y2(t) + 3.5} class="tick" text-anchor="end">{moneyShort(t)}</text>
          </g>
        ))}
        {past && <path d={past} class="line" />}
        {future && <path d={future} class="line future" />}
        {rows.map((r, i) => (
          <circle key={`p${r.month}`} cx={cx(i)} cy={Y2(r.balance)} r={i === sel ? 5.5 : 3.5} class={`pt ${isFut(r) ? "future" : ""} ${i === sel ? "sel" : ""}`} />
        ))}

        {/* eixo de meses + áreas de toque */}
        {rows.map((r, i) => (
          <g key={`x${r.month}`} class="hit" onClick={() => toggle(i)}>
            <rect x={left + i * slot} y={0} width={slot} height={H} fill="transparent" />
            {(rows.length <= 6 || i % 2 === (rows.length - 1) % 2) && (
              <text x={cx(i)} y={H - 5} class={`tick ${r.month === current ? "now" : ""} ${i === sel ? "selx" : ""}`} text-anchor="middle">{r.label ?? monthShort(r.month).slice(0, 3)}</text>
            )}
          </g>
        ))}
      </svg>
      <div class="legend flow-legend">
        <span><i class="sw income" />Receitas</span><span><i class="sw expense" />Despesas</span>
        <span><i class="sw line" />Saldo</span><span class="muted">claro/tracejado = previsto</span>
      </div>
    </figure>
  );
}
