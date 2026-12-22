// Etiquetas de entrega (Papai Noel) pelo grupo do WhatsApp.
// Foto da etiqueta -> a IA lê -> a pessoa confere no grupo ("ok" ou corrige) -> o PC da loja calcula a rota e devolve o horário.
// O grupo é ligado por um número autorizado escrevendo "#etiquetas" nele; nada daqui toca em contas.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

let d = {}; // { dataDir, lerConfig, salvarConfig, grokCfg, grok, enviar(jid,texto,quoted)->id, registrar }
const LINK = 'https://llccom.com.br/papainoel/069eb6';
const DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const CAMPOS = ['criancas', 'rua', 'numero', 'bairro', 'referencia', 'telefone', 'dia', 'turno', 'hora_min'];

const arq = () => path.join(d.dataDir, 'whatsapp', 'etiquetas.json');
function ler() { try { return JSON.parse(fs.readFileSync(arq(), 'utf8')); } catch (e) { return []; } }
function gravar(l) { const t = arq() + '.tmp'; fs.writeFileSync(t, JSON.stringify(l)); fs.renameSync(t, arq()); }
function mudar(id, f) { const l = ler(); const e = l.find(x => x.id === id); if (!e) return null; Object.assign(e, f); gravar(l); return e; }

function init(x) { d = x; }
const ehGrupo = jid => !!((d.lerConfig && d.lerConfig().grupos_etiquetas) || {})[jid];
const hojeISO = () => new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);

const PROMPT = () => 'Você lê etiquetas de presente (entregas do Papai Noel da loja Casa Nunes Rocha, em Carbonita-MG) escritas à mão. Hoje é ' + hojeISO() + '.\n' +
  'Responda SÓ um JSON: {"etiqueta":true|false,"criancas":"","rua":"","numero":"","bairro":"","referencia":"","telefone":"","dia":"AAAA-MM-DD ou vazio","turno":"MANHÃ|TARDE ou vazio","hora_min":"HH:MM ou vazio","duvidas":["..."]}\n' +
  '- "etiqueta" é false se a foto não for uma etiqueta com nome e endereço.\n' +
  '- Transcreva o que está escrito. NÃO invente, NÃO complete número de telefone, NÃO troque a rua por outra mais comum.\n' +
  '- "rua" vem com o tipo (Rua, Av.), sem número e sem bairro. A foto pode estar deitada.\n' +
  '- "telefone": só os dígitos que estão escritos.\n' +
  '- "hora_min": só quando pede "após/depois das X".\n' +
  '- "duvidas": cada campo em que a letra deixa dúvida, em frase curta (ex.: "o número pode ser 55 ou 58").';

function normalizar(x) {
  const e = {};
  for (const c of CAMPOS) e[c] = String((x && x[c]) || '').replace(/\s+/g, ' ').trim().slice(0, 160);
  e.telefone = e.telefone.replace(/\D/g, '');
  if (e.telefone.length > 11 && e.telefone.startsWith('55')) e.telefone = e.telefone.slice(2);
  e.turno = /^man/i.test(e.turno) ? 'MANHÃ' : /^tar/i.test(e.turno) ? 'TARDE' : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(e.dia) || isNaN(new Date(e.dia + 'T12:00:00Z'))) e.dia = '';
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(e.hora_min)) e.hora_min = '';
  return e;
}
function faltas(e) {
  const f = [];
  if (!e.criancas) f.push('o nome');
  if (!e.rua) f.push('a rua');
  if (!e.numero) f.push('o número da casa');
  if (!e.dia) f.push('o dia');
  else if (e.dia < hojeISO()) f.push('um dia que ainda não passou');
  if (!e.turno) f.push('se é de manhã ou à tarde');
  return f;
}
function avisos(e, duvidas) {
  const a = (Array.isArray(duvidas) ? duvidas : []).map(x => String(x).slice(0, 160)).slice(0, 5);
  if (!e.telefone) a.push('está sem telefone');
  else if (![10, 11].includes(e.telefone.length)) a.push('o telefone está com ' + e.telefone.length + ' números; com DDD devem ser 11');
  else if (e.telefone.length === 10 && /^[6-9]/.test(e.telefone.slice(2))) a.push('no telefone parece faltar um 9');
  return a;
}
const fTel = t => t.length === 11 ? '(' + t.slice(0, 2) + ') ' + t.slice(2, 7) + '-' + t.slice(7) : t.length === 10 ? '(' + t.slice(0, 2) + ') ' + t.slice(2, 6) + '-' + t.slice(6) : t;
const fDia = iso => iso ? DIAS[new Date(iso + 'T12:00:00Z').getUTCDay()] + ', ' + iso.slice(8) + '/' + iso.slice(5, 7) : '?';
function resumo(e) {
  return '🎁 *' + (e.criancas || '?') + '*\n📍 ' + (e.rua || '?') + ', ' + (e.numero || '?') + (e.bairro ? ' – ' + e.bairro : '') + (e.referencia ? '\n🔎 ' + e.referencia : '') +
    '\n📞 ' + (e.telefone ? fTel(e.telefone) : '?') + '\n📅 ' + fDia(e.dia) + ', ' + (e.turno ? (e.turno === 'MANHÃ' ? 'de manhã' : 'à tarde') : '?') + (e.hora_min ? ', depois das ' + e.hora_min : '');
}
function pergunta(e, duvidas) {
  const f = faltas(e), a = avisos(e, duvidas);
  return resumo(e) + (a.length ? '\n\n⚠️ Confira na etiqueta:\n' + a.map(x => '• ' + x).join('\n') : '') +
    '\n\n' + (f.length ? 'Falta ' + f.join(', ') + '. *Responda esta mensagem* com o que falta.' : 'Está certo? *Responda esta mensagem* com *ok* ou com a correção (ex.: número 58).');
}

async function mandar(e, texto, quoted) {
  const id = await d.enviar(e.jid, texto, quoted);
  if (id) { const at = ler().find(x => x.id === e.id); if (at) mudar(e.id, { msgs: (at.msgs || []).concat(id).slice(-20) }); }
}

const OK = /^\s*(ok(ay)?|sim|isso|certo|cert[ií]ssimo|correto|confere|confirmo|confirmado|pode|t[aá] certo|est[aá] certo|👍\S*|✅)\s*[.!]*\s*$/i;
const CANCELA = /^\s*(cancela(r|do)?|apaga(r)?|exclui(r)?|desconsidera(r)?)\s*[.!]*\s*$/i;

async function tratar({ jid, m, msg, texto, quem, citado, baixar }) {
  if (msg.imageMessage) {
    let foto;
    try { foto = await baixar(); } catch (e) { await d.enviar(jid, 'Não consegui baixar a foto. Pode mandar de novo?', m); return; }
    const hash = crypto.createHash('sha256').update(foto.buffer).digest('hex');
    const ja = ler().find(x => x.hash === hash && x.estado !== 'cancelada');
    if (ja) { await mandar(ja, 'Essa etiqueta já foi enviada:\n' + resumo(ja.dados), m); return; }
    let r;
    try { r = await d.grok.perguntarJson(d.grokCfg(), { system: PROMPT(), texto: 'Leia a etiqueta da foto.' + (texto ? ' Quem mandou escreveu junto: "' + texto.slice(0, 300) + '"' : ''), imagens: [foto] }); }
    catch (e) { d.registrar('erro', 'Etiqueta: ' + e.message); await d.enviar(jid, 'Não consegui ler a foto agora. Pode mandar de novo daqui a pouco?', m); return; }
    if (!r || r.etiqueta === false) { await d.enviar(jid, 'Não achei uma etiqueta nessa foto. Se for uma, mande outra mais de perto.', m); return; }
    const dados = normalizar(r);
    const e = { id: crypto.randomBytes(5).toString('hex'), estado: 'confirmar', jid, quem, quando: Date.now(), hash, dados, msgs: [m.key.id] };
    const l = ler(); l.push(e); gravar(l);
    const igual = l.find(x => x.id !== e.id && x.estado !== 'cancelada' && x.dados.criancas.toLowerCase() === dados.criancas.toLowerCase() && x.dados.numero === dados.numero && dados.criancas);
    d.registrar('etiqueta', 'Lida: ' + dados.criancas, { quem });
    await mandar(e, pergunta(dados, (r.duvidas || []).concat(igual ? ['parece repetida: já tenho uma etiqueta com esse nome e número'] : [])), m);
    return;
  }
  if (!texto) return;
  if (/^\s*(link|rota|rotas)\s*\??\s*$/i.test(texto)) { await d.enviar(jid, 'Rotas do Papai Noel: ' + LINK, m); return; }

  const doGrupo = ler().filter(x => x.jid === jid && x.estado !== 'cancelada');
  const abertas = doGrupo.filter(x => x.estado === 'confirmar');
  let alvo = citado ? doGrupo.find(x => (x.msgs || []).includes(citado)) : null;
  if (!alvo && citado) return; // respondeu a uma conversa que não é de etiqueta
  if (!alvo) {
    if (abertas.length === 1) alvo = abertas[0];
    else if (abertas.length > 1 && (OK.test(texto) || CANCELA.test(texto))) { await d.enviar(jid, 'Tenho ' + abertas.length + ' etiquetas esperando: ' + abertas.map(x => x.dados.criancas || '?').join('; ') + '. Responda (arraste) a mensagem da etiqueta certa.', m); return; }
    else return; // conversa do grupo
  }
  if (CANCELA.test(texto)) { mudar(alvo.id, { estado: 'cancelada' }); await d.enviar(jid, 'Cancelada: ' + (alvo.dados.criancas || 'etiqueta') + '. Se já estava na rota, ela sai na próxima atualização.', m); return; }
  if (OK.test(texto)) {
    if (alvo.estado !== 'confirmar') { await mandar(alvo, 'Essa já está confirmada. ' + LINK, m); return; }
    const f = faltas(alvo.dados);
    if (f.length) { await mandar(alvo, 'Ainda falta ' + f.join(', ') + '. Responda esta mensagem com o que falta.', m); return; }
    mudar(alvo.id, { estado: 'ok', versao: (alvo.versao || 0) + 1, confirmou: quem });
    await mandar(alvo, 'Anotado! Vou pôr na rota e já aviso o horário.', m);
    return;
  }
  let r;
  try {
    r = await d.grok.perguntarJson(d.grokCfg(), { system: 'Você corrige os dados de uma etiqueta de entrega conforme a mensagem de uma pessoa. Hoje é ' + hojeISO() + '. Responda SÓ um JSON com "correcao" (true/false) e os campos criancas, rua, numero, bairro, referencia, telefone (só dígitos), dia (AAAA-MM-DD), turno (MANHÃ|TARDE), hora_min (HH:MM). Altere apenas o que a mensagem manda e repita os outros iguais. "correcao" é false se a mensagem for só conversa e não falar dos dados da etiqueta.',
      texto: 'Dados atuais: ' + JSON.stringify(alvo.dados) + '\nMensagem: "' + texto.slice(0, 500) + '"' });
  } catch (e) { d.registrar('erro', 'Etiqueta (correção): ' + e.message); await mandar(alvo, 'Não consegui entender agora. Pode repetir daqui a pouco?', m); return; }
  if (!r || r.correcao !== true) { if (citado) await mandar(alvo, 'Não entendi a correção. Escreva por exemplo: número 58, ou telefone 38 99999-9999.', m); return; }
  const novo = Object.assign({}, alvo.dados);
  for (const c of CAMPOS) if (r[c] !== undefined) novo[c] = r[c];
  const dados = normalizar(novo);
  mudar(alvo.id, { dados, estado: 'confirmar' });
  await mandar(alvo, 'Corrigido:\n' + pergunta(dados, []), m);
}

// comando "#etiquetas" / "#etiquetas desligar" (só número autorizado)
async function comando(jid, texto, m) {
  const cfg = d.lerConfig(); const g = Object.assign({}, cfg.grupos_etiquetas || {});
  if (/deslig/i.test(texto)) { delete g[jid]; d.salvarConfig({ grupos_etiquetas: g }); await d.enviar(jid, 'Etiquetas desligadas neste grupo.', m); return; }
  if ((cfg.grupos || {})[jid]) { await d.enviar(jid, 'Este grupo já é usado para lançar contas. Use um grupo separado para as etiquetas.', m); return; }
  g[jid] = true; d.salvarConfig({ grupos_etiquetas: g });
  await d.enviar(jid, '🎅 Pronto! Mandem aqui a *foto da etiqueta*, uma por presente. Eu leio, vocês conferem com *ok* (ou corrigem) e eu ponho na rota.\nRotas: ' + LINK, m);
}

// ---------- ponte com o PC da loja ----------
function lista() { return ler().filter(x => x.estado === 'ok' || x.estado === 'na_rota').map(x => ({ id: x.id, versao: x.versao || 1, dados: x.dados })); }
async function resultados(itens) {
  for (const r of Array.isArray(itens) ? itens : []) {
    const e = ler().find(x => x.id === (r && r.id));
    if (!e || (e.versao || 1) !== r.versao || !['ok', 'na_rota'].includes(e.estado)) continue; // mudou enquanto o PC calculava
    if (r.erro) { mudar(e.id, { estado: 'confirmar' }); await mandar(e, '⚠️ *' + e.dados.criancas + '* ainda não entrou na rota: ' + String(r.erro).slice(0, 300) + '\nResponda esta mensagem com a correção.'); continue; }
    if (e.estado === 'na_rota') continue;
    mudar(e.id, { estado: 'na_rota' });
    await mandar(e, '✅ *' + e.dados.criancas + '* entrou na rota: ' + fDia(e.dados.dia) + ', por volta das ' + String(r.hora || '?').slice(0, 5) + '.' + (r.aviso ? '\n⚠️ ' + String(r.aviso).slice(0, 200) : '') + '\n' + LINK);
  }
}

module.exports = { init, ehGrupo, tratar, comando, lista, resultados, _i: { normalizar, faltas, avisos, resumo } };
