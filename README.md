# Fluxo de Caixa — Hortaliças e Despesas (Web App / PWA)

Aplicativo web completo e responsivo construído a partir do arquivo original `Fluxo de Caixa.html` (mantido na pasta como referência/backup).

Funciona **diretamente no navegador**, **offline** e pode ser **instalado como aplicativo** no celular (Android/iOS) e no computador (Windows/Mac/Linux).

## Estrutura do projeto

```text
Fluxo-de-Caixa/
├── index.html              # Página principal do aplicativo web
├── manifest.webmanifest    # Configuração de instalação PWA (ícone, nome, cores, atalhos)
├── sw.js                   # Service Worker para funcionamento offline
├── css/
│   └── styles.css          # Estilos responsivos (desktop + barra inferior mobile)
├── js/
│   ├── app.js              # Controle de interface, eventos, PWA e backup
│   ├── formatters.js       # Datas locais, moeda BRL, escape HTML e validações
│   ├── storage.js          # Persistência no localStorage + backup/restauração JSON
│   └── reports.js          # Notas de pedido, fechamento por empresa, resumo, TXT, CSV e WhatsApp
├── icons/
│   ├── icon.svg
│   ├── icon-192.png
│   ├── icon-512.png
│   └── apple-touch-icon.png
└── Fluxo de Caixa.html     # Arquivo original preservado como backup
```

## Onde os dados são salvos

Os dados são salvos **diretamente no Supabase** (sem `localStorage`), nas tabelas:
- `public.lancamentos` (pedidos e despesas)
- `public.empresas` (empresas clientes salvas)
- `public.configuracoes_app` (preço padrão do maço, registro `'padrao'`)

## Funcionalidades incluídas

- **Entrada (Pedidos)**: cadastro de cliente com chips rápidos, sugestões automáticas de hortaliças, múltiplos itens, estimativa em tempo real e edição/exclusão.
- **Saída (Despesas)**: registro rápido com categorias sugeridas, edição e exclusão.
- **Lançamentos do Mês**: busca em tempo real (empresa, hortaliça, ref. ou despesa), filtros por tipo, tabela no desktop e cards no celular.
- **Fluxo do Mês**: cards de resumo (entradas, despesas, saldo, total de maços e ticket médio), balanço visual Entradas × Despesas, ranking visual por empresa, fechamento mensal por empresa, resumo geral do mês e exportação CSV.
- **Compartilhamento**: copiar texto, enviar direto pelo **WhatsApp**, compartilhar nativo (celular), baixar `.TXT` e imprimir/PDF.
- **Backup e Configurações**: preço padrão do maço editável, exportação e restauração de backup completo em `.JSON` (mesclando com os dados existentes).
- **App Web Instalável (PWA)**: funciona offline após o primeiro acesso e exibe o botão **Instalar App** em navegadores compatíveis.

## Como executar localmente

O projeto já está configurado com **Vite** e **Vercel CLI**:

```bash
npm run dev      # Inicia o servidor local com hot reload (porta 5173)
npm run build    # Gera a pasta dist/ otimizada para produção
npm run preview  # Visualiza a versão de produção localmente
```

Também é possível rodar com Python (`python -m http.server 8080`) ou extensão Live Server.

## Como publicar na Vercel

```bash
npx vercel login     # Faz login na sua conta Vercel (uma vez)
npm run deploy       # Deploy de teste (preview)
npm run deploy:prod  # Deploy final em produção (HTTPS)
```

Depois de publicado em HTTPS, basta abrir o link no celular e tocar em **Instalar App** (Android/Chrome) ou **Compartilhar → Adicionar à Tela de Início** (iPhone/Safari).

Outras opções gratuitas de hospedagem estática (usando a pasta `dist/` ou a raiz do projeto):
- **Netlify Drop**: https://app.netlify.com/drop
- **GitHub Pages** / **Cloudflare Pages**

## Como conectar ao Supabase (Banco de Dados na Nuvem)

1. No painel do seu projeto Supabase, abra **SQL Editor**, cole o conteúdo de `supabase/schema.sql` e clique em **Run**.
2. Em **Project Settings → API**, copie a **Project URL** e a chave pública (`anon` / `publishable` key). *(Nunca use a chave `service_role` no front-end.)*
3. Copie `.env.example` para `.env.local` e preencha:
   ```env
   VITE_SUPABASE_URL=https://SEU-PROJETO.supabase.co
   VITE_SUPABASE_ANON_KEY=sua-chave-publica
   ```
4. Na **Vercel**, adicione essas mesmas duas variáveis em *Settings → Environment Variables* antes de publicar.
5. O app conecta automaticamente (modo pessoal, **sem login**) e salva tudo diretamente no Supabase.
   > **Nota:** por não exigir login, evite compartilhar publicamente o link do app.
