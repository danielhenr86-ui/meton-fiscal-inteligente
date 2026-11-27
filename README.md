# MetOn Fiscal Inteligente
CRM fiscal e contábil privado para carteira de clientes empresariais.

## Arquitetura
React + Vite + Supabase Auth/PostgreSQL/Storage + Vercel. Projeto separado da Meton Financeira.

## Banco de dados
Aplicar `database/0001_lovable_schema.sql` em um **projeto Supabase exclusivo**, revisar os controles em `database/0002_integrity.sql` e confirmar RLS antes de cadastrar informações reais.
A migração base foi recuperada do projeto Lovable original. Nenhum dado de cliente foi copiado: o banco original estava vazio.

## Desenvolvimento
`npm install`, `cp .env.example .env`, configure as duas variáveis `VITE_*` públicas do novo Supabase e execute `npm run dev`. Nunca coloque chaves `service_role` no frontend.
Para implantação, configure as mesmas variáveis na Vercel; GitHub permanece privado.

## Limites de compliance
Obrigações e fontes são um catálogo didático inicial. Regras não verificadas não produzem vencimentos definitivos. Notícias legislativas são cadastradas manualmente, até que existam integrações confiáveis com fontes oficiais. Dados reais exigem homologação de segurança e conferência normativa.
