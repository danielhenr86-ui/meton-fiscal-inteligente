# Snapshot pré-implantação — Fundação de propostas

Data da inspeção: 2026-12-07  
Projeto Supabase: `meton-fiscal-inteligente` (`zbyvordpkamtamedjtqp`)  
Banco: PostgreSQL 17.12.0.002  
Repositório: `danielhenr86-ui/meton-fiscal-inteligente`  
Branch de trabalho: `feat/modulo-1-proposal-foundation`  
Commit-base: `465f7ebb8af2bdbaa0befd3fc757fa294c770146`

## Escopo e ressalva do backup

Este arquivo registra um snapshot lógico de metadados do schema e a inspeção prévia. O branch GitHub preserva o código-fonte anterior à implementação. Não é um dump integral de dados PostgreSQL nem substitui o backup gerenciado/restaurável do Supabase. A migração planejada é aditiva: não altera nem apaga linhas das tabelas existentes.

## Estado dos dados no momento da inspeção

| Tabela | Linhas |
|---|---:|
| organizations | 1 |
| memberships | 2 |
| companies | 4 |
| documents | 2 |
| change_log | 1.747 |
| financial_history | 0 |
| tax_regime_assessments | 0 |

Nenhum conteúdo de cliente, e-mail, CPF/CNPJ, token ou sessão foi exportado para este arquivo.

## Modelo multiusuário existente

- `organizations`: organização do escritório.
- `memberships`: vínculo usuário-organização, com `approved` e papel.
- Enum `org_role`: `admin`, `analista`, `revisor`.
- `companies`: cadastro empresarial compartilhado; possui `org_id`, CNPJ único por organização e chave primária `id`.
- `profiles`: perfil individual.
- Funções de autorização já existentes: `private.is_member(uuid)`, `private.can_write(uuid)`, `private.has_org_role(uuid, public.org_role[])`.
- As funções de autorização consideram associação aprovada e sessão ativa.
- `companies`, `organizations`, `memberships`, `documents` e `change_log` já têm RLS habilitado.

## Políticas relevantes observadas

- Leitura por membros aprovados: `private.is_member(org_id)`.
- Escrita operacional: `private.can_write(org_id)` (admin e analista).
- Administração de papéis e exclusões administrativas: `private.has_org_role(org_id, ARRAY['admin'])`.
- Revisores possuem acesso de leitura nas tabelas empresariais e permissões pontuais em outros fluxos já existentes.

## Divergência de migrações detectada

- Histórico remoto Supabase: 40 migrações.
- Arquivos em `supabase/migrations` no branch main: 15.
- Há migrações remotas antigas sem arquivo correspondente no repositório e arquivos cujos timestamps não coincidem com a versão registrada no banco.
- Última versão remota observada: `20261203121405` (`create_legislative_impact_notifications`).
- Exemplos de divergência: arquivos `20261203021900`, `20261203022000`, `20261203023200`, `20261203023800`, `20261203023900`, `20261203024400` e versões remotas correspondentes distintas.
- Não reaplicar, renomear ou reescrever migrações históricas. A fundação de propostas será uma migração nova e incremental, com arquivo SQL versionado correspondente.

## Proteções para a migração nova

1. Não modificar as funções atuais de autenticação ou autorização.
2. Não modificar tabelas existentes, exceto adicionar a chave única composta `companies(id, org_id)` necessária para integridade referencial entre organizações.
3. Todas as tabelas novas terão `org_id`, RLS habilitado e grants explícitos apenas para `authenticated` (além de privilégios de serviço internos).
4. Preços serão administrados somente por `admin`; membros poderão consultar preços vigentes.
5. Propostas e itens serão criados/editados por `admin` e `analista`; `revisor` terá leitura.
6. Logs de cálculo serão somente leitura após inserção.
7. Nenhuma linha existente será migrada, alterada ou excluída.
