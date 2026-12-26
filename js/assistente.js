// ============================================================
// Controle de Finanças - Assistente local (sem internet, sem custo)
// Chat no canto da tela que entende frases simples em português:
//   "gastei 50 no mercado"   -> lança o gasto
//   "recebi 1500 de salário" -> lança a entrada
//   "quanto gastei esse mês?"-> responde com os dados reais
// Ao abrir a página, avisa contas vencidas/vencendo, meta perto
// ou batida e gastos acima das entradas (só se houver algo).
// ============================================================

// ---------- Entendimento das frases (funções puras, testáveis) ----------
function normalizar(texto) {
  return String(texto).toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ').trim();
}

// Extrai o valor: aceita 50, 50,00, 50.00, R$ 50, 1.500,00
function extrairValor(frase) {
  const texto = normalizar(frase).replace(/r\$\s*/g, '');
  const achados = [...texto.matchAll(/(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)/g)];
  for (const achado of achados) {
    const antes = texto.slice(Math.max(0, achado.index - 5), achado.index);
    if (/\bdia\s*$/.test(antes)) continue; // "vence dia 10" não é valor
    let bruto = achado[1];
    if (bruto.includes(',')) bruto = bruto.replace(/\./g, '').replace(',', '.');
    const valor = parseFloat(bruto);
    if (valor > 0) return { valor: Math.round(valor * 100) / 100, trecho: achado[0] };
  }
  return null;
}

const CATEGORIAS_PALAVRAS = [
  ['Contas', ['luz', 'agua', 'internet', 'telefone', 'celular', 'energia', 'gas', 'boleto', 'fatura', 'cartao', 'assinatura', 'netflix', 'spotify', 'conta']],
  ['Alimentação', ['mercado', 'supermercado', 'feira', 'lanche', 'pizza', 'restaurante', 'ifood', 'comida', 'almoco', 'jantar', 'padaria', 'acai', 'hamburguer']],
  ['Transporte', ['uber', 'onibus', 'gasolina', 'combustivel', 'passagem', 'taxi', 'moto', 'carro', 'estacionamento']],
  ['Moradia', ['aluguel', 'condominio', 'casa', 'reforma', 'movel', 'moveis']],
  ['Saúde', ['farmacia', 'remedio', 'medico', 'dentista', 'exame', 'academia']],
  ['Lazer e jogos', ['jogo', 'steam', 'epic', 'cinema', 'show', 'viagem', 'passeio']],
  ['Trabalho', ['salario', 'pagamento', 'freelance', 'freela', 'venda', 'vendi', 'pix recebido', 'bonus', 'decimo']],
];
function inferirCategoria(fraseNormalizada, tipo) {
  for (const [categoria, palavras] of CATEGORIAS_PALAVRAS) {
    if (palavras.some(p => new RegExp('\\b' + p + '\\b').test(fraseNormalizada))) return categoria;
  }
  return tipo === 'entrada' ? 'Outros' : 'Outros';
}

const VERBOS_ENTRADA = ['recebi', 'ganhei', 'entrou', 'vendi', 'depositaram', 'caiu'];
const VERBOS_GASTO = ['gastei', 'paguei', 'comprei', 'saiu', 'perdi'];

// Limpa a frase para virar descrição: tira verbo, valor e preposições.
function extrairDescricao(frase, trechoValor) {
  let texto = ' ' + normalizar(frase) + ' ';
  if (trechoValor) texto = texto.replace(trechoValor, ' ');
  texto = texto.replace(/r\$/g, ' ');
  [...VERBOS_ENTRADA, ...VERBOS_GASTO, 'adiciona', 'adicionar', 'lanca', 'lancar', 'registra', 'gasto', 'entrada', 'reais', 'real']
    .forEach(v => { texto = texto.replace(new RegExp('\\b' + v + '\\b', 'g'), ' '); });
  texto = texto.replace(/\b(no|na|nos|nas|de|do|da|dos|das|com|em|para|pra|por|um|uma|o|a|os|as|hoje|ontem)\b/g, ' ');
  texto = texto.replace(/[?!.,;:]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!texto) return '';
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

// Interpreta a frase: lançar, perguntar, desfazer ou ajuda.
function interpretarFrase(frase) {
  const f = normalizar(frase);
  if (!f) return { acao: 'ajuda' };
  if (/^(desfaz|desfazer|apaga esse|exclui esse|remove esse|cancela esse)/.test(f)) return { acao: 'desfazer' };
  if (/\b(ajuda|o que voce (faz|sabe)|como funciona|exemplos?)\b/.test(f)) return { acao: 'ajuda' };
  if (/mes passado|compar/.test(f)) return { acao: 'pergunta', pergunta: 'comparacao' };
  if (/\blimite\b/.test(f)) return { acao: 'pergunta', pergunta: 'limite' };
  if (/quanto.*(gastei|gasto|saiu|saidas)/.test(f) || f === 'gastos do mes') return { acao: 'pergunta', pergunta: 'gasto-mes' };
  if (/quanto.*(entrou|recebi|ganhei|entradas)/.test(f)) return { acao: 'pergunta', pergunta: 'entrada-mes' };
  if (/\b(saldo|quanto (eu )?tenho|sobrou)\b/.test(f)) return { acao: 'pergunta', pergunta: 'saldo' };
  if (/maior gasto/.test(f)) return { acao: 'pergunta', pergunta: 'maior-gasto' };
  if (/(quais|que) contas|contas (que )?vencem|contas a (pagar|vencer)/.test(f)) return { acao: 'pergunta', pergunta: 'contas' };
  if (/\bmeta\b/.test(f)) return { acao: 'pergunta', pergunta: 'meta' };

  const achado = extrairValor(frase);
  const ehEntrada = VERBOS_ENTRADA.some(v => new RegExp('\\b' + v + '\\b').test(f))
    || /\b(salario|pagamento)\b/.test(f) && !VERBOS_GASTO.some(v => f.includes(v));
  const ehGasto = VERBOS_GASTO.some(v => new RegExp('\\b' + v + '\\b').test(f));
  if (achado && (ehEntrada || ehGasto || /^(adiciona|lanca|registra)\b/.test(f))) {
    const tipo = ehEntrada && !ehGasto ? 'entrada' : 'gasto';
    const categoria = inferirCategoria(f, tipo);
    const descricao = extrairDescricao(frase, achado.trecho)
      || (tipo === 'entrada' ? 'Entrada' : categoria);
    return { acao: 'lancar', tipo, valor: achado.valor, descricao, categoria };
  }
  if (achado) return { acao: 'sem-tipo', valor: achado.valor };
  return { acao: 'ajuda' };
}

// ---------- Respostas e avisos a partir dos dados reais ----------
function somar(transacoes, tipo) {
  return transacoes.filter(t => t.tipo === tipo).reduce((s, t) => s + t.valor, 0);
}
function doMesAtual(transacoes, hoje) {
  return transacoes.filter(t => {
    const [ano, mes] = t.data.split('-').map(Number);
    return ano === hoje.getFullYear() && mes === hoje.getMonth() + 1;
  });
}
function diasEntre(hoje, dataTexto) {
  const [a, m, d] = dataTexto.split('-').map(Number);
  const base = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate());
  return Math.round((new Date(a, m - 1, d) - base) / 86400000);
}
const fmt = (v) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });


function totaisMesAssistente(transacoes, ano, mes) {
  const doMes = transacoes.filter(t => {
    const [a, m] = t.data.split('-').map(Number);
    return a === ano && m === mes;
  });
  return {
    entradas: somar(doMes, 'entrada'),
    saidas: somar(doMes, 'gasto'),
    quantidade: doMes.length,
  };
}
function avisosLimite(dados, hoje) {
  const limites = dados.limites || { geral: 0, categorias: {} };
  const gastos = doMesAtual(dados.transacoes, hoje).filter(t => t.tipo === 'gasto');
  const avisos = [];
  const conferir = (rotulo, gasto, limite) => {
    if (!limite || limite <= 0) return;
    const pct = Math.round((gasto / limite) * 100);
    if (gasto > limite) {
      avisos.push(`🔴 Você passou do limite ${rotulo}: gastou ${fmt(gasto)} de ${fmt(limite)} (${pct}%), ${fmt(gasto - limite)} além do teto.`);
    } else if (pct >= 80) {
      avisos.push(`🟡 Perto do limite ${rotulo}: ${fmt(gasto)} de ${fmt(limite)} (${pct}%). Restam ${fmt(limite - gasto)}.`);
    }
  };
  conferir('de gasto do mês', gastos.reduce((s, t) => s + t.valor, 0), limites.geral);
  Object.entries(limites.categorias || {}).forEach(([categoria, limite]) => {
    conferir(`de ${categoria}`,
      gastos.filter(t => t.categoria === categoria).reduce((s, t) => s + t.valor, 0),
      limite);
  });
  return avisos;
}

function responderPergunta(pergunta, dados, hoje) {
  const mes = doMesAtual(dados.transacoes, hoje);
  const nomeMes = hoje.toLocaleDateString('pt-BR', { month: 'long' });
  if (pergunta === 'gasto-mes') {
    const total = somar(mes, 'gasto');
    return total > 0
      ? `Você gastou ${fmt(total)} em ${nomeMes} (${mes.filter(t => t.tipo === 'gasto').length} gasto(s)).`
      : `Você ainda não tem gastos lançados em ${nomeMes}.`;
  }
  if (pergunta === 'entrada-mes') {
    const total = somar(mes, 'entrada');
    return total > 0
      ? `Entrou ${fmt(total)} em ${nomeMes}.`
      : `Ainda não entrou nada lançado em ${nomeMes}.`;
  }
  if (pergunta === 'saldo') {
    const saldo = somar(dados.transacoes, 'entrada') - somar(dados.transacoes, 'gasto');
    const economia = somar(mes, 'entrada') - somar(mes, 'gasto');
    return `Seu saldo total é ${fmt(saldo)}. Em ${nomeMes}, entradas menos saídas dá ${fmt(economia)}.`;
  }
  if (pergunta === 'maior-gasto') {
    const gastos = mes.filter(t => t.tipo === 'gasto').sort((a, b) => b.valor - a.valor);
    return gastos.length
      ? `Seu maior gasto em ${nomeMes} foi ${gastos[0].descricao}: ${fmt(gastos[0].valor)} (${gastos[0].categoria}).`
      : `Você ainda não tem gastos lançados em ${nomeMes}.`;
  }
  if (pergunta === 'contas') {
    const abertas = (dados.contas || []).filter(c => !c.paga)
      .sort((a, b) => a.vencimento.localeCompare(b.vencimento));
    if (!abertas.length) return 'Você não tem contas a pagar cadastradas. 🎉';
    const linhas = abertas.slice(0, 6).map(c => {
      const dias = diasEntre(hoje, c.vencimento);
      const quando = dias < 0 ? `venceu há ${-dias} dia(s)` : dias === 0 ? 'vence HOJE'
        : dias === 1 ? 'vence amanhã' : `vence em ${dias} dias`;
      return `• ${c.nome}: ${fmt(c.valor)} (${quando})`;
    });
    return 'Suas contas a pagar:\n' + linhas.join('\n');
  }
  if (pergunta === 'meta') {
    if (!dados.meta) return 'Você ainda não definiu uma meta de economia. Dá para definir no painel 🎯 Meta.';
    const economia = somar(mes, 'entrada') - somar(mes, 'gasto');
    return economia >= dados.meta
      ? `🎉 Meta batida! Você guardou ${fmt(economia)} de ${fmt(dados.meta)} em ${nomeMes}.`
      : `Você guardou ${fmt(Math.max(0, economia))} de ${fmt(dados.meta)} em ${nomeMes}. Faltam ${fmt(dados.meta - economia)}.`;
  }
  if (pergunta === 'comparacao') {
    const anterior = new Date(hoje.getFullYear(), hoje.getMonth() - 1, 1);
    const nomePassado = anterior.toLocaleDateString('pt-BR', { month: 'long' });
    const atual = totaisMesAssistente(dados.transacoes, hoje.getFullYear(), hoje.getMonth() + 1);
    const passado = totaisMesAssistente(dados.transacoes, anterior.getFullYear(), anterior.getMonth() + 1);
    if (passado.quantidade === 0) {
      return `Ainda não há lançamentos em ${nomePassado} para comparar. Neste mês: gastos ${fmt(atual.saidas)}, entradas ${fmt(atual.entradas)}.`;
    }
    let frase;
    if (passado.saidas === 0) {
      frase = atual.saidas > 0
        ? `Em ${nomePassado} você não gastou nada; neste mês já foram ${fmt(atual.saidas)}.`
        : `Você não gastou nada neste mês nem em ${nomePassado}.`;
    } else {
      const pct = Math.round(Math.abs(((atual.saidas - passado.saidas) / passado.saidas) * 100));
      frase = pct === 0
        ? `Seus gastos estão iguais aos de ${nomePassado} (${fmt(atual.saidas)}).`
        : atual.saidas < passado.saidas
          ? `🎉 Você gastou ${pct}% a menos que em ${nomePassado} (${fmt(atual.saidas)} contra ${fmt(passado.saidas)}).`
          : `⚠️ Você gastou ${pct}% a mais que em ${nomePassado} (${fmt(atual.saidas)} contra ${fmt(passado.saidas)}).`;
    }
    return frase + ` Entradas: ${fmt(atual.entradas)} neste mês, ${fmt(passado.entradas)} em ${nomePassado}. Economia: ${fmt(atual.entradas - atual.saidas)} contra ${fmt(passado.entradas - passado.saidas)}.`;
  }
  if (pergunta === 'limite') {
    const limites = dados.limites || { geral: 0, categorias: {} };
    const temCategoria = Object.keys(limites.categorias || {}).length > 0;
    if (!limites.geral && !temCategoria) {
      return 'Você ainda não definiu um limite de gasto. Dá para definir no painel 🚦 Limite de gasto, o geral do mês e/ou por categoria.';
    }
    const avisos = avisosLimite(dados, hoje);
    if (avisos.length) return avisos.join('\n');
    const gastos = doMesAtual(dados.transacoes, hoje).filter(t => t.tipo === 'gasto');
    const total = gastos.reduce((s, t) => s + t.valor, 0);
    return limites.geral
      ? `Você está dentro do limite: gastou ${fmt(total)} de ${fmt(limites.geral)} neste mês (${Math.round((total / limites.geral) * 100)}%). Restam ${fmt(limites.geral - total)}.`
      : 'Você está dentro dos limites por categoria neste mês. ✅';
  }
  return 'Não entendi. Digite "ajuda" para ver exemplos.';
}

// Avisos ao abrir a página (só o que os dados realmente mostram).
function gerarAvisos(dados, hoje) {
  const avisos = [];
  const abertas = (dados.contas || []).filter(c => !c.paga);
  abertas.filter(c => diasEntre(hoje, c.vencimento) < 0)
    .forEach(c => avisos.push(`🔴 A conta "${c.nome}" (${fmt(c.valor)}) venceu há ${-diasEntre(hoje, c.vencimento)} dia(s).`));
  abertas.filter(c => diasEntre(hoje, c.vencimento) === 0)
    .forEach(c => avisos.push(`🟡 A conta "${c.nome}" (${fmt(c.valor)}) vence HOJE.`));
  abertas.filter(c => diasEntre(hoje, c.vencimento) === 1)
    .forEach(c => avisos.push(`🔵 A conta "${c.nome}" (${fmt(c.valor)}) vence amanhã.`));
  const mes = doMesAtual(dados.transacoes, hoje);
  const entradas = somar(mes, 'entrada');
  const saidas = somar(mes, 'gasto');
  if (dados.meta > 0) {
    const economia = entradas - saidas;
    if (economia >= dados.meta) avisos.push(`🎉 Meta de economia batida: ${fmt(economia)} de ${fmt(dados.meta)}!`);
    else if (economia >= dados.meta * 0.8) avisos.push(`🎯 Você está perto da meta: ${fmt(economia)} de ${fmt(dados.meta)}.`);
  }
  avisosLimite(dados, hoje).forEach(a => avisos.push(a));
  if (saidas > entradas && saidas > 0) {
    avisos.push(`⚠️ Neste mês você gastou ${fmt(saidas)} e entrou ${fmt(entradas)}: está ${fmt(saidas - entradas)} no vermelho.`);
  }
  return avisos;
}

const TEXTO_AJUDA = 'Posso lançar e responder por aqui. Exemplos:\n'
  + '• "gastei 50 no mercado"\n'
  + '• "paguei 30 de luz"\n'
  + '• "recebi 1500 de salário"\n'
  + '• "quanto gastei esse mês?"\n'
  + '• "qual meu saldo?"\n'
  + '• "quais contas vencem?"\n'
  + '• "compare com o mês passado"\n'
  + '• "como está meu limite?"\n'
  + '• "desfaz" (apaga o último lançamento que eu fiz)';

// Para testar no Node sem navegador.
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { interpretarFrase, responderPergunta, gerarAvisos, extrairValor, avisosLimite };
}

// ---------- Chat na tela (só no navegador) ----------
if (typeof document !== 'undefined') {
  let ultimoLancamentoId = null;
  let avisosMostrados = false;

  function adicionarMensagem(texto, quem, botoes) {
    const caixa = document.getElementById('assistente-mensagens');
    const div = document.createElement('div');
    div.className = 'msg ' + quem;
    div.textContent = texto;
    if (botoes) {
      const linha = document.createElement('div');
      linha.className = 'msg-botoes';
      botoes.forEach(([rotulo, aoClicar]) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = rotulo;
        b.addEventListener('click', aoClicar);
        linha.appendChild(b);
      });
      div.appendChild(linha);
    }
    caixa.appendChild(div);
    caixa.scrollTop = caixa.scrollHeight;
    return div;
  }

  function dadosAtuais() {
    return { transacoes: estado.transacoes, meta: estado.meta, contas: estado.contas, limites: estado.limites };
  }

  // Chamado pelo app.txt depois que os dados carregam.
  window.assistenteAoAbrir = function () {
    if (avisosMostrados) return;
    avisosMostrados = true;
    const avisos = gerarAvisos(dadosAtuais(), new Date());
    const selo = document.getElementById('assistente-selo');
    const nome = String((typeof estado !== 'undefined' && estado.nome) || '').trim();
    const oi = nome ? `Oi, ${nome}!` : 'Oi!';
    if (avisos.length) {
      selo.textContent = avisos.length;
      selo.hidden = false;
      adicionarMensagem(oi + ' Tenho avisos para você:\n' + avisos.join('\n'), 'assistente');
    } else {
      selo.hidden = true;
      adicionarMensagem(oi + ' Sou seu assistente de finanças. ' + TEXTO_AJUDA, 'assistente');
    }
  };

  async function desfazerUltimo() {
    if (!ultimoLancamentoId) {
      adicionarMensagem('Não tenho lançamento meu para desfazer agora.', 'assistente');
      return;
    }
    try {
      await chamarApi({ acao: 'excluir', id: ultimoLancamentoId });
      ultimoLancamentoId = null;
      adicionarMensagem('Pronto, apaguei o último lançamento. 🗑️', 'assistente');
    } catch (e) {
      adicionarMensagem('Não consegui apagar: ' + e.message, 'assistente');
    }
  }

  async function processarFrase(frase) {
    adicionarMensagem(frase, 'usuario');
    const entendimento = interpretarFrase(frase);
    if (entendimento.acao === 'ajuda') {
      adicionarMensagem(TEXTO_AJUDA, 'assistente');
    } else if (entendimento.acao === 'desfazer') {
      await desfazerUltimo();
    } else if (entendimento.acao === 'pergunta') {
      adicionarMensagem(responderPergunta(entendimento.pergunta, dadosAtuais(), new Date()), 'assistente');
    } else if (entendimento.acao === 'sem-tipo') {
      adicionarMensagem(`Achei o valor ${reais(entendimento.valor)}, mas não sei se é entrada ou gasto. `
        + 'Tente "gastei ' + entendimento.valor + ' ..." ou "recebi ' + entendimento.valor + ' ...".', 'assistente');
    } else if (entendimento.acao === 'lancar') {
      const idsAntes = new Set(estado.transacoes.map(t => t.id));
      try {
        await chamarApi({
          acao: 'adicionar',
          tipo: entendimento.tipo,
          descricao: entendimento.descricao,
          categoria: entendimento.categoria,
          valor: entendimento.valor,
          data: hojeTexto(),
        });
        const novo = estado.transacoes.find(t => !idsAntes.has(t.id));
        ultimoLancamentoId = novo ? novo.id : null;
        const sinal = entendimento.tipo === 'entrada' ? '➕ Entrada' : '➖ Gasto';
        adicionarMensagem(
          `Lançado! ${sinal}: ${entendimento.descricao} — ${reais(entendimento.valor)} `
          + `(${entendimento.categoria}, hoje). Se errei, é só corrigir:`,
          'assistente',
          [
            ['↩️ Desfazer', desfazerUltimo],
            ['✏️ Editar', () => { if (ultimoLancamentoId) window.editar(ultimoLancamentoId); }],
          ],
        );
        avisosLimite(dadosAtuais(), new Date())
          .forEach(a => adicionarMensagem(a, 'assistente'));
      } catch (e) {
        adicionarMensagem('Não consegui lançar: ' + e.message, 'assistente');
      }
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    const botao = document.getElementById('assistente-botao');
    const painel = document.getElementById('assistente-painel');
    const formulario = document.getElementById('assistente-form');
    const campo = document.getElementById('assistente-campo');
    botao.addEventListener('click', () => {
      painel.hidden = !painel.hidden;
      if (!painel.hidden) {
        document.getElementById('assistente-selo').hidden = true;
        campo.focus();
      }
    });
    document.getElementById('assistente-fechar').addEventListener('click', () => { painel.hidden = true; });
    formulario.addEventListener('submit', async (e) => {
      e.preventDefault();
      const frase = campo.value.trim();
      if (!frase) return;
      campo.value = '';
      await processarFrase(frase);
    });
    document.querySelectorAll('.assistente-exemplo').forEach(chip => {
      chip.addEventListener('click', () => processarFrase(chip.textContent.trim()));
    });
  });
}
