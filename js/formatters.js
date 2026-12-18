export const DEFAULT_PRICE_MACO = 3.5;

export function obterDataHojeLocalISO() {
  const d = new Date();
  const ano = d.getFullYear();
  const mes = String(d.getMonth() + 1).padStart(2, "0");
  const dia = String(d.getDate()).padStart(2, "0");
  return `${ano}-${mes}-${dia}`;
}

export function obterMesAtualLocal() {
  return obterDataHojeLocalISO().slice(0, 7);
}

export function ajustarDataParaMes(mesISO, diaPreferido) {
  if (!mesISO || !/^\d{4}-\d{2}$/.test(mesISO)) {
    return obterDataHojeLocalISO();
  }
  const [ano, mes] = mesISO.split("-").map(Number);
  const ultimoDia = new Date(ano, mes, 0).getDate();
  const diaBase = Number(diaPreferido) || new Date().getDate();
  const diaSeguro = Math.min(Math.max(1, diaBase), ultimoDia);
  return `${ano}-${String(mes).padStart(2, "0")}-${String(diaSeguro).padStart(2, "0")}`;
}

export function arredondarMoeda(valor) {
  return Math.round((Number(valor || 0) + Number.EPSILON) * 100) / 100;
}

export function formatarMoeda(valor) {
  return arredondarMoeda(valor).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL"
  });
}

export function formatarDataBR(dataISO) {
  if (!dataISO || !/^\d{4}-\d{2}-\d{2}$/.test(dataISO)) return dataISO || "";
  const [ano, mes, dia] = dataISO.split("-");
  return `${dia}/${mes}/${ano}`;
}

export function formatarMesBR(mesISO) {
  if (!mesISO || !/^\d{4}-\d{2}$/.test(mesISO)) return mesISO || "";
  const [ano, mes] = mesISO.split("-").map(Number);
  const meses = [
    "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
    "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"
  ];
  return `${meses[mes - 1] || mes}/${ano}`;
}

export function escaparHTML(texto) {
  return String(texto ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function normalizarTexto(texto) {
  return String(texto ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

export function slugifyArquivo(texto, fallback = "arquivo") {
  const limpo = normalizarTexto(texto)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return limpo || fallback;
}

export function gerarId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `id-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function formatarMacos(qtd) {
  const n = Number(qtd || 0);
  return `${n} ${n === 1 ? "maço" : "maços"}`;
}
