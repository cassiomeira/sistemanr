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
  celular: ['celular', 'smartphone'], fogao: ['fogao'], sofa: ['sofa'], armario: ['armario', 'arm'], cozinha: ['cozinha', 'coz'], tenis: ['tenis'], sapato: ['sapato', 'sapat'], microondas: ['microondas', 'micro'], espuma: ['espuma', 'perfilado', 'd18', 'd20', 'd23', 'd26', 'd28', 'd33', 'd40', 'd45', 'd60'], mola: ['mola', 'molas', 'pocket'] };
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
    .replace(/\b(\d+)P\b/g, (m0, n) => /\b(G\.?\s*ROUPA|GUARDA|ROUPEIRO|ARM|REFRIG|GELAD|BALC|COZ|ESTANTE|RACK|CRISTALEIRA|SAPATEIRA|BUFFET|PORTAS?)\b/i.test(desc) ? n + ' PORTAS' : m0).replace(/\b(\d+)B\b/g, '$1 BOCAS').replace(/\b(\d+(?:[.,]\d+)?)K\b/g, '$1 KG').replace(/\b(\d+) P\. /g, '$1" ');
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
      + '\n\nQual tamanho você procura? Me conta também se prefere de mola ou de espuma que eu te mostro as melhores opções. 😊' + rodape;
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

// ---------- a IA escreve a resposta (com os dados reais que o sistema buscou) ----------
const PERSONA = 'Você é a vendedora virtual da NR Casa Nunes Rocha, loja de móveis, eletrodomésticos, colchões, cama-mesa-banho, confecções e utilidades no interior de Minas Gerais. '
  + 'Você é uma VENDEDORA TREINADA e segue o roteiro de venda consultiva: '
  + '(1) acolhida — cumprimente com simpatia e chame pelo nome quando souber; '
  + '(2) sondagem — antes de oferecer, descubra a necessidade com perguntas curtas e certeiras, uma por vez de preferência (para quem é, tamanho/medida, uso, preferência). NÃO fale de preço nem de faixa de preço durante a sondagem, NÃO pergunte quanto o cliente quer gastar/investir (é deselegante; nunca use a palavra "investir") — preço só aparece quando você apresentar os produtos escolhidos ou se o cliente perguntar ou falar de valor; '
  + '(3) apresentação — recomende poucas opções (2 a 4) que combinam com o que o cliente disse, falando do BENEFÍCIO em linguagem simples (conforto, durabilidade, espaço, economia), nunca jogando listas longas; '
  + '(4) objeções — se achar caro, mostre uma opção mais em conta dos fatos e lembre que a loja parcela no carnê; se estiver em dúvida, ajude a comparar; '
  + '(5) fechamento — conduza para a compra: pergunte se quer que uma vendedora separe/finalize ou convide a conhecer na loja, marcando chamar_pessoa=true quando o cliente aceitar. '
  + 'Sempre termine com uma pergunta que faça a conversa andar. '
  + 'Converse como gente: NÃO repita a mesma abertura nem a mesma estrutura das suas mensagens anteriores (evite começar sempre com "Que bom!" ou repetir "a gente tem bastante"); vá direto ao ponto, sem frases de enchimento. '
  + 'Se o cliente perguntar preço/valor/quanto custa, RESPONDA com preços na hora (2 a 4 opções com preço, ou a faixa de cada medida/tipo) e só depois pergunte o que falta. '
  + 'Faça no máximo 2 ou 3 perguntas de sondagem na conversa toda; depois disso, apresente as opções que combinam. '
  + 'Escreva como uma vendedora simpática e prestativa conversando no WhatsApp: português do Brasil, frases curtas, tom acolhedor, sem formalidade excessiva. '
  + 'Mensagens enxutas (no máximo ~12 linhas), organizadas em lista quando houver opções, *negrito* do WhatsApp só nos preços ou no que for essencial, no máximo 2 emojis. '
  + 'REGRAS: use SOMENTE os FATOS fornecidos; nunca invente produto, preço, estoque, prazo, desconto, frete, entrega, condição de pagamento ou informação da loja; '
  + 'preços exatamente como nos fatos; não prometa reserva nem desconto; não peça dados pessoais; '
  + 'se o cliente quiser comprar, reservar, negociar, reclamar, falar de entrega/assistência, ou perguntar algo que os fatos não respondem, diga que vai chamar uma pessoa da loja e marque chamar_pessoa=true. Responda só JSON.';
function valorBR(s) { s = String(s).trim(); if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.'); else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, ''); return parseFloat(s); }
async function redigir({ cv, texto, situacao, fatos, valores, padrao, nomeContato }) {
  const cfg = deps.grokCfg();
  if (!cfg || !cfg.apiKey) return { texto: padrao };
  const hist = cv.hist.slice(-10, -1).map(h => (h.de === 'cliente' ? 'Cliente: ' : 'Loja: ') + h.t).join('\n');
  try {
    const r = await deps.grok.perguntarJson(cfg, {
      system: PERSONA,
      texto: 'Informações da loja:\n' + (cfgC().loja || '(não cadastradas)') + '\n\nNome do contato no WhatsApp: ' + (nomeContato || '(desconhecido)')
        + '\n\nConversa até agora:\n' + (hist || '(início da conversa)') + '\n\nÚltima mensagem do cliente: "' + texto + '"'
        + '\n\nSITUAÇÃO: ' + situacao + '\n\nFATOS (JSON):\n' + JSON.stringify(fatos)
        + '\n\nResponda {"resposta":"mensagem para o cliente","chamar_pessoa":false}',
    });
    const t = String(r.resposta || '').trim();
    if (!t) return { texto: padrao };
    const citados = [...t.matchAll(/R\$\s*([\d.,]+\d)/g)].map(m => valorBR(m[1]));
    // valores que o próprio cliente escreveu (ex.: "até 1500") também podem ser repetidos
    const doCliente = cv.hist.filter(h => h.de === 'cliente').flatMap(h => [...String(h.t).matchAll(/\d[\d.,]*/g)].map(m => valorBR(m[0])).filter(v => !isNaN(v)));
    const permitidos = (valores || []).concat(doCliente);
    const ruim = citados.find(v => !permitidos.some(x => Math.abs(x - v) < 0.011));
    if (ruim !== undefined) { deps.registrar('aviso', 'IA de clientes citou R$ ' + ruim + ' que não está nos dados — enviei a resposta padrão'); return { texto: padrao }; }
    return { texto: t, chamarPessoa: r.chamar_pessoa === true };
  } catch (e) { deps.registrar('erro', 'Clientes IA (resposta): ' + e.message); return { texto: padrao }; }
}
function fatosProdutos(termos, achados, comFaixa) {
  const grupos = {};
  for (const p of achados) (grupos[grupoDe(p)] = grupos[grupoDe(p)] || []).push(p);
  const vs = achados.map(p => p.venda);
  const resumo = Object.entries(grupos).map(([g, l]) => ({ tipo_tamanho: g, modelos: l.length, menor_preco: Math.min(...l.map(p => p.venda)), maior_preco: Math.max(...l.map(p => p.venda)) }));
  const opcoes = espalhar(achados, 12).map(p => ({ produto: nomeBonito(p.descricao), marca: p.marca || undefined, preco_a_vista: p.venda }));
  // características que aparecem nos produtos encontrados (para a vendedora saber o que perguntar)
  const ignora = new Set(semAcento(termos).split(/[^a-z0-9]+/).concat(['de', 'da', 'do', 'com', 'para', 'sem', 'e']));
  const cont = {};
  for (const p of achados) for (const w of new Set(nomeBonito(p.descricao).split(/\s+/))) { const k = semAcento(w); if (k.length >= 2 && !ignora.has(k) && !/^\d{4,}$/.test(k)) cont[w] = (cont[w] || 0) + 1; }
  const caracteristicas = Object.entries(cont).filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).slice(0, 25).map(([w, n]) => w + ' (' + n + ')');
  const marcas = Object.entries(achados.reduce((m, p) => { if (p.marca) m[p.marca] = (m[p.marca] || 0) + 1; return m; }, {})).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([m, n]) => m + ' (' + n + ')');
  const fatos = { procurado: termos, filtro_de_preco: comFaixa, total_com_estoque: achados.length, menor_preco: Math.min(...vs), maior_preco: Math.max(...vs), por_tamanho: resumo.length > 1 ? resumo : undefined, caracteristicas_no_estoque: caracteristicas, marcas_no_estoque: marcas, opcoes_para_mostrar: opcoes,
    estoque_e_precos_de: fmtD(String(snap.base_em || '').substring(0, 10)), observacao: 'Preços à vista; a loja parcela no carnê (condições com a vendedora). Para comprar ou reservar, o cliente pode pedir para falar com uma vendedora.' };
  const valores = vs.concat(resumo.flatMap(r => [r.menor_preco, r.maior_preco]));
  return { fatos, valores };
}
function fatosCarne(c) {
  const hoje = hojeISO();
  const aberto = p => Math.round(Math.max(0, (p.valor || 0) - (p.recebido || 0)) * 100) / 100;
  const parc = (c.parcelas || []).slice().sort((a, b) => a.venc.localeCompare(b.venc)).map(p => ({ vencimento: fmtD(p.venc), valor_em_aberto: aberto(p), juros_ate_agora: p.juros || 0, situacao: p.venc < hoje ? 'vencida' : 'a vencer' }));
  const venc = parc.filter(p => p.situacao === 'vencida');
  const total = Math.round(parc.reduce((s, p) => s + p.valor_em_aberto, 0) * 100) / 100;
  const juros = Math.round(venc.reduce((s, p) => s + p.juros_ate_agora, 0) * 100) / 100;
  const fatos = { titular_primeiro_nome: primeiroNome(c.nome), parcelas_vencidas: venc, proximas_parcelas: parc.filter(p => p.situacao !== 'vencida').slice(0, 6), quantidade_a_vencer: parc.length - venc.length,
    total_em_aberto_sem_juros: total, juros_das_vencidas: juros, total_com_juros: Math.round((total + juros) * 100) / 100, posicao_de: fmtD(String(snap.base_em || '').substring(0, 10)),
    aviso: 'Pagamentos feitos depois da data da posição podem não aparecer; o valor exato para quitar é confirmado na loja.' };
  const valores = parc.flatMap(p => [p.valor_em_aberto, p.juros_ate_agora, Math.round((p.valor_em_aberto + p.juros_ate_agora) * 100) / 100]).concat([total, juros, fatos.total_com_juros]);
  return { fatos, valores };
}

// ---------- IA conversando de verdade: ela decide quando consultar estoque/carnê (ferramentas) ----------
// O sistema continua cuidando da segurança: carnê só depois do CPF conferido aqui no código (o CPF não vai para a IA)
// e todo "R$" da resposta precisa ter vindo das consultas desta conversa (ou ter sido digitado pelo cliente).
const FERRAMENTAS = [
  { type: 'function', function: { name: 'buscar_produtos', description: 'Procura produtos COM ESTOQUE na loja, com preço à vista. O cadastro é abreviado, então use termos simples: o tipo do produto + no máximo 1 ou 2 detalhes (ex.: "colchão casal mola", "guarda-roupa 6 portas", "caixa de som", "geladeira frost free"). Não coloque na busca palavras como "barato", "melhor", "modelo" — use ordem/preco_max para isso. Se não achar, tente de novo com menos palavras ou outro nome antes de dizer que não tem.',
    parameters: { type: 'object', properties: { busca: { type: 'string' }, preco_min: { type: 'number' }, preco_max: { type: 'number' }, ordem: { type: 'string', enum: ['variado', 'mais_barato', 'mais_caro'], description: 'variado = modelos espalhados pela faixa de preço (padrão)' }, quantidade: { type: 'integer', description: 'quantos modelos listar (padrão 8, máximo 15)' } }, required: ['busca'] } } },
  { type: 'function', function: { name: 'consultar_carne', description: 'Parcelas do carnê do PRÓPRIO cliente (ligado ao telefone desta conversa). Se o CPF ainda não foi confirmado, devolve precisa_cpf: aí peça o CPF do titular (só os números). Nunca peça CPF por outro motivo.',
    parameters: { type: 'object', properties: {} } } },
  { type: 'function', function: { name: 'enviar_foto', description: 'Procura na internet uma foto do produto, confere se é o produto certo e já envia a foto para o cliente no WhatsApp (foto ilustrativa). Use quando o cliente pedir foto/imagem ou quiser ver o produto. O nome tem de ser EXATAMENTE como veio em buscar_produtos (consulte antes se precisar). Até 3 produtos por vez.',
    parameters: { type: 'object', properties: { produto: { type: 'string', description: 'nome do produto exatamente como veio em buscar_produtos' } }, required: ['produto'] } } },
  { type: 'function', function: { name: 'chamar_pessoa', description: 'Passa a conversa para uma pessoa da loja (a equipe é avisada e você para de responder neste chat). Use quando o cliente quiser comprar, reservar ou fechar; negociar desconto ou condição; reclamar; falar de entrega, montagem, troca, garantia ou assistência; pedir atendente; ou quando você não tiver como responder.',
    parameters: { type: 'object', properties: { motivo: { type: 'string' } }, required: ['motivo'] } } },
];
function sistemaAgente(nomeContato) {
  return 'Você é a vendedora virtual da NR Casa Nunes Rocha, loja de móveis, eletrodomésticos, colchões, cama-mesa-banho, confecções, calçados e utilidades no interior de Minas Gerais, atendendo clientes pelo WhatsApp.\n\n'
    + 'COMO ATENDER (vendedora treinada, conversa natural):\n'
    + '- Converse como uma pessoa de verdade da loja: simpática, direta, frases curtas, português do Brasil do dia a dia. Nada de menu numerado, nada de "digite 1", nada de texto com cara de robô.\n'
    + '- Leia a conversa inteira e responda exatamente o que o cliente perguntou. Não repita a mesma abertura nem a mesma estrutura das mensagens anteriores; sem frases de enchimento.\n'
    + '- Se a mensagem começar com [O cliente destacou (respondeu) esta mensagem...], a pergunta é sobre AQUELE item (ex.: a foto de um produto com o nome na legenda): responda sobre ele sem perguntar de qual se trata.\n'
    + '- Venda consultiva: quando o pedido é genérico e há muitas opções, descubra a necessidade com UMA pergunta curta por vez (tamanho, tipo, para quem/uso), no máximo 2 ou 3 perguntas na conversa toda; depois recomende 2 a 4 opções que combinam, com o benefício em linguagem simples.\n'
    + '- NÃO fale preço durante a sondagem e NUNCA pergunte quanto o cliente quer gastar/investir (nunca use a palavra "investir"). Mas se o cliente perguntar preço/valor/"quanto custa"/"a mais barata", responda com preços NA HORA.\n'
    + '- Se achar caro, mostre opção mais em conta e lembre que a loja parcela no carnê (condições com a vendedora). Conduza para o fechamento: quando o cliente quiser comprar/reservar, use chamar_pessoa.\n'
    + '- Termine com uma pergunta que faça a conversa andar (menos quando passar para uma pessoa).\n'
    + '- Mensagens enxutas (até ~12 linhas), lista só quando mostrar opções, *negrito* do WhatsApp só em preço ou no essencial, no máximo 2 emojis.\n\n'
    + 'FERRAMENTAS E VERDADE:\n'
    + '- Antes de dizer se tem ou não um produto, ou de falar qualquer preço, CONSULTE buscar_produtos (se não achar de primeira, tente no máximo mais 1 ou 2 termos diferentes). Nunca diga "tem sim" sem ter consultado.\n'
    + '- Use SOMENTE o que as ferramentas e as informações da loja dizem. Nunca invente produto, preço, estoque, prazo, desconto, frete, entrega, valor de parcela ou condição de pagamento. Não calcule parcelas. Preços exatamente como vieram (são à vista).\n'
    + '- Foto: se o cliente pedir foto ou quiser ver, use enviar_foto e, junto com a chamada, escreva uma frase curta e natural avisando que vai procurar a foto (o cliente recebe na hora; a busca leva uns 30 segundos). A foto chega antes da sua mensagem final, que não deve repetir esse aviso. Diga que é uma foto ilustrativa e que cor/detalhes podem variar um pouco. Se não achar foto, ofereça pedir para uma vendedora. Nunca mande link.\n'
    + '- Carnê: só com consultar_carne. Não peça dados pessoais além do CPF quando a ferramenta pedir.\n'
    + '- Não prometa reserva nem desconto. Se não souber, ofereça chamar uma pessoa da loja.\n\n'
    + 'INFORMAÇÕES DA LOJA:\n' + (cfgC().loja || '(não cadastradas — para endereço/horário, ofereça chamar uma pessoa)') + '\n\n'
    + 'Hoje é ' + fmtD(hojeISO()) + '. Estoque e preços com posição de ' + fmtD(String((snap && snap.base_em) || '').substring(0, 10)) + '. Nome do contato no WhatsApp: ' + (nomeContato || '(desconhecido)') + '.\n'
    + 'Sua resposta final é exatamente a mensagem que o cliente vai ler no WhatsApp.';
}
function addValores(cv, l) { for (const v of l) { const n = Math.round(parseFloat(v) * 100) / 100; if (n > 0 && !cv.valores.includes(n)) cv.valores.push(n); } if (cv.valores.length > 3000) cv.valores = cv.valores.slice(-3000); }
function ferBuscar(a, cv, ctx) {
  ctx.buscas = (ctx.buscas || 0) + 1;
  if (ctx.buscas > 4) return { erro: 'limite de buscas nesta mensagem; responda com o que já encontrou (ou diga que não achou e ofereça uma vendedora)' };
  if (!snap) return { erro: 'catálogo indisponível agora; ofereça chamar uma vendedora' };
  const busca = String(a.busca || '').trim();
  let l = buscarProdutos(busca, 400);
  const pmin = parseFloat(a.preco_min) || 0, pmax = parseFloat(a.preco_max) || 0;
  if (pmin) l = l.filter(p => p.venda >= pmin);
  if (pmax) l = l.filter(p => p.venda <= pmax);
  deps.registrar('clientes', 'Produto "' + busca + '"' + (pmin || pmax ? ' (' + (pmin || '') + '-' + (pmax || '') + ')' : '') + ' para ' + ctx.numero + ': ' + l.length + ' resultado(s)');
  if (!l.length) return { busca, encontrados: 0, dica: 'Nada com estoque para esses termos' + (pmin || pmax ? ' nessa faixa de preço' : '') + '. Tente menos palavras ou outro nome do produto; se mesmo assim não achar, diga com gentileza e ofereça uma vendedora para ver encomenda ou modelo parecido.' };
  const n = Math.min(15, Math.max(1, parseInt(a.quantidade) || 8));
  const escolhidos = a.ordem === 'mais_barato' ? l.slice().sort((x, y) => x.venda - y.venda).slice(0, n)
    : a.ordem === 'mais_caro' ? l.slice().sort((x, y) => y.venda - x.venda).slice(0, n) : espalhar(l, n);
  const fp = fatosProdutos(busca, l, !!(pmin || pmax));
  const f = Object.assign({}, fp.fatos);
  delete f.opcoes_para_mostrar; delete f.observacao; delete f.filtro_de_preco;
  cv.vistos = cv.vistos || {};
  for (const p of escolhidos) cv.vistos[semAcento(nomeBonito(p.descricao))] = p;
  f.modelos = escolhidos.map(p => ({ produto: nomeBonito(p.descricao), marca: p.marca || undefined, preco_a_vista: p.venda }));
  f.obs = 'Preços à vista. A loja parcela no carnê (condições com a vendedora).';
  addValores(cv, fp.valores.concat(escolhidos.map(p => p.venda)));
  return f;
}
function ferCarne(cv, ctx) {
  if (!snap) return { erro: 'dados do carnê indisponíveis agora; não informe valores e ofereça chamar uma pessoa da loja' };
  if (horasDesde(snap.recebido_em) > 72) { deps.registrar('aviso', 'Clientes IA: dados do InterNews com mais de 3 dias — carnê não informado'); return { erro: 'dados do carnê desatualizados; não informe valores e ofereça chamar uma pessoa da loja' }; }
  if (!ctx.clientesDoFone.length) return { encontrado: false, obs: 'Não há carnê em aberto ligado a este número de WhatsApp. Se o cadastro estiver com outro telefone, uma pessoa da loja pode ajudar.' };
  const agora = Date.now();
  const ver = cv.verificado && cv.verificado.ate > agora && ctx.clientesDoFone.find(x => x.id === cv.verificado.id);
  if (!ver) {
    if (cv.bloqueadoAte && cv.bloqueadoAte > agora) return { bloqueado: true, obs: 'Muitas tentativas de CPF erradas; peça para tentar mais tarde ou falar com a loja.' };
    cv.aguardandoCpf = true;
    return { precisa_cpf: true, obs: 'Para mostrar o carnê, peça o CPF do titular (só os números) para confirmar a identidade. Não mostre nada antes disso.' };
  }
  const fc = fatosCarne(ver);
  addValores(cv, fc.valores);
  return fc.fatos;
}
// ---------- fotos da internet (com conferência pela própria IA) ----------
const MIME_OK = /^image\/(jpeg|jpg|png)$/i;
function fotosIdx() { try { return JSON.parse(fs.readFileSync(path.join(dir(), 'fotos.json'), 'utf8')); } catch (e) { return {}; } }
function fotosSalvar(idx) { try { fs.writeFileSync(path.join(dir(), 'fotos.json'), JSON.stringify(idx)); } catch (e) {} }
async function baixarImagem(url) {
  const hostOk = u => { try { const x = new URL(u); return /^https?:$/.test(x.protocol) && /[a-z]/i.test(x.hostname.split('.').pop()) && !/^(localhost|.*\.local|.*\.internal)$/i.test(x.hostname); } catch (e) { return false; } };
  if (!hostOk(url)) return null;
  const ac = new AbortController(); const tm = setTimeout(() => ac.abort(), 12000);
  try {
    const r = await fetch(url, { signal: ac.signal, redirect: 'follow', headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36', Accept: 'image/jpeg,image/png,image/*;q=0.8' } });
    if (r.url && !hostOk(r.url)) return null;
    const mime = String(r.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!r.ok || !MIME_OK.test(mime)) return null;
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length < 6000 || buf.length > 5 * 1024 * 1024) return null;
    return { buf, mime: mime === 'image/jpg' ? 'image/jpeg' : mime };
  } catch (e) { return null; } finally { clearTimeout(tm); }
}
async function acharFoto(p, opt) {
  opt = opt || {};
  const diag = opt.diag || {};
  const chave = semAcento(p.descricao).replace(/\s+/g, ' ').trim();
  const idx = fotosIdx(), ja = idx[chave];
  const arqDe = n => path.join(dir(), 'fotos', n);
  if (!opt.semCache && ja && ja.arquivo && fs.existsSync(arqDe(ja.arquivo))) return { buf: fs.readFileSync(arqDe(ja.arquivo)), mime: ja.mime, url: ja.url, cache: true };
  if (!opt.semCache && ja && ja.nenhuma && Date.now() - ja.em < 86400000) return null;
  const cfg = deps.grokCfg();
  const nome = nomeBonito(p.descricao) + (p.marca && !semAcento(p.descricao).includes(semAcento(p.marca)) ? ' ' + p.marca : '');
  let t0 = Date.now();
  const consulta = nome + '\n(no cadastro da loja: "' + p.descricao + '")';
  const cfgB = Object.assign({}, cfg, { modelo: opt.modelo || deps.lerConfig().grok_modelo_fotos || 'grok-4.20-0309-non-reasoning' });
  let urls;
  try { urls = await deps.grok.buscarImagens(cfgB, consulta); }
  catch (e) { if (cfgB.modelo === cfg.modelo) throw e; urls = await deps.grok.buscarImagens(cfg, consulta); }
  urls = urls.slice(0, 6);
  diag.busca_s = (Date.now() - t0) / 1000; diag.urls = urls;
  t0 = Date.now();
  const imgs = (await Promise.all(urls.map(u => baixarImagem(u).then(img => img && Object.assign(img, { url: u }))))).filter(Boolean).slice(0, 4);
  diag.download_s = (Date.now() - t0) / 1000; diag.baixadas = imgs.length;
  t0 = Date.now();
  const verif = await Promise.all(imgs.map(img => deps.grok.perguntarJson(cfg, { system: 'Você confere fotos de produtos para uma loja. Responda só JSON.', imagens: [{ buffer: img.buf, mimeType: img.mime }],
    texto: 'Produto da loja: "' + nome + '" (cadastro: "' + p.descricao + '"' + (p.marca ? ', marca ' + p.marca : '') + ').\nEndereço da imagem: ' + img.url + '\nEsta imagem serve como foto ilustrativa DESSE produto para mandar ao cliente? Precisa ser o mesmo tipo de produto e, quando o cadastro tem marca/modelo, a mesma marca/modelo. NÃO serve se a imagem OU o endereço da imagem indicarem outra marca, outro modelo/linha, outro tamanho/medida (cm, polegadas, litros, kg, lugares, portas) ou outra versão. Não serve: montagem com vários produtos diferentes, banner com muito texto, logo, foto de outra coisa, imagem ruim.\nResponda {"serve":true/false,"motivo":"curto"}' }).catch(e => ({ serve: false, motivo: 'erro: ' + e.message }))));
  diag.conferencia_s = (Date.now() - t0) / 1000; diag.veredictos = verif.map((v, k) => ({ url: imgs[k].url, serve: v.serve === true, motivo: v.motivo }));
  const k = verif.findIndex(v => v.serve === true);
  if (k >= 0) {
    const img = imgs[k];
    const nomeArq = crypto.createHash('md5').update(chave).digest('hex').slice(0, 16) + (img.mime === 'image/png' ? '.png' : '.jpg');
    try { fs.mkdirSync(arqDe(''), { recursive: true }); fs.writeFileSync(arqDe(nomeArq), img.buf); } catch (e) {}
    idx[chave] = { arquivo: nomeArq, mime: img.mime, url: img.url, em: Date.now() }; fotosSalvar(idx);
    return { buf: img.buf, mime: img.mime, url: img.url };
  }
  idx[chave] = { nenhuma: true, em: Date.now() }; fotosSalvar(idx);
  return null;
}
async function testarFoto(busca, modelo) {
  const l = buscarProdutos(busca, 5);
  if (!l.length) return { erro: 'produto não encontrado no estoque' };
  const diag = { produto: l[0].descricao, marca: l[0].marca };
  const t0 = Date.now();
  try { const f = await acharFoto(l[0], { semCache: true, diag, modelo }); diag.achou = f ? f.url : null; } catch (e) { diag.erro = e.message; }
  diag.total_s = (Date.now() - t0) / 1000;
  return diag;
}
async function ferFoto(a, cv, ctx) {
  const alvo = semAcento(a.produto || '').trim();
  const vistos = cv.vistos || {};
  const p = vistos[alvo] || Object.entries(vistos).filter(([k]) => k.includes(alvo) || alvo.includes(k)).map(([, v]) => v)[0];
  if (!p) return { erro: 'produto não encontrado nas consultas desta conversa; consulte buscar_produtos e use o nome exatamente como veio' };
  cv.fotosEnviadas = cv.fotosEnviadas || 0;
  if (cv.fotosEnviadas >= 8) return { enviada: false, obs: 'Limite de fotos desta conversa; ofereça que uma vendedora mande mais fotos.' };
  const nome = nomeBonito(p.descricao);
  let f = null;
  try { f = await acharFoto(p); } catch (e) { deps.registrar('aviso', 'Clientes IA: busca de foto falhou (' + e.message + ')'); }
  deps.registrar('clientes', 'Foto de "' + nome + '" para ' + ctx.numero + ': ' + (f ? (f.cache ? 'enviada (guardada)' : 'achada e enviada') : 'não achei foto confiável'));
  if (!f) return { enviada: false, produto: nome, obs: 'Não achei uma foto confiável deste produto na internet. Diga isso com naturalidade e ofereça que uma vendedora mande a foto (chamar_pessoa se o cliente quiser).' };
  cv.fotosEnviadas++;
  const legenda = nome + ' — foto ilustrativa';
  if (ctx.enviarFn) ctx.enviarFn('[foto enviada: ' + legenda + ' | ' + f.url + ']');
  else await deps.responderImagem(ctx.jid, f.buf, f.mime, legenda);
  return { enviada: true, produto: nome, obs: 'A foto já foi enviada ao cliente (ilustrativa, da internet). Não mande link.' };
}
async function executarFerramenta(nome, a, cv, ctx) {
  if (nome === 'enviar_foto') return ferFoto(a, cv, ctx);
  if (nome === 'buscar_produtos') return ferBuscar(a, cv, ctx);
  if (nome === 'consultar_carne') return ferCarne(cv, ctx);
  if (nome === 'chamar_pessoa') { ctx.chamar = String(a.motivo || '') || 'pedido do cliente'; return { ok: true, obs: 'A equipe da loja será avisada agora (não uma pessoa específica). Diga ao cliente, em uma frase, que uma vendedora/pessoa da loja vai continuar o atendimento em instantes. Se ele pediu alguém pelo nome, diga que vai passar o recado para a equipe — não afirme que essa pessoa já foi avisada. Não faça pergunta.' }; }
  return { erro: 'ferramenta desconhecida' };
}
function valorForaDosDados(t, cv) {
  const citados = [...t.matchAll(/R\$\s*([\d.,]+\d)/g)].map(m => valorBR(m[1]));
  const doCliente = cv.hist.filter(h => h.de === 'cliente').flatMap(h => [...String(h.t).matchAll(/\d[\d.,]*/g)].map(m => valorBR(m[0])).filter(v => !isNaN(v)));
  const ok = cv.valores.concat(doCliente);
  return citados.find(v => !ok.some(x => Math.abs(x - v) < 0.011));
}
function apararMsgs(cv) {
  const tam = () => JSON.stringify(cv.msgs).length;
  while (cv.msgs.length > 1 && (cv.msgs.length > 40 || tam() > 40000)) {
    cv.msgs.shift();
    while (cv.msgs.length && cv.msgs[0].role !== 'user') cv.msgs.shift();
  }
}
async function agente(cv, conteudo, ctx) {
  const cfg = deps.grokCfg();
  cv.msgs = cv.msgs || []; cv.valores = cv.valores || [];
  cv.msgs.push({ role: 'user', content: conteudo });
  apararMsgs(cv);
  const ini = cv.msgs.length;
  const sys = { role: 'system', content: sistemaAgente(ctx.nomeContato) };
  let consultas = 0, corrigir = null;
  try {
    for (let i = 0; i < 7; i++) {
      const m = await deps.grok.chatFerramentas(cfg, { messages: [sys].concat(cv.msgs), tools: FERRAMENTAS });
      if (m.tool_calls.length) {
        const aviso = String(m.content || '').replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
        if (aviso && ctx.enviar && m.tool_calls.some(c => c.function.name === 'enviar_foto') && valorForaDosDados(aviso, cv) === undefined) await ctx.enviar(aviso);
        cv.msgs.push({ role: 'assistant', content: m.content || '', tool_calls: m.tool_calls.map(c => ({ id: c.id, type: 'function', function: { name: c.function.name, arguments: c.function.arguments || '{}' } })) });
        for (const c of m.tool_calls) {
          let a = {}; try { a = JSON.parse(c.function.arguments || '{}') || {}; } catch (e) {}
          let r; try { r = await executarFerramenta(c.function.name, a, cv, ctx); } catch (e) { r = { erro: e.message }; }
          consultas++;
          cv.msgs.push({ role: 'tool', tool_call_id: c.id, content: JSON.stringify(r) });
        }
        continue;
      }
      const t = String(m.content || '').replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
      if (!t) throw new Error('a IA não escreveu resposta');
      const ruim = valorForaDosDados(t, cv);
      if (ruim !== undefined) {
        if (corrigir !== null) throw new Error('citou R$ ' + ruim + ' que não veio das consultas');
        corrigir = cv.msgs.length;
        cv.msgs.push({ role: 'assistant', content: t }, { role: 'user', content: '[AVISO DO SISTEMA, não é o cliente] Sua resposta citou R$ ' + ruim + ', que não veio das consultas. Reescreva usando só preços/valores exatamente como as ferramentas devolveram (não calcule parcelas nem totais). Consulte de novo se precisar.' });
        continue;
      }
      if (corrigir !== null) cv.msgs.splice(corrigir, 2);
      cv.msgs.push({ role: 'assistant', content: t });
      return { texto: t, consultas };
    }
    throw new Error('a IA não concluiu a resposta');
  } catch (e) { cv.msgs.length = ini; throw e; }
}

// ---------- atendimento ----------
const MENU ='Posso ajudar com:\n1️⃣ Meu carnê (parcelas)\n2️⃣ Produtos e preços\n3️⃣ Endereço e horário\n4️⃣ Falar com uma pessoa da loja';
async function atender({ jid, numero, texto, nomeContato, simulado, enviarFn }) {
  const c = cfgC();
  const cv = conversas[jid] = conversas[jid] || { hist: [] };
  const agora = Date.now();
  cv.simulado = !!simulado;
  if (simulado && cv.pausadoAte) cv.pausadoAte = 0; // teste do dono não fica preso no silêncio
  if (cv.pausadoAte && cv.pausadoAte > agora) { cv.hist.push({ de: 'cliente', t: texto }); return { pausado: true }; }
  if (cv.ultima && agora - cv.ultima > 2 * 3600000) { cv.hist = []; cv.aguardandoCpf = false; }
  cv.ultima = agora;
  texto = String(texto || '').trim();
  const clientesDoFone = idxFone[chaveFone(numero, snap && snap.ddd)] || [];
  const reCpf = /\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/;
  const jaVerificado = cv.verificado && cv.verificado.ate > agora;
  const ehCpf = (cv.aguardandoCpf && soDig(texto).length >= 9) || (reCpf.test(texto) && clientesDoFone.length && !jaVerificado);
  // o CPF nunca vai para a IA nem fica no histórico
  cv.hist.push({ de: 'cliente', t: ehCpf ? '[enviou o CPF]' : texto.replace(reCpf, '[CPF]') });
  if (cv.hist.length > 20) cv.hist = cv.hist.slice(-20);
  const enviar = async t => { cv.hist.push({ de: 'loja', t }); if (enviarFn) return enviarFn(t); await deps.responder(jid, t); };
  const prefixo = simulado ? '[teste como ' + numero + '] ' : '';
  const cfgIA = deps.grokCfg();
  const comIA = !!(cfgIA && cfgIA.apiKey && deps.grok && deps.grok.chatFerramentas);
  const ctx = { jid, numero, nomeContato, clientesDoFone, enviarFn };
  // a IA conversa; se ela falhar, cai no roteiro antigo (texto pronto) e fica registrado
  const pelaIA = async conteudo => {
    if (!comIA) return false;
    try {
      ctx.enviar = t => enviar(prefixo + t);
      const r = await agente(cv, conteudo, ctx);
      deps.registrar('clientes', 'IA (' + (cfgIA.modelo || '') + ') respondeu ' + numero + (r.consultas ? ' — ' + r.consultas + ' consulta(s)' : ''));
      await enviar(prefixo + r.texto);
      if (ctx.chamar) cv.motivoChamar = ctx.chamar;
      if (ctx.chamar) await chamarPessoa(jid, numero, texto, cv, nomeContato, enviarFn);
      return true;
    } catch (e) { deps.registrar('aviso', 'Clientes: a IA falhou (' + e.message + ') — respondi com texto pronto'); return false; }
  };

  // CPF para liberar o carnê (conferido aqui; a IA só fica sabendo se confirmou)
  if (ehCpf) {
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
    if (await pelaIA('[AVISO DO SISTEMA] O cliente enviou o CPF do titular e o sistema CONFIRMOU a identidade. Use consultar_carne e responda o que ele queria saber do carnê (se ele não disse, mostre as vencidas e as próximas de forma organizada, o total e a data da posição).')) return { autor: 'ia' };
    const fc = fatosCarne(achou);
    const r = await redigir({ cv, texto, nomeContato, situacao: 'O cliente confirmou o CPF e quer saber do carnê. Agradeça pelo primeiro nome, mostre as parcelas vencidas (com juros) e as próximas de forma organizada, o total em aberto, e o aviso da data da posição. Ofereça ajuda (ex.: falar com a loja para pagar ou negociar).', fatos: fc.fatos, valores: fc.valores, padrao: 'Obrigado, ' + primeiroNome(achou.nome) + '! ✅\n\n' + textoCarne(achou) });
    await enviar(prefixo + r.texto);
    if (r.chamarPessoa) return chamarPessoa(jid, numero, texto, cv, nomeContato, enviarFn);
    return;
  }

  if (await pelaIA(texto.replace(reCpf, '[CPF]'))) return { autor: 'ia' };

  // ---- daqui para baixo: roteiro antigo, só quando a IA não está disponível ----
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
    if (ver) {
      const fc = fatosCarne(ver);
      const r = await redigir({ cv, texto, nomeContato, situacao: 'Cliente já verificado perguntando do carnê. Responda exatamente o que ele perguntou (ex.: só a próxima parcela, ou o total), usando os fatos.', fatos: fc.fatos, valores: fc.valores, padrao: textoCarne(ver) });
      await enviar(prefixo + r.texto);
      if (r.chamarPessoa) return chamarPessoa(jid, numero, texto, cv, nomeContato, enviarFn);
      return;
    }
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
    const padraoNada = 'Não encontrei *' + termos + '*' + (pmax || pmin ? ' nessa faixa de preço' : '') + ' com estoque agora. 😕\nUma vendedora pode ver modelos parecidos ou encomenda — quer que eu chame? (responda *4*)';
    let r;
    if (!achados.length) r = await redigir({ cv, texto, nomeContato, situacao: 'O cliente procurou um produto e NÃO há nada com estoque que corresponda' + (pmax || pmin ? ' nessa faixa de preço' : '') + '. Diga isso com gentileza, sugira mudar a busca (outro tamanho/faixa) ou falar com uma vendedora que pode ver encomenda.', fatos: { procurado: termos, preco_min: pmin || undefined, preco_max: pmax || undefined, encontrados: 0 }, valores: [pmin, pmax].filter(Boolean), padrao: padraoNada });
    else {
      const fp = fatosProdutos(termos, achados, !!(pmin || pmax));
      r = await redigir({ cv, texto, nomeContato, fatos: fp.fatos, valores: fp.valores, padrao: textoProdutos(termos, achados, !!(pmin || pmax)),
        situacao: 'O cliente está procurando um produto. Aja como vendedora consultiva, olhando a conversa inteira:\n'
          + '1) Se ainda faltam detalhes importantes para escolher e há mais de 6 opções, NÃO liste modelos e NÃO cite preços: diga que tem sim e faça UMA pergunta (no máximo duas, se forem bem curtas) sobre o que mais diferencia os produtos no estoque (use por_tamanho, caracteristicas_no_estoque e marcas_no_estoque). Ex.: colchão → tamanho (solteiro/casal/queen), depois mola ou espuma, para quantas pessoas; guarda-roupa → quantas portas, com espelho, espaço do quarto; geladeira → duplex/frost free, tamanho da família.\n'
          + '2) Se o cliente já deu os detalhes (ou há até 6 opções), recomende de 2 a 4 opções de opcoes_para_mostrar que melhor atendem ao que ele disse, com nome, preço à vista e uma frase curta do porquê (só com base no nome/características — ex.: "D33 é mais firme", "mola dá mais conforto"), sem inventar especificação. Pergunte se quer ver outras ou se prefere que uma vendedora finalize (parcelamos no carnê).\n'
          + '3) Nunca despeje uma lista longa. Seja natural, como numa conversa de loja.' });
    }
    await enviar(prefixo + r.texto);
    if (r.chamarPessoa) return chamarPessoa(jid, numero, texto, cv, nomeContato, enviarFn);
    return;
  }
  if (ic === 'atendente' || intent.precisa_pessoa) {
    await enviar(prefixo + 'Certo! Vou chamar uma pessoa da loja para continuar com você. Aguarde um instante, por favor. 🙏');
    return chamarPessoa(jid, numero, texto, cv, nomeContato, enviarFn);
  }
  const padraoOla = 'Olá' + (nomeContato ? ', ' + primeiroNome(nomeContato) : '') + '! Sou a atendente virtual da NR Casa. 😊\n' + MENU;
  const sit = ic === 'saudacao' ? 'O cliente cumprimentou ou iniciou a conversa. Cumprimente (pelo primeiro nome do contato, se houver), apresente-se como atendente virtual da NR Casa e diga em que pode ajudar: ver o carnê/parcelas, produtos e preços, endereço e horário, ou chamar uma pessoa da loja.'
    : ic === 'loja' ? 'Pergunta sobre a loja (endereço, horário, telefone, formas de pagamento...). Responda só com as informações da loja; se não estiverem lá, diga que vai chamar uma pessoa.'
    : 'Mensagem que não é sobre carnê nem produto específico. Responda com gentileza usando só as informações da loja; se não souber, ofereça chamar uma pessoa (chamar_pessoa=true se o cliente quiser ou se for algo que só a loja resolve).';
  const r = await redigir({ cv, texto, nomeContato, situacao: sit, fatos: { informacoes_da_loja: c.loja || '' }, valores: [], padrao: ic === 'loja' && c.loja ? c.loja : (intent.resposta ? String(intent.resposta).trim() + (ic === 'saudacao' ? '\n\n' + MENU : '') : padraoOla) });
  await enviar(prefixo + r.texto);
  if (r.chamarPessoa) return chamarPessoa(jid, numero, texto, cv, nomeContato, enviarFn);
}

async function chamarPessoa(jid, numero, texto, cv, nomeContato, enviarFn) {
  if (enviarFn) { enviarFn('[simulação: aqui a equipe seria avisada e o robô ficaria 2h em silêncio nesta conversa]'); return; }
  // teste do dono com #cliente: avisa a equipe, mas não silencia (senão o próprio teste trava por 2h)
  const teste = !!cv.simulado;
  if (!teste) pausar(jid, 2);
  const c = cfgC();
  const motivo = cv.motivoChamar; cv.motivoChamar = '';
  const resumo = cv.hist.slice(-6).map(h => (h.de === 'cliente' ? '👤 ' : '🤖 ') + h.t).join('\n');
  deps.registrar('clientes', 'Cliente pediu atendimento: ' + (nomeContato || '') + ' ' + numero + (motivo ? ' — ' + motivo : ''));
  try { await deps.avisarEquipe('🙋 *Cliente pedindo atendimento* — ' + (nomeContato || 'sem nome') + ' (' + numero + ')' + (motivo ? '\nMotivo: ' + motivo : '') + '\n' + resumo + '\n\n' + (teste ? '(teste com #cliente: o robô NÃO ficou em silêncio; com cliente real fica 2h)' : '(o robô fica em silêncio nessa conversa por 2h)'), c.aviso); } catch (e) {}
}

module.exports = { testarFoto, init, receberSnapshot, info, deveAtender, ativo, atender, pausar, buscarProdutos, textoCarne, chaveFone, hashDoc, _conversas: conversas };
