> **Documento histórico de 27/11/2026, superado.** O Supabase está conectado e em produção, e o app evoluiu muito além do descrito aqui. Status atual: `README.md`.

# MetOn Fiscal Inteligente — situação da migração

Data de referência: 27/11/2026.

## Executado
- Repositório privado GitHub: danielhenr86-ui/meton-fiscal-inteligente
- Projeto Vercel: meton-fiscal-inteligente
- Compilação da interface React + Vite: READY
- URL: https://meton-fiscal-inteligente.vercel.app
- Estrutura SQL original recuperada do Lovable: database/0001_lovable_schema.sql
- Reforços de segurança e isolamento de organização: database/0002_integrity.sql
- Telas operacionais: painel, empresas, tarefas, obrigações, auditoria, certidões, legislação, documentos, regras, academia, relatórios e equipe.

## Pendente
- Seleção/confirmacão da organização Supabase proprietária do novo banco.
- Criação do projeto Supabase EXCLUSIVO (não usar o projeto da Meton Financeira).
- Aplicação das migrações 0001 e 0002 após projeto ACTIVE_HEALTHY.
- Configuração de VITE_SUPABASE_URL e VITE_SUPABASE_PUBLISHABLE_KEY na Vercel.
- Novo deploy com as variáveis válidas.
- Teste funcional real autenticado (criar conta, organização, empresa, tarefa, anexos, papéis).
- Testes cruzados de RLS e isolamento entre escritórios com usuários diferentes.
- Revisão jurídica/tributária das regras de vencimentos, dispensas e exceções.
- Configuração de monitoramento de alterações legislativas externas — ainda não existe coleta automática.

## Isolamento e dados
A origem Lovable não tinha empresas, tarefas ou organizações cadastradas no momento da inspeção. Nenhuma credencial ou dado de cliente foi transferido. O arquivo .env original não foi copiado para o GitHub.

## Aviso
Status READY do Vercel comprova que o build foi servido, não homologação funcional. Até a conexão do Supabase, a interface exibe tela de configuração pendente.
