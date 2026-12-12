# MetOn Fiscal Inteligente — Módulo 1, etapa 3: composição e leitura de PDF

Data: 2026-12-08  
Projeto Supabase: `zbyvordpkamtamedjtqp`  
Branch: `feat/modulo-1-proposal-foundation`

## Escopo entregue

A tela “Compor proposta” agora permite:
- Selecionar empresa cadastrada e tabela de preços vigente.
- Enviar PDF privado de até 10 MB.
- Extrair texto de PDFs digitais com PDF.js (limite de 200 páginas).
- Sugerir CNPJ, competências e tipos de declaração reconhecidos pela tabela de preços.
- Conferir o texto extraído e editar manualmente as declarações/competências.
- Recalcular e salvar a composição com base nos preços mantidos no banco.
- Aplicar a taxa fixa de urgência, quando selecionada.
- Consultar propostas recentes e reabrir seus documentos para nova leitura.\n- Reenviar o PDF ao mesmo rascunho se o upload falhar.\n- Reabrir e editar composições de propostas ainda em rascunho/revisão; cada novo salvamento gera outro registro de cálculo.\n- Bloquear início de proposta quando a tabela vigente não possui itens de preço.

A correspondência de CNPJ com empresa cadastrada é usada para sugerir/vincular a empresa. Se não houver correspondência, a proposta permanece vinculada à empresa selecionada e o usuário recebe um alerta.

## Validação de CNPJ — atualização 2026-12-09

O fluxo de criação de proposta foi alterado para executar a leitura do PDF e validar o CNPJ antes de inserir a proposta ou enviar bytes ao Storage.

- Exige exatamente um CNPJ identificável no texto extraído.
- Bloqueia PDF sem texto selecionável, sem CNPJ, com múltiplos CNPJs ou com CNPJ inválido.
- Compara o CNPJ normalizado com o CNPJ da empresa explicitamente selecionada; não troca automaticamente a empresa.
- Valida dígitos verificadores para CNPJ numérico e estrutura alfanumérica com dígitos verificadores.
- A rotina de reenvio de upload repete a mesma validação antes de enviar o arquivo.

**Limitação de segurança:** nesta entrega, a extração do CNPJ ocorre no navegador. A comparação é feita antes da criação da proposta e do upload no fluxo normal da aplicação, mas ainda não há validação independente do conteúdo binário do PDF no servidor nem política do Storage condicionada a uma confirmação server-side. Portanto, não declarar a proteção como inviolável contra chamadas diretas à API; a validação backend/Storage permanece pendente.

## Armazenamento e segurança

Bucket criado: `proposal-pdfs`.
- Privado (não público).
- Limite por arquivo: 10 MB.
- MIME permitido: `application/pdf`.
- Caminho: `org_id/proposal_id/uuid.pdf`.
- SELECT para membros da organização.
- INSERT e DELETE para perfis com permissão de escrita, somente em propostas em rascunho/revisão.
- Acesso de arquivo condicionado à existência da proposta e ao vínculo da organização.

Os metadados registram expiração em 7 dias. **A exclusão automática dos objetos expirados ainda não está implementada.** Até existir a rotina de limpeza, os arquivos podem permanecer no Storage além da data indicada; portanto, o requisito de retenção temporária ainda não está plenamente concluído.

## Cálculo e trilha de auditoria

Migração `20261208001943` cria `public.save_proposal_composition(uuid,jsonb,boolean)`:
- Executa como `SECURITY INVOKER`.
- Exige usuário autenticado e permissão de escrita na organização.
- Aceita somente propostas em rascunho/revisão.
- Valida código e competência.
- Busca o preço no banco, não confia em valores unitários enviados pelo navegador.
- Recria os itens da proposta, calcula subtotal e taxa de urgência e atualiza o total.
- Mantém multas oficiais como campo separado/não identificado.
- Grava snapshots de entrada e resultado em `proposal_calculation_logs`.

Teste transacional autenticado executado com preço de R$ 123,45 e urgência de R$ 25,00: retorno esperado de honorários de R$ 148,45 para um item. A transação foi revertida; nenhuma linha de teste permaneceu.

Migração `20261208002148` remove o índice duplicado detectado pelo Advisor, preservando o índice único criado pela constraint existente.

## Frontend

- Novo arquivo: `src/ProposalBuilder.jsx`.
- Integração em `src/App.jsx`, grupo “PROPOSTAS”.
- Estilos em `src/styles.css`.
- `scripts/check.mjs` agora verifica a presença da nova tela.
- `npm run build` executa os checks estáticos antes do Vite build.

## Limitações funcionais

- PDF.js extrai texto selecionável. PDF digitalizado como imagem exige OCR, que ainda não foi implementado.
- CNPJ, competências e declarações são sugestões heurísticas; datas no documento podem ser interpretadas como competências. A revisão humana é obrigatória.
- A detecção de declaração depende dos nomes/códigos cadastrados na tabela e de aliases conhecidos; casos não reconhecidos devem ser adicionados manualmente.
- Não foi possível testar com um PDF real da Receita Federal fornecido pelo usuário.
- Multas e encargos oficiais não são calculados nesta etapa.
- PDF final de proposta ainda não foi gerado.
- A rotina automática de exclusão após 7 dias ainda não existe.
- Não foi realizado E2E no navegador com sessão real e upload de arquivo.

## Ambiente e governança

- Mudanças limitadas ao Módulo 1.
- Módulos 2, 3 e 4 não foram alterados.
- Nenhuma publicação em produção.\n- As variáveis VITE_SUPABASE_URL e VITE_SUPABASE_PUBLISHABLE_KEY no Vercel têm alvo production, preview e development. Portanto, este Preview usa o mesmo backend Supabase de produção; não realizar testes de escrita/upload nele até existir um projeto Supabase de homologação isolado.
- PR #1 permanece em rascunho e não foi mesclada.
- O histórico remoto de migrações antigas continua divergente do repositório. Não executar replay ou `db push` automático antes de reconciliar o baseline.
- O aviso de segurança ainda presente no Supabase é a proteção contra senhas vazadas desativada, já existente antes desta etapa.
