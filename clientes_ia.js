// Atendimento de CLIENTES da loja pelo WhatsApp (NR Casa).
// Dados vêm do InterNews (cópia de backup) por um programa no PC da loja que envia um "retrato" (snapshot):
// clientes com carnê em aberto (telefones, CPF só em hash, parcelas) e produtos com estoque (descrição, preço à vista).
// Regras: só fala dos dados DO PRÓPRIO cliente (telefone cadastrado + confirmação do CPF); números do carnê são
// montados pelo sistema (a IA não inventa valor); o que não souber responder passa para uma pessoa da loja.

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');

let deps = null; // { dataDir, lerConfig(), grokCfg(), grok, responder(jid, texto), avisarEquipe(texto), registrar(tipo, texto) }
let snap = null, idxFone = {}, idxDoc = {};
const conversas = {}; // jid -> { hist:[], verificado:{id,ate}, aguardandoCpf, tentativas, bloqueadoAte, pausadoAte, ultima }

function dir() { const d = path.join(deps.dataDir, 'clientes_ia'); if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true }); return d; }
function init(d) {
  deps = d;
  try { indexar(JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(dir(), 'snapshot.json.gz'))).toString('utf8'))); } catch (e) { snap = null; }
}

const soDig = s => String(s || '').replace(/\D/g, '');
// chave do telefone: DDD + 8 últimos dígitos (o WhatsApp manda números BR às vezes sem o 9)
function chaveFone(n, dddPadrao) {
  let d = soDig(n);
  if (d.startsWith('55') && d.length >= 12) d = d.slice(2);
  if (d.length === 8 || d.length === 9) d = (dddPadrao || '38') + d;
  if (d.length < 10 || d.length > 11) return '';
  return d.slice(0, 2) + d.slice(-8);
}
function hashDoc(doc, sal) { return crypto.createHash('sha256').update(String(sal || '') + soDig(doc)).digest('hex'); }

function indexar(s) {
  snap = s; idxFone = {}; idxDoc = {};
  for (const c of s.clientes || []) {
    for (const f of c.fones || []) { const k = chaveFone(f, s.ddd); if (k) (idxFone[k] = idxFone[k] || []).push(c); }
    if (c.doc) idxDoc[c.doc] = c;
  }
}
function receberSnapshot(buffer) {
  let s;
  try { s = JSON.parse((buffer[0] === 0x1f ? zlib.gunzipSync(buffer) : buffer).toString('utf8')); } catch (e) { throw new Error('arquivo inválido: ' + e.message); }
  if (!Array.isArray(s.clientes) || !Array.isArray(s.produtos)) throw new Error('faltam clientes/produtos');
  s.recebido_em = new Date().toISOString();
  fs.writeFileSync(path.join(dir(), 'snapshot.json.gz'), zlib.gzipSync(Buffer.from(JSON.stringify(s))));
  indexar(s);
  return { ok: true, clientes: s.clientes.length, produtos: s.produtos.length, base_em: s.base_em };
}
function info() {
  if (!snap) return { carregado: false };
  return { carregado: true, gerado_em: snap.gerado_em, base_em: snap.base_em, recebido_em: snap.recebido_em, clientes: snap.clientes.length, produtos: snap.produtos.length };
}

// ---------- quem deve ser atendido ----------
function cfgC() { const c = deps.lerConfig(); return { modo: c.clientes_modo || 'desligado', teste: c.clientes_teste || [], loja: c.clientes_loja_info || '', aviso: c.clientes_aviso_numero || '' }; }
function deveAtender(numero) {
  const c = cfgC();
  if (c.modo === 'todos') return true;
  if (c.modo === 'teste') { const k = chaveFone(numero); return !!k && c.teste.some(t => chaveFone(t) === k); }
  return false;
}
function ativo() { return cfgC().modo !== 'desligado'; }
function pausar(jid, horas) { const cv = conversas[jid] = conversas[jid] || { hist: [] }; cv.pausadoAte = Date.now() + (horas || 2) * 3600000; }

// ---------- utilidades de texto ----------
function semAcento(s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(); }
const fmtV = v => 'R$ ' + (parseFloat(v) || 0).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const fmtD = d => (d && /^\d{4}-\d{2}-\d{2}/.test(d)) ? d.substring(0, 10).split('-').reverse().join('/') : (d || '');
const hojeISO = () => new Date(Date.now() - 3 * 3600000).toISOString().substring(0, 10);
function primeiroNome(n) { const p = String(n || '').trim().split(/\s+/)[0] || ''; return p.charAt(0).toUpperCase() + p.slice(1).toLowerCase(); }
function horasDesde(iso) { return iso ? (Date.now() - new Date(iso).getTime()) / 3600000 : 9999; }

// ---------- busca de produtos ----------
const STOP = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'com', 'para', 'pra', 'um', 'uma', 'o', 'a', 'os', 'as', 'tem', 'voces', 'vcs', 'quanto', 'custa', 'preco', 'valor', 'qual', 'quero', 'ai', 'na', 'no', 'loja']);
// o cadastro do InterNews é abreviado ("G. ROUPA 6P", "REFRIG. CONSUL", "LAVAD. 10K", "JOGO CAMA CAS.")
const FRASES = [[/(\d+)\s*portas?\b/g, '$1p'], [/(\d+)\s*bocas?\b/g, '$1b'], [/(\d+)\s*(polegadas|pol)\b/g, '$1'], [/(\d+)\s*(kg|quilos?)\b/g, '$1k'], [/guarda[\s-]*roupas?/g, 'g roupa'], [/maquina de lavar( roupas?)?|lavadora|lava roupas?/g, 'lavad'], [/micro[\s-]*ondas/g, 'microondas'], [/ar[\s-]*condicionado/g, 'ar condic'], [/cama box|box cama/g, 'box'], [/jogo de cama/g, 'jogo cama']];
const SINON = { geladeira: ['refrig', 'geladeira'], refrigerador: ['refrig'], televisao: ['tv'], televisor: ['tv'], tv: ['tv'], colchao: ['colchao'], colchoes: ['colchao'], travesseiro: ['travesseiro'],
  casal: ['casal', 'cas'], solteiro: ['solteiro', 'solt'], queen: ['queen', 'quee'], king: ['king'], bicicleta: ['bicic', 'bicicleta'], bike: ['bicic'], cadeira: ['cadeira', 'cad'], ventilador: ['ventil'],
  celular: ['celular', 'smartphone'], fogao: ['fogao'], sofa: ['sofa'], armario: ['armario', 'arm'], cozinha: ['cozinha', 'coz'], tenis: ['tenis'], sapato: ['sapato', 'sapat'], microondas: ['microondas', 'micro'] };
function buscarProdutos(termos, limite) {
  if (!snap) return [];
  let q = semAcento(termos).replace(/[^a-z0-9 ]+/g, ' ');
  for (const [re, sub] of FRASES) q = q.replace(re, sub);
  const t = q.split(/\s+/).filter(x => x && (x.length >= 2 || x === 'g') && !STOP.has(x));
  if (!t.length) return [];
  const alts = t.map(x => SINON[x] || SINON[x.replace(/s$/, '')] || [x]);
  // 2 = palavra igual; 1 = abreviação do cadastro ("REFRIG." serve para "refrigerador") ou plural/derivado
  const nota = (palavras, a) => {
    let m = 0;
    for (const d of palavras) {
      if (d.w === a || d.w === a.replace(/s$/, '') || a === d.w.replace(/s$/, '')) return 2;
      if (d.ab && d.w.length >= 3 && a.length > d.w.length && a.startsWith(d.w)) m = 1;
      else if (a.length >= 4 && d.w.startsWith(a) && d.w.length - a.length <= 2) m = 1;
    }
    return m;
  };
  const minimo = Math.max(1, Math.ceil(t.length / 2));
  const res = [];
  for (const p of snap.produtos) {
    const palavras = p._pal || (p._pal = [...semAcento(p.descricao).matchAll(/([a-z0-9]+)(\.?)/g)].map(x => ({ w: x[1], ab: !!x[2] }))
      .concat(semAcento((p.marca || '') + ' ' + (p.grupo || '')).split(/[^a-z0-9]+/).filter(Boolean).map(w => ({ w }))));
    let n = 0, pts = 0;
    const notas = alts.map(a => Math.max(...a.map(x => nota(palavras, x))));
    for (const v of notas) if (v) { n++; pts += v; }
    if (n >= minimo && (t.length === 1 || notas[0] || n === t.length)) res.push({ p, n, pts, inicio: alts[0].some(x => nota([palavras[0] || { w: '' }], x)) ? 1 : 0 });
  }
  // se há produtos que batem com TUDO o que foi pedido, fica só com eles; e prefere o produto principal ao acessório
  // ("COLC. CAS." antes de "CAPA P/ COLC.", "G. ROUPA 6P" antes de "PES P/ G. ROUPA")
  let base = res.filter(x => x.n === t.length);
  if (!base.length) base = res;
  const principais = base.filter(x => x.inicio);
  if (principais.length >= 2) base = principais;
  return base.sort((a, b) => b.n - a.n || b.inicio - a.inicio || b.pts - a.pts || a.p.venda - b.p.venda).slice(0, limite || 6).map(x => x.p);
}

// ---------- resposta de produtos (organizada) ----------
// "COLC. CAS. D28 16CM PAROPAS" -> "Colchão Casal D28 16cm Paropas"
const ABREV = { 'colc': 'Colchão', 'cas': 'Casal', 'solt': 'Solteiro', 'g': 'Guarda-roupa', 'refrig': 'Geladeira', 'dup': 'Duplex', 'lavad': 'Lavadora', 'bicic': 'Bicicleta', 'trav': 'Travesseiro',
  'conj': 'Conjunto', 'inf': 'Infantil', 'masc': 'Masculino', 'fem': 'Feminino', 'ind': 'Industrial', 'cad': 'Cadeira', 'arm': 'Armário', 'coz': 'Cozinha', 'est': 'Estampado', 'juv': 'Juvenil', 'secret': 'Secretária', 'horiz': 'Horizontal', 'vert': 'Vertical', 'ventil': 'Ventilador', 'anat': 'Anatômico', 'sup': 'Suporte' };
const MINUSC = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'com', 'para', 'sem']);
function nomeBonito(desc) {
  let s = String(desc || '').replace(/^\.+/, '').trim()
    .replace(/\bG\.\s*ROUPA\b/i, 'GUARDA-ROUPA').replace(/\bF\.\s*FR(?:EE|E)?\b/i, 'FROST FREE').replace(/\bR\/N\b/i, 'RECÉM-NASCIDO')
    .replace(/\bC\//gi, 'COM ').replace(/\bS\//gi, 'SEM ').replace(/\bP\//gi, 'PARA ')
    .replace(/\b(\d+)P\b/g, '$1 PORTAS').replace(/\b(\d+)B\b/g, '$1 BOCAS').replace(/\b(\d+(?:[.,]\d+)?)K\b/g, '$1 KG').replace(/\b(\d+) P\. /g, '$1" ');
  return s.split(/\s+/).map((w, i) => {
    const k = w.toLowerCase().replace(/\.$/, '');
    if (ABREV[k] && /\.$/.test(w)) return ABREV[k];
    if (/\d/.test(w) || w.length <= 2 && !MINUSC.has(k) && !/[aeiou]/.test(k)) return w.replace(/CM\b/, 'cm');
    if (i > 0 && MINUSC.has(k)) return k;
    return k.charAt(0).toUpperCase() + k.slice(1);
  }).join(' ').replace(/\s+/g, ' ').trim();
}
// grupos por tamanho/tipo quando a pergunta é genérica ("tem colchão?")
const TAMANHOS = [['Casal', /\b(cas|casal)\b/], ['Queen', /\bque+n\b/], ['King', /\bking\b/], ['Solteiro', /\b(solt|solteiro|viuva)\b/], ['Berço / infantil', /\b(berco|baby|bebe|inf|infantil|r\/n)\b/]];
function grupoDe(p) { const d = semAcento(p.descricao).replace(/[.]/g, ' '); for (const [n, re] of TAMANHOS) if (re.test(d)) return n; return 'Outros'; }
// opções espalhadas pela faixa de preço (não só as mais baratas)
function espalhar(l, n) { const s = l.slice().sort((a, b) => a.venda - b.venda); if (s.length <= n) return s; const out = []; for (let i = 0; i < n; i++) out.push(s[Math.round(i * (s.length - 1) / (n - 1))]); return [...new Set(out)]; }
function linhaProd(p, i) { return (i + 1) + '. ' + nomeBonito(p.descricao) + ' — *' + fmtV(p.venda) + '*'; }
function textoProdutos(termos, achados, comFaixa) {
  const rodape = '\n\n_Preços à vista, estoque de ' + fmtD(String(snap.base_em || '').substring(0, 10)) + '. Parcelamos no carnê!_\nPara comprar ou reservar, responda *4* que chamo uma vendedora.';
  const faixa = l => { const v = l.map(p => p.venda); return fmtV(Math.min(...v)) + (v.length > 1 ? ' a ' + fmtV(Math.max(...v)) : ''); };
  const grupos = {};
  for (const p of achados) (grupos[grupoDe(p)] = grupos[grupoDe(p)] || []).push(p);
  const nomes = Object.keys(grupos).filter(g => g !== 'Outros');
  const generica = !comFaixa && achados.length > 8 && nomes.length >= 2 && semAcento(termos).split(/\s+/).filter(Boolean).length <= 1;
  if (generica) {
    const ordem = TAMANHOS.map(t => t[0]).concat(['Outros']).filter(g => grupos[g]);
    return '🛏️ Temos *' + achados.length + ' opções* de ' + termos + ' com estoque:\n\n'
      + ordem.map(g => '• *' + g + '*: ' + grupos[g].length + ' modelo(s), de ' + faixa(grupos[g])).join('\n')
      + '\n\nQual tamanho você procura? Se quiser, me diga também até quanto quer gastar que eu te mostro as melhores opções. 😊' + rodape;
  }
  const lista = espalhar(achados, 6);
  return '🛋️ Encontrei *' + achados.length + '* opção(ões) com estoque' + (achados.length > 1 ? ' (de ' + faixa(achados) + ')' : '') + ':\n\n'
    + lista.map(linhaProd).join('\n')
    + (achados.length > lista.length ? '\n\nTem mais modelos — quer ver os mais em conta, os melhores, ou de alguma marca?' : '') + rodape;
}

// ---------- carnê ----------
function textoCarne(c) {
  const hoje = hojeISO();
  const parc = (c.parcelas || []).slice().sort((a, b) => a.venc.localeCompare(b.venc));
  if (!parc.length) return 'Não encontrei parcelas em aberto no seu cadastro. 🙂';
  const aberto = p => Math.max(0, (p.valor || 0) - (p.recebido || 0));
  const venc = parc.filter(p => p.venc < hoje), futuras = parc.filter(p => p.venc >= hoje);
  const totJuros = venc.reduce((s, p) => s + (p.juros || 0), 0);
  let t = '📄 *Seu carnê na NR Casa*\n';
  if (venc.length) t += '\n⚠️ *Vencidas (' + venc.length + '):*\n' + venc.slice(0, 12).map(p => '• ' + fmtD(p.venc) + ' — ' + fmtV(aberto(p)) + (p.juros ? ' + juros ' + fmtV(p.juros) : '')).join('\n') + (venc.length > 12 ? '\n… e mais ' + (venc.length - 12) : '');
  if (futuras.length) t += '\n\n📅 *Próximas:*\n' + futuras.slice(0, 6).map(p => '• ' + fmtD(p.venc) + ' — ' + fmtV(aberto(p))).join('\n') + (futuras.length > 6 ? '\n… e mais ' + (futuras.length - 6) + ' parcela(s)' : '');
  const total = parc.reduce((s, p) => s + aberto(p), 0);
  t += '\n\n💰 Total em aberto: *' + fmtV(total) + '*' + (totJuros ? ' (+ ' + fmtV(totJuros) + ' de juros das vencidas)' : '');
  t += '\n\n_Posição de ' + fmtD(String(snap.base_em || '').substring(0, 10)) + '. Pagamentos feitos depois disso ainda podem não aparecer; o valor exato para quitar é confirmado na loja._';
  return t;
}

// sem IA (chave ausente ou Grok fora do ar): palavras-chave + busca no catálogo
function entenderSemIA(texto) {
  const t = semAcento(texto);
  if (/carn|parcel|devo|boleto|presta|debito|divida|2a via|segunda via/.test(t)) return { intencao: 'carne' };
  if (/horario|endereco|onde fica|abre|fecha|funciona|localiza/.test(t)) return { intencao: 'loja' };
  if (/atendente|vendedor|pessoa|humano|reclam|troca|garantia|assistencia|entrega/.test(t)) return { intencao: 'atendente' };
  if (buscarProdutos(texto, 1).length) return { intencao: 'produto', busca: texto };
  if (/^(oi|ola|bom dia|boa tarde|boa noite|opa|e ai)\b/.test(t.trim())) return { intencao: 'saudacao' };
  return { intencao: 'atendente' };
}

// ---------- IA: entender a mensagem ----------
async function entender(cv, texto, c) {
  const cfg = deps.grokCfg();
  const hist = cv.hist.slice(-8).map(h => (h.de === 'cliente' ? 'Cliente: ' : 'Loja: ') + h.t).join('\n');
  if (!cfg || !cfg.apiKey) return entenderSemIA(texto);
  return deps.grok.perguntarJson(cfg, {
    system: 'Você é a atendente virtual da NR Casa Nunes Rocha (loja de móveis, eletro, cama-mesa-banho e utilidades, Minas Gerais). Classifique a mensagem do cliente. Responda só JSON.',
    texto: 'Informações da loja (use SOMENTE isto para perguntas sobre a loja):\n' + (c.loja || '(sem informações cadastradas)')
      + '\n\nConversa recente:\n' + (hist || '(início)') + '\n\nNova mensagem do cliente: "' + texto + '"'
      + '\n\nResponda {"intencao":"carne|produto|loja|atendente|saudacao|outro","busca":"termos do produto (ex.: colchão casal, guarda-roupa 6 portas), só se intencao=produto. Se o cliente está REFINANDO a busca anterior (ex.: respondeu só \"casal\", \"mais barato\", \"até 1000\", \"da Paropas\"), junte com o produto da conversa (ex.: \"colchão casal\")","preco_min":0,"preco_max":0,"resposta":"texto curto e simpático SÓ para intencao loja/saudacao/outro, usando apenas as informações da loja; se não souber, deixe vazio","precisa_pessoa":true/false}'
      + '\n- carne = perguntas sobre parcelas, carnê, quanto deve, 2ª via, vencimento, pagamento de prestação.\n- produto = se tem, preço, modelos, cores, medidas; também respostas que refinam uma busca de produto anterior (tamanho, marca, faixa de preço). preco_max/preco_min só se o cliente falar valor ("até 1500" → preco_max 1500); "mais barato" sem valor → deixe 0.\n- atendente = quer falar com pessoa/vendedora, reclamação, troca, assistência, entrega de compra, negociação, desconto, comprar/reservar.\n- precisa_pessoa=true se a resposta depende de algo que você não sabe.',
  });
}

// ---------- atendimento ----------
const MENU = 'Posso ajudar com:\n1️⃣ Meu carnê (parcelas)\n2️⃣ Produtos e preços\n3️⃣ Endereço e horário\n4️⃣ Falar com uma pessoa da loja';
async function atender({ jid, numero, texto, nomeContato, simulado, enviarFn }) {
  const c = cfgC();
  const cv = conversas[jid] = conversas[jid] || { hist: [] };
  const agora = Date.now();
  if (cv.pausadoAte && cv.pausadoAte > agora) { cv.hist.push({ de: 'cliente', t: texto }); return { pausado: true }; }
  if (cv.ultima && agora - cv.ultima > 2 * 3600000) { cv.hist = []; cv.aguardandoCpf = false; }
  cv.ultima = agora;
  texto = String(texto || '').trim();
  cv.hist.push({ de: 'cliente', t: texto });
  if (cv.hist.length > 20) cv.hist = cv.hist.slice(-20);
  const enviar = async t => { cv.hist.push({ de: 'loja', t }); if (enviarFn) return enviarFn(t); await deps.responder(jid, t); };
  const prefixo = simulado ? '[teste como ' + numero + '] ' : '';
  const clientesDoFone = idxFone[chaveFone(numero, snap && snap.ddd)] || [];

  // aguardando o CPF para liberar o carnê
  if (cv.aguardandoCpf && /\d{3}/.test(texto)) {
    if (cv.bloqueadoAte && cv.bloqueadoAte > agora) return enviar(prefixo + 'Muitas tentativas. Por segurança, tente de novo mais tarde ou fale com a loja.');
    const d = soDig(texto);
    if (d.length !== 11 && d.length !== 14) return enviar(prefixo + 'Me envie o CPF completo, só os números (11 dígitos). 🙂');
    const h = hashDoc(d, snap && snap.sal);
    const achou = clientesDoFone.find(x => x.doc === h);
    if (!achou) {
      cv.tentativas = (cv.tentativas || 0) + 1;
      if (cv.tentativas >= 3) { cv.bloqueadoAte = agora + 3600000; cv.aguardandoCpf = false; }
      deps.registrar('clientes', 'CPF não confere para ' + numero + ' (tentativa ' + cv.tentativas + ')');
      return enviar(prefixo + 'Esse CPF não confere com o cadastro deste número. ' + (cv.tentativas >= 3 ? 'Por segurança, vou chamar uma pessoa da loja.' : 'Confira e envie de novo.'));
    }
    cv.verificado = { id: achou.id, ate: agora + 2 * 3600000 }; cv.aguardandoCpf = false; cv.tentativas = 0;
    deps.registrar('clientes', 'Carnê consultado: ' + achou.nome + ' (' + numero + ')');
    return enviar(prefixo + 'Obrigado, ' + primeiroNome(achou.nome) + '! ✅\n\n' + textoCarne(achou));
  }

  // atalhos do menu
  let intent = null;
  const t1 = texto.replace(/[^\d]/g, '');
  if (/^\s*[1-4]\s*[.)!]?\s*$/.test(texto)) intent = { intencao: ['carne', 'produto', 'loja', 'atendente'][+t1 - 1] };
  if (!intent) {
    try { intent = await entender(cv, texto, c); } catch (e) { deps.registrar('erro', 'Clientes IA: ' + e.message); intent = entenderSemIA(texto); }
  }
  const ic = intent.intencao;

  if (ic === 'carne') {
    if (!snap) return enviar(prefixo + 'No momento não consigo consultar os carnês. Vou chamar uma pessoa da loja. 🙏').then(() => chamarPessoa(jid, numero, texto, cv, nomeContato, enviarFn));
    if (horasDesde(snap.recebido_em) > 72) { deps.registrar('aviso', 'Clientes IA: dados do InterNews com mais de 3 dias — carnê não informado'); return enviar(prefixo + 'Estou sem os dados atualizados do carnê agora. Vou chamar uma pessoa da loja para te passar certinho. 🙏').then(() => chamarPessoa(jid, numero, texto, cv, nomeContato, enviarFn)); }
    if (!clientesDoFone.length) return enviar(prefixo + 'Não encontrei carnê em aberto para este número de WhatsApp. Se o seu cadastro estiver com outro telefone, uma pessoa da loja pode te ajudar — quer que eu chame? (responda 4)');
    const ver = cv.verificado && cv.verificado.ate > agora && clientesDoFone.find(x => x.id === cv.verificado.id);
    if (ver) return enviar(prefixo + textoCarne(ver));
    cv.aguardandoCpf = true;
    return enviar(prefixo + 'Para sua segurança, me confirme o *CPF do titular* do carnê (só os números).');
  }
  if (ic === 'produto') {
    const termos = intent.busca || texto;
    let achados = buscarProdutos(termos, 400);
    const pmin = parseFloat(intent.preco_min) || 0, pmax = parseFloat(intent.preco_max) || 0;
    if (pmin) achados = achados.filter(p => p.venda >= pmin);
    if (pmax) achados = achados.filter(p => p.venda <= pmax);
    deps.registrar('clientes', 'Produto "' + termos + '"' + (pmin || pmax ? ' (' + (pmin || '') + '-' + (pmax || '') + ')' : '') + ' para ' + numero + ': ' + achados.length + ' resultado(s)');
    if (!achados.length) return enviar(prefixo + 'Não encontrei *' + termos + '*' + (pmax || pmin ? ' nessa faixa de preço' : '') + ' com estoque agora. 😕\nUma vendedora pode ver modelos parecidos ou encomenda — quer que eu chame? (responda *4*)');
    return enviar(prefixo + textoProdutos(termos, achados, !!(pmin || pmax)));
  }
  if (ic === 'atendente' || intent.precisa_pessoa) {
    await enviar(prefixo + 'Certo! Vou chamar uma pessoa da loja para continuar com você. Aguarde um instante, por favor. 🙏');
    return chamarPessoa(jid, numero, texto, cv, nomeContato, enviarFn);
  }
  if ((ic === 'loja' || ic === 'saudacao' || ic === 'outro') && intent.resposta) {
    return enviar(prefixo + String(intent.resposta).trim() + (ic === 'saudacao' ? '\n\n' + MENU : ''));
  }
  if (ic === 'loja') return enviar(prefixo + (c.loja ? c.loja : 'Vou chamar uma pessoa da loja para te informar. 🙏'));
  return enviar(prefixo + 'Olá' + (nomeContato ? ', ' + primeiroNome(nomeContato) : '') + '! Sou a atendente virtual da NR Casa. 😊\n' + MENU);
}

async function chamarPessoa(jid, numero, texto, cv, nomeContato, enviarFn) {
  if (enviarFn) { enviarFn('[simulação: aqui a equipe seria avisada e o robô ficaria 2h em silêncio nesta conversa]'); return; }
  pausar(jid, 2);
  const c = cfgC();
  const resumo = cv.hist.slice(-6).map(h => (h.de === 'cliente' ? '👤 ' : '🤖 ') + h.t).join('\n');
  deps.registrar('clientes', 'Cliente pediu atendimento: ' + (nomeContato || '') + ' ' + numero);
  try { await deps.avisarEquipe('🙋 *Cliente pedindo atendimento* — ' + (nomeContato || 'sem nome') + ' (' + numero + ')\n' + resumo + '\n\n(o robô fica em silêncio nessa conversa por 2h)', c.aviso); } catch (e) {}
}

module.exports = { init, receberSnapshot, info, deveAtender, ativo, atender, pausar, buscarProdutos, textoCarne, chaveFone, hashDoc, _conversas: conversas };
