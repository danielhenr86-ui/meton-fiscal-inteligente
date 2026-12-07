# MetOn Fiscal Inteligente — Fundação do Módulo 1

Data: 2026-12-07  
Projeto Supabase: `zbyvordpkamtamedjtqp`  
Repositório: `danielhenr86-ui/meton-fiscal-inteligente`  
Branch: `feat/modulo-1-proposal-foundation`

## Escopo executado

Implementada somente a fundação de banco de dados do Módulo 1 (Simulador de Proposta): tabelas compartilhadas por `org_id`, políticas RLS por papel, estrutura versionada de preços, propostas, itens, metadados de documentos temporários e logs imutáveis de cálculo.

Não houve alterações de frontend, autenticação existente, módulos fiscais existentes, Storage buckets, deploy Vercel ou funcionalidades dos Módulos 2, 3 e 4.

## Migrações aplicadas no Supabase

| Versão | Migração |
|---|---|
| `20261207235426` | `create_proposal_pricing_foundation` |
| `20261207235445` | `tighten_proposal_foundation_grants` |
| `20261207235641` | `require_active_pricing_table_for_proposals` |

Arquivos SQL correspondentes estão em `supabase/migrations/` nesta branch.

## Tabelas criadas

- `pricing_tables`: versões de tabela comercial, vigência, taxa fixa de urgência e status.
- `pricing_items`: valor por tipo de declaração e competência.
- `proposals`: proposta vinculada a empresa existente e a uma versão ativa da tabela de preços.
- `proposal_items`: declaração/competência, honorários e multa oficial identificada separadamente.
- `proposal_documents`: metadados do PDF temporário, hash, tamanho, estado de extração e expiração.
- `proposal_calculation_logs`: fotografia imutável das entradas e resultados de cálculo.

A tabela `companies` foi preservada. Foi adicionada somente a chave única composta `(id, org_id)`, necessária para impedir referências cruzadas entre organizações.

## Regras de acesso

| Papel | Consultar | Editar preços | Criar propostas | Editar itens | Consultar logs |
|---|---:|---:|---:|---:|---:|
| admin | Sim | Sim | Sim | Sim | Sim |
| analista | Sim | Não | Sim | Sim | Sim |
| revisor | Sim | Não | Não | Não | Sim |

- RLS habilitado em todas as seis tabelas.
- Autorização baseada nas funções existentes `private.is_member`, `private.can_write` e `private.has_org_role`.
- Privilégios SQL explícitos; `anon` sem acesso e `authenticated` sem TRUNCATE.
- Logs de cálculo sem privilégios de UPDATE/DELETE para usuários autenticados.
- Tabelas de preços em rascunho podem ser editadas; versões ativas são imutáveis. Alterações comerciais futuras devem criar nova versão.
- Propostas exigem tabela de preços ativa.
- Itens, documentos e logs só podem ser incluídos enquanto a proposta estiver em rascunho ou revisão.

## Verificações realizadas

- RLS confirmado habilitado nas seis tabelas.
- `org_id` confirmado em todas as seis tabelas.
- Grants de `anon` e privilégios TRUNCATE de `authenticated` confirmados ausentes.
- Teste transacional de admin: criou tabela e item de preço, ativou a tabela; alterações posteriores foram bloqueadas.
- Teste transacional de analista: não conseguiu criar tabela de preços; conseguiu criar proposta, item e log.
- Teste transacional de revisor: conseguiu consultar os dados; não conseguiu criar proposta ou item.
- Testes executados em transações revertidas; nenhuma linha de teste permaneceu.
- Contagens pré-existentes preservadas: organizations 1, memberships 2, companies 4, documents 2, change_log 1.747.
- Supabase Security Advisor: único alerta retornado foi a proteção contra senhas comprometidas desativada, condição preexistente à migração. Não foi alterada nesta etapa.

## Limitações e pendências explícitas

1. O histórico remoto tem 43 migrações após esta implantação; a pasta do repositório contém 18 arquivos. Há migrações históricas anteriores sem arquivo no Git e divergências de timestamp em arquivos antigos. O histórico antigo não foi reescrito nem reaplicado, pois isso seria arriscado. Não executar `db push`/replay automático até reconciliar o baseline histórico.
2. O snapshot pré-implantação em `docs/backups/2026-12-07-pre-proposal-foundation-snapshot.md` é um registro de metadados/schema e contagens, não um dump integral restaurável de dados. O conector disponível não forneceu `pg_dump` nem backup restaurável sob demanda.
3. O bucket para PDF temporário, rotina de expiração/exclusão física, leitura PDF.js, OCR, telas, motor de preço e PDF final ainda não foram implementados.
4. Não houve deploy Vercel porque esta entrega altera somente o schema Supabase e arquivos de migração/documentação no branch.
5. Ainda não foi feito teste E2E com sessões reais de cada colaborador; os testes RLS simularam os papéis em transações revertidas com sessão ativa existente.

## Estado

Fundação SQL do Módulo 1 aplicada e validada por testes RLS transacionais. A interface e o fluxo de proposta ainda não estão disponíveis para uso operacional.
