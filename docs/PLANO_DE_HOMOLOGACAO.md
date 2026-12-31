# Plano de homologação — MetOn Fiscal Inteligente

## Autenticação e LGPD
- Cadastro e confirmação de e-mail; recuperação de senha; logout.
- Dois usuários de duas organizações: verificar SELECT, INSERT, UPDATE, DELETE cruzados proibidos.
- Revisor não pode modificar empresa nem criar tarefa administrativa.
- Nunca expor service_role no frontend, repositório ou variáveis VITE.
- Documentos privados, URLs assinadas de curta duração, bucket não público.
- Proibir upload de certificados digitais, chaves privadas e senhas.

## Carteira e obrigações
- Validar dígitos de CNPJ, duplicidade por escritório, regime e vigência.
- Cadastrar cliente Simples, Lucro Presumido, Lucro Real e MEI.
- Confirmar que o porte não é inferido pelo regime.
- Gerar tarefa com prazo provisório e confirmar apenas com evidência oficial.
- Não tratar regras rascunho como legislação vigente.
- Editar regra verificada deve invalidar a verificação anterior.

## Auditoria e compliance
- Criar checklist; abrir divergência; registrar plano e revisão.
- Conferir mudança de status na trilha de auditoria.
- Certidões: alertas de vencimento e status cadastral não confundidos com consulta oficial.
- Relatório CSV com apenas registros do escritório autenticado.

## Publicação
- Compilação Vercel READY e recursos servidos com HTTP 200.
- Testar navegadores Chrome/Safari mobile e desktop.
- Verificar erros do console e telas vazias após login e logout.
- Backup e plano de restauração antes de cadastrar clientes reais.

## Acrescentado no Bloco 2 (27/12/2026)

- Propostas: compor a partir de PDF com OCR, PDF escaneado recusado, validade de 10 dias, histórico e trava de proposta emitida.
- Honorários: serviços, cobranças e mensagem de cobrança.
- Legislação: sync de notícias do Simples e agenda da Receita via edge functions; revisor não edita legislação (Bloco 1).
- Compartilhamento de documento: link de 4 horas registrado em `document_share_log`; revisor somente leitura não compartilha.
- CSP do `vercel.json`: exercitar login, consulta CNPJ nas duas telas, CNAE/IBGE, upload de PDF de proposta com OCR (CDN jsDelivr), avatar, download de documento, impressão A4 e PWA, conferindo violações no console.
- Retenção de PDF de proposta: após aplicar `20261227020000_retencao_pdf_rpc_e_cron.sql` e o redeploy com `verify_jwt = false`, testar chamada manual e o job das 03:00.
