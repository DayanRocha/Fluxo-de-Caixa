-- ============================================================================
-- Fluxo de Caixa — Hortaliças e Despesas (Modo Pessoal — Sem Login)
-- Execute este script no SQL Editor do seu projeto Supabase.
-- Seguro para rodar mesmo se você já executou a versão anterior com login:
-- ele adapta as tabelas existentes sem apagar seus lançamentos.
--
-- ATENÇÃO DE SEGURANÇA:
-- Como não há login, qualquer pessoa com o link do app e a chave pública
-- consegue ler/editar os dados. Por ser uso pessoal, evite compartilhar o link.
-- ============================================================================

create extension if not exists pgcrypto;

-- ----------------------------------------------------------------------------
-- 1) Função genérica para atualizar updated_at automaticamente
-- ----------------------------------------------------------------------------
create or replace function public.handle_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ----------------------------------------------------------------------------
-- 2) Tabela de Lançamentos (Pedidos / Entradas e Despesas / Saídas)
-- ----------------------------------------------------------------------------
create table if not exists public.lancamentos (
  id text primary key default gen_random_uuid()::text,
  tipo text not null check (tipo in ('pedido', 'despesa')),
  data date not null,

  -- Campos usados quando tipo = 'pedido'
  empresa text,
  pedido_ref text,
  itens jsonb not null default '[]'::jsonb,
  total_macos integer not null default 0 check (total_macos >= 0),
  pago boolean not null default true,
  data_pagamento date,

  -- Campos usados quando tipo = 'despesa'
  titulo text,
  detalhe text,

  -- Valor total (positivo; o tipo indica entrada ou saída)
  valor numeric(12, 2) not null check (valor > 0),

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Caso a tabela tenha sido criada com a versão anterior (com user_id obrigatório),
-- torna user_id opcional para funcionar sem login.
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'lancamentos' and column_name = 'user_id'
  ) then
    alter table public.lancamentos alter column user_id drop not null;
    alter table public.lancamentos alter column user_id set default null;
  end if;

  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'lancamentos' and column_name = 'pago'
  ) then
    alter table public.lancamentos add column pago boolean not null default true;
  end if;

  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'lancamentos' and column_name = 'data_pagamento'
  ) then
    alter table public.lancamentos add column data_pagamento date;
  end if;
end $$;

create index if not exists idx_lancamentos_data
  on public.lancamentos (data desc);

create index if not exists idx_lancamentos_tipo
  on public.lancamentos (tipo);

create index if not exists idx_lancamentos_pago
  on public.lancamentos (pago, data desc);

drop trigger if exists trg_lancamentos_updated_at on public.lancamentos;
create trigger trg_lancamentos_updated_at
  before update on public.lancamentos
  for each row
  execute function public.handle_updated_at();

-- ----------------------------------------------------------------------------
-- 3) Tabela de Empresas (Clientes salvos)
-- ----------------------------------------------------------------------------
create table if not exists public.empresas (
  id uuid primary key default gen_random_uuid(),
  nome text not null check (char_length(trim(nome)) > 0),
  preco_padrao numeric(10, 2) check (preco_padrao is null or preco_padrao > 0),
  created_at timestamptz not null default now()
);

do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'empresas' and column_name = 'user_id'
  ) then
    alter table public.empresas alter column user_id drop not null;
    alter table public.empresas alter column user_id set default null;
  end if;

  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'empresas' and column_name = 'preco_padrao'
  ) then
    alter table public.empresas add column preco_padrao numeric(10, 2) check (preco_padrao is null or preco_padrao > 0);
  end if;
end $$;

drop index if exists idx_empresas_user_nome_unique;
create unique index if not exists idx_empresas_nome_unique
  on public.empresas (lower(trim(nome)));

-- ----------------------------------------------------------------------------
-- 4) Tabela de Configurações (registro único 'padrao', sem login)
-- ----------------------------------------------------------------------------
create table if not exists public.configuracoes_app (
  id text primary key default 'padrao',
  preco_padrao_maco numeric(10, 2) not null default 3.50 check (preco_padrao_maco > 0),
  updated_at timestamptz not null default now()
);

insert into public.configuracoes_app (id, preco_padrao_maco)
values ('padrao', 3.50)
on conflict (id) do nothing;

drop trigger if exists trg_configuracoes_app_updated_at on public.configuracoes_app;
create trigger trg_configuracoes_app_updated_at
  before update on public.configuracoes_app
  for each row
  execute function public.handle_updated_at();

-- ----------------------------------------------------------------------------
-- 5) Row Level Security (RLS) liberado para uso pessoal direto (sem login)
-- ----------------------------------------------------------------------------
alter table public.lancamentos enable row level security;
alter table public.empresas enable row level security;
alter table public.configuracoes_app enable row level security;

-- Remove políticas antigas com auth.uid() (se existirem)
drop policy if exists "lancamentos_select_own" on public.lancamentos;
drop policy if exists "lancamentos_insert_own" on public.lancamentos;
drop policy if exists "lancamentos_update_own" on public.lancamentos;
drop policy if exists "lancamentos_delete_own" on public.lancamentos;
drop policy if exists "lancamentos_pessoal_all" on public.lancamentos;

create policy "lancamentos_pessoal_all"
  on public.lancamentos
  for all
  to anon, authenticated
  using (true)
  with check (true);

drop policy if exists "empresas_select_own" on public.empresas;
drop policy if exists "empresas_insert_own" on public.empresas;
drop policy if exists "empresas_update_own" on public.empresas;
drop policy if exists "empresas_delete_own" on public.empresas;
drop policy if exists "empresas_pessoal_all" on public.empresas;

create policy "empresas_pessoal_all"
  on public.empresas
  for all
  to anon, authenticated
  using (true)
  with check (true);

drop policy if exists "configuracoes_app_pessoal_all" on public.configuracoes_app;

create policy "configuracoes_app_pessoal_all"
  on public.configuracoes_app
  for all
  to anon, authenticated
  using (true)
  with check (true);
