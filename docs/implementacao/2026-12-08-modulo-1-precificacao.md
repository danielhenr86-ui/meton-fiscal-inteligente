# MetOn Fiscal Inteligente — Módulo 1, etapa 2: gestão da tabela de preços

Data: 2026-12-08  
Projeto Supabase: `zbyvordpkamtamedjtqp`  
Repositório: `danielhenr86-ui/meton-fiscal-inteligente`  
Branch: `feat/modulo-1-proposal-foundation`

## Escopo executado

Implementada a primeira interface operacional do Módulo 1, restrita à configuração comercial das propostas:
- Listagem de versões da tabela de preços por organização.
- Criação de rascunho inicial e de nova versão a partir da tabela anterior.
- Cópia dos itens de preço para a nova versão.
- Cadastro, edição e remoção de tipos de declaração em rascunhos.
- Definição de vigência e taxa fixa de urgência.
- Ativação da nova versão com arquivamento transacional da versão anterior.
- Consulta em modo leitura para analistas e revisores; edição exclusiva para administradores.

## Mudanças no banco

Migração aplicada e registrada no Supabase:
- `20261208000602` — `activate_pricing_table_atomically`.

A migração:
- Cria índice único por tabela e código interno de declaração.
- Cria `public.activate_pricing_table(uuid)` como função `SECURITY INVOKER`.
- Exige sessão autenticada e papel `admin` na organização.
- Arquiva a tabela vigente e ativa o rascunho na mesma transação.
- Revoga execução de `PUBLIC` e `anon`; concede execução a `authenticated`.

Verificações no banco:
- Índice único confirmado.
- `authenticated` pode executar a função; `anon` não pode.
- Contagens atuais: `pricing_tables=0`, `pricing_items=0`, `proposals=0`, `proposal_items=0`. Nenhum dado de teste foi persistido.

## Frontend

- Novo componente: `src/ProposalPricing.jsx`.
- Integrado à navegação como “Precificação de propostas”.
- Estilos adicionados ao `src/styles.css`.
- Verificação estática `scripts/check.mjs` ampliada para exigir a presença do módulo.

## Verificação de build

Vercel Preview para a branch `feat/modulo-1-proposal-foundation` ficou em estado `READY` no commit `ba9c1f866080eb33bc39857fddb5c63fdf2d91b8`.

Preview: https://meton-fiscal-inteligente-or46002rj-daniel-henrique-da-silva.vercel.app

O estado READY confirma o build/deploy de preview. Não equivale a teste E2E autenticado. Não foi executado teste manual no navegador com usuário real nem `npm run check` em ambiente local.

## Limitações mantidas

- O histórico de migrações remotas antigas continua divergente da pasta do repositório. Não executar `db push` ou replay automático antes de reconciliar o baseline.
- A PR permanece em rascunho e não foi mesclada.
- Nenhuma alteração foi publicada em produção pela Vercel.
- Ainda não foram implementados upload temporário de PDF, PDF.js/OCR, extração e revisão de declarações/competências, cálculo de proposta, multas oficiais, geração do PDF final ou rotina de expiração dos arquivos.
- Módulos 2, 3 e 4 não foram alterados.

## Próxima etapa técnica

Construir a tela de composição da proposta e o fluxo de upload/leitura do PDF, mantendo os valores extraídos editáveis e sujeitos à conferência do contador responsável.
