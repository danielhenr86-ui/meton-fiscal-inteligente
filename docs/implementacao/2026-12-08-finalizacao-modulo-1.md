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
