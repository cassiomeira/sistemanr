// "Pergunte ao sistema": a pessoa escreve uma pergunta em português, o Grok monta consultas SQL (só leitura)
// sobre as tabelas financeiras, o sistema roda e o Grok responde com base nos números encontrados.
// Para a IA só vão o esquema das tabelas e o resultado das consultas (nunca o banco inteiro).

let deps = null; // { query(slug, sql, params), empresas(), grokCfg(), grok }
function init(d) { deps = d; }

const TABELAS = {
  acerto: 'Acerto financeiro = o que foi PAGO/RECEBIDO de fato (livro caixa). Colunas: id, data (YYYY-MM-DD, dia do pagamento), descricao (ex.: "Boleto: CEMIG 3/12 (pago por Cassio)"), entrada, saida (R$), categoria, fornecedor, tipo_nota ("D" = dentro/com nota, "F" = fora), recorrente (0/1), origem_conta_pagar (id da conta paga, se veio do Contas a Pagar), placa, veiculo, km, condutor (abastecimentos), ia_log (vazio = feito à mão no sistema; preenchido = a IA do WhatsApp lançou/mexeu: JSON [{"a":"criou|quitou|anexou|alterou|moveu","d":detalhe,"q":quem mandou a mensagem,"em":data ISO UTC}]; lançado pela IA = ia_log contém "a":"criou"; pago pela IA = contém "a":"quitou").',
  contas_pagar: 'Contas a pagar (boletos/contas com vencimento). Colunas: id, vencimento (YYYY-MM-DD), descricao, valor, fornecedor, categoria, tipo_nota (D/F), recorrente (0/1), pago_por (vazio ou "A Pagar" = PENDENTE; qualquer outro valor = PAGA, e é o nome de quem pagou), boleto_chegou (0/1), a_chegar (1 = mercadoria ainda não chegou), grupo_parcela (mesmo valor = parcelas do mesmo parcelamento), linha_digitavel, ia_log (vazio = feito à mão no sistema; preenchido = a IA do WhatsApp lançou/mexeu: JSON [{"a":"criou|quitou|anexou|alterou|moveu","d":detalhe,"q":quem mandou a mensagem,"em":data ISO UTC}]; lançado pela IA = ia_log contém "a":"criou"; pago pela IA = contém "a":"quitou").',
  movimentacao: 'Movimento do caixa físico da loja (dinheiro). Colunas: id, data, descricao, entrada, saida, diferenca, ia_log (vazio = feito à mão no sistema; preenchido = a IA do WhatsApp lançou/mexeu: JSON [{"a":"criou|quitou|anexou|alterou|moveu","d":detalhe,"q":quem mandou a mensagem,"em":data ISO UTC}]; lançado pela IA = ia_log contém "a":"criou"; pago pela IA = contém "a":"quitou").',
  conta_dono: 'Conta corrente do dono (Celso) com a empresa. Colunas: id, data, tipo ("debito" = Celso deve à empresa / "credito" = Celso pagou pela empresa), descricao, valor, ia_log (vazio = feito à mão no sistema; preenchido = a IA do WhatsApp lançou/mexeu: JSON [{"a":"criou|quitou|anexou|alterou|moveu","d":detalhe,"q":quem mandou a mensagem,"em":data ISO UTC}]; lançado pela IA = ia_log contém "a":"criou"; pago pela IA = contém "a":"quitou").',
  cheques: 'Cheques de clientes trocados/descontados. Colunas: id, numero, data, cliente, valor, taxa (%), dias, lucro, bom_para, destino, vencimento, status ("pendente"/"compensado"/...), dono_cheque.',
  fat_direto: 'Despesas fixas lançadas direto (não passam pelo Acerto). Colunas: id, data, descricao, valor, categoria, tipo_nota.',
  notas_recebidas: 'NF-e de compra recebidas da SEFAZ. Colunas: id, numero, emitente, emitente_cnpj, valor, data_emissao (texto ISO), status, forma_pagamento, duplicatas_json (parcelas). NÃO selecione as colunas xml nem itens_json.',
  pedidos: 'Pedidos de compra a fornecedores. Colunas: id, data, numero, fornecedor, descricao, valor, status, data_faturado, forma_pagamento.',
  fornecedores_cad: 'Cadastro de fornecedores. Colunas: id, cnpj, razao, fantasia, telefone, email, municipio, uf.',
};
const TABELAS_RH = {
  colaboradores: 'Funcionários. Colunas: id, nome, cargo, departamento, data_admissao, salario_base, ativo (0/1), registrado (0/1).',
  holerites: 'Holerites importados. Colunas: id, colaborador_id, mes (YYYY-MM), nome, cargo, salario_base, total_proventos, total_descontos, liquido, fgts_mes, inss, irrf.',
};
const PROIBIDO = /\b(insert|update|delete|drop|alter|create|replace|attach|detach|pragma|vacuum|reindex|analyze|begin|commit|rollback|savepoint|release|load_extension|sqlite_\w+)\b/i;

function hojeISO() { return new Date(Date.now() - 3 * 3600000).toISOString().substring(0, 10); }

// só um SELECT, só tabelas permitidas, sem colunas pesadas/sensíveis
function validarSql(sql, permitidas) {
  let s = String(sql || '').trim().replace(/;+\s*$/, '');
  if (!/^(select|with)\b/i.test(s)) throw new Error('consulta precisa começar com SELECT');
  if (s.includes(';')) throw new Error('só uma consulta por vez');
  if (PROIBIDO.test(s.replace(/'[^']*'/g, "''"))) throw new Error('comando não permitido');
  if (/\b(xml|itens_json|cpf|rg|verbas_json|senha\w*)\b/i.test(s.replace(/'[^']*'/g, "''"))) throw new Error('coluna não permitida');
  const ctes = [...s.matchAll(/(?:with|,)\s*(\w+)\s+as\s*\(/gi)].map(m => m[1].toLowerCase());
  for (const m of s.replace(/'[^']*'/g, "''").matchAll(/\b(?:from|join)\s+([a-z_][\w]*)/gi)) {
    const t = m[1].toLowerCase();
    if (!permitidas.includes(t) && !ctes.includes(t)) throw new Error('tabela não permitida: ' + t);
  }
  return 'SELECT * FROM (' + s + ') LIMIT 300';
}

function promptPlano(pergunta, empresas, permitidas, contexto) {
  const desc = permitidas.map(t => '- ' + t + ': ' + (TABELAS[t] || TABELAS_RH[t])).join('\n');
  return {
    system: 'Você é o analista financeiro do sistema da empresa (grupo Nunes Rocha, Minas Gerais). Você transforma perguntas em consultas SQLite de SOMENTE LEITURA. Responda só JSON.',
    texto: 'Hoje é ' + hojeISO() + '. Cada empresa tem um banco SQLite separado com as MESMAS tabelas:\n' + desc
      + '\n\nEmpresas (slug = nome): ' + empresas.map(e => e.slug + ' = ' + e.nome).join('; ')
      + (contexto ? '\nEmpresa aberta na tela: ' + contexto : '')
      + '\n\nRegras:\n- Datas são TEXTO "YYYY-MM-DD"; mês = substr(data,1,7). Para "mês passado", "este ano" etc. calcule a partir de hoje.\n- Valores em reais (REAL). Despesa paga = acerto.saida; recebimento = acerto.entrada.\n- Para "quanto gastei/paguei" use o acerto (pago de fato); para "quanto tenho a pagar / vence" use contas_pagar pendentes.\n- Busca por texto: LOWER(descricao) LIKE \'%termo%\' (e/ou fornecedor). Considere variações e erros de digitação comuns.\n- Agregue no SQL (SUM, COUNT, GROUP BY) sempre que possível; liste no máximo 50 linhas.\n- Se a pergunta não disser a empresa, use a empresa aberta na tela; se pedir "todas"/"grupo", use ["*"].\n- No máximo 4 consultas.\n\nPergunta: ' + pergunta
      + '\n\nResponda: {"consultas":[{"empresas":["slug" ou "*"],"sql":"SELECT ...","para_que":"o que esta consulta mostra"}],"observacao":"premissas que você assumiu (ex.: período)"}'
      + '\nSe a pergunta não tiver relação com os dados, devolva {"consultas":[],"observacao":"explique"}.',
  };
}

async function perguntar({ pergunta, empresaTela, admin, empresas: visiveis }) {
  if (!deps) throw new Error('módulo não iniciado');
  pergunta = String(pergunta || '').trim().slice(0, 600);
  if (!pergunta) throw new Error('Escreva a pergunta');
  const cfg = deps.grokCfg();
  if (!cfg || !cfg.apiKey) throw new Error('Chave do Grok não configurada (Configurações → WhatsApp + IA)');
  const empresas = visiveis || deps.empresas(); // só as empresas que o usuário enxerga
  const permitidas = Object.keys(TABELAS).concat(admin ? Object.keys(TABELAS_RH) : []);
  const nomeEmp = s => (empresas.find(e => e.slug === s) || {}).nome || s;
  const plano = await deps.grok.perguntarJson(cfg, promptPlano(pergunta, empresas, permitidas, empresaTela ? empresaTela + ' (' + nomeEmp(empresaTela) + ')' : ''));
  const consultas = [];
  for (const c of (Array.isArray(plano.consultas) ? plano.consultas : []).slice(0, 4)) {
    let alvo = Array.isArray(c.empresas) && c.empresas.length ? c.empresas : [empresaTela || 'nunesrocha'];
    if (alvo.includes('*')) alvo = empresas.map(e => e.slug);
    alvo = alvo.filter(s => empresas.some(e => e.slug === s));
    const item = { para_que: String(c.para_que || ''), sql: String(c.sql || ''), resultados: [] };
    try {
      const sql = validarSql(c.sql, permitidas);
      for (const s of alvo) {
        const linhas = deps.query(s, sql, []);
        item.resultados.push({ empresa: s, nome: nomeEmp(s), total_linhas: linhas.length, linhas: linhas.slice(0, 60) });
      }
    } catch (e) { item.erro = e.message; }
    consultas.push(item);
  }
  if (!consultas.length) return { resposta: plano.observacao || 'Não encontrei como responder essa pergunta com os dados do sistema.', consultas, observacao: '' };
  const dados = consultas.map(c => ({ para_que: c.para_que, erro: c.erro, resultados: c.resultados.map(r => ({ empresa: r.nome, total_linhas: r.total_linhas, linhas: r.linhas })) }));
  let txt = JSON.stringify(dados);
  if (txt.length > 60000) txt = txt.slice(0, 60000) + '…(cortado)';
  const resp = await deps.grok.perguntarJson(cfg, {
    system: 'Você é o analista financeiro do grupo Nunes Rocha. Responda em português do Brasil, direto e curto, usando SOMENTE os números dos resultados fornecidos. Nunca invente valores. Responda só JSON.',
    texto: 'Pergunta: ' + pergunta + '\nPremissas usadas: ' + (plano.observacao || '-') + '\nResultados das consultas (JSON):\n' + txt
      + '\n\nEscreva a resposta: comece pelo número/resposta principal; depois, se ajudar, até 8 linhas de detalhe (use "• "). Valores no formato R$ 1.234,56 e datas DD/MM/AAAA. Se algum resultado veio vazio ou com erro, diga isso claramente. Responda {"resposta":"texto"}',
  });
  return { resposta: String(resp.resposta || '').trim() || 'Sem resposta da IA.', observacao: plano.observacao || '', consultas };
}

module.exports = { init, perguntar, validarSql, TABELAS };
