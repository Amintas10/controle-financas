// ============================================================
// Controle de Finanças - comportamento da página (front-end)
// Versão publicada: dados no navegador (localStorage), sem servidor.
// ============================================================

const estado = {
  transacoes: [],
  meta: 0,
  contas: [],
  recorrencias: [],
  limites: { geral: 0, categorias: {} },
  nome: '',
  dadosCarregados: false,
  mes: new Date(),      // mês que está sendo exibido
  editandoId: null,     // id do lançamento em edição (ou null)
};

const $ = (id) => document.getElementById(id);
const reais = (v) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const icones = {
  'Alimentação': '🍔', 'Transporte': '🚌', 'Moradia': '🏠', 'Contas': '🧾',
  'Lazer e jogos': '🎮', 'Saúde': '💊', 'Trabalho': '💼', 'Outros': '📌',
};

// ---------- Dados salvos no navegador (localStorage) ----------
// Nesta versão publicada não há servidor: os dados de cada pessoa
// ficam no aparelho dela. Ninguém vê os dados de ninguém.
const CHAVE_DADOS = 'controle-financas-dados-v1';

function dadosIniciais() {
  return { transacoes: [], meta: 0, contas: [], recorrencias: [],
           limites: { geral: 0, categorias: {} }, nome: '' };
}
function lerDados() {
  let dados = dadosIniciais();
  try {
    const bruto = localStorage.getItem(CHAVE_DADOS);
    if (bruto) {
      const lido = JSON.parse(bruto);
      if (lido && Array.isArray(lido.transacoes)) dados = { ...dadosIniciais(), ...lido };
    }
  } catch (e) { /* dados ilegíveis: começa vazio, sem inventar */ }
  if (!dados.limites || typeof dados.limites !== 'object') dados.limites = { geral: 0, categorias: {} };
  if (!dados.limites.categorias || typeof dados.limites.categorias !== 'object') dados.limites.categorias = {};
  if (typeof dados.nome !== 'string') dados.nome = '';
  if (!Array.isArray(dados.contas)) dados.contas = [];
  if (!Array.isArray(dados.recorrencias)) dados.recorrencias = [];
  return dados;
}
function salvarDados(dados) {
  localStorage.setItem(CHAVE_DADOS, JSON.stringify(dados));
}
function novoId(prefixo) {
  return prefixo + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}
function arredondar(v) { return Math.round(Number(v || 0) * 100) / 100; }
function hojeISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// ---------- Fixos mensais (recorrências) ----------
// Mesmo comportamento da versão local: cria os meses que faltam
// (lançamentos até o mês atual, contas até o mês seguinte),
// sem duplicar; cancelar para os próximos e mantém o histórico.
function mesSeguinte(competencia) {
  const [ano, mes] = competencia.split('-').map(Number);
  const d = new Date(ano, mes, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}
function dataDoMes(dia, competencia) {
  const [ano, mes] = competencia.split('-').map(Number);
  const ultimoDia = new Date(ano, mes, 0).getDate();
  return `${competencia}-${String(Math.min(dia, ultimoDia)).padStart(2, '0')}`;
}
function gerarRecorrencias(dados) {
  let mudou = false;
  const mesAtual = hojeISO().slice(0, 7);
  for (const rec of dados.recorrencias) {
    if (!rec.ativa) continue;
    const limite = rec.origem === 'conta' ? mesSeguinte(mesAtual) : mesAtual;
    let competencia = rec.inicio;
    for (let i = 0; i < 240 && competencia <= limite; i++) {
      if (rec.origem === 'conta') {
        const existe = dados.contas.some(c => c.recorrenciaId === rec.id && c.competencia === competencia);
        if (!existe) {
          dados.contas.push({ id: novoId('c'), nome: rec.descricao, valor: rec.valor,
            vencimento: dataDoMes(rec.dia, competencia), paga: false,
            dataPagamento: null, transacaoId: null,
            recorrenciaId: rec.id, competencia });
          mudou = true;
        }
      } else {
        const existe = dados.transacoes.some(t => t.recorrenciaId === rec.id && t.competencia === competencia);
        if (!existe) {
          dados.transacoes.push({ id: novoId('t'), tipo: rec.tipo, descricao: rec.descricao,
            categoria: rec.categoria, valor: rec.valor,
            data: dataDoMes(rec.dia, competencia),
            recorrenciaId: rec.id, competencia });
          mudou = true;
        }
      }
      competencia = mesSeguinte(competencia);
    }
  }
  return mudou;
}

// ---------- Ações (equivalentes às do api.php local) ----------
function processarAcao(dados, corpo) {
  const acao = corpo.acao || 'listar';
  if (acao === 'listar') return;

  if (acao === 'adicionar' || acao === 'editar') {
    const tipo = corpo.tipo === 'entrada' ? 'entrada' : 'gasto';
    const descricao = String(corpo.descricao || '').trim();
    const categoria = String(corpo.categoria || 'Outros').trim();
    const valor = arredondar(corpo.valor);
    const data = corpo.data || hojeISO();
    if (!descricao || valor <= 0) throw new Error('Informe descrição e um valor maior que zero.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) throw new Error('Data inválida.');
    if (acao === 'adicionar') {
      const nova = { id: novoId('t'), tipo, descricao, categoria, valor, data };
      if (corpo.repetir) {
        const recId = novoId('r');
        dados.recorrencias.push({ id: recId, origem: 'transacao', tipo, descricao,
          categoria, valor, dia: Number(data.slice(8, 10)),
          inicio: data.slice(0, 7), ativa: true });
        nova.recorrenciaId = recId;
        nova.competencia = data.slice(0, 7);
      }
      dados.transacoes.push(nova);
    } else {
      const t = dados.transacoes.find(x => x.id === corpo.id);
      if (!t) throw new Error('Lançamento não encontrado.');
      Object.assign(t, { tipo, descricao, categoria, valor, data });
    }
    return;
  }

  if (acao === 'excluir') {
    const antes = dados.transacoes.length;
    dados.transacoes = dados.transacoes.filter(t => t.id !== corpo.id);
    if (dados.transacoes.length === antes) throw new Error('Lançamento não encontrado.');
    return;
  }

  if (acao === 'conta-adicionar') {
    const nome = String(corpo.nome || '').trim();
    const valor = arredondar(corpo.valor);
    const vencimento = corpo.vencimento || '';
    if (!nome || valor <= 0) throw new Error('Informe o nome da conta e um valor maior que zero.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(vencimento)) throw new Error('Data de vencimento inválida.');
    const novaConta = { id: novoId('c'), nome, valor, vencimento,
      paga: false, dataPagamento: null, transacaoId: null };
    if (corpo.repetir) {
      const recId = novoId('r');
      dados.recorrencias.push({ id: recId, origem: 'conta', tipo: 'gasto',
        descricao: nome, categoria: 'Contas', valor,
        dia: Number(vencimento.slice(8, 10)),
        inicio: vencimento.slice(0, 7), ativa: true });
      novaConta.recorrenciaId = recId;
      novaConta.competencia = vencimento.slice(0, 7);
    }
    dados.contas.push(novaConta);
    return;
  }

  if (acao === 'recorrencia-cancelar') {
    const rec = dados.recorrencias.find(r => r.id === corpo.id);
    if (!rec) throw new Error('Fixo mensal não encontrado.');
    rec.ativa = false;
    return;
  }

  if (acao === 'conta-pagar') {
    const conta = dados.contas.find(c => c.id === corpo.id);
    if (!conta) throw new Error('Conta não encontrada.');
    if (conta.paga) throw new Error('Essa conta já está marcada como paga.');
    const transacaoId = novoId('t');
    dados.transacoes.push({ id: transacaoId, tipo: 'gasto', descricao: conta.nome,
      categoria: 'Contas', valor: conta.valor, data: hojeISO() });
    conta.paga = true;
    conta.dataPagamento = hojeISO();
    conta.transacaoId = transacaoId;
    return;
  }

  if (acao === 'conta-excluir') {
    const antes = dados.contas.length;
    dados.contas = dados.contas.filter(c => c.id !== corpo.id);
    if (dados.contas.length === antes) throw new Error('Conta não encontrada.');
    return;
  }

  if (acao === 'meta') {
    dados.meta = Math.max(0, arredondar(corpo.meta));
    return;
  }

  if (acao === 'nome') {
    dados.nome = String(corpo.nome || '').replace(/\s+/g, ' ').trim().slice(0, 60);
    return;
  }

  if (acao === 'limite') {
    const valor = Math.max(0, arredondar(corpo.valor));
    const categoria = String(corpo.categoria || '').trim();
    if (!categoria || categoria === 'geral') dados.limites.geral = valor;
    else if (valor > 0) dados.limites.categorias[categoria] = valor;
    else delete dados.limites.categorias[categoria];
    return;
  }

  throw new Error('Ação desconhecida.');
}

async function chamarApi(corpo) {
  const dados = lerDados();
  gerarRecorrencias(dados);
  processarAcao(dados, corpo);
  gerarRecorrencias(dados);
  salvarDados(dados);
  estado.transacoes = dados.transacoes;
  estado.meta = dados.meta;
  estado.contas = dados.contas || [];
  estado.recorrencias = dados.recorrencias || [];
  estado.limites = dados.limites || { geral: 0, categorias: {} };
  estado.nome = dados.nome || '';
  estado.dadosCarregados = true;
  desenhar();
}

// ---------- Ajudantes de data ----------
function mesmoMes(dataTexto, referencia) {
  const [ano, mes] = dataTexto.split('-').map(Number);
  return ano === referencia.getFullYear() && mes === referencia.getMonth() + 1;
}
function dataBonita(dataTexto) {
  const [ano, mes, dia] = dataTexto.split('-');
  return `${dia}/${mes}/${ano}`;
}

// ---------- Saudação personalizada por horário ----------
// De manhã "Bom dia, [nome]", de tarde "Boa tarde, [nome]",
// de noite "Boa noite, [nome]". O nome é o que a própria pessoa
// informou (salvo nos dados dela); sem nome, só a saudação.
function saudacaoPorHora(hora, nome) {
  const periodo = hora < 12 ? 'Bom dia' : hora < 18 ? 'Boa tarde' : 'Boa noite';
  const nomeLimpo = String(nome || '').trim();
  return nomeLimpo ? `${periodo}, ${nomeLimpo} 👋` : `${periodo} 👋`;
}
function desenharSaudacao() {
  const temNome = Boolean(String(estado.nome || '').trim());
  const saudacao = $('saudacao');
  saudacao.textContent = saudacaoPorHora(new Date().getHours(), estado.nome);
  // Com nome salvo, nenhum campo/botão de nome fica na tela: só a
  // saudação. Para trocar depois, clicar na própria saudação abre
  // a edição. Sem nome, o convite para informar continua aparecendo.
  saudacao.classList.toggle('saudacao-clicavel', temNome);
  saudacao.title = temNome ? 'Clique para trocar o nome' : '';
  $('nome-editar').textContent = '✏️ Informar meu nome para a saudação';
  $('nome-editar').hidden = !estado.dadosCarregados || temNome || !$('nome-form').hidden;
}

// ---------- Desenhar a tela ----------
function desenhar() {
  const doMes = estado.transacoes.filter(t => mesmoMes(t.data, estado.mes));
  const entradas = doMes.filter(t => t.tipo === 'entrada').reduce((s, t) => s + t.valor, 0);
  const saidas = doMes.filter(t => t.tipo === 'gasto').reduce((s, t) => s + t.valor, 0);
  const saldoTotal = estado.transacoes.reduce(
    (s, t) => s + (t.tipo === 'entrada' ? t.valor : -t.valor), 0);

  $('mes-atual').textContent = estado.mes.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  $('saldo').textContent = reais(saldoTotal);
  $('entradas').textContent = reais(entradas);
  $('saidas').textContent = reais(saidas);
  $('economia').textContent = reais(entradas - saidas);
  $('economia').className = entradas - saidas >= 0 ? 'verde' : 'vermelho';
  $('economia-info').textContent = entradas > 0
    ? `você guardou ${Math.round(((entradas - saidas) / entradas) * 100)}% do que entrou`
    : 'entradas − saídas';

  desenharSaudacao();
  desenharComparacao();
  desenharLimites(saidas);
  desenharContas();
  desenharFixos();
  desenharGrafico();
  desenharCategorias(doMes, saidas);
  desenharMeta(entradas - saidas);
  desenharLista(doMes);
}

// ---------- Contas a pagar ----------
function escapar(texto) {
  return String(texto).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}
function hojeTexto() {
  const d = new Date();
  const mes = String(d.getMonth() + 1).padStart(2, '0');
  const dia = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mes}-${dia}`;
}
function diasAte(dataTexto) {
  const [a1, m1, d1] = hojeTexto().split('-').map(Number);
  const [a2, m2, d2] = dataTexto.split('-').map(Number);
  return Math.round((new Date(a2, m2 - 1, d2) - new Date(a1, m1 - 1, d1)) / 86400000);
}
function desenharContas() {
  const abertas = estado.contas.filter(c => !c.paga)
    .sort((a, b) => a.vencimento.localeCompare(b.vencimento));
  const pagas = estado.contas.filter(c => c.paga)
    .sort((a, b) => (b.dataPagamento || '').localeCompare(a.dataPagamento || ''));
  const vencidas = abertas.filter(c => diasAte(c.vencimento) < 0);
  const hoje = abertas.filter(c => diasAte(c.vencimento) === 0);
  const proximas = abertas.filter(c => diasAte(c.vencimento) >= 1 && diasAte(c.vencimento) <= 7);
  const depois = abertas.filter(c => diasAte(c.vencimento) > 7);

  // Faixa de aviso no topo
  const alerta = $('alerta-contas');
  const avisos = [];
  // Aviso de limite de gasto (mês atual, não o mês navegado)
  const agora = new Date();
  if (estado.mes.getFullYear() === agora.getFullYear()
      && estado.mes.getMonth() === agora.getMonth()) {
    const limites = estado.limites || { geral: 0, categorias: {} };
    const gastosMes = estado.transacoes
      .filter(t => mesmoMes(t.data, agora) && t.tipo === 'gasto');
    const totalMes = gastosMes.reduce((s, t) => s + t.valor, 0);
    const geral = situacaoLimite(totalMes, limites.geral);
    if (geral && geral.estado === 'estourou') {
      avisos.push(`🔴 Você passou do limite de gasto do mês: ${reais(totalMes)} de ${reais(limites.geral)}.`);
    } else if (geral && geral.estado === 'perto') {
      avisos.push(`🟡 Perto do limite de gasto do mês: ${reais(totalMes)} de ${reais(limites.geral)} (${Math.round(geral.percentual)}%).`);
    }
    Object.entries(limites.categorias || {}).forEach(([categoria, limite]) => {
      const gasto = gastosMes.filter(t => t.categoria === categoria)
        .reduce((s, t) => s + t.valor, 0);
      const s = situacaoLimite(gasto, limite);
      if (s && s.estado === 'estourou') avisos.push(`🔴 Limite de ${escapar(categoria)} estourado: ${reais(gasto)} de ${reais(limite)}.`);
      else if (s && s.estado === 'perto') avisos.push(`🟡 Perto do limite de ${escapar(categoria)}: ${reais(gasto)} de ${reais(limite)} (${Math.round(s.percentual)}%).`);
    });
  }
  if (vencidas.length) avisos.push(`🔴 ${vencidas.length} conta(s) vencida(s): ${vencidas.map(c => escapar(c.nome)).join(', ')}`);
  if (hoje.length) avisos.push(`🟡 Vence hoje: ${hoje.map(c => escapar(c.nome)).join(', ')}`);
  alerta.innerHTML = avisos.join('<br>');
  alerta.hidden = avisos.length === 0;

  const linha = (c, classe, selo) => `
    <li class="conta ${classe}">
      <div class="info">
        <strong>${escapar(c.nome)} <span class="selo ${classe}">${selo}</span>${c.recorrenciaId ? ' <span class="selo proxima" title="Conta fixa mensal">🔁 fixa</span>' : ''}</strong>
        <small>${c.paga ? 'Paga em ' + dataBonita(c.dataPagamento) : 'Vence em ' + dataBonita(c.vencimento)}</small>
      </div>
      <span class="valor">${reais(c.valor)}</span>
      <span class="acoes">
        ${c.paga ? '' : `<button class="botao pagar" onclick="pagarConta('${c.id}')">Marcar paga</button>`}
        <button title="Excluir conta" onclick="excluirConta('${c.id}')">🗑️</button>
      </span>
    </li>`;
  const grupo = (titulo, contas, classe, selo) => contas.length ? `
    <h3 class="contas-grupo ${classe}">${titulo}</h3>
    <ul class="lista">${contas.map(c => linha(c, classe, typeof selo === 'function' ? selo(c) : selo)).join('')}</ul>` : '';

  $('lista-contas').innerHTML =
    grupo('🔴 Vencidas', vencidas, 'vencida', c => `venceu há ${-diasAte(c.vencimento)} dia(s)`)
    + grupo('🟡 Vencendo hoje', hoje, 'hoje', 'hoje')
    + grupo('🔵 Próximas (7 dias)', proximas, 'proxima', c => `em ${diasAte(c.vencimento)} dia(s)`)
    + grupo('⚪ Mais pra frente', depois, 'depois', c => `em ${diasAte(c.vencimento)} dias`)
    + grupo('✅ Pagas', pagas, 'paga', 'paga')
    || '<p class="vazio">Nenhuma conta cadastrada. Cadastre acima para ser avisado do vencimento.</p>';
}
window.pagarConta = async (id) => {
  const c = estado.contas.find(x => x.id === id);
  if (!confirm(`Marcar "${c.nome}" (${reais(c.valor)}) como paga?\nIsso lança o gasto em Transações, na categoria Contas.`)) return;
  try { await chamarApi({ acao: 'conta-pagar', id }); }
  catch (e) { alert(e.message); }
};
window.excluirConta = async (id) => {
  const c = estado.contas.find(x => x.id === id);
  if (!confirm(`Excluir a conta "${c.nome}"?${c.paga ? '\nO gasto já lançado em Transações continua lá.' : ''}`)) return;
  try { await chamarApi({ acao: 'conta-excluir', id }); }
  catch (e) { alert(e.message); }
};

// ---------- Fixos mensais ----------
function desenharFixos() {
  const ativos = estado.recorrencias.filter(r => r.ativa);
  $('lista-fixos').innerHTML = ativos.length ? `<ul class="lista">${ativos.map(r => `
    <li>
      <div class="icone">🔁</div>
      <div class="info">
        <strong>${escapar(r.descricao)}</strong>
        <small>${r.origem === 'conta' ? 'Conta fixa' : (r.tipo === 'entrada' ? 'Entrada fixa' : 'Gasto fixo')} • todo dia ${r.dia} • ${escapar(r.categoria)}</small>
      </div>
      <span class="valor ${r.tipo === 'entrada' && r.origem !== 'conta' ? 'verde' : 'vermelho'}">${reais(r.valor)}</span>
      <span class="acoes">
        <button class="botao cancelar-fixo" onclick="cancelarFixo('${r.id}')">Cancelar repetição</button>
      </span>
    </li>`).join('')}</ul>`
    : '<p class="vazio">Nenhum fixo mensal ainda.</p>';
}
window.cancelarFixo = async (id) => {
  const r = estado.recorrencias.find(x => x.id === id);
  if (!confirm(`Cancelar a repetição de "${r.descricao}"?\nOs meses já lançados continuam; só para de criar os próximos.`)) return;
  try { await chamarApi({ acao: 'recorrencia-cancelar', id }); }
  catch (e) { alert(e.message); }
};

// ---------- Funções puras: pizza e planilha (testáveis) ----------
// INICIO-FUNCOES-PURAS
const coresPizza = ['#0a5cff', '#2ee59d', '#ffd166', '#ff6b7a', '#9b7bff', '#4dd0e1', '#ff9f43', '#a9bce0'];
function montarPizzaSvg(entradas, total) {
  // entradas: [[categoria, valor], ...] ordenado. Rosca em SVG puro,
  // sem biblioteca: cada fatia é um círculo com traço parcial.
  const raio = 70, circunferencia = 2 * Math.PI * raio;
  let acumulado = 0;
  const fatias = entradas.map(([categoria, valor], i) => {
    const fracao = total > 0 ? valor / total : 0;
    const comprimento = fracao * circunferencia;
    const fatia = `<circle cx="90" cy="90" r="${raio}" fill="none" stroke="${coresPizza[i % coresPizza.length]}" stroke-width="34" stroke-dasharray="${comprimento.toFixed(2)} ${(circunferencia - comprimento).toFixed(2)}" stroke-dashoffset="${(-acumulado * circunferencia).toFixed(2)}" transform="rotate(-90 90 90)"><title>${categoria}: ${reais(valor)} (${Math.round(fracao * 100)}%)</title></circle>`;
    acumulado += fracao;
    return fatia;
  }).join('');
  const legenda = entradas.map(([categoria, valor], i) => `
    <li><span class="ponto" style="background:${coresPizza[i % coresPizza.length]}"></span>
    ${categoria} <strong>${reais(valor)} (${Math.round((valor / total) * 100)}%)</strong></li>`).join('');
  return `<div class="pizza-wrap">
    <svg viewBox="0 0 180 180" class="pizza" role="img" aria-label="Gráfico de pizza de gastos por categoria">
      ${fatias}
      <text x="90" y="86" text-anchor="middle" class="pizza-total-rotulo">Gastos do mês</text>
      <text x="90" y="106" text-anchor="middle" class="pizza-total">${reais(total)}</text>
    </svg>
    <ul class="pizza-legenda">${legenda}</ul>
  </div>`;
}
function campoCsv(texto) {
  const t = String(texto);
  return /[;"\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
}
function gerarCsv(transacoes) {
  // CSV para o Excel brasileiro: separador ;, valor com vírgula
  // decimal (sem ponto de milhar, para virar número) e BOM no
  // começo para os acentos abrirem certo.
  const linhas = ['Data;Descrição;Categoria;Tipo;Valor'];
  [...transacoes]
    .sort((a, b) => a.data.localeCompare(b.data))
    .forEach(t => {
      const [ano, mes, dia] = t.data.split('-');
      linhas.push([
        `${dia}/${mes}/${ano}`,
        campoCsv(t.descricao),
        campoCsv(t.categoria),
        t.tipo === 'entrada' ? 'Entrada' : 'Gasto',
        t.valor.toFixed(2).replace('.', ','),
      ].join(';'));
    });
  return '\uFEFF' + linhas.join('\r\n') + '\r\n';
}
// FIM-FUNCOES-PURAS


// ---------- Comparação com o mês passado e limite de gasto ----------
// INICIO-COMPARACAO-LIMITE
function totaisDoMes(transacoes, ano, mes) {
  const doMes = transacoes.filter(t => {
    const [a, m] = t.data.split('-').map(Number);
    return a === ano && m === mes;
  });
  const entradas = doMes.filter(t => t.tipo === 'entrada').reduce((s, t) => s + t.valor, 0);
  const saidas = doMes.filter(t => t.tipo === 'gasto').reduce((s, t) => s + t.valor, 0);
  return { entradas, saidas, economia: entradas - saidas, quantidade: doMes.length };
}
function compararComMesPassado(transacoes, referencia) {
  const ano = referencia.getFullYear(), mes = referencia.getMonth() + 1;
  const anterior = new Date(ano, mes - 2, 1);
  const atual = totaisDoMes(transacoes, ano, mes);
  const passado = totaisDoMes(transacoes, anterior.getFullYear(), anterior.getMonth() + 1);
  const variacao = (agora, antes) => antes > 0
    ? { diferenca: agora - antes, percentual: ((agora - antes) / antes) * 100 }
    : { diferenca: agora - antes, percentual: null };
  return {
    atual, passado,
    nomeMesPassado: anterior.toLocaleDateString('pt-BR', { month: 'long' }),
    gastos: variacao(atual.saidas, passado.saidas),
    entradas: variacao(atual.entradas, passado.entradas),
    economia: variacao(atual.economia, passado.economia),
  };
}
function fraseComparacaoGastos(comp) {
  if (comp.passado.quantidade === 0) {
    return `Ainda não há lançamentos em ${comp.nomeMesPassado} para comparar.`;
  }
  if (comp.gastos.percentual === null) {
    return comp.atual.saidas > 0
      ? `Em ${comp.nomeMesPassado} você não gastou nada; neste mês já foram ${reais(comp.atual.saidas)}.`
      : `Você não gastou nada neste mês nem em ${comp.nomeMesPassado}.`;
  }
  const pct = Math.round(Math.abs(comp.gastos.percentual));
  if (pct === 0) return `Seus gastos estão iguais aos de ${comp.nomeMesPassado} (${reais(comp.atual.saidas)}).`;
  return comp.gastos.diferenca < 0
    ? `🎉 Você gastou ${pct}% a menos que em ${comp.nomeMesPassado} (${reais(-comp.gastos.diferenca)} a menos).`
    : `⚠️ Você gastou ${pct}% a mais que em ${comp.nomeMesPassado} (${reais(comp.gastos.diferenca)} a mais).`;
}
function situacaoLimite(gasto, limite) {
  if (!limite || limite <= 0) return null;
  const percentual = (gasto / limite) * 100;
  return {
    gasto, limite, percentual,
    restante: limite - gasto,
    estado: gasto > limite ? 'estourou' : percentual >= 80 ? 'perto' : 'ok',
  };
}
// FIM-COMPARACAO-LIMITE

function linhaComparacao(rotulo, atual, passado, variacao, menorEhBom) {
  const sinal = variacao.diferenca > 0 ? '+' : variacao.diferenca < 0 ? '−' : '';
  const pct = variacao.percentual === null ? 'sem base no mês passado'
    : `${sinal}${Math.round(Math.abs(variacao.percentual))}%`;
  const bom = variacao.diferenca === 0 ? '' :
    ((variacao.diferenca < 0) === menorEhBom ? 'verde' : 'vermelho');
  return `<div class="categoria-linha"><div class="linha">
    <span>${rotulo}</span>
    <strong>${reais(atual)} <small class="${bom}">(${pct} vs ${reais(passado)})</small></strong>
  </div></div>`;
}
function desenharComparacao() {
  const comp = compararComMesPassado(estado.transacoes, estado.mes);
  $('comparacao-conteudo').innerHTML =
    `<p class="comparacao-frase">${fraseComparacaoGastos(comp)}</p>`
    + linhaComparacao('💸 Gastos', comp.atual.saidas, comp.passado.saidas, comp.gastos, true)
    + linhaComparacao('💵 Entradas', comp.atual.entradas, comp.passado.entradas, comp.entradas, false)
    + linhaComparacao('🐷 Economia', comp.atual.economia, comp.passado.economia, comp.economia, false);
}

function barraLimite(situacao, rotulo) {
  const largura = Math.min(100, situacao.percentual);
  const classe = situacao.estado === 'estourou' ? 'estourou'
    : situacao.estado === 'perto' ? 'perto' : '';
  const aviso = situacao.estado === 'estourou'
    ? `🔴 Passou do limite! Você gastou ${reais(situacao.gasto)} de ${reais(situacao.limite)} (${Math.round(situacao.percentual)}%), ${reais(-situacao.restante)} além do teto.`
    : situacao.estado === 'perto'
      ? `🟡 Perto do limite: ${reais(situacao.gasto)} de ${reais(situacao.limite)} (${Math.round(situacao.percentual)}%). Restam ${reais(situacao.restante)}.`
      : `${reais(situacao.gasto)} de ${reais(situacao.limite)} (${Math.round(situacao.percentual)}%). Restam ${reais(situacao.restante)}.`;
  return `<div class="categoria-linha">
    <div class="linha"><span>${rotulo}</span><strong>${Math.round(situacao.percentual)}%</strong></div>
    <div class="barra"><div class="barra-preenchida ${classe}" style="width:${largura}%"></div></div>
    <p class="meta-info ${classe}">${aviso}</p>
  </div>`;
}
function desenharLimites(saidasDoMes) {
  const limites = estado.limites || { geral: 0, categorias: {} };
  if (document.activeElement !== $('limite-geral-valor')) {
    $('limite-geral-valor').value = limites.geral || '';
  }
  const geral = situacaoLimite(saidasDoMes, limites.geral);
  $('limite-geral-info').innerHTML = geral
    ? barraLimite(geral, '🚦 Gastos do mês')
    : '<p class="meta-info">Nenhum limite geral definido ainda.</p>';

  const doMes = estado.transacoes.filter(t => mesmoMes(t.data, estado.mes) && t.tipo === 'gasto');
  const categorias = Object.entries(limites.categorias || {});
  $('lista-limites-categoria').innerHTML = categorias.length
    ? categorias.map(([categoria, limite]) => {
        const gasto = doMes.filter(t => t.categoria === categoria)
          .reduce((s, t) => s + t.valor, 0);
        return barraLimite(situacaoLimite(gasto, limite),
          `${icones[categoria] || '📌'} ${escapar(categoria)}`)
          + `<button class="botao cancelar-fixo" onclick="removerLimiteCategoria('${escapar(categoria)}')">Remover limite de ${escapar(categoria)}</button>`;
      }).join('')
    : '<p class="meta-info">Nenhum limite por categoria.</p>';
}
window.removerLimiteCategoria = async (categoria) => {
  try { await chamarApi({ acao: 'limite', categoria, valor: 0 }); }
  catch (e) { alert(e.message); }
};

function desenharGrafico() {
  const grafico = $('grafico');
  grafico.innerHTML = '';
  const dias = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    dias.push(d);
  }
  const valores = dias.map(d => {
    const texto = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const doDia = estado.transacoes.filter(t => t.data === texto);
    return {
      entrada: doDia.filter(t => t.tipo === 'entrada').reduce((s, t) => s + t.valor, 0),
      gasto: doDia.filter(t => t.tipo === 'gasto').reduce((s, t) => s + t.valor, 0),
      rotulo: d.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', ''),
    };
  });
  const maior = Math.max(1, ...valores.flatMap(v => [v.entrada, v.gasto]));
  valores.forEach(v => {
    const div = document.createElement('div');
    div.className = 'dia';
    div.innerHTML = `
      <div class="barras">
        <div class="barra-grafico entrada" title="Entradas: ${reais(v.entrada)}" style="height:${(v.entrada / maior) * 140}px"></div>
        <div class="barra-grafico gasto" title="Saídas: ${reais(v.gasto)}" style="height:${(v.gasto / maior) * 140}px"></div>
      </div>
      <small>${v.rotulo}</small>`;
    grafico.appendChild(div);
  });
}

function desenharCategorias(doMes, totalSaidas) {
  const caixa = $('lista-categorias');
  const gastos = doMes.filter(t => t.tipo === 'gasto');
  if (!gastos.length) {
    $('pizza-categorias').innerHTML = '';
    caixa.innerHTML = '<p class="vazio">Nenhum gasto neste mês ainda.</p>';
    return;
  }
  const porCategoria = {};
  gastos.forEach(t => { porCategoria[t.categoria] = (porCategoria[t.categoria] || 0) + t.valor; });
  const ordenadas = Object.entries(porCategoria).sort((a, b) => b[1] - a[1]);
  $('pizza-categorias').innerHTML = montarPizzaSvg(ordenadas, totalSaidas);
  caixa.innerHTML = ordenadas
    .map(([categoria, valor]) => `
      <div class="categoria-linha">
        <div class="linha"><span>${icones[categoria] || '📌'} ${categoria}</span>
        <strong>${reais(valor)} (${Math.round((valor / totalSaidas) * 100)}%)</strong></div>
        <div class="barra"><div class="barra-preenchida" style="width:${(valor / totalSaidas) * 100}%"></div></div>
      </div>`).join('');
}

function desenharMeta(economia) {
  if (document.activeElement !== $('meta-valor')) {
    $('meta-valor').value = estado.meta || '';
  }
  if (!estado.meta) {
    $('meta-barra').style.width = '0';
    $('meta-info').textContent = 'Defina uma meta para acompanhar.';
    return;
  }
  const percentual = Math.max(0, Math.min(100, (economia / estado.meta) * 100));
  $('meta-barra').style.width = percentual + '%';
  $('meta-info').textContent = economia >= estado.meta
    ? `🎉 Meta batida! Você guardou ${reais(economia)} de ${reais(estado.meta)}.`
    : `Você guardou ${reais(Math.max(0, economia))} de ${reais(estado.meta)} (${Math.round(percentual)}%). Faltam ${reais(estado.meta - economia)}.`;
}

function desenharLista(doMes) {
  const busca = $('busca').value.trim().toLowerCase();
  const filtro = $('filtro').value;
  const visiveis = doMes
    .filter(t => filtro === 'todos' || t.tipo === filtro)
    .filter(t => !busca || t.descricao.toLowerCase().includes(busca) || t.categoria.toLowerCase().includes(busca))
    .sort((a, b) => b.data.localeCompare(a.data));

  $('lista-vazia').hidden = visiveis.length > 0;
  $('lista').innerHTML = visiveis.map(t => `
    <li>
      <div class="icone">${icones[t.categoria] || '📌'}</div>
      <div class="info">
        <strong>${escapar(t.descricao)}${t.recorrenciaId ? ' <span class="selo proxima" title="Fixo mensal">🔁 fixo</span>' : ''}</strong>
        <small>${escapar(t.categoria)} • ${dataBonita(t.data)}</small>
      </div>
      <span class="valor ${t.tipo === 'entrada' ? 'verde' : 'vermelho'}">
        ${t.tipo === 'entrada' ? '+' : '−'} ${reais(t.valor)}
      </span>
      <span class="acoes">
        <button title="Editar" onclick="editar('${t.id}')">✏️</button>
        <button title="Excluir" onclick="excluir('${t.id}')">🗑️</button>
      </span>
    </li>`).join('');
}

// ---------- Formulário ----------
function abrirFormulario(transacao, tipoInicial) {
  estado.editandoId = transacao ? transacao.id : null;
  $('form-titulo').textContent = transacao ? 'Editar lançamento'
    : tipoInicial === 'entrada' ? 'Nova entrada'
    : tipoInicial === 'gasto' ? 'Novo gasto'
    : 'Novo lançamento';
  $('campo-tipo').value = transacao ? transacao.tipo : (tipoInicial || 'gasto');
  $('campo-descricao').value = transacao ? transacao.descricao : '';
  $('campo-categoria').value = transacao ? transacao.categoria
    : tipoInicial === 'entrada' ? 'Trabalho' : 'Alimentação';
  $('campo-valor').value = transacao ? transacao.valor : '';
  $('campo-data').value = transacao ? transacao.data : hojeISO();
  // Repetir só faz sentido ao criar; ao editar, o fixo se cancela
  // no painel "Fixos mensais".
  $('campo-repetir').checked = false;
  $('repetir-linha').style.display = transacao ? 'none' : '';
  $('form-erro').hidden = true;
  $('fundo-janela').hidden = false;
  $('campo-descricao').focus();
}
function fecharFormulario() { $('fundo-janela').hidden = true; }

window.editar = (id) => abrirFormulario(estado.transacoes.find(t => t.id === id));
window.excluir = async (id) => {
  const t = estado.transacoes.find(x => x.id === id);
  if (!confirm(`Excluir "${t.descricao}" (${reais(t.valor)})?`)) return;
  try { await chamarApi({ acao: 'excluir', id }); }
  catch (e) { alert(e.message); }
};

// ---------- Eventos ----------
$('abrir-form').addEventListener('click', () => abrirFormulario(null));
$('fechar-form').addEventListener('click', fecharFormulario);
$('fundo-janela').addEventListener('click', (e) => {
  if (e.target === $('fundo-janela')) fecharFormulario();
});
$('formulario').addEventListener('submit', async (e) => {
  e.preventDefault();
  const corpo = {
    acao: estado.editandoId ? 'editar' : 'adicionar',
    id: estado.editandoId,
    tipo: $('campo-tipo').value,
    descricao: $('campo-descricao').value,
    categoria: $('campo-categoria').value,
    valor: parseFloat($('campo-valor').value),
    data: $('campo-data').value,
    repetir: !estado.editandoId && $('campo-repetir').checked,
  };
  try {
    await chamarApi(corpo);
    fecharFormulario();
  } catch (erro) {
    $('form-erro').textContent = erro.message;
    $('form-erro').hidden = false;
  }
});
$('conta-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await chamarApi({
      acao: 'conta-adicionar',
      nome: $('conta-nome').value,
      valor: parseFloat($('conta-valor').value),
      vencimento: $('conta-vencimento').value,
      repetir: $('conta-repetir').checked,
    });
    $('conta-form').reset();
    $('conta-erro').hidden = true;
  } catch (erro) {
    $('conta-erro').textContent = erro.message;
    $('conta-erro').hidden = false;
  }
});
$('exportar').addEventListener('click', () => {
  const doMes = estado.transacoes.filter(t => mesmoMes(t.data, estado.mes));
  if (!doMes.length) { alert('Nenhum lançamento neste mês para exportar.'); return; }
  const csv = gerarCsv(doMes);
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  const ano = estado.mes.getFullYear();
  const mes = String(estado.mes.getMonth() + 1).padStart(2, '0');
  a.href = url;
  a.download = `financas-${ano}-${mes}.csv`;
  a.click();
  URL.revokeObjectURL(url);
});
$('busca').addEventListener('input', desenhar);
$('filtro').addEventListener('change', desenhar);
$('mes-anterior').addEventListener('click', () => {
  estado.mes.setMonth(estado.mes.getMonth() - 1); desenhar();
});
$('mes-proximo').addEventListener('click', () => {
  estado.mes.setMonth(estado.mes.getMonth() + 1); desenhar();
});
$('limite-geral-salvar').addEventListener('click', async () => {
  try { await chamarApi({ acao: 'limite', categoria: 'geral', valor: parseFloat($('limite-geral-valor').value) || 0 }); }
  catch (e) { alert(e.message); }
});
$('limite-geral-remover').addEventListener('click', async () => {
  try { await chamarApi({ acao: 'limite', categoria: 'geral', valor: 0 }); }
  catch (e) { alert(e.message); }
});
$('limite-categoria-salvar').addEventListener('click', async () => {
  try {
    await chamarApi({
      acao: 'limite',
      categoria: $('limite-categoria-nome').value,
      valor: parseFloat($('limite-categoria-valor').value) || 0,
    });
    $('limite-categoria-valor').value = '';
  } catch (e) { alert(e.message); }
});
$('meta-salvar').addEventListener('click', async () => {
  try { await chamarApi({ acao: 'meta', meta: parseFloat($('meta-valor').value) || 0 }); }
  catch (e) { alert(e.message); }
});

// Nome para a saudação: informar uma vez; depois de salvo, o campo
// e o botão somem e só fica a saudação com o nome. Para trocar o
// nome depois, clicar na própria saudação reabre a edição.
function abrirEdicaoNome() {
  $('nome-campo').value = estado.nome || '';
  $('nome-form').hidden = false;
  $('nome-editar').hidden = true;
  $('nome-campo').focus();
  $('nome-campo').select();
}
$('nome-editar').addEventListener('click', abrirEdicaoNome);
$('saudacao').addEventListener('click', () => {
  if (String(estado.nome || '').trim()) abrirEdicaoNome();
});
$('nome-cancelar').addEventListener('click', () => {
  $('nome-form').hidden = true;
  desenharSaudacao();
});
$('nome-form').addEventListener('submit', async (evento) => {
  evento.preventDefault();
  try {
    await chamarApi({ acao: 'nome', nome: $('nome-campo').value.trim() });
    $('nome-form').hidden = true;
    desenharSaudacao();
  } catch (e) { alert(e.message); }
});

// Copiar/compartilhar o link do site para mandar para outras pessoas.
// Copia o endereço atual da página; quem abrir tem os próprios dados
// no aparelho dela, sem ver os dados de quem mandou.
async function copiarLinkDoSite() {
  const link = location.href;
  try {
    await navigator.clipboard.writeText(link);
    return true;
  } catch (e) {
    // Reserva para navegadores sem permissão de área de transferência
    const campo = document.createElement('textarea');
    campo.value = link;
    campo.style.position = 'fixed';
    campo.style.opacity = '0';
    document.body.appendChild(campo);
    campo.select();
    let copiou = false;
    try { copiou = document.execCommand('copy'); } catch (erro) { copiou = false; }
    campo.remove();
    if (!copiou) prompt('Copie o link do site:', link);
    return copiou;
  }
}
let copiarLinkTimer = null;
$('copiar-link').addEventListener('click', async () => {
  const botao = $('copiar-link');
  const copiou = await copiarLinkDoSite();
  if (!copiou) return;
  botao.textContent = '✅ Link copiado!';
  clearTimeout(copiarLinkTimer);
  copiarLinkTimer = setTimeout(() => { botao.textContent = '🔗 Copiar link do site'; }, 2500);
});
// No celular, se o navegador tiver compartilhamento nativo, mostra também
if (navigator.share) {
  $('compartilhar-link').hidden = false;
  $('compartilhar-link').addEventListener('click', async () => {
    try {
      await navigator.share({
        title: 'Controle de Finanças',
        text: 'Olha esse controle de finanças:',
        url: location.href,
      });
    } catch (e) { /* pessoa cancelou o compartilhamento */ }
  });
}

// Menu hambúrguer do celular: abre/fecha a gaveta com as seções.
// No computador o botão fica escondido e o menu lateral é fixo.
function definirMenuMobile(aberto) {
  $('menu-lateral').classList.toggle('aberto', aberto);
  $('menu-fundo').hidden = !aberto;
  $('menu-hamburguer').classList.toggle('aberto', aberto);
  $('menu-hamburguer').setAttribute('aria-expanded', aberto ? 'true' : 'false');
  $('menu-hamburguer').setAttribute('aria-label', aberto ? 'Fechar menu' : 'Abrir menu');
  document.body.classList.toggle('menu-aberto', aberto);
}
$('menu-hamburguer').addEventListener('click', () => {
  definirMenuMobile(!$('menu-lateral').classList.contains('aberto'));
});
$('menu-fechar').addEventListener('click', () => definirMenuMobile(false));
$('menu-fundo').addEventListener('click', () => definirMenuMobile(false));
document.querySelectorAll('#menu-lateral nav a').forEach((link) => {
  link.addEventListener('click', () => definirMenuMobile(false));
});
document.addEventListener('keydown', (evento) => {
  if (evento.key === 'Escape') definirMenuMobile(false);
});

// Ações rápidas do menu: lançar sem precisar rolar a página até
// achar o botão. Todas fecham o menu (no celular) antes de agir.
$('acao-entrada').addEventListener('click', () => {
  definirMenuMobile(false);
  abrirFormulario(null, 'entrada');
});
$('acao-gasto').addEventListener('click', () => {
  definirMenuMobile(false);
  abrirFormulario(null, 'gasto');
});
$('acao-conta').addEventListener('click', () => {
  definirMenuMobile(false);
  $('contas').scrollIntoView({ behavior: 'smooth' });
  setTimeout(() => $('conta-nome').focus({ preventScroll: true }), 350);
});
$('acao-assistente').addEventListener('click', () => {
  definirMenuMobile(false);
  if ($('assistente-painel').hidden) $('assistente-botao').click();
  else $('assistente-campo').focus();
});

// Botão voltar ao topo: aparece depois de rolar um pouco a página
// (que é longa no celular) e volta suave para o início.
function atualizarVoltarTopo() {
  $('voltar-topo').hidden = window.scrollY <= 400;
}
window.addEventListener('scroll', atualizarVoltarTopo, { passive: true });
atualizarVoltarTopo();
$('voltar-topo').addEventListener('click', () => {
  window.scrollTo({ top: 0, behavior: 'smooth' });
});

// Saudação conforme a hora (atualiza sozinha se virar o período)
desenharSaudacao();
setInterval(desenharSaudacao, 60000);

// Começa carregando os dados salvos e avisa o assistente (js/assistente.txt)
chamarApi({ acao: 'listar' })
  .then(() => { if (window.assistenteAoAbrir) window.assistenteAoAbrir(); })
  .catch(e => alert('Não consegui carregar os dados: ' + e.message));
