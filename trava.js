// Trava de lançamentos suspeitos: antes de gravar uma conta a pagar ou um lançamento do Acerto,
// procura sinais de erro (repetido, parcela paga 2x, valor fora do padrão, empresa trocada, data/valor inválidos).
// Se achar, a gravação é bloqueada até alguém confirmar ("Confirmar mesmo assim" na tela / "sim" no WhatsApp).
// Só leitura: não altera nada no banco.

let deps = null; // { query(slug, sql, params), empresas() -> [{slug, nome}] }
function init(d) { deps = d; }
// listas usadas a cada verificação (histórico por fornecedor) ficam 30 s em memória
const memoCache = {};
function memo(chave, fn) { const c = memoCache[chave]; if (c && Date.now() - c.t < 30000) return c.v; const v = fn(); memoCache[chave] = { t: Date.now(), v }; return v; }
function limparCache() { for (const k in memoCache) delete memoCache[k]; }

const STOP = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'a', 'o', 'em', 'no', 'na', 'para', 'pra', 'por', 'com', 'pago', 'paga', 'boleto', 'cartao', 'nf', 'nota', 'ltda', 'me', 'sa', 'eireli', 'pix', 'via', 'whatsapp', 'conta', 'parcela', 'ref', 'referente', 'mes']);

function semAcento(s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(); }
// "Boleto: CONTABILIDADE BENE 1/12 (pago por Cassio)" -> ['contabilidade', 'bene']
function tokens(s) {
  return semAcento(s).replace(/\(pago por[^)]*\)/g, ' ').replace(/^(boleto|cartao|cartão):/, ' ')
    .replace(/\d+\s*\/\s*\d+/g, ' ').replace(/[^a-z0-9]+/g, ' ').split(' ')
    .filter(t => t.length >= 3 && !STOP.has(t) && !/^\d+$/.test(t));
}
// "parcela 3/12", "(3/12)" -> "3/12"
function parcela(s) { const m = String(s || '').match(/(?:^|[^\d/])(\d{1,2})\s*\/\s*(\d{1,2})(?![\d/])/); return m && +m[1] <= +m[2] && +m[2] > 1 ? (+m[1]) + '/' + (+m[2]) : ''; }
// número da nota fiscal na descrição ("NF 622721", "nota 1234")
function notaFiscal(s) { const m = semAcento(s).match(/\b(?:nf-?e?|nota|ch|cheque|pedido|ped|os|fatura|fat|doc|recibo)\.?\s*(?:n[o.º]*\s*)?(\d{2,})/); return m ? m[1].replace(/^0+/, '') : ''; }
// notas diferentes = lançamentos diferentes, mesmo com valor e fornecedor iguais
function notasDiferentes(a, b) { const x = notaFiscal(a.descricao), y = notaFiscal(b.descricao); return !!(x && y && x !== y); }

function lev(a, b) {
  if (a === b) return 0;
  const m = a.length, n = b.length; if (!m || !n) return m || n;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}
function tokIgual(a, b) { if (a === b) return true; const L = Math.max(a.length, b.length); return L >= 5 && lev(a, b) <= (L >= 9 ? 2 : 1); }
// semelhança dos textos (0 a 1): fração das palavras que batem (aceita erro de digitação)
function semelhanca(a, b) {
  const A = [...new Set(tokens(a))], B = [...new Set(tokens(b))];
  if (!A.length || !B.length) return 0;
  let comuns = 0; const usados = new Set();
  for (const x of A) { const j = B.findIndex((y, k) => !usados.has(k) && tokIgual(x, y)); if (j >= 0) { usados.add(j); comuns++; } }
  return comuns / (A.length + B.length - comuns);
}
function textoDe(x) { return [x.fornecedor, x.descricao].filter(Boolean).join(' '); }
// compara pelo melhor entre "fornecedor + descrição" e só a descrição
function parecido(a, b) { return Math.max(semelhanca(textoDe(a), textoDe(b)), semelhanca(a.descricao, b.descricao)); }

function fmtV(v) { return 'R$ ' + Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
function fmtD(d) { const p = String(d || '').substring(0, 10).split('-'); return p.length === 3 ? p[2] + '/' + p[1] + '/' + p[0] : String(d || ''); }
function somaDias(iso, n) { const d = new Date(String(iso).substring(0, 10) + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().substring(0, 10); }
function hojeISO() { return new Date(Date.now() - 3 * 3600000).toISOString().substring(0, 10); }
function dias(a, b) { return Math.abs(new Date(String(a).substring(0, 10)) - new Date(String(b).substring(0, 10))) / 86400000; }
function pago(c) { return !!(c.pago_por && c.pago_por !== 'A Pagar'); }
function nomeEmp(slug) { const e = (deps.empresas() || []).find(x => x.slug === slug); return e ? e.nome : slug; }
function normForn(s) { return tokens(s).join(' '); }

// Fornecedores que aparecem em várias empresas por natureza (não acusam "empresa trocada")
const GENERICOS = /mercado livre|posto|correios|cemig|copasa|vivo|claro|tim|oi |receita|inss|fgts|simples|darf|prefeitura|banco|sicoob|caixa|bradesco|itau|santander|cartao|amazon|shopee|magazine|kalunga|uber|ifood|cartorio|detran/;

/**
 * @param {string} slug empresa
 * @param {'conta'|'acerto'} tipo
 * @param {object} item  dados finais do lançamento (já mesclados com o registro antigo, se for alteração)
 * @param {{id?: string, antes?: object}} [opt] id do próprio registro (alteração) e estado anterior
 * @returns {{regra:string, msg:string, ref?:object}[]}
 */
function verificar(slug, tipo, item, opt) {
  if (!deps) return [];
  opt = opt || {};
  const out = [];
  const add = (regra, msg, ref) => { if (!out.some(o => o.regra === regra)) out.push({ regra, msg, ref: ref || null }); };
  const hoje = hojeISO();
  const ehConta = tipo === 'conta';
  const valor = ehConta ? parseFloat(item.valor) : (parseFloat(item.saida) || parseFloat(item.entrada) || 0);
  const ehSaida = ehConta || (parseFloat(item.saida) || 0) > 0;
  const data = String((ehConta ? item.vencimento : item.data) || '');
  const antes = opt.antes || null;
  // numa alteração, só confere o que mudou de verdade
  const mudouValor = !antes || Math.abs((ehConta ? antes.valor : (antes.saida || antes.entrada)) - valor) > 0.009;
  const mudouData = !antes || String(ehConta ? antes.vencimento : antes.data) !== data;
  const mudouTexto = !antes || antes.descricao !== item.descricao || (antes.fornecedor || '') !== (item.fornecedor || '');
  const mudouEmp = !antes;
  if (antes && !mudouValor && !mudouData && !mudouTexto) return [];

  // 1) valor e data impossíveis
  if (mudouValor && (!isFinite(valor) || valor <= 0)) add('valor_invalido', 'Valor ' + (isFinite(valor) ? fmtV(valor) : 'em branco') + ' — precisa ser maior que zero.');
  if (!ehConta && (parseFloat(item.saida) || 0) > 0 && (parseFloat(item.entrada) || 0) > 0) add('valor_invalido', 'O lançamento tem entrada E saída preenchidas ao mesmo tempo.');
  if (mudouValor && isFinite(valor) && valor >= 1000000) add('valor_alto', 'Valor de ' + fmtV(valor) + ' — confira se não sobrou zero ou faltou vírgula.');
  if (mudouData) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) add('data_invalida', 'Data "' + data + '" fora do formato (deve ser dia/mês/ano válido).');
    else if (ehConta && (data < somaDias(hoje, -400) || (data > somaDias(hoje, 400) && !item.grupo_parcela))) add('data_estranha', 'Vencimento em ' + fmtD(data) + ' — muito longe de hoje. Confira o ano.');
    else if (!ehConta && (data > somaDias(hoje, 7) || data < somaDias(hoje, -400))) add('data_estranha', 'Data ' + fmtD(data) + ' — ' + (data > hoje ? 'no futuro' : 'mais de um ano atrás') + '. Confira o dia e o ano.');
  }
  if (!isFinite(valor) || valor <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(data)) return out;

  const q = (s, sql, p) => { try { return deps.query(s, sql, p); } catch (e) { return []; } };
  const parc = parcela(item.descricao);
  const linha = String(item.linha_digitavel || '').replace(/\D/g, '');
  const outros = (deps.empresas() || []).map(e => e.slug).filter(s => s !== slug);

  // 2) repetido na mesma empresa / 3) em outra empresa
  if (ehConta && (mudouValor || mudouData || mudouTexto)) {
    const achaRepetida = (s) => {
      const cands = q(s, "SELECT * FROM contas_pagar WHERE id <> ? AND ABS(valor - ?) <= ? AND vencimento BETWEEN ? AND ?",
        [opt.id || '', valor, Math.max(0.01, valor * 0.005), somaDias(data, -45), somaDias(data, 45)]);
      for (const c of cands) {
        if (item.grupo_parcela && c.grupo_parcela === item.grupo_parcela) continue; // parcelas do mesmo parcelamento
        const cl = String(c.linha_digitavel || '').replace(/\D/g, '');
        if (linha.length >= 44 && cl === linha) return { c, como: 'mesma linha digitável' };
        if (notasDiferentes(item, c)) continue;
        const sim = parecido(item, c), d = dias(c.vencimento, data), cp = parcela(c.descricao);
        const igual = tokens(c.descricao).join(' ') === tokens(item.descricao).join(' ');
        if (parc && cp === parc && sim >= 0.5 && d <= (igual ? 45 : 20)) return { c, como: 'mesma parcela ' + parc };
        if (d <= 5 && sim >= 0.5 && (!parc || !cp || cp === parc)) return { c, como: 'mesmo valor e descrição parecida' };
      }
      return null;
    };
    const r = achaRepetida(slug);
    if (r) add('repetido', 'Parece repetida: já existe "' + r.c.descricao + '" de ' + fmtV(r.c.valor) + ', venc. ' + fmtD(r.c.vencimento) + ' (' + (pago(r.c) ? 'paga' : 'pendente') + ') — ' + r.como + '.', { empresa: slug, tabela: 'contas_pagar', id: r.c.id });
    else if (mudouValor || mudouTexto) {
      for (const s of outros) {
        const r2 = achaRepetida(s);
        if (r2 && r2.como !== 'mesma linha digitável' && (semelhanca(item.descricao, r2.c.descricao) < 0.6 || GENERICOS.test(' ' + normForn(item.fornecedor || item.descricao) + ' ') || recorrenteAqui(slug, item, data, valor, opt.id) || dividemDespesas(slug, s))) continue;
        if (r2) { add('repetido_outra_empresa', 'A mesma conta já está lançada na ' + nomeEmp(s) + ': "' + r2.c.descricao + '" de ' + fmtV(r2.c.valor) + ', venc. ' + fmtD(r2.c.vencimento) + ' — ' + r2.como + '.', { empresa: s, tabela: 'contas_pagar', id: r2.c.id }); break; }
      }
    }
  }
  if (!ehConta && ehSaida && (mudouValor || mudouData || mudouTexto)) {
    const cands = q(slug, "SELECT * FROM acerto WHERE id <> ? AND saida > 0 AND ABS(saida - ?) <= ? AND data BETWEEN ? AND ?",
      [opt.id || '', valor, Math.max(0.01, valor * 0.005), somaDias(data, -120), somaDias(data, 120)]);
    for (const a of cands) {
      if (item.origem_conta_pagar && a.origem_conta_pagar === item.origem_conta_pagar) { add('repetido', 'Essa conta já foi lançada no Acerto em ' + fmtD(a.data) + ': "' + a.descricao + '".', { empresa: slug, tabela: 'acerto', id: a.id }); break; }
      if (notasDiferentes(item, a)) continue;
      const sim = parecido(item, a), d = dias(a.data, data), ap = parcela(a.descricao);
      if (parc && ap === parc && sim >= 0.5 && d <= 25) { add('parcela_paga_2x', 'A parcela ' + parc + ' parece já ter sido paga em ' + fmtD(a.data) + ': "' + a.descricao + '" (' + fmtV(a.saida) + ').', { empresa: slug, tabela: 'acerto', id: a.id }); break; }
      if (d <= 1 && semelhanca(item.descricao, a.descricao) >= 0.75 && (!parc || !ap)) { add('repetido', 'Parece repetido: já existe "' + a.descricao + '" de ' + fmtV(a.saida) + ' em ' + fmtD(a.data) + '.', { empresa: slug, tabela: 'acerto', id: a.id }); break; }
    }
  }

  // 4) valor fora do padrão do fornecedor (pelo histórico desta empresa)
  const forn = normForn(item.fornecedor);
  const mercadoria = !!notaFiscal(item.descricao) || /fornecedor|mercadoria|compra|estoque/i.test(item.categoria || '');
  if (mudouValor && ehSaida && forn.length >= 3 && !mercadoria) {
    const porForn = memo(slug + '|hist|' + tipo, () => {
      const m = {};
      const rows = ehConta
        ? q(slug, "SELECT id, valor AS v, fornecedor FROM contas_pagar WHERE fornecedor <> '' ORDER BY vencimento DESC LIMIT 5000", [])
        : q(slug, "SELECT id, saida AS v, fornecedor FROM acerto WHERE saida > 0 AND fornecedor <> '' ORDER BY data DESC LIMIT 5000", []);
      for (const r of rows) { const k = normForn(r.fornecedor); (m[k] = m[k] || []).push(r); }
      return m;
    });
    const hist = (porForn[forn] || []).filter(h => h.id !== opt.id).slice(0, 24).map(h => h.v).filter(v => v > 0).sort((a, b) => a - b);
    if (hist.length >= 4 && hist[hist.length - 1] / hist[0] <= 3) {
      const med = hist[Math.floor(hist.length / 2)], max = hist[hist.length - 1], min = hist[0];
      const razao = valor / med;
      const zero = Math.abs(razao - 10) < 1.5 || Math.abs(razao - 0.1) < 0.015 || Math.abs(razao - 100) < 15;
      if ((valor > max * 3 && valor - med > 300) || (zero && Math.abs(valor - med) > 100))
        add('valor_fora_padrao', 'Valor ' + fmtV(valor) + ' fora do padrão de ' + item.fornecedor + ' (costuma ser ' + fmtV(med) + '; entre ' + fmtV(min) + ' e ' + fmtV(max) + ' nos últimos ' + hist.length + ')' + (zero ? ' — parece zero a mais ou a menos.' : '.'));
    }
  }

  // 5) fornecedor que só aparece em OUTRA empresa (lançamento na empresa errada)
  if (mudouEmp && ehSaida && forn.length >= 4 && !GENERICOS.test(' ' + forn + ' ')) {
    const conta = s => memo(s + '|forns', () => {
      const m = {};
      for (const r of q(s, "SELECT fornecedor FROM contas_pagar WHERE fornecedor <> '' UNION ALL SELECT fornecedor FROM acerto WHERE fornecedor <> ''", [])) { const k = normForn(r.fornecedor); m[k] = (m[k] || 0) + 1; }
      return m;
    })[forn] || 0;
    if (conta(slug) === 0) {
      const onde = outros.map(s => ({ s, n: conta(s) })).filter(x => x.n >= 3);
      if (onde.length === 1) add('empresa_trocada', item.fornecedor + ' nunca foi lançado na ' + nomeEmp(slug) + ', mas tem ' + onde[0].n + ' lançamentos na ' + nomeEmp(onde[0].s) + '. Confira se a empresa está certa.', { empresa: onde[0].s });
    }
  }
  return out;
}

// a mesma despesa já acontece todo mês nesta empresa (ex.: custo dividido entre TMT e SPN): não é engano de empresa
function recorrenteAqui(slug, item, data, valor, id) {
  let ant = [];
  try { ant = deps.query(slug, "SELECT descricao, fornecedor FROM contas_pagar WHERE id <> ? AND ABS(valor - ?) <= ? AND vencimento BETWEEN ? AND ?", [id || '', valor, Math.max(1, valor * 0.05), somaDias(data, -400), somaDias(data, -20)]); } catch (e) {}
  return ant.some(a => semelhanca(a.descricao, item.descricao) >= 0.6);
}

// empresas que costumam lançar a mesma despesa dividida (ex.: TMT e SPN): o "repetido em outra empresa" não vale entre elas
const cacheDiv = {};
function dividemDespesas(a, b) {
  const k = [a, b].sort().join('|');
  if (cacheDiv[k] && Date.now() - cacheDiv[k].t < 3600000) return cacheDiv[k].v;
  let n = 0;
  try {
    const A = deps.query(a, "SELECT descricao, valor, vencimento FROM contas_pagar WHERE vencimento >= date('now', '-400 days')", []);
    const idx = {};
    for (const c of A) { const key = tokens(c.descricao).join(' ') + '|' + Math.round(c.valor); (idx[key] = idx[key] || []).push(c.vencimento); }
    for (const c of deps.query(b, "SELECT descricao, valor, vencimento FROM contas_pagar WHERE vencimento >= date('now', '-400 days')", [])) {
      const v = idx[tokens(c.descricao).join(' ') + '|' + Math.round(c.valor)];
      if (v && v.some(x => dias(x, c.vencimento) <= 5)) n++;
    }
  } catch (e) {}
  cacheDiv[k] = { t: Date.now(), v: n >= 10 };
  return n >= 10;
}

function texto(suspeitas) { return suspeitas.map(s => '• ' + s.msg).join('\n'); }

// Varre o que já está lançado (contas com vencimento e acertos no período) e devolve os suspeitos, sem repetir o par A↔B
function varredura(slug, de, ate) {
  if (!deps) return [];
  const q = (sql, p) => { try { return deps.query(slug, sql, p); } catch (e) { return []; } };
  const achados = [], pares = new Set();
  const itens = q("SELECT *, 'conta' AS _tipo FROM contas_pagar WHERE vencimento BETWEEN ? AND ?", [de, ate])
    .concat(q("SELECT *, 'acerto' AS _tipo FROM acerto WHERE data BETWEEN ? AND ?", [de, ate]));
  for (const it of itens) {
    let sus = [];
    try { sus = verificar(slug, it._tipo, it, { id: it.id }).filter(x => !['data_estranha', 'empresa_trocada'].includes(x.regra)); } catch (e) {}
    for (const x of sus) {
      const par = x.ref && x.ref.id ? [it.id, x.ref.id].sort().join('|') + '|' + x.regra : it.id + '|' + x.regra;
      if (pares.has(par)) continue;
      pares.add(par);
      achados.push({ empresa: slug, tabela: it._tipo === 'conta' ? 'contas_pagar' : 'acerto', id: it.id, data: it._tipo === 'conta' ? it.vencimento : it.data, descricao: it.descricao, valor: it._tipo === 'conta' ? it.valor : (it.saida || it.entrada), pago: it._tipo === 'conta' ? pago(it) : true, regra: x.regra, msg: x.msg, ref: x.ref });
    }
  }
  return achados;
}

module.exports = { init, verificar, varredura, limparCache, texto, semelhanca, parcela, tokens };
