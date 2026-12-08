// Alertas de "coisa estranha" e resumo do mês por empresa.
// Os números são calculados aqui (SQL); a IA (Grok) só escreve o texto do resumo a partir deles.

let deps = null; // { query, empresas, grokCfg, grok, trava }
function init(d) { deps = d; }

function hojeISO() { return new Date(Date.now() - 3 * 3600000).toISOString().substring(0, 10); }
function somaDias(iso, n) { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().substring(0, 10); }
function mesAnterior(mes) { const [a, m] = mes.split('-').map(Number); return m === 1 ? (a - 1) + '-12' : a + '-' + String(m - 1).padStart(2, '0'); }
function fmtV(v) { return 'R$ ' + Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
function fmtD(d) { const p = String(d || '').substring(0, 10).split('-'); return p.length === 3 ? p[2] + '/' + p[1] + '/' + p[0] : String(d || ''); }
const PEND = "(pago_por IS NULL OR pago_por = '' OR pago_por = 'A Pagar')";
function q(slug, sql, p) { try { return deps.query(slug, sql, p || []); } catch (e) { return []; } }
function soma(l, k) { return l.reduce((s, x) => s + (Number(x[k]) || 0), 0); }

/**
 * Alertas de todas as empresas (ou de uma).
 * @returns {{gerado:string, empresas:{slug,nome,suspeitos:[],vencidas:{qtd,total,itens:[]},semComprovante:{qtd,total},categorias:[],aumentos:[]}[], total:number}}
 */
function alertas(opt) {
  opt = opt || {};
  const hoje = hojeISO();
  const lista = deps.empresas().filter(e => !opt.slug || e.slug === opt.slug);
  const out = [];
  let total = 0;
  for (const e of lista) {
    const r = { slug: e.slug, nome: e.nome, suspeitos: [], vencidas: { qtd: 0, total: 0, itens: [] }, semComprovante: { qtd: 0, total: 0 }, categorias: [], aumentos: [] };
    // 1) lançamentos suspeitos (repetidos, parcela paga 2x, valor fora do padrão) — pendentes primeiro
    try { r.suspeitos = deps.trava.varredura(e.slug, somaDias(hoje, -(opt.dias || 60)), somaDias(hoje, 90)).sort((a, b) => (a.pago - b.pago) || String(a.data).localeCompare(String(b.data))); } catch (err) {}
    // 2) contas vencidas e não pagas
    const venc = q(e.slug, 'SELECT id, vencimento, descricao, valor FROM contas_pagar WHERE ' + PEND + ' AND vencimento < ? AND vencimento >= ? ORDER BY vencimento', [hoje, somaDias(hoje, -365)]);
    r.vencidas = { qtd: venc.length, total: soma(venc, 'valor'), itens: venc.slice(0, 15) };
    // 3) pagas há mais de 15 dias sem comprovante
    const semC = q(e.slug, "SELECT valor FROM contas_pagar WHERE NOT " + PEND + " AND COALESCE(comprovante, '') = '' AND vencimento BETWEEN ? AND ?", [somaDias(hoje, -90), somaDias(hoje, -15)]);
    r.semComprovante = { qtd: semC.length, total: soma(semC, 'valor') };
    // 4) categoria que disparou: últimos 30 dias x média dos 90 anteriores (Acerto, saídas)
    const ult = q(e.slug, "SELECT COALESCE(NULLIF(categoria, ''), 'Sem categoria') AS c, SUM(saida) AS v FROM acerto WHERE saida > 0 AND data > ? AND data <= ? GROUP BY c", [somaDias(hoje, -30), hoje]);
    const ant = q(e.slug, "SELECT COALESCE(NULLIF(categoria, ''), 'Sem categoria') AS c, SUM(saida) / 3.0 AS v FROM acerto WHERE saida > 0 AND data > ? AND data <= ? GROUP BY c", [somaDias(hoje, -120), somaDias(hoje, -30)]);
    const mapaAnt = Object.fromEntries(ant.map(x => [x.c, x.v]));
    r.categorias = ult.filter(x => /fornecedor|mercadoria|compra|venda/i.test(x.c) === false)
      .map(x => ({ categoria: x.c, ultimos30: x.v, media: mapaAnt[x.c] || 0 }))
      .filter(x => x.media > 0 && x.ultimos30 > x.media * 1.5 && x.ultimos30 - x.media > 1000)
      .sort((a, b) => (b.ultimos30 - b.media) - (a.ultimos30 - a.media)).slice(0, 5);
    // 5) conta recorrente que subiu (mesma descrição, último valor x anterior)
    const rec = q(e.slug, "SELECT descricao, fornecedor, valor, vencimento FROM contas_pagar WHERE recorrente = 1 AND vencimento BETWEEN ? AND ? ORDER BY vencimento", [somaDias(hoje, -150), somaDias(hoje, 45)]);
    const porDesc = {};
    for (const c of rec) { const k = deps.trava.tokens(c.descricao).join(' '); if (k) (porDesc[k] = porDesc[k] || []).push(c); }
    for (const k in porDesc) {
      const l = porDesc[k]; if (l.length < 2) continue;
      const a = l[l.length - 2], b = l[l.length - 1];
      if (/imposto|simples|icms|darf|\bdas\b|\bdae\b|inss|fgts|combust|comubust|abastec|gasolina|diesel|13º|ferias|f[ée]rias|sal[aá]rio/i.test(b.descricao)) continue;
      if (a.valor >= 50 && b.valor > a.valor * 1.15 && b.valor - a.valor >= 50) r.aumentos.push({ descricao: b.descricao, de: a.valor, para: b.valor, vencimento: b.vencimento });
    }
    r.aumentos = r.aumentos.sort((x, y) => (y.para - y.de) - (x.para - x.de)).slice(0, 5);
    total += r.suspeitos.length + (r.vencidas.qtd ? 1 : 0) + r.categorias.length + r.aumentos.length;
    out.push(r);
  }
  return { gerado: new Date().toISOString(), empresas: out, total };
}

// Texto curto para o WhatsApp (só o que merece atenção)
function alertasTexto(a, soNovosDesde) {
  const blocos = [];
  for (const r of a.empresas) {
    const sus = r.suspeitos.filter(s => !s.pago || !soNovosDesde);
    const linhas = [];
    if (sus.length) linhas.push('🚫 ' + sus.length + ' lançamento(s) suspeito(s):\n' + sus.slice(0, 6).map(s => '• ' + fmtD(s.data) + ' ' + s.descricao + ' ' + fmtV(s.valor) + (s.pago ? '' : ' (pendente)') + ' — ' + s.msg.replace(/^Parece repetid[ao]: /, 'repetido? ')).join('\n') + (sus.length > 6 ? '\n… e mais ' + (sus.length - 6) : ''));
    if (r.categorias.length) linhas.push('📈 Gasto acima do normal (30 dias x média):\n' + r.categorias.map(c => '• ' + c.categoria + ': ' + fmtV(c.ultimos30) + ' (média ' + fmtV(c.media) + ')').join('\n'));
    if (r.aumentos.length) linhas.push('⬆️ Conta fixa que subiu:\n' + r.aumentos.map(x => '• ' + x.descricao + ': ' + fmtV(x.de) + ' → ' + fmtV(x.para)).join('\n'));
    if (linhas.length) blocos.push('*' + r.nome + '*\n' + linhas.join('\n'));
  }
  return blocos.length ? '🔔 *Alertas do sistema* — ' + fmtD(hojeISO()) + '\n\n' + blocos.join('\n\n') : '';
}

// Números do mês de uma empresa (base do resumo)
function numerosMes(slug, mes) {
  const ant = mesAnterior(mes);
  const tot = m => (q(slug, 'SELECT COALESCE(SUM(entrada),0) AS ent, COALESCE(SUM(saida),0) AS sai, COUNT(*) AS n FROM acerto WHERE substr(data,1,7) = ?', [m])[0] || { ent: 0, sai: 0, n: 0 });
  const cats = m => q(slug, "SELECT COALESCE(NULLIF(categoria,''),'Sem categoria') AS categoria, SUM(saida) AS total FROM acerto WHERE saida > 0 AND substr(data,1,7) = ? GROUP BY categoria ORDER BY total DESC", [m]);
  const catAnt = Object.fromEntries(cats(ant).map(c => [c.categoria, c.total]));
  const hoje = hojeISO();
  const fimMes = mes + '-31';
  return {
    mes, mes_anterior: ant,
    acerto: tot(mes), acerto_mes_anterior: tot(ant),
    categorias: cats(mes).slice(0, 12).map(c => ({ categoria: c.categoria, total: c.total, mes_anterior: catAnt[c.categoria] || 0 })),
    maiores_saidas: q(slug, 'SELECT data, descricao, saida FROM acerto WHERE saida > 0 AND substr(data,1,7) = ? ORDER BY saida DESC LIMIT 10', [mes]),
    dentro_fora: q(slug, "SELECT COALESCE(NULLIF(tipo_nota,''),'?') AS tipo, SUM(saida) AS total FROM acerto WHERE saida > 0 AND substr(data,1,7) = ? GROUP BY tipo", [mes]),
    contas_do_mes: q(slug, 'SELECT COUNT(*) AS n, COALESCE(SUM(valor),0) AS total, COALESCE(SUM(CASE WHEN ' + PEND + ' THEN valor ELSE 0 END),0) AS pendente FROM contas_pagar WHERE substr(vencimento,1,7) = ?', [mes])[0],
    vencidas_hoje: q(slug, 'SELECT COUNT(*) AS n, COALESCE(SUM(valor),0) AS total FROM contas_pagar WHERE ' + PEND + ' AND vencimento < ? AND vencimento >= ?', [hoje, somaDias(hoje, -365)])[0],
    proximos_7_dias: q(slug, 'SELECT vencimento, descricao, valor FROM contas_pagar WHERE ' + PEND + ' AND vencimento BETWEEN ? AND ? ORDER BY vencimento LIMIT 20', [hoje, somaDias(hoje, 7)]),
    mes_fechado: fimMes < hoje,
  };
}

function textoSemIA(nome, n) {
  const dif = n.acerto.sai - n.acerto_mes_anterior.sai;
  return '*' + nome + '* — ' + n.mes.split('-').reverse().join('/') + '\n'
    + 'Saídas pagas: ' + fmtV(n.acerto.sai) + ' (' + (dif >= 0 ? '+' : '') + fmtV(dif) + ' vs mês anterior) · Entradas: ' + fmtV(n.acerto.ent) + '\n'
    + 'Maiores categorias: ' + n.categorias.slice(0, 5).map(c => c.categoria + ' ' + fmtV(c.total)).join('; ') + '\n'
    + 'Vence nos próximos 7 dias: ' + n.proximos_7_dias.length + ' conta(s), ' + fmtV(soma(n.proximos_7_dias, 'valor')) + (n.vencidas_hoje.n ? ' · Vencidas: ' + n.vencidas_hoje.n + ' (' + fmtV(n.vencidas_hoje.total) + ')' : '');
}

/** Resumo do mês (texto) de uma empresa ou de todas ('*'). */
async function resumoMes({ slug, mes }) {
  mes = /^\d{4}-\d{2}$/.test(mes || '') ? mes : hojeISO().substring(0, 7);
  const lista = deps.empresas().filter(e => slug === '*' || !slug || e.slug === slug);
  const dados = lista.map(e => ({ empresa: e.nome, slug: e.slug, numeros: numerosMes(e.slug, mes) })).filter(d => d.numeros.acerto.n || d.numeros.contas_do_mes.n);
  if (!dados.length) return { texto: 'Nenhum lançamento em ' + mes.split('-').reverse().join('/') + '.', dados };
  const cfg = deps.grokCfg();
  if (!cfg || !cfg.apiKey) return { texto: dados.map(d => textoSemIA(d.empresa, d.numeros)).join('\n\n'), dados, semIA: true };
  try {
    const r = await deps.grok.perguntarJson(cfg, {
      system: 'Você é o analista financeiro do grupo Nunes Rocha (MG). Escreva em português do Brasil, direto, para o dono ler no celular. Use SOMENTE os números fornecidos; nunca invente. Responda só JSON.',
      texto: 'Hoje é ' + hojeISO() + '. Números do mês ' + mes + ' (Acerto = pago/recebido de fato; contas_pagar = boletos com vencimento; tipo_nota D = com nota / F = sem nota):\n' + JSON.stringify(dados)
        + '\n\nEscreva um resumo por empresa (título *Nome*), com: total pago e recebido no mês e a comparação com o mês anterior; as 3 a 5 categorias que mais pesaram e o que mudou em relação ao mês anterior; maiores pagamentos que chamam atenção; contas vencidas e o que vence nos próximos 7 dias. '
        + (dados[0].numeros.mes_fechado ? '' : 'O mês AINDA NÃO FECHOU — deixe isso claro e não compare total parcial como se fosse queda. ')
        + 'No fim, até 3 pontos de atenção práticos. Valores R$ 1.234,56; datas DD/MM. Máximo ~25 linhas no total. Responda {"texto":"..."}',
    });
    return { texto: String(r.texto || '').trim() || dados.map(d => textoSemIA(d.empresa, d.numeros)).join('\n\n'), dados };
  } catch (e) {
    return { texto: dados.map(d => textoSemIA(d.empresa, d.numeros)).join('\n\n'), dados, erroIA: e.message };
  }
}

module.exports = { init, alertas, alertasTexto, resumoMes, numerosMes, mesAnterior };
