import { DEFAULT_PRICE_MACO, arredondarMoeda, gerarId } from "./formatters.js";

// Mantém exatamente as mesmas chaves do HTML original para preservar dados já salvos
export const STORAGE_KEY = "fluxo_caixa_hortalicas_v9";
export const COMPANIES_KEY = "fluxo_caixa_empresas_salvas_v1";
export const SETTINGS_KEY = "fluxo_caixa_config_v1";

function lerJSONSeguro(chave, padrao) {
  try {
    const bruto = localStorage.getItem(chave);
    if (!bruto) return padrao;
    return JSON.parse(bruto);
  } catch {
    return padrao;
  }
}

export function normalizarLancamento(item) {
  if (!item || typeof item !== "object") return null;
  const tipo = item.tipo === "despesa" ? "despesa" : "pedido";
  const data = typeof item.data === "string" && /^\d{4}-\d{2}-\d{2}$/.test(item.data)
    ? item.data
    : null;
  if (!data) return null;

  if (tipo === "pedido") {
    const itens = Array.isArray(item.itens)
      ? item.itens
          .filter((it) => it && String(it.nome || "").trim())
          .map((it) => {
            const qtd = Number(it.qtd || 0);
            const preco = arredondarMoeda(it.preco);
            return {
              nome: String(it.nome).trim(),
              qtd,
              preco,
              subtotal: arredondarMoeda(qtd * preco)
            };
          })
          .filter((it) => it.qtd > 0 && it.preco > 0)
      : [];

    const totalMacos = itens.reduce((acc, it) => acc + it.qtd, 0);
    const totalCalculado = arredondarMoeda(
      itens.reduce((acc, it) => acc + it.subtotal, 0)
    );

    const pago = item.pago === false ? false : true;
    const dataPagamento =
      pago && typeof item.dataPagamento === "string" && /^\d{4}-\d{2}-\d{2}$/.test(item.dataPagamento)
        ? item.dataPagamento
        : pago
          ? data
          : null;

    return {
      id: item.id ? String(item.id) : gerarId(),
      tipo: "pedido",
      data,
      empresa: String(item.empresa || "Sem Empresa").trim(),
      pedidoRef: String(item.pedidoRef || "Pedido").trim() || "Pedido",
      itens,
      totalMacos: itens.length > 0 ? totalMacos : Number(item.totalMacos || 0),
      pago,
      dataPagamento,
      valor: itens.length > 0 ? totalCalculado : arredondarMoeda(item.valor)
    };
  }

  return {
    id: item.id ? String(item.id) : gerarId(),
    tipo: "despesa",
    data,
    titulo: String(item.titulo || "Despesa").trim(),
    detalhe: String(item.detalhe || "Despesa").trim() || "Despesa",
    valor: arredondarMoeda(item.valor)
  };
}

export function carregarLancamentos() {
  const bruto = lerJSONSeguro(STORAGE_KEY, []);
  if (!Array.isArray(bruto)) return [];
  return bruto.map(normalizarLancamento).filter(Boolean);
}

export function salvarLancamentos(lista) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(lista));
}

export function carregarEmpresas() {
  const lista = lerJSONSeguro(COMPANIES_KEY, []);
  if (!Array.isArray(lista)) return [];
  const vistas = new Set();
  const resultado = [];
  for (const emp of lista) {
    const limpo = String(emp || "").trim();
    if (!limpo) continue;
    const chave = limpo.toLowerCase();
    if (!vistas.has(chave)) {
      vistas.add(chave);
      resultado.push(limpo);
    }
  }
  return resultado.sort((a, b) => a.localeCompare(b, "pt-BR"));
}

export function salvarEmpresas(lista) {
  localStorage.setItem(COMPANIES_KEY, JSON.stringify(lista));
}

export function carregarConfiguracoes() {
  const bruto = lerJSONSeguro(SETTINGS_KEY, {});
  const preco = Number(bruto?.precoPadraoMaco);
  return {
    precoPadraoMaco: Number.isFinite(preco) && preco > 0 ? arredondarMoeda(preco) : DEFAULT_PRICE_MACO
  };
}

export function salvarConfiguracoes(config) {
  const limpo = {
    precoPadraoMaco:
      Number.isFinite(Number(config?.precoPadraoMaco)) && Number(config.precoPadraoMaco) > 0
        ? arredondarMoeda(config.precoPadraoMaco)
        : DEFAULT_PRICE_MACO
  };
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(limpo));
  return limpo;
}

export function criarPayloadBackup({ lancamentos, empresasSalvas, config }) {
  return {
    app: "fluxo-de-caixa-hortalicas",
    version: 1,
    exportedAt: new Date().toISOString(),
    data: {
      lancamentos,
      empresasSalvas,
      config
    }
  };
}

export function interpretarPayloadBackup(objeto) {
  if (!objeto || typeof objeto !== "object") {
    throw new Error("Arquivo de backup inválido.");
  }

  const raiz = objeto.data && typeof objeto.data === "object" ? objeto.data : objeto;
  const lancamentosRaw = Array.isArray(raiz.lancamentos) ? raiz.lancamentos : null;
  const empresasRaw = Array.isArray(raiz.empresasSalvas) ? raiz.empresasSalvas : [];
  const configRaw = raiz.config && typeof raiz.config === "object" ? raiz.config : null;

  if (!lancamentosRaw) {
    throw new Error("O arquivo não contém a lista de lançamentos.");
  }

  const lancamentos = lancamentosRaw.map(normalizarLancamento).filter(Boolean);
  const vistas = new Set();
  const empresasSalvas = [];
  for (const emp of empresasRaw) {
    const limpo = String(emp || "").trim();
    if (!limpo) continue;
    const chave = limpo.toLowerCase();
    if (!vistas.has(chave)) {
      vistas.add(chave);
      empresasSalvas.push(limpo);
    }
  }
  empresasSalvas.sort((a, b) => a.localeCompare(b, "pt-BR"));

  const config = configRaw
    ? {
        precoPadraoMaco:
          Number.isFinite(Number(configRaw.precoPadraoMaco)) && Number(configRaw.precoPadraoMaco) > 0
            ? arredondarMoeda(configRaw.precoPadraoMaco)
            : DEFAULT_PRICE_MACO
      }
    : null;

  return { lancamentos, empresasSalvas, config };
}
