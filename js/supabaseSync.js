import { DEFAULT_PRICE_MACO, arredondarMoeda } from "./formatters.js";
import { normalizarLancamento } from "./storage.js";
import { isSupabaseConfigured, supabase } from "./supabaseClient.js";

const CONFIG_ROW_ID = "padrao";

function exigirCliente() {
  if (!isSupabaseConfigured || !supabase) {
    throw new Error("Supabase não configurado. Preencha o arquivo .env.local.");
  }
  return supabase;
}

export function appToDbLancamento(item) {
  if (item.tipo === "pedido") {
    return {
      id: item.id,
      tipo: "pedido",
      data: item.data,
      empresa: item.empresa || "Sem Empresa",
      pedido_ref: item.pedidoRef || "Pedido",
      itens: Array.isArray(item.itens) ? item.itens : [],
      total_macos: Number(item.totalMacos || 0),
      pago: item.pago !== false,
      data_pagamento: item.pago === false ? null : (item.dataPagamento || item.data),
      titulo: null,
      detalhe: null,
      valor: arredondarMoeda(item.valor)
    };
  }

  return {
    id: item.id,
    tipo: "despesa",
    data: item.data,
    empresa: null,
    pedido_ref: null,
    itens: [],
    total_macos: 0,
    pago: true,
    data_pagamento: null,
    titulo: item.titulo || "Despesa",
    detalhe: item.detalhe || "Despesa",
    valor: arredondarMoeda(item.valor)
  };
}

export function dbToAppLancamento(row) {
  if (!row) return null;
  if (row.tipo === "pedido") {
    return normalizarLancamento({
      id: row.id,
      tipo: "pedido",
      data: row.data,
      empresa: row.empresa,
      pedidoRef: row.pedido_ref,
      itens: Array.isArray(row.itens) ? row.itens : [],
      totalMacos: Number(row.total_macos || 0),
      pago: row.pago === false ? false : true,
      dataPagamento: row.data_pagamento || null,
      valor: Number(row.valor || 0)
    });
  }

  return normalizarLancamento({
    id: row.id,
    tipo: "despesa",
    data: row.data,
    titulo: row.titulo,
    detalhe: row.detalhe,
    valor: Number(row.valor || 0)
  });
}

// ---------- Leitura e Sincronização Direta (Modo Pessoal, sem login) ----------

export async function buscarDadosDaNuvem() {
  const client = exigirCliente();

  const [resLanc, resEmp, resConf] = await Promise.all([
    client.from("lancamentos").select("*").order("data", { ascending: false }),
    client.from("empresas").select("nome, preco_padrao").order("nome", { ascending: true }),
    client
      .from("configuracoes_app")
      .select("preco_padrao_maco")
      .eq("id", CONFIG_ROW_ID)
      .maybeSingle()
  ]);

  if (resLanc.error) throw resLanc.error;
  if (resEmp.error) throw resEmp.error;
  if (resConf.error) throw resConf.error;

  const lancamentos = (resLanc.data || []).map(dbToAppLancamento).filter(Boolean);
  const empresasSalvas = [];
  const precosEmpresas = {};

  (resEmp.data || []).forEach((e) => {
    const nome = String(e.nome || "").trim();
    if (!nome) return;
    empresasSalvas.push(nome);
    const precoEmp = Number(e.preco_padrao);
    if (Number.isFinite(precoEmp) && precoEmp > 0) {
      precosEmpresas[nome.toLowerCase()] = arredondarMoeda(precoEmp);
    }
  });
  empresasSalvas.sort((a, b) => a.localeCompare(b, "pt-BR"));

  const preco = Number(resConf.data?.preco_padrao_maco);
  const config = {
    precoPadraoMaco:
      Number.isFinite(preco) && preco > 0 ? arredondarMoeda(preco) : DEFAULT_PRICE_MACO
  };

  return { lancamentos, empresasSalvas, precosEmpresas, config };
}

export async function upsertLancamentoNuvem(item) {
  const client = exigirCliente();
  const payload = appToDbLancamento(item);
  const { error } = await client.from("lancamentos").upsert(payload, { onConflict: "id" });
  if (error) throw error;
}

export async function deletarLancamentoNuvem(id) {
  const client = exigirCliente();
  const { error } = await client.from("lancamentos").delete().eq("id", id);
  if (error) throw error;
}

export async function deletarLancamentosMesNuvem(mesISO) {
  const client = exigirCliente();
  const [ano, mes] = mesISO.split("-").map(Number);
  const ultimoDia = new Date(ano, mes, 0).getDate();
  const inicio = `${mesISO}-01`;
  const fim = `${mesISO}-${String(ultimoDia).padStart(2, "0")}`;

  const { error } = await client
    .from("lancamentos")
    .delete()
    .gte("data", inicio)
    .lte("data", fim);
  if (error) throw error;
}

export async function deletarTodosLancamentosNuvem() {
  const client = exigirCliente();
  const { error } = await client.from("lancamentos").delete().not("id", "is", null);
  if (error) throw error;
}

export async function inserirEmpresaNuvem(nome) {
  const client = exigirCliente();
  const limpo = String(nome || "").trim();
  if (!limpo) return;

  const { error } = await client.from("empresas").insert({ nome: limpo });
  // Ignora erro de duplicidade (23505)
  if (error && error.code !== "23505") throw error;
}

export async function deletarEmpresaNuvem(nome) {
  const client = exigirCliente();
  const { error } = await client.from("empresas").delete().ilike("nome", nome);
  if (error) throw error;
}

export async function renomearEmpresaNuvem(nomeAntigo, nomeNovo) {
  const client = exigirCliente();
  const antigo = String(nomeAntigo || "").trim();
  const novo = String(nomeNovo || "").trim();
  if (!antigo || !novo) return;

  const { error: errEmp } = await client
    .from("empresas")
    .update({ nome: novo })
    .ilike("nome", antigo);
  if (errEmp) throw errEmp;

  const { error: errLanc } = await client
    .from("lancamentos")
    .update({ empresa: novo })
    .eq("tipo", "pedido")
    .ilike("empresa", antigo);
  if (errLanc) throw errLanc;
}

export async function atualizarPrecoEmpresaNuvem(nome, precoPadrao) {
  const client = exigirCliente();
  const limpo = String(nome || "").trim();
  if (!limpo) return;

  const valor =
    precoPadrao !== null &&
    precoPadrao !== undefined &&
    Number.isFinite(Number(precoPadrao)) &&
    Number(precoPadrao) > 0
      ? arredondarMoeda(precoPadrao)
      : null;

  const { error } = await client
    .from("empresas")
    .update({ preco_padrao: valor })
    .ilike("nome", limpo);
  if (error) throw error;
}

export async function salvarConfiguracoesNuvem(config) {
  const client = exigirCliente();
  const { error } = await client.from("configuracoes_app").upsert(
    {
      id: CONFIG_ROW_ID,
      preco_padrao_maco: arredondarMoeda(config.precoPadraoMaco)
    },
    { onConflict: "id" }
  );
  if (error) throw error;
}

export async function enviarDadosLocaisParaNuvem({ lancamentos, empresasSalvas, config }) {
  const client = exigirCliente();

  if (Array.isArray(lancamentos) && lancamentos.length > 0) {
    const rows = lancamentos.map((l) => appToDbLancamento(l));
    const chunkSize = 100;
    for (let i = 0; i < rows.length; i += chunkSize) {
      const lote = rows.slice(i, i + chunkSize);
      const { error } = await client.from("lancamentos").upsert(lote, { onConflict: "id" });
      if (error) throw error;
    }
  }

  if (Array.isArray(empresasSalvas) && empresasSalvas.length > 0) {
    for (const emp of empresasSalvas) {
      await inserirEmpresaNuvem(emp);
    }
  }

  if (config) {
    await salvarConfiguracoesNuvem(config);
  }
}
