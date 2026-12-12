# MetOn Fiscal Inteligente — status de finalização do Módulo 1

Data: 08/12/2026  
Branch: `feat/modulo-1-proposal-foundation`  
PR: #1 (rascunho, não mesclada)

## Entregas adicionais desta rodada

- RPC `public.save_proposal_composition(uuid,jsonb,boolean)` endurecida para rejeitar `NULL` e payloads que não sejam arrays antes de avaliar quantidade de itens.
- Migração `20261208005200_harden_proposal_composition_input.sql` aplicada ao Supabase de produção; versão registrada no histórico remoto como `20261208010051`.
- Novo componente `src/ProposalPrint.jsx` com documento de honorários formatado com identidade MetOn, contratante, serviços/competências, honorários, taxa de urgência e ressalvas sobre multas oficiais.
- A composição salva agora oferece a ação “Imprimir / salvar PDF”. O navegador abre a caixa de impressão, na qual o usuário pode selecionar “Salvar como PDF”.
- CSS de impressão A4, ocultando a interface do CRM e imprimindo somente a proposta.
- Check estático atualizado para verificar a presença de `ProposalPrint`.

## Validação técnica

- A definição efetiva da RPC foi consultada após a migração e contém a validação de tipo e nulidade.
- O histórico Supabase registra a nova migração.
- Advisor Supabase: verificações de segurança, performance e saúde concluídas; permanece o alerta de proteção contra senhas vazadas desativada.
- Build Preview do commit `3e7fd71a30900cece811269af8f4b6b04f338b85` concluído como READY; check Vercel no GitHub = success. O build passou pelo check estático e pelo Vite.

## Homologação isolada M1 — 08/12/2026

- Criado baseline de staging em `supabase/staging/20261208011000_m1_validation_baseline.sql`. É um esquema mínimo isolado para autenticação, organização, empresas e Módulo 1; não é um espelho completo dos módulos 2–4.
- Aplicadas no staging as migrações do Módulo 1, além dos ajustes de autenticação da sessão. Histórico remoto contém 11 migrações.
- Preview da branch configurado com variáveis exclusivas para `feat/modulo-1-proposal-foundation`: `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` e `VITE_M1_STAGING_MODE=true`. Variáveis globais e Production não foram alteradas.
- Aplicação em modo M1: navegação limitada a Empresas, Precificação de propostas, Compor proposta e Perfil; consultas de outros módulos desativadas nesse ambiente.
- Preview READY: `https://meton-fiscal-inteligente-ac5ozrmq8-daniel-henrique-da-silva.vercel.app` (commit `c5beb52`). Check Vercel = success.
- Teste transacional de composição passou: 1 item de R$ 123,45 + taxa fixa de urgência de R$ 25,00 = R$ 148,45; um item e um log de cálculo. A transação foi revertida.
- Teste negativo passou: payload `NULL` rejeitado com mensagem “A composição deve ser enviada como uma lista de itens”.
- Teste de autenticação passou: criação de sessão retornou true; consulta em requisição subsequente confirmou sessão ativa e primeiro membro como admin aprovado. Usuário sintético foi removido após o teste.
- Teste de política de Storage passou para inserção de metadados de um PDF em caminho org/proposta válido, dentro de transação revertida. Isso não substitui teste de upload real de bytes pelo cliente.
- Advisor do Supabase staging: segurança, performance e saúde completos; zero issues.
- Staging sem dados de teste persistentes: 1 organização; 0 empresas, tabelas de preço, propostas, documentos e usuários.

## Pendências que impedem considerar o módulo finalizado

1. O Supabase staging `bnegklmctpyihapennsh` está ativo, mas vazio. Não há Database Branching no plano atual. O Preview do Vercel ainda compartilha as variáveis do Supabase de produção; não fazer testes de escrita/upload nesse Preview.
2. O histórico remoto tem migrações antigas sem correspondência integral na pasta do repositório. Não executar replay automático ou `db push`.
3. Ainda não foi realizado teste E2E com sessão real, upload de PDF e geração do PDF final em navegador.
4. O PDF exportado usa a caixa de impressão do navegador; não é um arquivo PDF gerado diretamente pelo backend.
5. A leitura PDF.js cobre texto selecionável. OCR para documentos digitalizados permanece pendente.
6. A expiração em sete dias ainda é apenas metadado. A exclusão física automática no Storage não está implementada.
7. Multas e encargos oficiais permanecem fora do cálculo de honorários e precisam ser apurados separadamente.
8. Divisão de chunks configurada e validada: chunk principal 277,57 kB (gzip 79,45 kB), PDF.js 333,06 kB (gzip 98,09 kB), worker 1.375,84 kB. O aviso de chunk JS acima de 500 kB deixou de aparecer; o worker continua um asset grande, mas separado.

## Governança

- Nenhuma alteração foi mesclada na branch principal.
- Nenhuma publicação em produção da aplicação Vercel foi feita.
- O Supabase de produção recebeu somente a migração de endurecimento da RPC descrita acima.
- Módulos 2, 3 e 4 não foram alterados.


---

## Atualização de revisão técnica — 11/12/2026

Esta seção atualiza o estado das pendências acima; os registros históricos de 08/12 foram preservados.

### Homologação e segurança

- O staging evoluiu desde o baseline inicial e contém dados de validação. A revisão atual confirmou 22/22 chaves estrangeiras do schema público cobertas por índices adequados.
- Bucket `proposal-pdfs`: privado, limite de 10 MiB e MIME permitido exclusivamente `application/pdf`.
- Rotina de retenção: um único cron ativo, `expire-proposal-documents-daily`, às 03:15 UTC (00:15 em Brasília).
- Foram aplicadas as migrações `20261211202033_tighten_anonymous_and_session_table_privileges`, `20261211202207_harden_postgres_default_anon_privileges` e `20261211202228_restrict_trigger_function_execution`.
- Acesso direto de `anon` às tabelas do schema público foi revogado; acesso direto a `active_sessions` também foi revogado para `authenticated`. Registro e consulta de sessão continuam por RPC autenticada.
- Privilégios padrão do role `postgres` no schema `public` não concedem novos privilégios de tabelas, sequências ou execução de funções a `anon`.
- Funções usadas exclusivamente por triggers deixaram de ser executáveis como RPC por roles de aplicação. Teste transacional autenticado atualizou uma proposta e acionou os triggers com sucesso; a transação foi revertida.
- Simulação SQL com claims de sessão válidos: sessão ativa, membro e permissão de escrita confirmados; 6 propostas e 6 documentos visíveis no contexto de teste. Com session_id inválido: sessão, membership e escrita negados; zero propostas/documentos visíveis. São simulações de claims no banco, não testes HTTP com JWT emitido pelo Supabase Auth.

### Código e automação

- Workflow GitHub Actions `.github/workflows/build.yml` adicionado para executar `npm install` e `npm run build` em Node 22.
- A primeira execução falhou antes da instalação porque o repositório não possui lockfile e o workflow usava `npm ci`. O workflow foi corrigido para `npm install --no-audit --no-fund`; a execução posterior ainda precisa ser confirmada como concluída com sucesso.
- Arquivo da migração do verificador Vault foi alinhado ao nome registrado no histórico remoto: `20261209233105_20261209234500_expose_service_role_retention_secret_verifier.sql`.

### Pendências que continuam bloqueando aprovação final

1. E2E HTTP com JWT real emitido pelo Supabase Auth, incluindo upload real de bytes e resposta da Edge Function.
2. Teste controlado de falha no Storage, retentativa e recuperação da expiração. O fluxo foi revisado no código, mas não foi possível invocar a Edge Function pela ferramenta disponível nesta sessão.
3. Isolamento entre duas organizações em ambiente separado. O staging atual mantém restrição de organização única; ela não foi removida para simular multi-tenancy.
4. Auditoria completa de acessibilidade por navegação de teclado e leitor de tela.
5. Proteção contra senhas vazadas segue desativada por limitação do plano Free; nenhuma contratação foi feita.

### Governança atual

- Branch `feat/modulo-1-proposal-foundation`: 95 commits à frente de `main`, zero atrás na última comparação.
- PR #1 continua aberta em rascunho; sem merge.
- As correções de privilégios e migrações desta atualização foram aplicadas somente no Supabase staging.
- Nenhuma Edge Function, variável, migração ou dado de produção foi alterado nesta rodada.
- Não declarar M1 tecnicamente aprovado até que os testes HTTP, Storage/retry e multi-tenant sejam executados e aprovados.


---

## Atualização de revisão técnica — 12/12/2026

### CI e reprodutibilidade

- No commit `311dc713ce963dc6a3a7ed5bf789a1e9a4919941`, o workflow GitHub Actions executou com sucesso no evento `pull_request` (run 13). A execução de `push` concluiu as etapas de instalação e build com sucesso, restando apenas a finalização do job no momento da consulta.
- O repositório ainda não contém `package-lock.json`. O CI usa `npm install`, portanto o build está verde, mas a instalação ainda não é totalmente reproduzível. Gerar e versionar o lockfile e então mudar o CI para `npm ci`.

### Edge Function de upload — staging

- Revisado o fluxo de compensação após falhas. A função agora grava os metadados de retenção antes do upload no Storage. Assim, uma interrupção após a gravação do objeto deixa registro durável para a rotina de retenção.
- Na compensação, a função tenta remover primeiro o objeto do Storage. Só remove os metadados se a exclusão do objeto for concluída. Se a exclusão falhar, mantém os metadados e a proposta para permitir nova tentativa pela rotina agendada.
- A proposta recém-criada só é removida quando a limpeza do documento foi concluída.
- Alteração registrada no commit `311dc713ce963dc6a3a7ed5bf789a1e9a4919941` e implantada exclusivamente no Supabase staging. Edge Function `validate-and-upload-proposal-pdf`: versão 4, status ACTIVE, `verify_jwt=true`.
- A versão implantada foi consultada após o deploy e seu conteúdo corresponde ao arquivo do branch. Ainda não houve invocação HTTP autenticada nem teste de upload real nesta sessão.

### Estado atual do staging

- Projeto `bnegklmctpyihapennsh`: ACTIVE_HEALTHY, PostgreSQL 17.12.
- Histórico de migrações: 25 entradas, incluindo as três migrações de hardening de 11/12.
- Advisor: verificações de segurança, performance e saúde concluídas.
- Alertas atuais: proteção contra senhas vazadas desativada (warning; limitação do plano atual); `active_sessions` com RLS sem policy (intencional, acesso direto revogado); 13 índices sem uso observado (não remover em staging de baixo tráfego sem evidência).
- Funções antigas: `purge-expired-proposal-pdfs` permanece como endpoint descontinuado (HTTP 410); a função de expiração atual é `expire-proposal-documents`. Não foi removida nenhuma função nesta rodada.

### Governança e pendências

- Branch `feat/modulo-1-proposal-foundation`: 98 commits à frente de `main`, zero atrás na última comparação.
- PR #1 permanece aberta e em rascunho; sem revisões registradas e sem merge.
- Nenhuma alteração foi feita no Supabase de produção ou no projeto Vercel de produção.
- Permanecem pendentes para aprovação técnica: lockfile versionado; HTTP E2E com JWT real; upload real de bytes; teste controlado de falha/retentativa de Storage; isolamento multi-tenant em ambiente separado; auditoria de acessibilidade.
- A proteção Have I Been Pwned continua desativada no plano atual. Não foi contratado upgrade.
- M1 não está aprovado. Não iniciar M2 nem fazer merge/deploy em produção antes de fechar os testes pendentes e obter autorização explícita.


### Teste E2E assistido — preparação

- Criado `scripts/m1-e2e-upload.mjs`, um smoke test Node 22 sem dependências externas. O script bloqueia qualquer URL que não seja o projeto staging `bnegklmctpyihapennsh`.
- O script valida que uma chamada sem JWT recebe HTTP 401, autentica por senha usando credenciais fornecidas apenas no ambiente local, e envia um PDF real à Edge Function de staging.
- Dados demonstrativos disponíveis no staging:
  - Organização: `9a075a36-c237-4980-a6c8-1c6fdfa7d19d` (MetOn — Homologação).
  - Empresa demo: `8cf706d5-a944-4040-8527-cec3432b9725`, CNPJ `12.345.678/0001-95`.
  - Tabela de preços ativa: `5b026d55-78ec-447c-b562-e0f18e0145a7`.
- PDF de teste gerado: `m1-staging-smoke-test.pdf`. O teste cria uma proposta e um documento no staging, sujeitos à retenção de sete dias. Não usar credenciais de produção e não compartilhar senhas ou tokens no chat.
- Pré-requisito: o usuário de teste precisa ter membership autorizado na organização de homologação. Se não tiver, o teste deve parar; não contornar RLS nem atribuir permissões elevadas apenas para fazer o teste passar.
