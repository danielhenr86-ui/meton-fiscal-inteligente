# MetOn Fiscal Inteligente

CRM fiscal e contábil privado para carteira de clientes empresariais. Projeto separado da MetOn Financeira e do site institucional (metongestao.com.br).

## Stack

React 19 + Vite 7 (SPA sem roteador, navegação por estado), Supabase (Auth, PostgreSQL com RLS, Storage, Edge Functions em Deno), Vercel. PWA com service worker de shell. Dependências: `@supabase/supabase-js`, `lucide-react`, `pdfjs-dist` e `tesseract.js` (OCR de PDF no navegador; worker/core/idioma baixados do CDN jsDelivr em runtime).

## Módulos

Painel, Notificações e Chat interno; Empresas (com quadro societário e dossiê), Certidões, Honorários e serviços; Precificação e Compor proposta (módulo mais maduro: tabela versionada, cálculo auditável, PDF A4, validade de 10 dias); Pendências e agenda, Motor de obrigações, Obrigações, Consulta CNAE (IBGE ao vivo), Comparar regimes, Auditoria, Legislação (sync Simples/agenda RFB via edge functions), Documentos, Compliance documental, Regras fiscais; Academia, Painel gerencial (MRR, inadimplência, atrasos, entregas no prazo, honorário × esforço e reforma 2027 por cliente com exposição, inventário, simulação ilustrativa e checklist; exportações CSV/PDF); Equipe e Meu perfil.

Ressalva honesta: o catálogo de obrigações e as regras fiscais são estrutura didática não homologada — sem regra verificada, nenhum vencimento definitivo é gerado. Ver `docs/PLANO_DE_HOMOLOGACAO.md`.

## Como rodar

Node `>=20.19 <23` (ver `engines` no `package.json`).

```sh
npm ci
cp .env.example .env   # preencher VITE_SUPABASE_URL e VITE_SUPABASE_PUBLISHABLE_KEY
npm run dev
```

As duas variáveis `VITE_*` são públicas. Nunca coloque chave `service_role` ou segredo no frontend. `npm run build` roda `scripts/check.mjs` (varredura de segredos e convenções) antes do build.

## Banco de dados e ordem de aplicação

A reconstrução a partir do repositório segue esta ordem:

1. `database/0001` a `0010` (fundação; há números duplicados 0003×2 e 0004×2 — aplicar na ordem dos nomes, conferindo cada arquivo).
2. `supabase/migrations/` em ordem de timestamp. Inclui as migrations baseline reconstruídas no Bloco 2 (27/12/2026) dos objetos que existiam em produção sem arquivo no repo: quadro societário e campos de perfil, sessão única + bucket `avatars`, visibilidade de perfil, notificações de tarefa, avatar de colegas, trava de proposta, allowlist do bucket `documentos` e teto de expiração de PDF + extensões do cron.
3. Edge functions em `supabase/functions/` (5), com `verify_jwt` versionado em `supabase/config.toml`.

Limites conhecidos dessa reprodução:

- O histórico real de migrations aplicadas diverge dos arquivos (timestamps diferentes e migrations aplicadas sem arquivo cujos objetos já estão cobertos por `database/` ou pelas baselines). O inventário objeto a objeto foi feito em 27/12/2026; diff de corpo de função/policy presente nos dois lados ainda não foi fechado com `pg_dump --schema-only` contra banco reconstruído.
- `database/0010_single_office.sql` contradiz a migration de 12/12/2026 que permite múltiplas organizações; vale o estado final das migrations.
- A migration `20261227020000_retencao_pdf_rpc_e_cron.sql` está preparada e **não aplicada**: cria a RPC `verify_pdf_retention_secret` (inexistente em produção) e substitui o job de cron quebrado da expiração de PDFs. A ordem segura de aplicação está no cabeçalho do arquivo; exige segredo no Vault e redeploy da function com `verify_jwt = false`.
- Configuração de Auth (signup, redirects, MFA), backups/PITR e variáveis da Vercel vivem nos painéis, não no repo.

## Deploy e CI

Front na Vercel a partir do GitHub (repo privado), `npm ci` travado pelo `package-lock.json`, rewrite de SPA e headers de segurança (CSP etc.) no `vercel.json`. CI em `.github/workflows/build.yml`: push em `main`/`feat/m1-production-isolated-test` e PR para `main`. Edge functions e migrations são aplicadas no Supabase fora do deploy do front — migration nova só entra em produção com aprovação específica, preview do front antes de promover.

## Segurança

RLS por organização em todas as tabelas, buckets privados, só publishable key no front, `service_role` apenas via ambiente nas edge functions. `.gitignore` cobre certificados (`*.pem`, `*.p12`, `*.key` etc.) — certificado digital de cliente nunca entra no repositório. Links de compartilhamento de documento valem 4 horas e são registrados em `document_share_log` (Bloco 1, 27/12/2026).

## Limites de compliance

Obrigações e fontes são um catálogo didático inicial. Regras não verificadas não produzem vencimentos definitivos. Dados reais exigem homologação de segurança e conferência normativa.

## Documentos

- `docs/PLANO_DE_HOMOLOGACAO.md` — checklist de homologação.
- `docs/STATUS_DA_MIGRACAO.md` — histórico de 27/11/2026, superado; não usar como status atual.
