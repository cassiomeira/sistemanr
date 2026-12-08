// Conferência do extrato bancário com o Acerto: cada saída do banco precisa ter um lançamento no Acerto (mesmo valor, data próxima).
// OFX é lido aqui mesmo; CSV/TXT e PDF são lidos pelo Grok (PDF escaneado também).

let deps = null; // { query, grokCfg, grok }
function init(d) { deps = d; }

function somaDias(iso, n) { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().substring(0, 10); }
function dias(a, b) { return Math.abs(new Date(a) - new Date(b)) / 86400000; }
function num(v) {
  if (typeof v === 'number') return v;
  let s = String(v || '').trim().replace(/[R$\s]/g, '');
  const neg = /^-|-$|\(.*\)|D$/i.test(s);
  s = s.replace(/[()DC-]/gi, '');
  if (/,\d{1,2}$/.test(s)) s = s.replace(/\./g, '').replace(',', '.'); else s = s.replace(/,/g, '');
  const n = parseFloat(s); return isNaN(n) ? NaN : (neg ? -Math.abs(n) : n);
}

// ---------- OFX ----------
function tag(bloco, nome) { const m = bloco.match(new RegExp('<' + nome + '>([^<\\r\\n]*)', 'i')); return m ? m[1].trim() : ''; }
function parseOFX(txt) {
  const conta = { banco: tag(txt, 'BANKID') || tag(txt, 'ORG'), conta: tag(txt, 'ACCTID') };
  const trans = [];
  for (const m of txt.matchAll(/<STMTTRN>([\s\S]*?)(?=<\/STMTTRN>|<STMTTRN>|<\/BANKTRANLIST>)/gi)) {
    const b = m[1];
    const dt = tag(b, 'DTPOSTED').replace(/\D/g, '').substring(0, 8);
    const valor = num(tag(b, 'TRNAMT'));
    if (dt.length !== 8 || isNaN(valor)) continue;
    trans.push({ data: dt.substring(0, 4) + '-' + dt.substring(4, 6) + '-' + dt.substring(6, 8), valor, descricao: [tag(b, 'NAME'), tag(b, 'MEMO')].filter(Boolean).join(' — ') || tag(b, 'TRNTYPE'), id: tag(b, 'FITID') });
  }
  return { conta, trans };
}

// ---------- CSV/TXT/PDF pelo Grok ----------
const PROMPT = 'Você recebe um EXTRATO BANCÁRIO brasileiro. Liste TODOS os lançamentos (movimentações) na ordem em que aparecem. Ignore linhas de SALDO (saldo anterior, saldo do dia, saldo final), cabeçalhos e totais.\n'
  + 'Responda {"banco":"nome do banco","conta":"agência/conta se aparecer","lancamentos":[{"data":"YYYY-MM-DD","descricao":"histórico + favorecido/documento","valor":-123.45}]}\n'
  + 'valor NEGATIVO para débitos/saídas (pagamentos, PIX enviado, tarifas, boletos) e POSITIVO para créditos/entradas. Datas DD/MM sem ano: use o ano do período do extrato.';
async function lerComIA(buffer, mime, nome) {
  const cfg = deps.grokCfg();
  if (!cfg || !cfg.apiKey) throw new Error('Para ler PDF/CSV preciso da chave do Grok (Configurações → WhatsApp + IA). OFX funciona sem IA.');
  let texto = '';
  if (mime === 'application/pdf') {
    try { const { PDFParse } = require('pdf-parse'); const p = new PDFParse({ data: buffer }); texto = (await p.getText()).text || ''; await p.destroy(); } catch (e) { texto = ''; }
    if (texto.replace(/\s/g, '').length < 80) return normalizar(await deps.grok.perguntarPdfJson(cfg, buffer, nome || 'extrato.pdf', PROMPT));
  } else texto = buffer.toString('utf8');
  // texto grande: em pedaços (por linhas), juntando os lançamentos
  const linhas = texto.split(/\r?\n/), pedacos = [];
  let atual = '';
  for (const l of linhas) { if ((atual + l).length > 14000) { pedacos.push(atual); atual = ''; } atual += l + '\n'; }
  if (atual.trim()) pedacos.push(atual);
  let banco = '', conta = ''; const todos = [];
  for (const p of pedacos.slice(0, 12)) {
    const r = await deps.grok.perguntarJson(cfg, { system: 'Você lê extratos bancários e responde só JSON.', texto: PROMPT + '\n\nEXTRATO:\n' + p });
    banco = banco || r.banco || ''; conta = conta || r.conta || '';
    todos.push(...(r.lancamentos || []));
  }
  return normalizar({ banco, conta, lancamentos: todos });
}
function normalizar(r) {
  const trans = (r.lancamentos || []).map((l, i) => ({ data: String(l.data || '').substring(0, 10), valor: num(l.valor), descricao: String(l.descricao || '').trim(), id: 'ia' + i }))
    .filter(t => /^\d{4}-\d{2}-\d{2}$/.test(t.data) && !isNaN(t.valor) && t.valor !== 0 && !/^saldo\b/i.test(t.descricao));
  return { conta: { banco: r.banco || '', conta: r.conta || '' }, trans };
}

async function lerArquivo(buffer, mime, nome) {
  const txt = buffer.toString('latin1');
  if (/OFXHEADER|<OFX>/i.test(txt.slice(0, 2000))) {
    const r = parseOFX(/charset\s*[:=]\s*1252|CHARSET:1252/i.test(txt) ? txt : buffer.toString('utf8'));
    return Object.assign(r, { via: 'ofx' });
  }
  return Object.assign(await lerComIA(buffer, mime, nome), { via: 'ia' });
}

// ---------- conferência ----------
const PEND = "(pago_por IS NULL OR pago_por = '' OR pago_por = 'A Pagar')";
function conferir(slug, trans, opt) {
  opt = opt || {};
  const tol = opt.dias === undefined ? 3 : opt.dias;
  if (!trans.length) return { erro: 'Nenhum lançamento encontrado no extrato' };
  const datas = trans.map(t => t.data).sort();
  const de = datas[0], ate = datas[datas.length - 1];
  const acertos = deps.query(slug, 'SELECT id, data, descricao, entrada, saida, categoria, fornecedor FROM acerto WHERE data BETWEEN ? AND ?', [somaDias(de, -tol), somaDias(ate, tol)]);
  const usados = new Set();
  // exatos no mesmo dia primeiro, depois os de data próxima
  const res = trans.map(t => ({ t, a: null }));
  for (const passo of [0, tol]) {
    for (const r of res) {
      if (r.a) continue;
      const campo = r.t.valor < 0 ? 'saida' : 'entrada';
      const alvo = Math.abs(r.t.valor);
      const c = acertos.filter(a => !usados.has(a.id) && Math.abs((a[campo] || 0) - alvo) < 0.011 && dias(a.data, r.t.data) <= passo).sort((x, y) => dias(x.data, r.t.data) - dias(y.data, r.t.data))[0];
      if (c) { usados.add(c.id); r.a = c; }
    }
  }
  const conciliados = res.filter(r => r.a).map(r => ({ banco: r.t, acerto: r.a }));
  const saidasSem = res.filter(r => !r.a && r.t.valor < 0).map(r => r.t);
  const entradasSem = res.filter(r => !r.a && r.t.valor > 0).map(r => r.t);
  // saída do banco sem Acerto: existe conta PENDENTE com esse valor? (pagou e não deu baixa)
  for (const t of saidasSem) {
    const c = deps.query(slug, 'SELECT id, vencimento, descricao, valor FROM contas_pagar WHERE ' + PEND + ' AND ABS(valor - ?) < 0.011 AND vencimento BETWEEN ? AND ? ORDER BY ABS(julianday(vencimento) - julianday(?)) LIMIT 1',
      [Math.abs(t.valor), somaDias(t.data, -10), somaDias(t.data, 20), t.data])[0];
    if (c) t.conta_pendente = c;
  }
  // mesma saída duas vezes no banco (mesmo valor, mesmo dia, mesma descrição)
  const vistos = {}, duplicados = [];
  for (const t of trans.filter(x => x.valor < 0)) { const k = t.data + '|' + t.valor.toFixed(2) + '|' + t.descricao.toLowerCase(); if (vistos[k]) duplicados.push(t); else vistos[k] = true; }
  const acertoSemBanco = acertos.filter(a => !usados.has(a.id) && (a.saida || 0) > 0 && a.data >= de && a.data <= ate);
  const soma = (l, f) => l.reduce((s, x) => s + f(x), 0);
  return {
    periodo: { de, ate },
    totais: {
      lancamentos: trans.length, saidas: soma(trans.filter(t => t.valor < 0), t => -t.valor), entradas: soma(trans.filter(t => t.valor > 0), t => t.valor),
      conciliados: conciliados.length, saidas_sem_acerto: saidasSem.length, valor_saidas_sem_acerto: soma(saidasSem, t => -t.valor),
    },
    conciliados, saidas_sem_acerto: saidasSem, entradas_sem_acerto: entradasSem, duplicados_no_banco: duplicados, acerto_sem_banco: acertoSemBanco,
  };
}

module.exports = { init, lerArquivo, conferir, parseOFX, num };
