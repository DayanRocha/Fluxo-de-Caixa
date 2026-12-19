import {
  arredondarMoeda,
  formatarDataBR,
  formatarMacos,
  formatarMesBR,
  formatarMoeda
} from "./formatters.js";

export function obterFechamentosPorEmpresaMes(itensMes, empresasSalvas = []) {
  const pedidosMes = itensMes.filter((i) => i.tipo === "pedido");
  const mapa = new Map();

  empresasSalvas.forEach((emp) => {
    mapa.set(emp.toLowerCase(), {
      empresa: emp,
      qtdPedidos: 0,
      totalMacos: 0,
      totalPago: 0,
      totalPendente: 0,
      totalEstimado: 0,
      pedidos: []
    });
  });

  pedidosMes.forEach((ped) => {
    const nomeEmp = String(ped.empresa || "Sem Empresa").trim();
    const chave = nomeEmp.toLowerCase();
    if (!mapa.has(chave)) {
      mapa.set(chave, {
        empresa: nomeEmp,
        qtdPedidos: 0,
        totalMacos: 0,
        totalPago: 0,
        totalPendente: 0,
        totalEstimado: 0,
        pedidos: []
      });
    }
    const entry = mapa.get(chave);
    const valorPed = Number(ped.valor || 0);
    entry.qtdPedidos += 1;
    entry.totalMacos += Number(ped.totalMacos || 0);
    entry.totalEstimado = arredondarMoeda(entry.totalEstimado + valorPed);
    if (ped.pago === false) {
      entry.totalPendente = arredondarMoeda(entry.totalPendente + valorPed);
    } else {
      entry.totalPago = arredondarMoeda(entry.totalPago + valorPed);
    }
    entry.pedidos.push(ped);
  });

  return Array.from(mapa.values()).sort((a, b) =>
    a.empresa.localeCompare(b.empresa, "pt-BR")
  );
}

export function gerarTextoNotaPedido(item) {
  const lista = Array.isArray(item.itens) ? item.itens : [];
  const statusTexto = item.pago === false
    ? "A receber (Não pago)"
    : `Pago${item.dataPagamento ? ` em ${formatarDataBR(item.dataPagamento)}` : ""}`;

  const linhas = [
    "========================================",
    "           RICCA HORTALIÇAS",
    "           RESUMO DE PEDIDO",
    "========================================",
    `Data: ${formatarDataBR(item.data)}`,
    `Cliente: ${item.empresa || ""}`,
    `Referência: ${item.pedidoRef || "Pedido"}`,
    `Status: ${statusTexto}`,
    "----------------------------------------",
    "ITENS DO PEDIDO:"
  ];

  lista.forEach((it) => {
    linhas.push(`• ${it.nome}`);
    linhas.push(`  ${formatarMacos(it.qtd)} x ${formatarMoeda(it.preco)} = ${formatarMoeda(it.subtotal)}`);
  });

  linhas.push("----------------------------------------");
  linhas.push(`Total de maços: ${item.totalMacos || 0}`);
  linhas.push(`ESTIMATIVA TOTAL: ${formatarMoeda(item.valor)}`);
  linhas.push("========================================");

  return linhas.join("\n");
}

export function gerarTextoFechamentoEmpresa(empresaNome, mesRef, dadosEmpresa) {
  const pedidos = Array.isArray(dadosEmpresa.pedidos) ? dadosEmpresa.pedidos : [];
  const linhas = [
    "========================================",
    "           RICCA HORTALIÇAS",
    "     FECHAMENTO MENSAL POR EMPRESA",
    "========================================",
    `Mês de referência: ${formatarMesBR(mesRef)} (${mesRef})`,
    `Empresa: ${empresaNome}`,
    `Total de pedidos no mês: ${dadosEmpresa.qtdPedidos}`,
    "----------------------------------------"
  ];

  if (pedidos.length === 0) {
    linhas.push("Nenhum pedido registrado neste mês.");
  } else {
    pedidos.forEach((ped, idx) => {
      const st = ped.pago === false ? "A receber" : "Pago";
      linhas.push(
        `Pedido ${idx + 1} (${formatarDataBR(ped.data)} • Ref: ${ped.pedidoRef || "Pedido"} • ${st}):`
      );
      const lista = Array.isArray(ped.itens) ? ped.itens : [];
      lista.forEach((it) => {
        linhas.push(
          `  • ${it.nome}: ${formatarMacos(it.qtd)} x ${formatarMoeda(it.preco)} = ${formatarMoeda(it.subtotal)}`
        );
      });
      linhas.push(`  Subtotal do pedido: ${formatarMoeda(ped.valor)}`);
      linhas.push("----------------------------------------");
    });
  }

  linhas.push(`TOTAL DE MAÇOS NO MÊS: ${dadosEmpresa.totalMacos}`);
  linhas.push(`JÁ PAGO NO MÊS: ${formatarMoeda(dadosEmpresa.totalPago || 0)}`);
  linhas.push(`A RECEBER (PENDENTE): ${formatarMoeda(dadosEmpresa.totalPendente || 0)}`);
  linhas.push(`FECHAMENTO TOTAL DO MÊS: ${formatarMoeda(dadosEmpresa.totalEstimado)}`);
  linhas.push("========================================");

  return linhas.join("\n");
}

export function gerarTextoResumoFechamentoMes(mesRef, itensMes, empresasSalvas = []) {
  const pedidos = itensMes.filter((i) => i.tipo === "pedido");
  const despesas = itensMes.filter((i) => i.tipo === "despesa");
  const totalEntradasPagas = arredondarMoeda(
    pedidos.filter((i) => i.pago !== false).reduce((acc, i) => acc + Number(i.valor || 0), 0)
  );
  const totalAReceber = arredondarMoeda(
    pedidos.filter((i) => i.pago === false).reduce((acc, i) => acc + Number(i.valor || 0), 0)
  );
  const totalDespesas = arredondarMoeda(
    despesas.reduce((acc, i) => acc + Number(i.valor || 0), 0)
  );
  const saldoCaixa = arredondarMoeda(totalEntradasPagas - totalDespesas);
  const totalMacosGeral = pedidos.reduce((acc, i) => acc + Number(i.totalMacos || 0), 0);
  const fechamentosEmpresa = obterFechamentosPorEmpresaMes(itensMes, empresasSalvas);

  const linhas = [
    "========================================",
    "           RICCA HORTALIÇAS",
    "   RESUMO GERAL DE FECHAMENTO DO MÊS",
    "========================================",
    `Mês de referência: ${formatarMesBR(mesRef)} (${mesRef})`,
    `Total de pedidos: ${pedidos.length}`,
    `Total de maços vendidos: ${totalMacosGeral}`,
    `Entradas recebidas (Pagas / Caixa): ${formatarMoeda(totalEntradasPagas)}`,
    `Pedidos a receber (Não pagos): ${formatarMoeda(totalAReceber)}`,
    `Total de despesas: ${formatarMoeda(totalDespesas)}`,
    `SALDO EM CAIXA (Pagas - Despesas): ${formatarMoeda(saldoCaixa)}`,
    "----------------------------------------",
    "FECHAMENTO POR EMPRESA:"
  ];

  if (fechamentosEmpresa.length === 0) {
    linhas.push("• Nenhuma empresa ou pedido no mês.");
  } else {
    fechamentosEmpresa.forEach((emp) => {
      linhas.push(
        `• ${emp.empresa}: ${emp.qtdPedidos} ${emp.qtdPedidos === 1 ? "pedido" : "pedidos"} | ${emp.totalMacos} maços | Pago: ${formatarMoeda(emp.totalPago)} | A receber: ${formatarMoeda(emp.totalPendente)}`
      );
    });
  }

  linhas.push("----------------------------------------");
  linhas.push("DESPESAS DO MÊS:");

  if (despesas.length === 0) {
    linhas.push("• Nenhuma despesa registrada no mês.");
  } else {
    despesas.forEach((d) => {
      linhas.push(
        `• ${formatarDataBR(d.data)} — ${d.titulo || "Despesa"} (${d.detalhe || "Despesa"}): -${formatarMoeda(d.valor)}`
      );
    });
  }

  linhas.push("========================================");
  return linhas.join("\n");
}

export function gerarCSVDoMes(itensMes) {
  const linhas = [
    ["Data", "Tipo", "Status Pagamento", "Data Pagamento", "Empresa", "Ref Pedido", "Itens (Qtd x Preco)", "Total Macos", "Estimativa / Valor Total (R$)"]
  ];

  itensMes.forEach((item) => {
    if (item.tipo === "pedido") {
      const lista = Array.isArray(item.itens) ? item.itens : [];
      const resumoItens = lista
        .map((it) => `${it.nome} (${it.qtd}x R$ ${Number(it.preco).toFixed(2).replace(".", ",")})`)
        .join(" | ");
      const pago = item.pago !== false;

      linhas.push([
        formatarDataBR(item.data),
        "Entrada (Pedido)",
        pago ? "Pago" : "A receber",
        pago ? formatarDataBR(item.dataPagamento || item.data) : "",
        item.empresa || "",
        item.pedidoRef || "",
        resumoItens,
        String(item.totalMacos || 0),
        Number(item.valor || 0).toFixed(2).replace(".", ",")
      ]);
    } else {
      linhas.push([
        formatarDataBR(item.data),
        "Saida (Despesa)",
        "Pago",
        formatarDataBR(item.data),
        "",
        "",
        `${item.titulo || ""} (${item.detalhe || "Despesa"})`,
        "",
        (-Number(item.valor || 0)).toFixed(2).replace(".", ",")
      ]);
    }
  });

  return (
    "\uFEFF" +
    linhas
      .map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(";"))
      .join("\n")
  );
}

export function dispararDownloadArquivo(nomeArquivo, conteudo, mimeType = "text/plain;charset=utf-8;") {
  const prefixo = mimeType.startsWith("text/") && !conteudo.startsWith("\uFEFF") ? "\uFEFF" : "";
  const blob = new Blob([prefixo + conteudo], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = nomeArquivo;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function copiarTextoSeguro(texto) {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
    try {
      await navigator.clipboard.writeText(texto);
      return true;
    } catch {
      // Fallback abaixo
    }
  }
  const temp = document.createElement("textarea");
  temp.value = texto;
  temp.setAttribute("readonly", "");
  temp.style.position = "fixed";
  temp.style.opacity = "0";
  document.body.appendChild(temp);
  temp.select();
  const ok = document.execCommand("copy");
  temp.remove();
  return ok;
}

export function abrirWhatsAppComTexto(texto) {
  const url = `https://wa.me/?text=${encodeURIComponent(texto)}`;
  window.open(url, "_blank", "noopener,noreferrer");
}
