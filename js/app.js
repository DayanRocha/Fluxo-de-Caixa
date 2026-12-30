import {
  DEFAULT_PRICE_MACO,
  ajustarDataParaMes,
  arredondarMoeda,
  escaparHTML,
  formatarDataBR,
  formatarMacos,
  formatarMesBR,
  formatarMoeda,
  gerarId,
  normalizarTexto,
  obterDataHojeLocalISO,
  obterMesAtualLocal,
  slugifyArquivo
} from "./formatters.js";
import {
  abrirWhatsAppComTexto,
  copiarTextoSeguro,
  dispararDownloadArquivo,
  gerarCSVDoMes,
  gerarTextoFechamentoEmpresa,
  gerarTextoNotaPedido,
  gerarTextoResumoFechamentoMes,
  obterFechamentosPorEmpresaMes
} from "./reports.js";
import { isSupabaseConfigured } from "./supabaseClient.js";
import {
  atualizarPrecoEmpresaNuvem,
  buscarDadosDaNuvem,
  deletarEmpresaNuvem,
  deletarLancamentoNuvem,
  deletarLancamentosMesNuvem,
  deletarTodosLancamentosNuvem,
  inserirEmpresaNuvem,
  renomearEmpresaNuvem,
  salvarConfiguracoesNuvem,
  upsertLancamentoNuvem
} from "./supabaseSync.js";

// Estado da aplicação (fonte única de verdade: Supabase — sem localStorage)
let lancamentos = [];
let empresasSalvas = [];
let precosEmpresas = {};
let config = { precoPadraoMaco: DEFAULT_PRICE_MACO };

let itensRascunho = [];
let itemRascunhoEditIndex = null;
let lancamentoEditandoId = null;
let entradaPago = true;
let filtroFluxo = "todos";
let empresaFiltroFluxo = "";
let filtroLancamentosMes = "todos";
let termoBusca = "";
let notaAtualPayload = null;
let toastTimer = null;
let deferredInstallPrompt = null;
let sincronizandoNuvem = false;
let ultimoSyncOkMs = 0;
let todosExpandidosMes = false;

// Acesso por código (perfis: Administrador e Usuário)
const ACESSOS = {
  admin: { codigo: "dayanerika123@", nome: "Administrador", icone: "🔑" },
  user: { codigo: "user@123", nome: "Usuário", icone: "👤" }
};
const SESSAO_ACESSO_KEY = "fluxo_caixa_perfil_acesso_v1";
let perfilAcesso = null;
let perfilSelecionadoLogin = "admin";

// Elementos principais
const elMonth = document.getElementById("selectedMonth");
const elEntradaData = document.getElementById("entradaData");
const elEntradaDataPagamento = document.getElementById("entradaDataPagamento");
const elEntradaEmpresa = document.getElementById("entradaEmpresa");
const elSaidaData = document.getElementById("saidaData");
const elSaidaDescricao = document.getElementById("saidaDescricao");
const elSaidaValor = document.getElementById("saidaValor");
const elItemNome = document.getElementById("itemNomeInput");
const elItemQtd = document.getElementById("itemQtdInput");
const elItemPreco = document.getElementById("itemPrecoInput");
const elBuscaLancamentos = document.getElementById("buscaLancamentos");
const elModalNota = document.getElementById("modalNota");
const elModalConfig = document.getElementById("modalConfig");
const elModalInstalar = document.getElementById("modalInstalar");
const elModalAReceber = document.getElementById("modalAReceber");
const elCardAReceber = document.getElementById("cardAReceber");
const elBtnExpandirTodosMes = document.getElementById("btnExpandirTodosMes");
const elToast = document.getElementById("toast");
const elStatusConexao = document.getElementById("statusConexao");
const elBtnAtualizarDados = document.getElementById("btnAtualizarDados");
const elBtnInstalarApp = document.getElementById("btnInstalarApp");
const elTelaLogin = document.getElementById("telaLogin");
const elAppShell = document.getElementById("appShell");
const elFormLogin = document.getElementById("formLogin");
const elLoginCodigo = document.getElementById("loginCodigo");
const elLoginErro = document.getElementById("loginErro");

// Datas iniciais locais (evita virada incorreta por fuso UTC)
const mesAtual = obterMesAtualLocal();
const dataHojeISO = obterDataHojeLocalISO();

elMonth.value = mesAtual;
elEntradaData.value = dataHojeISO;
elEntradaDataPagamento.value = dataHojeISO;
elSaidaData.value = dataHojeISO;
elItemPreco.value = config.precoPadraoMaco.toFixed(2);

function obterPrecoParaEmpresa(nomeEmpresa) {
  const chave = String(nomeEmpresa || "").trim().toLowerCase();
  const precoEmp = chave ? Number(precosEmpresas[chave]) : NaN;
  if (Number.isFinite(precoEmp) && precoEmp > 0) {
    return precoEmp;
  }
  return config.precoPadraoMaco;
}

function aplicarPrecoEmpresaNoInput(nomeEmpresa) {
  if (itemRascunhoEditIndex !== null) return;
  elItemPreco.value = obterPrecoParaEmpresa(nomeEmpresa).toFixed(2);
  atualizarPreviewItem();
}

function atualizarStatusPagamentoUI(pago) {
  entradaPago = Boolean(pago);
  document.getElementById("btnStatusPago").classList.toggle("active", entradaPago);
  document.getElementById("btnStatusPendente").classList.toggle("active", !entradaPago);
  document.getElementById("grupoDataPagamento").classList.toggle("hidden", !entradaPago);
  document.getElementById("hintStatusPagamento").textContent = entradaPago
    ? "Entra no saldo do caixa imediatamente"
    : "Fica como pedido a receber (não entra no caixa ainda)";
  if (entradaPago && !elEntradaDataPagamento.value) {
    elEntradaDataPagamento.value = elEntradaData.value || dataHojeISO;
  }
}

// Utilitários de UI
function mostrarToast(msg) {
  elToast.textContent = msg;
  elToast.classList.add("show");
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    elToast.classList.remove("show");
  }, 2600);
}

function atualizarStatusConexao() {
  const online = navigator.onLine;
  elStatusConexao.textContent = online ? "Online" : "Offline";
  elStatusConexao.classList.toggle("offline", !online);
  elStatusConexao.title = online
    ? "Conectado — os dados também funcionam offline"
    : "Sem internet — você pode continuar usando normalmente offline";
}

function ativarAba(nomeAba) {
  const abasValidas = ["entrada", "saida", "lancamentos-mes", "fluxo-mes"];
  let alvo = abasValidas.includes(nomeAba) ? nomeAba : "entrada";
  // O perfil Usuário tem acesso somente à tela Fluxo do Mês
  if (perfilAcesso && !ehAdmin()) {
    alvo = "fluxo-mes";
  }

  document.querySelectorAll(".tab-btn").forEach((btn) => {
    const ativo = btn.dataset.tab === alvo;
    btn.classList.toggle("active", ativo);
    btn.setAttribute("aria-selected", String(ativo));
  });

  document.querySelectorAll(".bottom-nav-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.tab === alvo);
  });

  document.querySelectorAll(".tab-panel").forEach((panel) => {
    panel.classList.toggle("active", panel.id === `tab-${alvo}`);
  });

  renderizarTudo();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

// Controle de acesso por perfil (Administrador x Usuário)
function ehAdmin() {
  return perfilAcesso === "admin";
}

function exigirAdmin() {
  if (ehAdmin()) return true;
  mostrarToast("Ação disponível apenas para o Administrador.");
  return false;
}

function esconderErroLogin() {
  elLoginErro.textContent = "";
  elLoginErro.classList.add("hidden");
}

function mostrarErroLogin(msg) {
  elLoginErro.textContent = msg;
  elLoginErro.classList.remove("hidden");
}

function selecionarPerfilLogin(perfil) {
  const alvo = ACESSOS[perfil] ? perfil : "admin";
  perfilSelecionadoLogin = alvo;
  document.querySelectorAll("[data-login-role]").forEach((btn) => {
    const ativo = btn.dataset.loginRole === alvo;
    btn.classList.toggle("active", ativo);
    btn.setAttribute("aria-checked", String(ativo));
  });
  esconderErroLogin();
}

// A sessão fica salva no dispositivo (localStorage) e só é encerrada pelo botão "Sair"
function salvarSessaoAcesso(perfil) {
  try {
    localStorage.setItem(SESSAO_ACESSO_KEY, perfil);
  } catch {
    // localStorage indisponível: segue apenas em memória
  }
}

function lerSessaoAcesso() {
  try {
    const salvo = localStorage.getItem(SESSAO_ACESSO_KEY);
    return salvo && ACESSOS[salvo] ? salvo : null;
  } catch {
    return null;
  }
}

function limparSessaoAcesso() {
  try {
    localStorage.removeItem(SESSAO_ACESSO_KEY);
  } catch {
    // ignora
  }
}

function aplicarPerfilAcesso(perfil) {
  perfilAcesso = ACESSOS[perfil] ? perfil : null;
  const admin = ehAdmin();
  document.body.classList.toggle("perfil-usuario", Boolean(perfilAcesso) && !admin);

  const info = ACESSOS[perfilAcesso] || null;
  const nomeEl = document.getElementById("nomePerfilUsuario");
  const iconeEl = document.getElementById("iconePerfilUsuario");
  if (nomeEl) nomeEl.textContent = info ? info.nome : "";
  if (iconeEl) iconeEl.textContent = info ? info.icone : "";

  document.querySelectorAll("[data-admin-only]").forEach((el) => {
    el.classList.toggle("hidden", !admin);
  });
}

function abrirAplicativo(perfil, mostrarBoasVindas = false) {
  aplicarPerfilAcesso(perfil);
  elTelaLogin.classList.add("hidden");
  elAppShell.classList.remove("hidden");
  renderizarEmpresasSalvas();
  if (ehAdmin()) {
    renderizarTudo();
  } else {
    // Usuário entra direto na tela Fluxo do Mês
    ativarAba("fluxo-mes");
  }
  if (mostrarBoasVindas && ACESSOS[perfil]) {
    mostrarToast(`Bem-vindo(a), ${ACESSOS[perfil].nome}!`);
  }
}

function bloquearAplicativo() {
  aplicarPerfilAcesso(null);
  [elModalNota, elModalConfig, elModalInstalar].forEach((modal) => {
    modal.classList.remove("open");
  });
  document.body.style.overflow = "";
  elAppShell.classList.add("hidden");
  elTelaLogin.classList.remove("hidden");
}

function abrirModal(modalEl) {
  modalEl.classList.add("open");
  document.body.style.overflow = "hidden";
}

function fecharModal(modalEl) {
  modalEl.classList.remove("open");
  if (
    !elModalNota.classList.contains("open") &&
    !elModalConfig.classList.contains("open") &&
    !elModalInstalar.classList.contains("open") &&
    !elModalAReceber.classList.contains("open")
  ) {
    document.body.style.overflow = "";
  }
}

// Helper: exige conexão online e banco configurado antes de gravar/apagar
async function executarOperacaoSupabase(fn, acaoTexto = "salvar") {
  if (!isSupabaseConfigured) {
    mostrarToast("Banco de dados não configurado.");
    return false;
  }
  if (!navigator.onLine) {
    mostrarToast("Sem internet. Conecte-se para salvar.");
    return false;
  }
  try {
    await fn();
    return true;
  } catch (err) {
    console.warn(`Falha ao ${acaoTexto} no banco de dados:`, err);
    mostrarToast(`Erro ao ${acaoTexto}: ${err?.message || "tente novamente"}`);
    return false;
  }
}

async function sincronizarDaNuvem(silencioso = false) {
  if (!isSupabaseConfigured || sincronizandoNuvem) return;
  sincronizandoNuvem = true;
  if (elBtnAtualizarDados) {
    elBtnAtualizarDados.disabled = true;
    elBtnAtualizarDados.classList.add("is-loading");
    elBtnAtualizarDados.textContent = "⏳ Carregando...";
  }

  try {
    const remoto = await buscarDadosDaNuvem();
    lancamentos = remoto.lancamentos;
    empresasSalvas = remoto.empresasSalvas;
    precosEmpresas = remoto.precosEmpresas || {};
    config = remoto.config;
    ultimoSyncOkMs = Date.now();

    aplicarPrecoEmpresaNoInput(elEntradaEmpresa.value);

    renderizarEmpresasSalvas();
    renderizarSugestoesHortalicas();
    renderizarTudo();
    atualizarEstatisticasModalConfig();

    if (!silencioso) {
      mostrarToast(`Dados atualizados! ${lancamentos.length} lançamento(s) carregado(s).`);
    }
  } catch (err) {
    console.warn("Erro ao carregar dados da nuvem:", err);
    const detalhe = err?.name === "AbortError"
      ? "tempo limite esgotado (conexão lenta)"
      : err?.message || "verifique a conexão";
    mostrarToast(`Não foi possível carregar os dados: ${detalhe}`);
  } finally {
    sincronizandoNuvem = false;
    if (elBtnAtualizarDados) {
      elBtnAtualizarDados.disabled = false;
      elBtnAtualizarDados.classList.remove("is-loading");
      elBtnAtualizarDados.textContent = "🔄 Atualizar";
    }
  }
}

// Empresas salvas e sugestões de hortaliças
async function adicionarEmpresaSalva(nome, silencioso = false) {
  const limpo = String(nome || "").trim();
  if (!limpo) {
    if (!silencioso) mostrarToast("Digite o nome da empresa para salvar.");
    return false;
  }
  const existe = empresasSalvas.some((e) => e.toLowerCase() === limpo.toLowerCase());
  if (existe) {
    if (!silencioso) mostrarToast(`"${limpo}" já está salva.`);
    return true;
  }

  const ok = await executarOperacaoSupabase(() => inserirEmpresaNuvem(limpo), "salvar empresa");
  if (!ok) return false;

  empresasSalvas.push(limpo);
  empresasSalvas.sort((a, b) => a.localeCompare(b, "pt-BR"));
  renderizarEmpresasSalvas();
  if (!silencioso) mostrarToast(`Empresa "${limpo}" salva no Supabase!`);
  return true;
}

async function removerEmpresaSalva(nome) {
  const ok = await executarOperacaoSupabase(() => deletarEmpresaNuvem(nome), "remover empresa");
  if (!ok) return;

  empresasSalvas = empresasSalvas.filter((e) => e !== nome);
  delete precosEmpresas[nome.toLowerCase()];
  renderizarEmpresasSalvas();
  renderizarPrecosEmpresasConfig();
  renderizarTudo();
  mostrarToast(`Empresa "${nome}" removida do Supabase.`);
}

async function renomearEmpresaSalva(nomeAntigo, nomeNovo) {
  const limpo = String(nomeNovo || "").trim();
  if (!limpo || limpo === nomeAntigo) return;

  const duplicada = empresasSalvas.some(
    (e) => e.toLowerCase() === limpo.toLowerCase() && e.toLowerCase() !== nomeAntigo.toLowerCase()
  );
  if (duplicada) {
    mostrarToast(`Já existe uma empresa salva chamada "${limpo}".`);
    return;
  }

  const ok = await executarOperacaoSupabase(
    () => renomearEmpresaNuvem(nomeAntigo, limpo),
    "renomear empresa"
  );
  if (!ok) return;

  empresasSalvas = empresasSalvas
    .map((e) => (e === nomeAntigo ? limpo : e))
    .sort((a, b) => a.localeCompare(b, "pt-BR"));

  if (Object.prototype.hasOwnProperty.call(precosEmpresas, nomeAntigo.toLowerCase())) {
    precosEmpresas[limpo.toLowerCase()] = precosEmpresas[nomeAntigo.toLowerCase()];
    delete precosEmpresas[nomeAntigo.toLowerCase()];
  }

  lancamentos = lancamentos.map((l) =>
    l.tipo === "pedido" && String(l.empresa || "").toLowerCase() === nomeAntigo.toLowerCase()
      ? { ...l, empresa: limpo }
      : l
  );

  if (elEntradaEmpresa.value.trim().toLowerCase() === nomeAntigo.toLowerCase()) {
    elEntradaEmpresa.value = limpo;
  }

  renderizarEmpresasSalvas();
  renderizarTudo();
  mostrarToast(`Empresa alterada para "${limpo}"!`);
}

function alternarDropdownEmpresas(forcarEstado) {
  const btn = document.getElementById("btnToggleEmpresasSalvas");
  const painel = document.getElementById("painelEmpresasSalvas");
  if (!btn || !painel) return;

  const abrir = typeof forcarEstado === "boolean"
    ? forcarEstado
    : painel.classList.contains("hidden");

  painel.classList.toggle("hidden", !abrir);
  btn.setAttribute("aria-expanded", String(abrir));
}

function renderizarEmpresasSalvas() {
  const datalist = document.getElementById("listaEmpresasSalvas");
  const listaDropdown = document.getElementById("listaEmpresasDropdown");
  const textoToggle = document.getElementById("textoToggleEmpresas");

  datalist.innerHTML = empresasSalvas
    .map((emp) => `<option value="${escaparHTML(emp)}"></option>`)
    .join("");

  if (textoToggle) {
    textoToggle.textContent = `🏢 Empresas salvas (${empresasSalvas.length})`;
  }

  if (!listaDropdown) return;

  if (empresasSalvas.length === 0) {
    listaDropdown.innerHTML = `<div class="helper-note" style="padding: 12px 14px; text-align: center;">Nenhuma empresa salva ainda.</div>`;
    return;
  }

  listaDropdown.innerHTML = empresasSalvas
    .map((emp, idx) => {
      const acoesAdmin = ehAdmin()
        ? `
        <div class="company-dropdown-actions">
          <button type="button" class="btn-edit-sm" data-action="editar-empresa" data-index="${idx}" aria-label="Editar nome de ${escaparHTML(emp)}">✏️ Editar</button>
          <button type="button" class="btn-danger-sm" data-action="remover-empresa" data-index="${idx}" aria-label="Excluir ${escaparHTML(emp)}">🗑️ Excluir</button>
        </div>`
        : "";
      return `
      <div class="company-dropdown-item">
        <button type="button" class="company-dropdown-select" data-action="selecionar-empresa" data-index="${idx}" title="Selecionar ${escaparHTML(emp)}">
          ${escaparHTML(emp)}
        </button>${acoesAdmin}
      </div>
    `;
    })
    .join("");
}

function renderizarSugestoesHortalicas() {
  const datalist = document.getElementById("listaHortalicasSugeridas");
  const padroes = [
    "Alface crespa",
    "Alface americana",
    "Alface roxa",
    "Rúcula",
    "Couve",
    "Cheiro-verde",
    "Salsa",
    "Cebolinha",
    "Coentro",
    "Agrião",
    "Espinafre",
    "Almeirão",
    "Manjericão",
    "Alecrim",
    "Hortelã"
  ];
  const vistas = new Set();
  const nomes = [];

  lancamentos.forEach((l) => {
    if (l.tipo === "pedido" && Array.isArray(l.itens)) {
      l.itens.forEach((it) => {
        const limpo = String(it.nome || "").trim();
        const chave = normalizarTexto(limpo);
        if (limpo && !vistas.has(chave)) {
          vistas.add(chave);
          nomes.push(limpo);
        }
      });
    }
  });

  padroes.forEach((nome) => {
    const chave = normalizarTexto(nome);
    if (!vistas.has(chave)) {
      vistas.add(chave);
      nomes.push(nome);
    }
  });

  nomes.sort((a, b) => a.localeCompare(b, "pt-BR"));
  datalist.innerHTML = nomes.map((n) => `<option value="${escaparHTML(n)}"></option>`).join("");
}

// Rascunho de itens do pedido
function atualizarPreviewItem() {
  const qtd = parseFloat(elItemQtd.value) || 0;
  const preco = parseFloat(elItemPreco.value) || 0;
  document.getElementById("itemSubtotalPreview").textContent = formatarMoeda(qtd * preco);
}

function limparCamposItemInput(manterPrecoPadrao = true) {
  elItemNome.value = "";
  elItemQtd.value = "";
  if (manterPrecoPadrao) {
    elItemPreco.value = obterPrecoParaEmpresa(elEntradaEmpresa.value).toFixed(2);
  }
  itemRascunhoEditIndex = null;
  document.getElementById("btnSalvarItemRascunho").textContent = "+ Lançar item";
  document.getElementById("btnCancelarItemEdit").classList.add("hidden");
  atualizarPreviewItem();
}

function calcularEstimativaPedido() {
  const totalMacos = itensRascunho.reduce((acc, i) => acc + Number(i.qtd || 0), 0);
  const totalEstimado = arredondarMoeda(
    itensRascunho.reduce((acc, i) => acc + Number(i.subtotal || 0), 0)
  );

  document.getElementById("estimativaValor").textContent = formatarMoeda(totalEstimado);
  document.getElementById("estimativaDetalhe").textContent =
    `${itensRascunho.length} ${itensRascunho.length === 1 ? "item" : "itens"} • ${formatarMacos(totalMacos)}`;

  return { totalMacos, totalEstimado };
}

function renderizarItensRascunho() {
  const container = document.getElementById("listaItensRascunho");
  document.getElementById("contadorItensRascunho").textContent =
    `${itensRascunho.length} ${itensRascunho.length === 1 ? "item na lista" : "itens na lista"}`;

  if (itensRascunho.length === 0) {
    container.innerHTML = `<div class="helper-note" style="padding: 6px 2px;">Nenhum item lançado ainda. Preencha acima e clique em <strong>+ Lançar item</strong>.</div>`;
    calcularEstimativaPedido();
    return;
  }

  container.innerHTML = itensRascunho
    .map(
      (it, idx) => `
      <div class="draft-item-card">
        <div class="draft-item-info">
          <strong>${escaparHTML(it.nome)}</strong>
          <span class="draft-item-sub">${formatarMacos(it.qtd)} × ${formatarMoeda(it.preco)}</span>
        </div>
        <div class="draft-item-right">
          <span class="draft-item-total">${formatarMoeda(it.subtotal)}</span>
          <button type="button" class="btn-edit-sm" data-action="editar-item-rascunho" data-index="${idx}">Editar</button>
          <button type="button" class="btn-danger-sm" data-action="excluir-item-rascunho" data-index="${idx}">Excluir</button>
        </div>
      </div>
    `
    )
    .join("");

  calcularEstimativaPedido();
}

function adicionarOuAtualizarItemRascunho() {
  const nome = elItemNome.value.trim();
  const qtd = parseFloat(elItemQtd.value) || 0;
  const preco = arredondarMoeda(parseFloat(elItemPreco.value) || 0);

  if (!nome) {
    mostrarToast("Informe o nome da hortaliça/venda.");
    elItemNome.focus();
    return;
  }
  if (qtd <= 0) {
    mostrarToast("Informe uma quantidade maior que zero.");
    elItemQtd.focus();
    return;
  }
  if (preco <= 0) {
    mostrarToast("Informe um preço maior que zero.");
    elItemPreco.focus();
    return;
  }

  const novoItem = {
    nome,
    qtd,
    preco,
    subtotal: arredondarMoeda(qtd * preco)
  };

  if (itemRascunhoEditIndex !== null && itensRascunho[itemRascunhoEditIndex]) {
    itensRascunho[itemRascunhoEditIndex] = novoItem;
    mostrarToast("Item atualizado na estimativa!");
  } else {
    itensRascunho.push(novoItem);
    mostrarToast("Item lançado! Campos limpos para o próximo.");
  }

  renderizarItensRascunho();
  limparCamposItemInput(true);
  elItemNome.focus();
}

// Reset de formulários
function resetarFormularioEntrada(dataMantida) {
  document.getElementById("formEntrada").reset();
  elEntradaData.value = dataMantida;
  elEntradaDataPagamento.value = dataMantida;
  atualizarStatusPagamentoUI(true);
  itensRascunho = [];
  lancamentoEditandoId = null;
  document.getElementById("tituloFormEntrada").textContent = "Nova Entrada (Tipo: Pedido)";
  document.getElementById("btnSubmitEntrada").textContent = "+ Registrar Entrada (Pedido)";
  document.getElementById("btnCancelarEdicaoLancamento").classList.add("hidden");
  document.getElementById("bannerEditandoEntrada").classList.add("hidden");
  limparCamposItemInput(true);
  renderizarItensRascunho();
}

function resetarFormularioSaida(dataMantida) {
  document.getElementById("formSaida").reset();
  elSaidaData.value = dataMantida;
  lancamentoEditandoId = null;
  document.getElementById("tituloFormSaida").textContent = "Nova Saída (Despesa)";
  document.getElementById("btnSubmitSaida").textContent = "- Registrar Despesa";
  document.getElementById("btnCancelarEdicaoSaida").classList.add("hidden");
  document.getElementById("bannerEditandoSaida").classList.add("hidden");
}

// Ações em lançamentos
function editarLancamento(id) {
  const item = lancamentos.find((i) => i.id === id);
  if (!item) return;

  lancamentoEditandoId = item.id;

  if (item.tipo === "pedido") {
    ativarAba("entrada");
    elEntradaData.value = item.data || dataHojeISO;
    elEntradaEmpresa.value = item.empresa || "";
    const isPago = item.pago !== false;
    elEntradaDataPagamento.value = isPago ? (item.dataPagamento || item.data || dataHojeISO) : (item.data || dataHojeISO);
    atualizarStatusPagamentoUI(isPago);

    itensRascunho = Array.isArray(item.itens)
      ? item.itens.map((it) => {
          const qtd = Number(it.qtd);
          const preco = arredondarMoeda(it.preco);
          return {
            nome: it.nome,
            qtd,
            preco,
            subtotal: arredondarMoeda(qtd * preco)
          };
        })
      : [];

    document.getElementById("tituloFormEntrada").textContent = "Editando Entrada (Pedido)";
    document.getElementById("btnSubmitEntrada").textContent = "Salvar Alterações do Pedido";
    document.getElementById("btnCancelarEdicaoLancamento").classList.remove("hidden");
    document.getElementById("bannerEditandoEntrada").classList.remove("hidden");
    limparCamposItemInput(true);
    renderizarItensRascunho();
  } else {
    ativarAba("saida");
    elSaidaData.value = item.data || dataHojeISO;
    elSaidaDescricao.value = item.titulo || "";
    elSaidaValor.value = Number(item.valor || 0).toFixed(2);

    document.getElementById("tituloFormSaida").textContent = "Editando Saída (Despesa)";
    document.getElementById("btnSubmitSaida").textContent = "Salvar Alterações da Despesa";
    document.getElementById("btnCancelarEdicaoSaida").classList.remove("hidden");
    document.getElementById("bannerEditandoSaida").classList.remove("hidden");
  }
}

async function excluirLancamento(id) {
  const item = lancamentos.find((i) => i.id === id);
  if (!item) return;

  const desc = item.tipo === "pedido"
    ? `o pedido de "${item.empresa}" (${formatarMoeda(item.valor)})`
    : `a despesa "${item.titulo}" (${formatarMoeda(item.valor)})`;

  if (!confirm(`Deseja realmente excluir ${desc}?`)) return;

  const ok = await executarOperacaoSupabase(() => deletarLancamentoNuvem(id), "excluir lançamento");
  if (!ok) return;

  if (lancamentoEditandoId === id) {
    resetarFormularioEntrada(elEntradaData.value || dataHojeISO);
    resetarFormularioSaida(elSaidaData.value || dataHojeISO);
  }

  lancamentos = lancamentos.filter((i) => i.id !== id);
  renderizarSugestoesHortalicas();
  renderizarTudo();
  mostrarToast("Lançamento excluído do Supabase.");
}

async function alternarPagamentoPedido(id) {
  const item = lancamentos.find((i) => i.id === id && i.tipo === "pedido");
  if (!item) return;

  const novoPago = item.pago === false;
  const atualizado = {
    ...item,
    pago: novoPago,
    dataPagamento: novoPago ? obterDataHojeLocalISO() : null
  };

  const ok = await executarOperacaoSupabase(
    () => upsertLancamentoNuvem(atualizado),
    "atualizar pagamento"
  );
  if (!ok) return;

  lancamentos = lancamentos.map((l) => (l.id === id ? atualizado : l));
  renderizarTudo();
  if (elModalAReceber.classList.contains("open")) {
    renderizarModalAReceber();
  }
  mostrarToast(
    novoPago
      ? `Pedido de "${item.empresa}" marcado como PAGO (entrou no caixa)!`
      : `Pedido de "${item.empresa}" marcado como A RECEBER.`
  );
}

// Modais de Nota e Fechamento
function mostrarPayloadNoModal(payload) {
  const relatorio = document.getElementById("relatorioImpressao");
  if (relatorio) {
    relatorio.classList.add("hidden");
    relatorio.innerHTML = "";
  }
  notaAtualPayload = payload;
  document.getElementById("modalNotaTitulo").textContent = payload.titulo;
  document.getElementById("conteudoNotaTexto").textContent = payload.texto;

  const btnShare = document.getElementById("btnCompartilharNota");
  btnShare.classList.toggle("hidden", typeof navigator.share !== "function");

  abrirModal(elModalNota);
}

function abrirNotaPedido(id) {
  const item = lancamentos.find((i) => i.id === id && i.tipo === "pedido");
  if (!item) return;

  mostrarPayloadNoModal({
    titulo: `Resumo do Pedido — ${item.empresa || "Cliente"}`,
    texto: gerarTextoNotaPedido(item),
    arquivoNome: `nota-pedido-${slugifyArquivo(item.empresa, "cliente")}-${item.data || "data"}.txt`
  });
}

function abrirFechamentoEmpresa(empresaNome) {
  const itensMes = obterLancamentosDoMes();
  const listaEmp = obterFechamentosPorEmpresaMes(itensMes, empresasSalvas);
  const dadosEmp = listaEmp.find(
    (e) => e.empresa.toLowerCase() === String(empresaNome || "").toLowerCase()
  );
  if (!dadosEmp) return;

  const mesRef = elMonth.value || mesAtual;
  mostrarPayloadNoModal({
    titulo: `Fechamento do Mês — ${dadosEmp.empresa}`,
    texto: gerarTextoFechamentoEmpresa(dadosEmp.empresa, mesRef, dadosEmp),
    arquivoNome: `fechamento-${slugifyArquivo(dadosEmp.empresa, "empresa")}-${mesRef}.txt`
  });
}

// Relatório formatado para impressão / Salvar como PDF
function gerarRelatorioImpressaoHTML(mesRef, itensMes) {
  const mesFormatado = formatarMesBR(mesRef);
  const pedidos = itensMes.filter((i) => i.tipo === "pedido");
  const pagos = pedidos.filter((i) => i.pago !== false);
  const pendentes = pedidos.filter((i) => i.pago === false);
  const despesas = itensMes.filter((i) => i.tipo === "despesa");
  const entradas = arredondarMoeda(pagos.reduce((acc, i) => acc + Number(i.valor || 0), 0));
  const aReceber = arredondarMoeda(pendentes.reduce((acc, i) => acc + Number(i.valor || 0), 0));
  const saidas = arredondarMoeda(despesas.reduce((acc, i) => acc + Number(i.valor || 0), 0));
  const saldo = arredondarMoeda(entradas - saidas);
  const macos = pedidos.reduce((acc, i) => acc + Number(i.totalMacos || 0), 0);
  const fechamentos = obterFechamentosPorEmpresaMes(itensMes, empresasSalvas)
    .slice()
    .sort((a, b) => b.totalEstimado - a.totalEstimado);

  const empresasHTML = fechamentos.length
    ? `<table class="relatorio-table">
        <thead>
          <tr><th>Empresa</th><th>Pedidos</th><th>Maços</th><th>Estimado</th><th>A receber</th></tr>
        </thead>
        <tbody>${fechamentos
          .map(
            (e) => `
          <tr>
            <td>${escaparHTML(e.empresa)}</td>
            <td>${e.qtdPedidos}</td>
            <td>${formatarMacos(e.totalMacos)}</td>
            <td>${formatarMoeda(e.totalEstimado)}</td>
            <td>${e.totalPendente > 0 ? formatarMoeda(e.totalPendente) : "—"}</td>
          </tr>`
          )
          .join("")}</tbody>
      </table>`
    : `<p class="relatorio-vazio">Nenhuma empresa com lançamentos neste mês.</p>`;

  return `
    <div class="relatorio-cabecalho">
      <img src="./icons/icon.svg" alt="" width="48" height="48" />
      <div>
        <h1>Ricca Hortaliças</h1>
        <p>Resumo do Fechamento Mensal • ${mesFormatado}</p>
      </div>
    </div>
    <div class="relatorio-kpis">
      <div><span>Entradas Pagas</span><strong>${formatarMoeda(entradas)}</strong></div>
      <div><span>A Receber</span><strong>${formatarMoeda(aReceber)}</strong></div>
      <div><span>Despesas</span><strong>${formatarMoeda(saidas)}</strong></div>
      <div><span>Saldo em Caixa</span><strong>${formatarMoeda(saldo)}</strong></div>
      <div><span>Total de Maços</span><strong>${macos}</strong></div>
    </div>
    <h2>Fechamento por Empresa</h2>
    ${empresasHTML}
    <h2>Resumo Completo</h2>
    <pre class="relatorio-texto">${escaparHTML(gerarTextoResumoFechamentoMes(mesRef, itensMes, empresasSalvas))}</pre>
    <p class="relatorio-rodape">Gerado em ${formatarDataBR(obterDataHojeLocalISO())} • Ricca Hortaliças — Fluxo de Caixa</p>
  `;
}

function imprimirResumoFechamentoMes() {
  const mesRef = elMonth.value || mesAtual;
  const relatorio = document.getElementById("relatorioImpressao");
  relatorio.innerHTML = gerarRelatorioImpressaoHTML(mesRef, obterLancamentosDoMes());
  relatorio.classList.remove("hidden");

  const limparRelatorio = () => {
    relatorio.classList.add("hidden");
    relatorio.innerHTML = "";
    window.removeEventListener("afterprint", limparRelatorio);
  };
  window.addEventListener("afterprint", limparRelatorio);
  setTimeout(() => window.print(), 80);
}

// Modal: Empresas a Receber (pedidos não pagos do mês)
function renderizarModalAReceber() {
  const mesRef = elMonth.value || mesAtual;
  const mesFormatado = formatarMesBR(mesRef);
  const pendentes = obterLancamentosDoMes().filter((i) => i.tipo === "pedido" && i.pago === false);
  const totalGeral = arredondarMoeda(pendentes.reduce((acc, i) => acc + Number(i.valor || 0), 0));

  document.getElementById("modalAReceberSub").textContent = `Pedidos em aberto em ${mesFormatado}`;
  document.getElementById("resumoModalAReceber").innerHTML = `
    <span class="pending-summary-label">Total a receber em ${mesFormatado} • ${pendentes.length} ${pendentes.length === 1 ? "pedido" : "pedidos"}</span>
    <span class="pending-summary-value">${formatarMoeda(totalGeral)}</span>
  `;

  const listaEl = document.getElementById("listaEmpresasAReceber");
  if (pendentes.length === 0) {
    listaEl.innerHTML = `<div class="compact-empty-state">Nenhum pedido a receber em ${mesFormatado}. Tudo quitado! ✅</div>`;
    return;
  }

  const grupos = new Map();
  pendentes.forEach((p) => {
    const chave = normalizarTexto(p.empresa || "Sem Empresa");
    if (!grupos.has(chave)) {
      grupos.set(chave, { nome: p.empresa || "Sem Empresa", pedidos: [] });
    }
    grupos.get(chave).pedidos.push(p);
  });

  const ordenados = Array.from(grupos.values())
    .map((g) => ({
      ...g,
      total: arredondarMoeda(g.pedidos.reduce((acc, p) => acc + Number(p.valor || 0), 0))
    }))
    .sort((a, b) => b.total - a.total);

  listaEl.innerHTML = ordenados
    .map((g) => {
      const pedidosHTML = [...g.pedidos]
        .sort((a, b) => b.data.localeCompare(a.data))
        .map(
          (p) => `
          <div class="pending-order-row">
            <div class="pending-order-info">
              <strong>${formatarDataBR(p.data)}</strong> • ${trechoRefPedido(p)}${formatarMacos(p.totalMacos || 0)}
            </div>
            <div class="pending-order-right">
              <span class="pending-order-val">${formatarMoeda(p.valor)}</span>
              ${ehAdmin() ? `<button type="button" class="btn-pay-sm" data-action="alternar-pagamento" data-id="${escaparHTML(p.id)}">✅ Marcar Pago</button>` : ""}
            </div>
          </div>`
        )
        .join("");

      return `
        <div class="pending-company-card">
          <div class="pending-company-head">
            <div>
              <div class="pending-company-name">${escaparHTML(g.nome)}</div>
              <span class="pending-company-meta">${g.pedidos.length} ${g.pedidos.length === 1 ? "pedido em aberto" : "pedidos em aberto"}</span>
            </div>
            <span class="pending-company-total">${formatarMoeda(g.total)}</span>
          </div>
          <div class="pending-orders-list">${pedidosHTML}</div>
          ${ehAdmin()
            ? `<div class="pending-company-foot">
                <button type="button" class="btn-note-sm" data-action="fechamento-empresa" data-empresa="${escaparHTML(g.nome)}">Fechamento / Enviar</button>
              </div>`
            : ""}
        </div>`;
    })
    .join("");
}

function abrirModalAReceber() {
  renderizarModalAReceber();
  abrirModal(elModalAReceber);
}

// Consultas e renderização
function obterLancamentosDoMes() {
  const mesSel = elMonth.value || mesAtual;
  return lancamentos
    .filter((item) => item.data.startsWith(mesSel))
    .sort((a, b) => b.data.localeCompare(a.data));
}

function correspondeBusca(item, termoNormalizado) {
  if (!termoNormalizado) return true;
  if (item.tipo === "pedido") {
    const itensTexto = Array.isArray(item.itens)
      ? item.itens.map((it) => it.nome).join(" ")
      : "";
    const alvo = normalizarTexto(
      `${item.empresa || ""} ${item.pedidoRef || ""} ${itensTexto} ${formatarDataBR(item.data)}`
    );
    return alvo.includes(termoNormalizado);
  }
  const alvo = normalizarTexto(
    `${item.titulo || ""} ${item.detalhe || ""} ${formatarDataBR(item.data)}`
  );
  return alvo.includes(termoNormalizado);
}

// Mostra a referência apenas em registros antigos que realmente tenham uma
function trechoRefPedido(item) {
  const ref = String(item.pedidoRef || "").trim();
  return ref && ref.toLowerCase() !== "pedido" ? `Ref.: ${escaparHTML(ref)} • ` : "";
}

function criarLinhaHTML(item) {
  const isPedido = item.tipo === "pedido";
  const badgeClass = isPedido ? "badge-pedido" : "badge-despesa";
  const badgeTexto = isPedido ? "Entrada • Pedido" : "Saída • Despesa";
  const valorClass = isPedido ? "val-income" : "val-expense";
  const sinal = isPedido ? "+" : "-";

  if (isPedido) {
    const lista = Array.isArray(item.itens) ? item.itens : [];
    const itensHTML = lista
      .map(
        (it) =>
          `<span class="item-bullet">• <strong>${escaparHTML(it.nome)}</strong>: ${formatarMacos(it.qtd)} × ${formatarMoeda(it.preco)} = <strong>${formatarMoeda(it.subtotal)}</strong></span>`
      )
      .join("");
    const pago = item.pago !== false;
    const statusBadgeHTML = pago
      ? `<span class="badge badge-pago">✅ Pago</span>`
      : `<span class="badge badge-pendente">⏳ A receber</span>`;
    const subValorTexto = pago
      ? (item.dataPagamento && item.dataPagamento !== item.data
          ? `Pago em ${formatarDataBR(item.dataPagamento)}`
          : "Entrou no caixa")
      : "Não entrou no caixa";
    const botaoPagarHTML = pago
      ? `<button type="button" class="btn-edit-sm" data-action="alternar-pagamento" data-id="${escaparHTML(item.id)}">Marcar A receber</button>`
      : `<button type="button" class="btn-pay-sm" data-action="alternar-pagamento" data-id="${escaparHTML(item.id)}">✅ Marcar Pago</button>`;

    return `
      <tr>
        <td data-label="Data">${formatarDataBR(item.data)}</td>
        <td data-label="Tipo">
          <div style="display: flex; flex-wrap: wrap; gap: 4px; justify-content: flex-end;">
            <span class="badge ${badgeClass}">${badgeTexto}</span>
            ${statusBadgeHTML}
          </div>
        </td>
        <td data-label="Empresa">
          <div>
            <strong>${escaparHTML(item.empresa || "")}</strong>
            <span class="sub-detail">${trechoRefPedido(item)}${formatarMacos(item.totalMacos || 0)}</span>
          </div>
        </td>
        <td data-label="Itens" class="cell-block">${itensHTML}</td>
        <td data-label="Estimativa" class="${pago ? valorClass : "val-pending"}">
          <div>
            ${sinal} ${formatarMoeda(item.valor)}
            <span class="sub-detail">${subValorTexto}</span>
          </div>
        </td>
        <td class="cell-actions">
          <div class="row-actions">
            ${ehAdmin() ? botaoPagarHTML : ""}
            <button type="button" class="btn-note-sm" data-action="nota-pedido" data-id="${escaparHTML(item.id)}">Nota / Resumo</button>
            ${ehAdmin() ? `<button type="button" class="btn-edit-sm" data-action="editar-lancamento" data-id="${escaparHTML(item.id)}">Editar</button>
            <button type="button" class="btn-danger-sm" data-action="excluir-lancamento" data-id="${escaparHTML(item.id)}">Excluir</button>` : ""}
          </div>
        </td>
      </tr>
    `;
  }

  return `
    <tr>
      <td data-label="Data">${formatarDataBR(item.data)}</td>
      <td data-label="Tipo"><span class="badge ${badgeClass}">${badgeTexto}</span></td>
      <td data-label="Descrição"><strong>${escaparHTML(item.titulo || "")}</strong></td>
      <td data-label="Categoria">${escaparHTML(item.detalhe || "Despesa")}</td>
      <td data-label="Valor" class="${valorClass}">${sinal} ${formatarMoeda(item.valor)}</td>
      <td class="cell-actions">
        <div class="row-actions">
          ${ehAdmin()
            ? `<button type="button" class="btn-edit-sm" data-action="editar-lancamento" data-id="${escaparHTML(item.id)}">Editar</button>
          <button type="button" class="btn-danger-sm" data-action="excluir-lancamento" data-id="${escaparHTML(item.id)}">Excluir</button>`
            : `<span class="sub-detail">Somente leitura</span>`}
        </div>
      </td>
    </tr>
  `;
}

function renderizarBadgesMes(qtd) {
  document.getElementById("badgeTotalLancamentos").textContent = String(qtd);
  const mobileBadge = document.getElementById("mobileBadgeLancamentos");
  mobileBadge.textContent = qtd > 99 ? "99+" : String(qtd);
  mobileBadge.classList.toggle("hidden", qtd === 0);
}

// Lista compacta e expansível de lançamentos do mês
function criarEntradaCompactaHTML(item) {
  const isPedido = item.tipo === "pedido";
  const pago = isPedido && item.pago !== false;
  const entryClass = !isPedido ? "entry-despesa" : pago ? "entry-pago" : "entry-pendente";
  const sinal = isPedido ? "+" : "-";
  const amountClass = !isPedido ? "val-expense" : pago ? "val-income" : "val-pending";

  let titulo = "";
  let statusClasse = "";
  let statusTexto = "";
  let meta = "";
  let corpo = "";
  let acoes = "";

  if (isPedido) {
    const lista = Array.isArray(item.itens) ? item.itens : [];
    titulo = escaparHTML(item.empresa || "Sem Empresa");
    statusClasse = pago ? "pago" : "pendente";
    statusTexto = pago ? "✅ Pago" : "⏳ A receber";
    meta = `${trechoRefPedido(item)}${formatarMacos(item.totalMacos || 0)} • ${lista.length} ${lista.length === 1 ? "item" : "itens"}`;

    const itensHTML = lista.length
      ? `<div class="compact-items-list">${lista
          .map(
            (it) => `
          <div class="compact-item-row">
            <span><strong>${escaparHTML(it.nome)}</strong> — ${formatarMacos(it.qtd)} × ${formatarMoeda(it.preco)}</span>
            <span class="compact-item-price">${formatarMoeda(it.subtotal)}</span>
          </div>`
          )
          .join("")}</div>`
      : "";

    const notaPagamento = pago
      ? (item.dataPagamento && item.dataPagamento !== item.data
          ? `Pago em ${formatarDataBR(item.dataPagamento)}`
          : "Entrou no caixa")
      : "A receber — ainda não entrou no caixa";

    const botaoPagar = pago
      ? `<button type="button" class="btn-edit-sm" data-action="alternar-pagamento" data-id="${escaparHTML(item.id)}">Marcar A receber</button>`
      : `<button type="button" class="btn-pay-sm" data-action="alternar-pagamento" data-id="${escaparHTML(item.id)}">✅ Marcar Pago</button>`;

    corpo = `${itensHTML}<div class="compact-entry-note">${notaPagamento}</div>`;
    acoes = `
      ${ehAdmin() ? botaoPagar : ""}
      <button type="button" class="btn-note-sm" data-action="nota-pedido" data-id="${escaparHTML(item.id)}">Nota / Resumo</button>
      ${ehAdmin() ? `<button type="button" class="btn-edit-sm" data-action="editar-lancamento" data-id="${escaparHTML(item.id)}">Editar</button>
      <button type="button" class="btn-danger-sm" data-action="excluir-lancamento" data-id="${escaparHTML(item.id)}">Excluir</button>` : ""}`;
  } else {
    titulo = escaparHTML(item.titulo || "Despesa");
    statusClasse = "despesa";
    statusTexto = "💸 Despesa";
    const detalhe = String(item.detalhe || "Despesa").trim();
    meta = detalhe.toLowerCase() === "despesa" ? "" : escaparHTML(detalhe);
    acoes = ehAdmin()
      ? `<button type="button" class="btn-edit-sm" data-action="editar-lancamento" data-id="${escaparHTML(item.id)}">Editar</button>
         <button type="button" class="btn-danger-sm" data-action="excluir-lancamento" data-id="${escaparHTML(item.id)}">Excluir</button>`
      : `<span class="compact-entry-note" style="margin: 0;">Somente leitura</span>`;
  }

  return `
    <details class="compact-entry ${entryClass}" data-entry-id="${escaparHTML(item.id)}" ${todosExpandidosMes ? "open" : ""}>
      <summary class="compact-entry-summary">
        <div class="compact-entry-main">
          <div class="compact-entry-title-row">
            <span class="compact-entry-title">${titulo}</span>
            <span class="compact-status-dot ${statusClasse}">${statusTexto}</span>
          </div>
          ${meta ? `<div class="compact-entry-meta">${meta}</div>` : ""}
        </div>
        <div class="compact-entry-right">
          <div class="compact-entry-value-col">
            <span class="compact-entry-amount ${amountClass}">${sinal} ${formatarMoeda(item.valor)}</span>
          </div>
          <span class="compact-chevron" aria-hidden="true">▾</span>
        </div>
      </summary>
      <div class="compact-entry-body">
        ${corpo}
        <div class="compact-actions">${acoes}</div>
      </div>
    </details>
  `;
}

function renderizarResumoEmpresasFiltro(elContainer, itensBase, { contexto, filtroAtual, empresaAtiva }) {
  if (!elContainer) return;
  if (!Array.isArray(itensBase) || itensBase.length === 0) {
    elContainer.classList.add("hidden");
    elContainer.innerHTML = "";
    return;
  }

  const pedidos = itensBase.filter((i) => i.tipo === "pedido");
  const despesas = itensBase.filter((i) => i.tipo === "despesa");
  const chips = [];

  if (pedidos.length > 0) {
    const mapa = new Map();
    pedidos.forEach((p) => {
      const nome = String(p.empresa || "Sem Empresa").trim();
      const chave = nome.toLowerCase();
      if (!mapa.has(chave)) {
        mapa.set(chave, { nome, qtd: 0, total: 0, temPendente: false });
      }
      const entry = mapa.get(chave);
      entry.qtd += 1;
      entry.total = arredondarMoeda(entry.total + Number(p.valor || 0));
      if (p.pago === false) entry.temPendente = true;
    });

    const empresasOrdenadas = Array.from(mapa.values()).sort((a, b) =>
      a.nome.localeCompare(b.nome, "pt-BR")
    );
    const acao = contexto === "fluxo" ? "filtrar-empresa-fluxo" : "filtrar-empresa-mes";
    const isPendingFilter = filtroAtual === "pendente";

    empresasOrdenadas.forEach((emp) => {
      const ativa = empresaAtiva && normalizarTexto(empresaAtiva) === normalizarTexto(emp.nome);
      const clsPendente = isPendingFilter || emp.temPendente ? "pending" : "";
      chips.push(
        `<button type="button" class="filter-company-chip ${clsPendente} ${ativa ? "active" : ""}" data-action="${acao}" data-empresa="${escaparHTML(emp.nome)}" title="Toque para filtrar por ${escaparHTML(emp.nome)}">${isPendingFilter ? "⏳" : "🏢"} ${escaparHTML(emp.nome)} (${emp.qtd} • ${formatarMoeda(emp.total)})</button>`
      );
    });
  }

  if (despesas.length > 0 && filtroAtual === "despesa") {
    const mapaDesp = new Map();
    despesas.forEach((d) => {
      const nome = String(d.titulo || "Despesa").trim();
      const chave = nome.toLowerCase();
      if (!mapaDesp.has(chave)) {
        mapaDesp.set(chave, { nome, qtd: 0, total: 0 });
      }
      const entry = mapaDesp.get(chave);
      entry.qtd += 1;
      entry.total = arredondarMoeda(entry.total + Number(d.valor || 0));
    });
    Array.from(mapaDesp.values())
      .sort((a, b) => b.total - a.total)
      .forEach((d) => {
        chips.push(
          `<span class="filter-company-chip expense">💸 ${escaparHTML(d.nome)} (${d.qtd} • ${formatarMoeda(d.total)})</span>`
        );
      });
  }

  if (chips.length === 0) {
    elContainer.classList.add("hidden");
    elContainer.innerHTML = "";
    return;
  }

  const label = filtroAtual === "despesa"
    ? "Despesas neste filtro:"
    : filtroAtual === "pendente"
      ? "Empresas a receber:"
      : "Empresas neste filtro:";

  elContainer.innerHTML = `<span class="filter-companies-label">${label}</span>${chips.join("")}`;
  elContainer.classList.remove("hidden");
}

function renderizarLancamentosMes(itensMes) {
  const mesFormatado = formatarMesBR(elMonth.value || mesAtual);
  document.getElementById("labelMesLancamentos").textContent = mesFormatado;

  const itensPorTipo = itensMes.filter((item) => {
    if (filtroLancamentosMes === "pendente") {
      return item.tipo === "pedido" && item.pago === false;
    }
    if (filtroLancamentosMes !== "todos" && item.tipo !== filtroLancamentosMes) {
      return false;
    }
    return true;
  });

  renderizarResumoEmpresasFiltro(
    document.getElementById("resumoEmpresasMes"),
    itensPorTipo,
    {
      contexto: "mes",
      filtroAtual: filtroLancamentosMes,
      empresaAtiva: termoBusca
    }
  );

  const termo = normalizarTexto(termoBusca);
  const filtrados = itensPorTipo.filter((item) => correspondeBusca(item, termo));

  document.getElementById("contadorLancamentos").textContent =
    `${filtrados.length} ${filtrados.length === 1 ? "registro" : "registros"}`;

  const container = document.getElementById("listaLancamentosMes");
  if (filtrados.length === 0) {
    const msg = itensMes.length === 0
      ? "Nenhum lançamento neste mês ainda."
      : "Nenhum lançamento encontrado para a busca ou filtro atual.";
    container.innerHTML = `<div class="compact-empty-state">${msg}</div>`;
    elBtnExpandirTodosMes.classList.add("hidden");
    return;
  }

  elBtnExpandirTodosMes.classList.remove("hidden");
  elBtnExpandirTodosMes.textContent = todosExpandidosMes ? "Recolher todos" : "Expandir todos";

  // Agrupa os lançamentos por data (do mais recente para o mais antigo)
  const porData = new Map();
  filtrados.forEach((item) => {
    const chave = item.data || "";
    if (!porData.has(chave)) porData.set(chave, []);
    porData.get(chave).push(item);
  });

  const datas = Array.from(porData.keys()).sort((a, b) => b.localeCompare(a));
  container.innerHTML = datas
    .map((dataISO) => {
      const itensDia = porData.get(dataISO);
      const totalPedidos = arredondarMoeda(
        itensDia.filter((i) => i.tipo === "pedido").reduce((acc, i) => acc + Number(i.valor || 0), 0)
      );
      const totalDespesas = arredondarMoeda(
        itensDia.filter((i) => i.tipo === "despesa").reduce((acc, i) => acc + Number(i.valor || 0), 0)
      );
      const valoresHTML = [
        totalPedidos > 0
          ? `<span class="date-group-val income" title="Total de pedidos do dia">+ ${formatarMoeda(totalPedidos)}</span>`
          : "",
        totalDespesas > 0
          ? `<span class="date-group-val expense" title="Total de despesas do dia">- ${formatarMoeda(totalDespesas)}</span>`
          : ""
      ].join("");

      const nomesDia = [];
      const vistosDia = new Set();
      itensDia.forEach((i) => {
        const nome = i.tipo === "pedido"
          ? String(i.empresa || "Sem Empresa").trim()
          : `💸 ${String(i.titulo || "Despesa").trim()}`;
        const chave = nome.toLowerCase();
        if (nome && !vistosDia.has(chave)) {
          vistosDia.add(chave);
          nomesDia.push(escaparHTML(nome));
        }
      });
      const subtituloEmpresas = nomesDia.length > 0
        ? `<span class="date-group-companies">${nomesDia.join(" • ")}</span>`
        : "";

      return `
        <details class="date-group" ${todosExpandidosMes ? "open" : ""}>
          <summary class="date-group-header">
            <div class="date-group-left">
              <span class="date-group-chevron" aria-hidden="true">▸</span>
              <div class="date-group-title-wrap">
                <span class="date-group-title">${escaparHTML(formatarDiaComSemana(dataISO))}</span>
                ${subtituloEmpresas}
              </div>
            </div>
            <div class="date-group-right">
              ${valoresHTML}
              <span class="date-group-count">${itensDia.length} ${itensDia.length === 1 ? "registro" : "registros"}</span>
            </div>
          </summary>
          <div class="date-group-items">${itensDia.map(criarEntradaCompactaHTML).join("")}</div>
        </details>
      `;
    })
    .join("");
}

function formatarDiaComSemana(dataISO) {
  const base = formatarDataBR(dataISO);
  const data = new Date(`${dataISO}T12:00:00`);
  if (Number.isNaN(data.getTime())) return base;
  const semana = data.toLocaleDateString("pt-BR", { weekday: "long" });
  return `${base} • ${semana.charAt(0).toUpperCase()}${semana.slice(1)}`;
}

function renderizarResumo(itensMes) {
  const pedidos = itensMes.filter((i) => i.tipo === "pedido");
  const pedidosPagos = pedidos.filter((i) => i.pago !== false);
  const pedidosPendentes = pedidos.filter((i) => i.pago === false);
  const despesas = itensMes.filter((i) => i.tipo === "despesa");

  const entradasPagas = arredondarMoeda(
    pedidosPagos.reduce((acc, i) => acc + Number(i.valor || 0), 0)
  );
  const totalAReceber = arredondarMoeda(
    pedidosPendentes.reduce((acc, i) => acc + Number(i.valor || 0), 0)
  );
  const totalDespesas = arredondarMoeda(
    despesas.reduce((acc, i) => acc + Number(i.valor || 0), 0)
  );
  const saldo = arredondarMoeda(entradasPagas - totalDespesas);
  const totalMacos = pedidos.reduce((acc, i) => acc + Number(i.totalMacos || 0), 0);
  const totalVendido = arredondarMoeda(entradasPagas + totalAReceber);
  const ticketMedio = pedidos.length > 0 ? totalVendido / pedidos.length : 0;

  document.getElementById("totalEntradas").textContent = formatarMoeda(entradasPagas);
  document.getElementById("metaEntradas").textContent =
    `${pedidosPagos.length} ${pedidosPagos.length === 1 ? "pedido pago no mês" : "pedidos pagos no mês"}`;

  document.getElementById("totalAReceber").textContent = formatarMoeda(totalAReceber);
  document.getElementById("metaAReceber").textContent =
    `${pedidosPendentes.length} ${pedidosPendentes.length === 1 ? "pedido em aberto" : "pedidos em aberto"}`;

  document.getElementById("totalDespesas").textContent = formatarMoeda(totalDespesas);
  document.getElementById("metaDespesas").textContent =
    `${despesas.length} ${despesas.length === 1 ? "despesa no mês" : "despesas no mês"}`;

  const elSaldo = document.getElementById("saldoFinal");
  elSaldo.textContent = formatarMoeda(saldo);
  elSaldo.classList.remove("positive", "negative");
  if (saldo > 0) elSaldo.classList.add("positive");
  else if (saldo < 0) elSaldo.classList.add("negative");

  const margem = entradasPagas > 0 ? Math.round((saldo / entradasPagas) * 100) : 0;
  document.getElementById("metaMargem").textContent =
    entradasPagas > 0 ? `Margem em caixa: ${margem}%` : "Entradas pagas − Despesas";

  document.getElementById("totalMacosMes").textContent = String(totalMacos);
  document.getElementById("metaTicketMedio").textContent =
    `Ticket médio: ${formatarMoeda(ticketMedio)}`;

  // Barra visual Entradas Pagas vs Despesas
  document.getElementById("labelMesFluxo").textContent = formatarMesBR(elMonth.value || mesAtual);
  const somaTotal = entradasPagas + totalDespesas;
  const pctEnt = somaTotal > 0 ? Math.round((entradasPagas / somaTotal) * 100) : 0;
  const pctDesp = somaTotal > 0 ? 100 - pctEnt : 0;

  document.getElementById("barraProporcaoEntradas").style.width = `${pctEnt}%`;
  document.getElementById("barraProporcaoDespesas").style.width = `${pctDesp}%`;
  document.getElementById("pctEntradas").textContent = `${pctEnt}%`;
  document.getElementById("pctDespesas").textContent = `${pctDesp}%`;
}

function renderizarFechamentoEmpresas(itensMes) {
  const container = document.getElementById("listaFechamentoEmpresas");
  const grafico = document.getElementById("graficoEmpresas");
  const lista = obterFechamentosPorEmpresaMes(itensMes, empresasSalvas);

  document.getElementById("contadorEmpresasFechamento").textContent =
    `${lista.length} ${lista.length === 1 ? "empresa" : "empresas"}`;

  // Ranking visual apenas para empresas com vendas no mês
  const comVendas = lista
    .filter((e) => e.totalEstimado > 0)
    .sort((a, b) => b.totalEstimado - a.totalEstimado);

  if (comVendas.length > 0) {
    const maior = comVendas[0].totalEstimado;
    grafico.classList.remove("hidden");
    grafico.innerHTML = comVendas
      .map((emp) => {
        const pct = Math.max(4, Math.round((emp.totalEstimado / maior) * 100));
        return `
          <div class="chart-row">
            <span class="chart-label">${escaparHTML(emp.empresa)} (${formatarMacos(emp.totalMacos)})</span>
            <span class="chart-value">${formatarMoeda(emp.totalEstimado)}</span>
            <div class="chart-track"><div class="chart-fill" style="width: ${pct}%;"></div></div>
          </div>
        `;
      })
      .join("");
  } else {
    grafico.classList.add("hidden");
    grafico.innerHTML = "";
  }

  if (lista.length === 0) {
    container.innerHTML = `<div class="compact-empty-state">Nenhuma empresa salva ou pedido registrado neste mês.</div>`;
    return;
  }

  container.innerHTML = [...lista]
    .sort((a, b) => b.totalEstimado - a.totalEstimado)
    .map(
      (emp) => `
      <div class="company-closing-card">
        <div class="company-closing-info">
          <strong>${escaparHTML(emp.empresa)}</strong>
          <span>${emp.qtdPedidos} ${emp.qtdPedidos === 1 ? "pedido" : "pedidos"} • ${formatarMacos(emp.totalMacos)}</span>
          ${emp.totalPendente > 0 ? `<span class="company-closing-pending">A receber: ${formatarMoeda(emp.totalPendente)}</span>` : ""}
        </div>
        <div class="company-closing-right">
          <span class="company-closing-total">${formatarMoeda(emp.totalEstimado)}</span>
          <button type="button" class="btn-note-sm" data-action="fechamento-empresa" data-empresa="${escaparHTML(emp.empresa)}">Fechamento / Enviar</button>
        </div>
      </div>
    `
    )
    .join("");
}

function renderizarFluxo(itensMes) {
  renderizarResumo(itensMes);
  document.getElementById("previaResumoFechamentoMes").textContent =
    gerarTextoResumoFechamentoMes(elMonth.value || mesAtual, itensMes, empresasSalvas);
  renderizarFechamentoEmpresas(itensMes);

  const baseFiltro =
    filtroFluxo === "todos"
      ? itensMes
      : filtroFluxo === "pendente"
        ? itensMes.filter((item) => item.tipo === "pedido" && item.pago === false)
        : itensMes.filter((item) => item.tipo === filtroFluxo);

  renderizarResumoEmpresasFiltro(
    document.getElementById("resumoEmpresasFluxo"),
    baseFiltro,
    {
      contexto: "fluxo",
      filtroAtual: filtroFluxo,
      empresaAtiva: empresaFiltroFluxo
    }
  );

  const filtrados = empresaFiltroFluxo
    ? baseFiltro.filter(
        (item) =>
          item.tipo === "pedido" &&
          normalizarTexto(item.empresa) === normalizarTexto(empresaFiltroFluxo)
      )
    : baseFiltro;

  document.getElementById("contadorDetalhamentoFluxo").textContent =
    `${filtrados.length} ${filtrados.length === 1 ? "registro" : "registros"}`;

  const tbody = document.getElementById("tabelaFluxo");
  if (filtrados.length === 0) {
    tbody.innerHTML = `<tr class="empty-row"><td colspan="6" class="empty-state">Nenhum registro encontrado para este filtro no mês selecionado.</td></tr>`;
    return;
  }
  tbody.innerHTML = filtrados.map(criarLinhaHTML).join("");
}

// Dropdown de meses: reúne meses com lançamentos + mês atual, do mais recente ao mais antigo
function atualizarOpcoesMes() {
  if (!elMonth.value) elMonth.value = mesAtual;
  const selecionado = elMonth.value;
  const meses = new Set(
    lancamentos
      .map((l) => String(l.data || "").slice(0, 7))
      .filter((m) => /^\d{4}-\d{2}$/.test(m))
  );
  meses.add(mesAtual);
  meses.add(selecionado);

  elMonth.innerHTML = Array.from(meses)
    .sort((a, b) => b.localeCompare(a))
    .map((mes) => `<option value="${mes}">${formatarMesBR(mes)}</option>`)
    .join("");
  elMonth.value = selecionado;
}

function renderizarTudo() {
  atualizarOpcoesMes();
  const itensMes = obterLancamentosDoMes();
  renderizarBadgesMes(itensMes.length);
  renderizarLancamentosMes(itensMes);
  renderizarFluxo(itensMes);
}

function renderizarPrecosEmpresasConfig() {
  const container = document.getElementById("listaPrecosEmpresas");
  if (!container) return;

  if (empresasSalvas.length === 0) {
    container.innerHTML = `<span class="helper-note">Nenhuma empresa salva ainda. Salve uma empresa na aba Entrada para definir um preço próprio.</span>`;
    return;
  }

  container.innerHTML = empresasSalvas
    .map((emp, idx) => {
      const precoSalvo = precosEmpresas[emp.toLowerCase()];
      const valorAttr = Number.isFinite(Number(precoSalvo)) && Number(precoSalvo) > 0
        ? Number(precoSalvo).toFixed(2)
        : "";
      return `
        <div class="company-price-row">
          <span class="company-price-name">${escaparHTML(emp)}</span>
          <div class="company-price-controls">
            <input
              type="number"
              class="company-price-input"
              step="0.01"
              min="0.01"
              inputmode="decimal"
              data-price-input-index="${idx}"
              value="${valorAttr}"
              placeholder="Geral (${formatarMoeda(config.precoPadraoMaco)})"
              aria-label="Preço para ${escaparHTML(emp)}"
            />
            <button type="button" class="btn-save-emp-price" data-action="salvar-preco-empresa" data-index="${idx}">Salvar</button>
          </div>
        </div>
      `;
    })
    .join("");
}

function atualizarEstatisticasModalConfig() {
  const mesesSet = new Set(lancamentos.map((l) => l.data.slice(0, 7)));
  document.getElementById("statTotalRegistros").textContent = String(lancamentos.length);
  document.getElementById("statTotalEmpresas").textContent = String(empresasSalvas.length);
  document.getElementById("statTotalMeses").textContent = String(mesesSet.size);
  document.getElementById("inputPrecoPadrao").value = config.precoPadraoMaco.toFixed(2);
  renderizarPrecosEmpresasConfig();
}

// Eventos globais e delegação segura (sem inline onclick)
document.addEventListener("click", (e) => {
  const target = e.target.closest("[data-action]");
  if (!target) return;

  const action = target.dataset.action;

  if (action === "selecionar-empresa") {
    const emp = empresasSalvas[Number(target.dataset.index)];
    if (emp) {
      elEntradaEmpresa.value = emp;
      aplicarPrecoEmpresaNoInput(emp);
      alternarDropdownEmpresas(false);
      elItemNome.focus();
    }
    return;
  }

  if (action === "salvar-preco-empresa") {
    if (!exigirAdmin()) return;
    const idx = Number(target.dataset.index);
    const emp = empresasSalvas[idx];
    const input = document.querySelector(`[data-price-input-index="${idx}"]`);
    if (!emp || !input) return;

    const texto = input.value.trim();
    const valorNum = texto === "" ? null : arredondarMoeda(parseFloat(texto));
    if (texto !== "" && (!Number.isFinite(valorNum) || valorNum <= 0)) {
      mostrarToast("Informe um preço maior que zero ou deixe em branco para usar o geral.");
      input.focus();
      return;
    }

    target.disabled = true;
    executarOperacaoSupabase(
      () => atualizarPrecoEmpresaNuvem(emp, valorNum),
      "salvar preço da empresa"
    ).then((ok) => {
      target.disabled = false;
      if (!ok) return;
      if (valorNum === null) {
        delete precosEmpresas[emp.toLowerCase()];
        mostrarToast(`"${emp}" voltou a usar o preço geral (${formatarMoeda(config.precoPadraoMaco)}).`);
      } else {
        precosEmpresas[emp.toLowerCase()] = valorNum;
        mostrarToast(`Preço de "${emp}" salvo: ${formatarMoeda(valorNum)}!`);
      }
      aplicarPrecoEmpresaNoInput(elEntradaEmpresa.value);
    });
    return;
  }

  if (action === "editar-empresa") {
    if (!exigirAdmin()) return;
    const emp = empresasSalvas[Number(target.dataset.index)];
    if (!emp) return;
    const novoNome = prompt(`Alterar nome da empresa "${emp}" para:`, emp);
    if (novoNome !== null) {
      renomearEmpresaSalva(emp, novoNome);
    }
    return;
  }

  if (action === "remover-empresa") {
    if (!exigirAdmin()) return;
    const emp = empresasSalvas[Number(target.dataset.index)];
    if (emp && confirm(`Remover "${emp}" da lista de empresas salvas?`)) {
      removerEmpresaSalva(emp);
    }
    return;
  }

  if (action === "editar-item-rascunho") {
    const idx = Number(target.dataset.index);
    const item = itensRascunho[idx];
    if (!item) return;
    itemRascunhoEditIndex = idx;
    elItemNome.value = item.nome;
    elItemQtd.value = item.qtd;
    elItemPreco.value = Number(item.preco).toFixed(2);
    atualizarPreviewItem();
    document.getElementById("btnSalvarItemRascunho").textContent = "Salvar item";
    document.getElementById("btnCancelarItemEdit").classList.remove("hidden");
    elItemNome.focus();
    return;
  }

  if (action === "excluir-item-rascunho") {
    const idx = Number(target.dataset.index);
    itensRascunho.splice(idx, 1);
    if (itemRascunhoEditIndex === idx) {
      limparCamposItemInput(true);
    } else if (itemRascunhoEditIndex !== null && itemRascunhoEditIndex > idx) {
      itemRascunhoEditIndex -= 1;
    }
    renderizarItensRascunho();
    mostrarToast("Item removido da estimativa.");
    return;
  }

  if (action === "alternar-pagamento") {
    if (!exigirAdmin()) return;
    alternarPagamentoPedido(target.dataset.id);
    return;
  }

  if (action === "nota-pedido") {
    abrirNotaPedido(target.dataset.id);
    return;
  }

  if (action === "editar-lancamento") {
    if (!exigirAdmin()) return;
    editarLancamento(target.dataset.id);
    return;
  }

  if (action === "excluir-lancamento") {
    if (!exigirAdmin()) return;
    excluirLancamento(target.dataset.id);
    return;
  }

  if (action === "filtrar-empresa-mes") {
    const emp = target.dataset.empresa || "";
    const jaAtiva = normalizarTexto(termoBusca) === normalizarTexto(emp);
    termoBusca = jaAtiva ? "" : emp;
    elBuscaLancamentos.value = termoBusca;
    renderizarLancamentosMes(obterLancamentosDoMes());
    return;
  }

  if (action === "filtrar-empresa-fluxo") {
    const emp = target.dataset.empresa || "";
    const jaAtiva = normalizarTexto(empresaFiltroFluxo) === normalizarTexto(emp);
    empresaFiltroFluxo = jaAtiva ? "" : emp;
    renderizarFluxo(obterLancamentosDoMes());
    return;
  }

  if (action === "fechamento-empresa") {
    if (elModalAReceber.classList.contains("open")) {
      fecharModal(elModalAReceber);
    }
    abrirFechamentoEmpresa(target.dataset.empresa);
  }
});

// Navegação entre abas (desktop + mobile)
document.querySelectorAll(".tab-btn, .bottom-nav-btn").forEach((btn) => {
  btn.addEventListener("click", () => ativarAba(btn.dataset.tab));
});

// Mudança de mês
elMonth.addEventListener("change", () => {
  empresaFiltroFluxo = "";
  if (elMonth.value) {
    const novaData = ajustarDataParaMes(elMonth.value, new Date().getDate());
    elEntradaData.value = novaData;
    elEntradaDataPagamento.value = novaData;
    elSaidaData.value = novaData;
  }
  renderizarTudo();
});

// Empresa salvar e dropdown de empresas salvas
document.getElementById("btnSalvarEmpresa").addEventListener("click", () => {
  adicionarEmpresaSalva(elEntradaEmpresa.value, false);
});

elEntradaEmpresa.addEventListener("change", () => {
  aplicarPrecoEmpresaNoInput(elEntradaEmpresa.value);
});

elEntradaEmpresa.addEventListener("input", () => {
  const chave = elEntradaEmpresa.value.trim().toLowerCase();
  if (Object.prototype.hasOwnProperty.call(precosEmpresas, chave)) {
    aplicarPrecoEmpresaNoInput(elEntradaEmpresa.value);
  }
});

document.getElementById("btnToggleEmpresasSalvas").addEventListener("click", () => {
  alternarDropdownEmpresas();
});

document.addEventListener("click", (e) => {
  const painel = document.getElementById("painelEmpresasSalvas");
  const btn = document.getElementById("btnToggleEmpresasSalvas");
  if (!painel || !btn || painel.classList.contains("hidden")) return;
  if (!painel.contains(e.target) && !btn.contains(e.target)) {
    alternarDropdownEmpresas(false);
  }
});

// Status de pagamento (Pago vs A receber)
document.querySelectorAll("[data-payment-status]").forEach((btn) => {
  btn.addEventListener("click", () => {
    atualizarStatusPagamentoUI(btn.dataset.paymentStatus === "pago");
  });
});

elEntradaData.addEventListener("change", () => {
  if (!lancamentoEditandoId && elEntradaData.value) {
    elEntradaDataPagamento.value = elEntradaData.value;
  }
});

// Itens rascunho
[elItemQtd, elItemPreco].forEach((inp) => inp.addEventListener("input", atualizarPreviewItem));
[elItemNome, elItemQtd, elItemPreco].forEach((inp) => {
  inp.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      adicionarOuAtualizarItemRascunho();
    }
  });
});

document.getElementById("btnSalvarItemRascunho").addEventListener("click", adicionarOuAtualizarItemRascunho);

document.getElementById("btnCancelarItemEdit").addEventListener("click", () => {
  limparCamposItemInput(true);
});

document.getElementById("btnLimparEstimativa").addEventListener("click", () => {
  if (itensRascunho.length === 0) {
    mostrarToast("A estimativa já está zerada.");
    return;
  }
  if (confirm("Excluir todos os itens da estimativa atual?")) {
    itensRascunho = [];
    limparCamposItemInput(true);
    renderizarItensRascunho();
    mostrarToast("Itens da estimativa excluídos.");
  }
});

// Cancelar edição
[
  "btnCancelarEdicaoLancamento",
  "btnCancelarEdicaoTopoEntrada"
].forEach((id) => {
  document.getElementById(id).addEventListener("click", () => {
    resetarFormularioEntrada(elEntradaData.value || dataHojeISO);
    mostrarToast("Edição cancelada.");
  });
});

[
  "btnCancelarEdicaoSaida",
  "btnCancelarEdicaoTopoSaida"
].forEach((id) => {
  document.getElementById(id).addEventListener("click", () => {
    resetarFormularioSaida(elSaidaData.value || dataHojeISO);
    mostrarToast("Edição cancelada.");
  });
});

// Submit Entrada (Pedido)
document.getElementById("formEntrada").addEventListener("submit", async (e) => {
  e.preventDefault();
  const data = elEntradaData.value;
  const empresa = elEntradaEmpresa.value.trim();

  const nomeAtual = elItemNome.value.trim();
  const qtdAtual = parseFloat(elItemQtd.value) || 0;
  const precoAtual = arredondarMoeda(parseFloat(elItemPreco.value) || 0);
  if (nomeAtual && qtdAtual > 0 && precoAtual > 0) {
    const itemAtual = {
      nome: nomeAtual,
      qtd: qtdAtual,
      preco: precoAtual,
      subtotal: arredondarMoeda(qtdAtual * precoAtual)
    };
    if (itemRascunhoEditIndex !== null && itensRascunho[itemRascunhoEditIndex]) {
      itensRascunho[itemRascunhoEditIndex] = itemAtual;
    } else {
      itensRascunho.push(itemAtual);
    }
  }

  const { totalMacos, totalEstimado } = calcularEstimativaPedido();

  if (!data || !empresa || itensRascunho.length === 0) {
    mostrarToast("Preencha a empresa e lance ao menos um item no pedido.");
    return;
  }

  const btnSubmit = document.getElementById("btnSubmitEntrada");
  const textoOriginal = btnSubmit.textContent;
  btnSubmit.disabled = true;
  btnSubmit.textContent = "Salvando no Supabase...";

  try {
    const registroPedido = {
      id: lancamentoEditandoId || gerarId(),
      tipo: "pedido",
      data,
      empresa,
      pedidoRef: "Pedido",
      itens: itensRascunho.map((i) => ({ ...i })),
      totalMacos,
      pago: entradaPago,
      dataPagamento: entradaPago ? (elEntradaDataPagamento.value || data) : null,
      valor: totalEstimado
    };

    const ok = await executarOperacaoSupabase(
      () => upsertLancamentoNuvem(registroPedido),
      "salvar pedido"
    );
    if (!ok) return;

    await adicionarEmpresaSalva(empresa, true);

    if (lancamentoEditandoId) {
      lancamentos = lancamentos.map((item) => (item.id === lancamentoEditandoId ? registroPedido : item));
      mostrarToast("Pedido atualizado no Supabase!");
    } else {
      lancamentos.push(registroPedido);
      mostrarToast("Pedido salvo no Supabase!");
    }

    renderizarSugestoesHortalicas();
    elMonth.value = data.slice(0, 7);
    resetarFormularioEntrada(data);
    renderizarTudo();
  } finally {
    btnSubmit.disabled = false;
    if (lancamentoEditandoId) {
      btnSubmit.textContent = "Salvar Alterações do Pedido";
    } else {
      btnSubmit.textContent = textoOriginal.includes("Salvando") ? "+ Registrar Entrada (Pedido)" : textoOriginal;
    }
  }
});

// Submit Saída (Despesa)
document.getElementById("formSaida").addEventListener("submit", async (e) => {
  e.preventDefault();
  const data = elSaidaData.value;
  const descricao = elSaidaDescricao.value.trim();
  const valor = arredondarMoeda(parseFloat(elSaidaValor.value));

  if (!data || !descricao || !Number.isFinite(valor) || valor <= 0) {
    mostrarToast("Preencha a descrição e um valor maior que zero.");
    return;
  }

  const btnSubmit = document.getElementById("btnSubmitSaida");
  const textoOriginal = btnSubmit.textContent;
  btnSubmit.disabled = true;
  btnSubmit.textContent = "Salvando no Supabase...";

  try {
    const registroDespesa = {
      id: lancamentoEditandoId || gerarId(),
      tipo: "despesa",
      data,
      titulo: descricao,
      detalhe: "Despesa",
      valor
    };

    const ok = await executarOperacaoSupabase(
      () => upsertLancamentoNuvem(registroDespesa),
      "salvar despesa"
    );
    if (!ok) return;

    if (lancamentoEditandoId) {
      lancamentos = lancamentos.map((item) => (item.id === lancamentoEditandoId ? registroDespesa : item));
      mostrarToast("Despesa atualizada no Supabase!");
    } else {
      lancamentos.push(registroDespesa);
      mostrarToast("Despesa salva no Supabase!");
    }

    elMonth.value = data.slice(0, 7);
    resetarFormularioSaida(data);
    renderizarTudo();
  } finally {
    btnSubmit.disabled = false;
    if (lancamentoEditandoId) {
      btnSubmit.textContent = "Salvar Alterações da Despesa";
    } else {
      btnSubmit.textContent = textoOriginal.includes("Salvando") ? "- Registrar Despesa" : textoOriginal;
    }
  }
});

// Busca e filtros
elBuscaLancamentos.addEventListener("input", () => {
  termoBusca = elBuscaLancamentos.value;
  renderizarLancamentosMes(obterLancamentosDoMes());
});

document.querySelectorAll("[data-filter-mes]").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll("[data-filter-mes]").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    filtroLancamentosMes = btn.dataset.filterMes;
    renderizarLancamentosMes(obterLancamentosDoMes());
  });
});

document.querySelectorAll("[data-filter]").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll("[data-filter]").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    filtroFluxo = btn.dataset.filter;
    empresaFiltroFluxo = "";
    renderizarFluxo(obterLancamentosDoMes());
  });
});

// Ações do Resumo Mensal
document.getElementById("btnSalvarResumoFechamentoTXT").addEventListener("click", () => {
  const mesRef = elMonth.value || mesAtual;
  const texto = gerarTextoResumoFechamentoMes(mesRef, obterLancamentosDoMes(), empresasSalvas);
  dispararDownloadArquivo(`resumo-fechamento-${mesRef}.txt`, texto, "text/plain;charset=utf-8;");
  mostrarToast(`Resumo de ${formatarMesBR(mesRef)} salvo (.TXT)!`);
});

document.getElementById("btnWhatsResumoFechamento").addEventListener("click", () => {
  const mesRef = elMonth.value || mesAtual;
  const texto = gerarTextoResumoFechamentoMes(mesRef, obterLancamentosDoMes(), empresasSalvas);
  abrirWhatsAppComTexto(texto);
});

document.getElementById("btnCopiarResumoFechamento").addEventListener("click", async () => {
  const mesRef = elMonth.value || mesAtual;
  const texto = gerarTextoResumoFechamentoMes(mesRef, obterLancamentosDoMes(), empresasSalvas);
  const ok = await copiarTextoSeguro(texto);
  mostrarToast(ok ? "Resumo do fechamento copiado!" : "Não foi possível copiar.");
});

document.getElementById("btnAbrirModalResumoFechamento").addEventListener("click", imprimirResumoFechamentoMes);

// Exportar CSV e Limpar Mês
document.getElementById("btnExportarCSV").addEventListener("click", () => {
  const itensMes = obterLancamentosDoMes();
  if (itensMes.length === 0) {
    mostrarToast("Não há dados no mês para exportar.");
    return;
  }
  const csvContent = gerarCSVDoMes(itensMes);
  dispararDownloadArquivo(`fluxo-hortalicas-${elMonth.value}.csv`, csvContent, "text/csv;charset=utf-8;");
  mostrarToast("Arquivo CSV exportado!");
});

document.getElementById("btnLimparMes").addEventListener("click", async () => {
  if (!exigirAdmin()) return;
  const mesSel = elMonth.value || mesAtual;
  const qtd = lancamentos.filter((i) => i.data.startsWith(mesSel)).length;
  if (qtd === 0) {
    mostrarToast("Este mês já está vazio.");
    return;
  }
  if (!confirm(`Deseja realmente apagar todos os ${qtd} lançamento(s) de ${formatarMesBR(mesSel)} no Supabase?`)) {
    return;
  }
  const ok = await executarOperacaoSupabase(() => deletarLancamentosMesNuvem(mesSel), "limpar mês");
  if (!ok) return;

  lancamentos = lancamentos.filter((i) => !i.data.startsWith(mesSel));
  renderizarSugestoesHortalicas();
  renderizarTudo();
  mostrarToast("Lançamentos do mês removidos do Supabase.");
});

// Modal de Nota / Fechamento
document.getElementById("btnFecharModalNota").addEventListener("click", () => {
  fecharModal(elModalNota);
  notaAtualPayload = null;
});

elModalNota.addEventListener("click", (e) => {
  if (e.target === elModalNota) {
    fecharModal(elModalNota);
    notaAtualPayload = null;
  }
});

document.getElementById("btnWhatsNota").addEventListener("click", () => {
  if (!notaAtualPayload) return;
  abrirWhatsAppComTexto(notaAtualPayload.texto);
});

document.getElementById("btnCopiarNota").addEventListener("click", async () => {
  if (!notaAtualPayload) return;
  const ok = await copiarTextoSeguro(notaAtualPayload.texto);
  mostrarToast(ok ? "Resumo copiado para área de transferência!" : "Não foi possível copiar.");
});

document.getElementById("btnCompartilharNota").addEventListener("click", async () => {
  if (!notaAtualPayload || typeof navigator.share !== "function") return;
  try {
    await navigator.share({
      title: notaAtualPayload.titulo,
      text: notaAtualPayload.texto
    });
  } catch (err) {
    if (err && err.name !== "AbortError") {
      mostrarToast("Não foi possível compartilhar agora.");
    }
  }
});

document.getElementById("btnBaixarNotaTXT").addEventListener("click", () => {
  if (!notaAtualPayload) return;
  dispararDownloadArquivo(
    notaAtualPayload.arquivoNome || "resumo.txt",
    notaAtualPayload.texto,
    "text/plain;charset=utf-8;"
  );
  mostrarToast("Resumo (.TXT) salvo!");
});

document.getElementById("btnImprimirNota").addEventListener("click", () => {
  if (!notaAtualPayload) return;
  window.print();
});

// Modal Backup & Configurações
document.getElementById("btnAbrirConfig").addEventListener("click", () => {
  if (!exigirAdmin()) return;
  atualizarEstatisticasModalConfig();
  abrirModal(elModalConfig);
});

document.getElementById("btnFecharModalConfig").addEventListener("click", () => fecharModal(elModalConfig));
elModalConfig.addEventListener("click", (e) => {
  if (e.target === elModalConfig) fecharModal(elModalConfig);
});

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    if (elModalNota.classList.contains("open")) {
      fecharModal(elModalNota);
      notaAtualPayload = null;
    }
    if (elModalConfig.classList.contains("open")) {
      fecharModal(elModalConfig);
    }
    if (elModalInstalar.classList.contains("open")) {
      fecharModal(elModalInstalar);
    }
    if (elModalAReceber.classList.contains("open")) {
      fecharModal(elModalAReceber);
    }
  }
});

// Expandir / recolher todos os lançamentos da lista compacta
elBtnExpandirTodosMes.addEventListener("click", () => {
  todosExpandidosMes = !todosExpandidosMes;
  document.querySelectorAll("#listaLancamentosMes .date-group, #listaLancamentosMes .compact-entry").forEach((entry) => {
    entry.open = todosExpandidosMes;
  });
  elBtnExpandirTodosMes.textContent = todosExpandidosMes ? "Recolher todos" : "Expandir todos";
});

// Card "A Receber" -> modal de empresas com pedidos em aberto
elCardAReceber.addEventListener("click", abrirModalAReceber);
elCardAReceber.addEventListener("keydown", (e) => {
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    abrirModalAReceber();
  }
});

document.getElementById("btnFecharModalAReceber").addEventListener("click", () => {
  fecharModal(elModalAReceber);
});

elModalAReceber.addEventListener("click", (e) => {
  if (e.target === elModalAReceber) {
    fecharModal(elModalAReceber);
  }
});

// Configurações
document.getElementById("btnSalvarPrecoPadrao").addEventListener("click", async () => {
  if (!exigirAdmin()) return;
  const valor = arredondarMoeda(parseFloat(document.getElementById("inputPrecoPadrao").value));
  if (!Number.isFinite(valor) || valor <= 0) {
    mostrarToast("Informe um preço padrão maior que zero.");
    return;
  }
  const novaConfig = { precoPadraoMaco: valor };
  const ok = await executarOperacaoSupabase(() => salvarConfiguracoesNuvem(novaConfig), "salvar preço padrão");
  if (!ok) return;

  config = novaConfig;
  aplicarPrecoEmpresaNoInput(elEntradaEmpresa.value);
  renderizarPrecosEmpresasConfig();
  mostrarToast(`Preço padrão atualizado: ${formatarMoeda(config.precoPadraoMaco)}!`);
});

document.getElementById("btnApagarTodosDados").addEventListener("click", async () => {
  if (!exigirAdmin()) return;
  if (lancamentos.length === 0) {
    mostrarToast("Não há lançamentos para apagar.");
    return;
  }
  const ok1 = confirm(`Atenção! Isso vai apagar TODOS os ${lancamentos.length} lançamentos salvos de todos os meses.`);
  if (!ok1) return;
  const ok2 = confirm("Tem certeza absoluta? Esta ação não pode ser desfeita.");
  if (!ok2) return;

  const ok = await executarOperacaoSupabase(() => deletarTodosLancamentosNuvem(), "apagar lançamentos");
  if (!ok) return;

  lancamentos = [];
  resetarFormularioEntrada(elEntradaData.value || dataHojeISO);
  resetarFormularioSaida(elSaidaData.value || dataHojeISO);
  renderizarSugestoesHortalicas();
  renderizarTudo();
  atualizarEstatisticasModalConfig();
  mostrarToast("Todos os lançamentos foram apagados.");
});

// Status Online/Offline e atualização automática ao voltar a conexão ou reabrir o app
window.addEventListener("online", () => {
  atualizarStatusConexao();
  if (perfilAcesso && isSupabaseConfigured) {
    sincronizarDaNuvem(true);
  }
});
window.addEventListener("offline", atualizarStatusConexao);

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && perfilAcesso && isSupabaseConfigured) {
    const passouTempo = Date.now() - ultimoSyncOkMs > 30000;
    if (ultimoSyncOkMs === 0 || passouTempo) {
      sincronizarDaNuvem(true);
    }
  }
});

if (elBtnAtualizarDados) {
  elBtnAtualizarDados.addEventListener("click", () => {
    sincronizarDaNuvem(false);
  });
}

// Prompt e instruções de instalação PWA (iPhone e Android)
const isAppInstalado =
  window.matchMedia("(display-mode: standalone)").matches ||
  window.navigator.standalone === true;
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
const isAndroid = /Android/i.test(navigator.userAgent);

function abrirModalInstalar() {
  document.getElementById("guiaInstallIOS").classList.toggle("highlight", isIOS);
  document.getElementById("guiaInstallAndroid").classList.toggle("highlight", isAndroid || !isIOS);
  abrirModal(elModalInstalar);
}

if (!isAppInstalado) {
  elBtnInstalarApp.classList.remove("hidden");
}

window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  elBtnInstalarApp.classList.remove("hidden");
});

window.addEventListener("appinstalled", () => {
  deferredInstallPrompt = null;
  elBtnInstalarApp.classList.add("hidden");
  fecharModal(elModalInstalar);
  mostrarToast("Aplicativo instalado com sucesso!");
});

elBtnInstalarApp.addEventListener("click", async () => {
  if (deferredInstallPrompt) {
    deferredInstallPrompt.prompt();
    const { outcome } = await deferredInstallPrompt.userChoice;
    if (outcome === "accepted") {
      elBtnInstalarApp.classList.add("hidden");
    }
    deferredInstallPrompt = null;
    return;
  }
  abrirModalInstalar();
});

document.getElementById("btnFecharModalInstalar").addEventListener("click", () => {
  fecharModal(elModalInstalar);
});

elModalInstalar.addEventListener("click", (e) => {
  if (e.target === elModalInstalar) {
    fecharModal(elModalInstalar);
  }
});

// Registro do Service Worker (desativado apenas no servidor de dev do Vite para não atrapalhar o hot reload)
const isViteDev =
  typeof import.meta !== "undefined" &&
  Boolean(import.meta.env && import.meta.env.DEV);

if (
  !isViteDev &&
  "serviceWorker" in navigator &&
  (location.protocol === "https:" ||
    location.hostname === "localhost" ||
    location.hostname === "127.0.0.1")
) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {
      // Silencioso caso o ambiente não suporte SW
    });
  });
}

// Eventos da tela de acesso (login por código)
document.querySelectorAll("[data-login-role]").forEach((btn) => {
  btn.addEventListener("click", () => {
    selecionarPerfilLogin(btn.dataset.loginRole);
    elLoginCodigo.focus();
  });
});

document.getElementById("btnToggleCodigo").addEventListener("click", () => {
  const btn = document.getElementById("btnToggleCodigo");
  const mostrar = elLoginCodigo.type === "password";
  elLoginCodigo.type = mostrar ? "text" : "password";
  btn.textContent = mostrar ? "🙈" : "👁️";
  btn.setAttribute("aria-label", mostrar ? "Ocultar código" : "Mostrar código");
  elLoginCodigo.focus();
});

elLoginCodigo.addEventListener("input", esconderErroLogin);

elFormLogin.addEventListener("submit", (e) => {
  e.preventDefault();
  const codigo = elLoginCodigo.value.trim();
  const acesso = ACESSOS[perfilSelecionadoLogin];

  if (!codigo) {
    mostrarErroLogin("Digite o código de acesso.");
    elLoginCodigo.focus();
    return;
  }

  if (!acesso || codigo !== acesso.codigo) {
    mostrarErroLogin(`Código inválido para o perfil ${acesso ? acesso.nome : "selecionado"}. Tente novamente.`);
    const card = document.querySelector(".login-card");
    card.classList.remove("shake");
    void card.offsetWidth;
    card.classList.add("shake");
    elLoginCodigo.focus();
    elLoginCodigo.select();
    return;
  }

  salvarSessaoAcesso(perfilSelecionadoLogin);
  elLoginCodigo.value = "";
  esconderErroLogin();
  abrirAplicativo(perfilSelecionadoLogin, true);
  if (isSupabaseConfigured) {
    sincronizarDaNuvem(true);
  }
});

document.getElementById("btnSair").addEventListener("click", () => {
  limparSessaoAcesso();
  resetarFormularioEntrada(elEntradaData.value || dataHojeISO);
  resetarFormularioSaida(elSaidaData.value || dataHojeISO);
  bloquearAplicativo();
  selecionarPerfilLogin("admin");
  elLoginCodigo.value = "";
  elLoginCodigo.type = "password";
  const btnOlho = document.getElementById("btnToggleCodigo");
  btnOlho.textContent = "👁️";
  btnOlho.setAttribute("aria-label", "Mostrar código");
  elLoginCodigo.focus();
});

// Suporte a atalhos do manifesto (?aba=entrada|saida|lancamentos-mes|fluxo-mes)
const params = new URLSearchParams(window.location.search);
const abaInicial = params.get("aba");

// Inicialização
atualizarStatusConexao();
renderizarEmpresasSalvas();
renderizarSugestoesHortalicas();
atualizarPreviewItem();
renderizarItensRascunho();
if (abaInicial) {
  ativarAba(abaInicial);
} else {
  renderizarTudo();
}

// Sessão de acesso: entra direto se já autenticado no dispositivo; senão mostra a tela de código
selecionarPerfilLogin("admin");
const sessaoSalva = lerSessaoAcesso();
if (sessaoSalva) {
  abrirAplicativo(sessaoSalva);
  if (isSupabaseConfigured) {
    sincronizarDaNuvem(true);
  }
} else {
  bloquearAplicativo();
  elLoginCodigo.focus();
}

// Tela de carregamento (splash): desaparece suavemente após o app iniciar
(function controlarTelaCarregamento() {
  const splash = document.getElementById("telaCarregamento");
  if (!splash) return;

  const reduzirMovimento =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const tempoMinimo = reduzirMovimento ? 120 : 600;
  const inicio = performance.now();
  let finalizado = false;

  const fecharSplash = () => {
    if (finalizado) return;
    finalizado = true;
    const espera = Math.max(0, tempoMinimo - (performance.now() - inicio));
    window.setTimeout(() => {
      splash.classList.add("saindo");
      const remover = () => splash.remove();
      splash.addEventListener("transitionend", remover, { once: true });
      window.setTimeout(remover, 700);
    }, espera);
  };

  if (document.readyState === "complete") fecharSplash();
  else window.addEventListener("load", fecharSplash, { once: true });
  // Garantia: nunca deixa a tela de carregamento presa na tela
  window.setTimeout(fecharSplash, 1800);
})();
