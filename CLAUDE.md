# Finanças da família — regras do projeto

## Dados nos aparelhos: compatibilidade obrigatória

Os dados existem nos aparelhos (IndexedDB) e, na fase 2, também na nuvem (criptografados).
Nenhuma versão nova pode perder ou tornar ilegível o que já foi gravado.

- Nunca renomear o banco (`financas`), os stores (`records`, `meta`) nem a `keyPath` (`id`) em `src/db.ts`.
- Nunca remover nem mudar o significado de campos existentes dos registros (`src/model.ts`).
  Campos novos só como **opcionais**, com leitura tolerante. Tipos novos de registro (`t`) podem ser
  adicionados; `isRec` precisa continuar aceitando os antigos (o import de backups depende dele).
- Toda gravação passa por `store.put`/`store.del` (carimbam `updatedAt`). Excluir = marca `deleted`
  (nunca apagar fisicamente): a sincronização depende disso.
- IDs das categorias/conta padrão são fixos (`defaults.ts`) para não duplicar ao mesclar aparelhos.
- Mudança de estrutura = subir a versão em `indexedDB.open(DB_NAME, N)` e migrar em `onupgradeneeded`
  sem apagar registros.
- Antes de publicar mudança que toque em `db.ts`/`model.ts`/`engine.ts`: gravar dados com a versão
  publicada e abrir a versão nova no mesmo endereço/perfil, conferindo saldos e registros.

## Modelo (resumo)

- Valores em centavos (inteiros); datas `AAAA-MM-DD`, meses `AAAA-MM`.
- `rule` (recorrente mensal) não grava um registro por mês: os meses são calculados (`engine.ts`).
  Um `txn` com `ruleId` + `ruleMonth` confirma/ajusta aquele mês; excluído = mês pulado.
- `plan` (parcelado) grava uma `txn` por parcela (`planId`, `installment`). `every` (opcional) = meses entre
  parcelas (ausente = mensal); `dates` (opcional) = datas ajustadas à mão (ex.: reforços de obra).
- Transferência = `txn` com `type: "transfer"`, `accountId` → `toAccountId`; não entra em receitas/despesas.
- Cartão de crédito = conta `kind: "credit"`; fatura calculada por ciclo (`engine.ts`), paga por transferência com `billFor`.
  Saldo em caixa: compra no cartão conta como despesa no mês da compra, mas só sai do saldo das contas no pagamento da fatura.
- Conta/cartão padrão = `defaultPay: true` (opcional; no máximo uma, a anterior é desmarcada ao salvar): já vem
  escolhida em lançamento novo (a menos que o rascunho traga outra conta, ex.: duplicar).
- Imóvel (`property`) e veículo (`vehicle`): cadastros para somar custos; despesa/recorrente/parcelado
  guardam `propertyId` / `vehicleId` (opcionais). Versões antigas ignoram `t: "vehicle"` (o `isRec` filtra).
- "Excluir das estatísticas" = `noStats: true` (opcional) em lançamento/recorrente/parcelado: some do Painel,
  Relatórios e custos de imóvel/veículo (`statsItems`) e da média de variáveis, mas continua no saldo e na aba Mês.
- Análises (Painel/Relatórios) têm duas visões: "quando o dinheiro sai" (padrão, `cashItems`: compra no cartão conta
  no mês de vencimento da fatura; `monthKey`) e "quando comprei" (`statsItems`). Escolha fica no localStorage.
- Saúde financeira (`health.ts`, cartão no topo do Painel): investido, sobra livre (renda − custos − investimentos) e
  comprometido (fixas + parcelas, inclusive de investimento) no período do Painel, fôlego hoje
  (contas − faturas + investimentos de resgate rápido `LIQUID`) e ponto mais baixo do saldo nos próximos 12 meses;
  sempre na visão de caixa e com todas as contas. Metas em `TARGETS`.
- Estimativa de gastos variáveis (`variableAverage`, `d.variable`): média dos últimos meses fechados de despesas avulsas,
  sem os gastos pontuais (`isOutlier`: acima do limite `varLimit`, padrão R$ 1.000, ou `unusual: true` no lançamento —
  "Gasto extraordinário", opcional). Gastos pontuais do mês também não descontam da estimativa. Modo e valores ficam no
  registro `t: "prefs"` (id fixo `prefs`, sincroniza; versões antigas o ignoram): `varMode` auto/fixed/off, `varFixed`, `varLimit`.
  Tela `VariableSheet` (linha da estimativa no Mês, cartão Fixas × variáveis, Ajustes → Previsões).
- Análises → aba "Panorama" (`overview.ts`, `summary.tsx`): "Agora" (patrimônio financeiro = contas − faturas + investimentos
  líquidos; mês em curso; saúde do último mês fechado) e "Futuro" (saldo/patrimônio projetado 1–10 anos, marcos tirados de
  parcelados/recorrentes/lançamentos grandes); "Considerar investimentos" desligado por padrão; horizonte global (3m–10 anos) comanda a saúde prevista (`futureHealth`, "agora → previsto") e o futuro (gráfico de fluxo passado + previsto, `flowRows`) e simulação. "Gestão" = painel por período; Relatórios.
- Versão servida fora do github.io (teste local) sincroniza só para baixo (`sync.READ_ONLY`).
- Tags = `tags?: string[]` (opcional) em lançamento/recorrente/parcelado (texto livre; `allTags` lista as usadas).
  Busca da aba Mês e dos Relatórios encontra por tag; Relatórios têm filtro "Tags" ("" = sem tag).
- Investimento = conta `kind: "investment"` ou `"savings"`: fica fora do "disponível" (saldo total, previsto,
  simulação); aporte/resgate = transferência. Saldo vem do `valuation` (um por conta por mês, id fixo
  `val:<conta>:<mês>`) + movimentos depois dele; rendimento = saldo − saldo anterior − aportes líquidos.
  `valuation.balance` = saldo bruto; `net?` = líquido (após IR/taxas, opcional). `investNetAt`: bruto − desconto do
  último saldo com líquido. Rendimento sempre sobre o bruto; fôlego (saúde) usa o líquido.

## Fase 2: família + sincronização (`src/sync.ts`, `supabase/schema.sql`)

Supabase (plano gratuito) como depósito de registros criptografados no aparelho (AES-GCM 256, iv aleatório,
id como dado autenticado). A chave da família só existe nos aparelhos (meta `sync` no IndexedDB) e no link de
convite (`#familia=<id>.<chave>`, no fragmento da URL). Sem login: o aparelho manda uma "prova" derivada da
chave e o servidor guarda só o SHA-256 dela; as tabelas não são acessíveis pela chave pública, só as funções
`create_family` / `push_records` / `pull_records` / `delete_family`.

- Mescla por registro: vale o maior `updatedAt` (no servidor e no aparelho). Alterações locais ficam em
  meta `syncDirty` até o servidor confirmar. `rev` (sequência do servidor) permite buscar só o que mudou;
  1×/dia o aparelho refaz a busca completa.
- Ao entrar numa família, os dados da família prevalecem; o que só existe no aparelho é acrescentado.
- Mudança no schema do servidor: editar `supabase/schema.sql` mantendo-o reexecutável e avisar o usuário
  para rodá-lo no SQL Editor (não há acesso de administrador ao banco pelo app).

## Espaços (`src/spaces.ts`)
- Cada espaço = um banco IndexedDB próprio + sua própria família/chave na sync. **Casa = banco "financas"** (o de sempre; nunca renomear). Outros: "financas-<id>".
- Lista de espaços e espaço aberto ficam no localStorage do aparelho; trocar de espaço recarrega o app (db/sync são singletons).
- Convites: Casa `#familia=<id>.<chave>` (formato antigo); outros espaços `#espaco=<id>.<chave>.<nome b64url>` (versões antigas ignoram). `routeInvite` leva o convite ao espaço certo — nunca juntar dados de espaços diferentes.
- Ids gerados sem `crypto.randomUUID` no que roda no teste local (http não é contexto seguro no Safari).
- "Quem pagou": `paidBy` (opcional) em txn/rule/plan, só na Casa; nomes em `prefs.people`.

## Publicação

Push na `main` → GitHub Actions publica no GitHub Pages.
