// Integração com a API do Grok (xAI) — leitura de comprovantes e interpretação de comandos
// API compatível com OpenAI: POST https://api.x.ai/v1/chat/completions
const BASE = 'https://api.x.ai/v1';
const MODELO_PADRAO = 'grok-4.3';
// IA reserva: NVIDIA (build.nvidia.com), também compatível com OpenAI — usada quando o Grok falha (sem crédito, fora do ar...)
const NV_BASE = 'https://integrate.api.nvidia.com/v1';
const NV_MODELO = 'meta/llama-4-maverick-17b-128e-instruct';

// objetos {...} de primeiro nível dentro de um texto (respeita chaves dentro de strings)
function objetosJson(t) {
  const out = [];
  for (let i = t.indexOf('{'); i !== -1; ) {
    let nivel = 0, str = false, esc = false, fim = -1;
    for (let j = i; j < t.length; j++) {
      const ch = t[j];
      if (str) { if (esc) esc = false; else if (ch === '\\') esc = true; else if (ch === '"') str = false; continue; }
      if (ch === '"') str = true;
      else if (ch === '{') nivel++;
      else if (ch === '}') { nivel--; if (nivel === 0) { fim = j; break; } }
    }
    if (fim === -1) break;
    out.push(t.slice(i, fim + 1));
    i = t.indexOf('{', fim + 1);
  }
  return out;
}
function parseJson(text) {
  let t = String(text || '').replace(/<think>[\s\S]*?<\/think>/gi, '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  const ini = t.indexOf('{'), fim = t.lastIndexOf('}');
  if (ini === -1 || fim === -1) throw new Error('A IA não devolveu JSON');
  try { return JSON.parse(t.substring(ini, fim + 1)); }
  catch (e0) {
    // a IA às vezes devolve o JSON repetido ("{...}{...}") ou com texto entre chaves depois: fica com o último objeto válido
    const objs = objetosJson(t);
    for (let k = objs.length - 1; k >= 0; k--) { try { const v = JSON.parse(objs[k]); if (v && typeof v === 'object') return v; } catch (e) {} }
    throw e0;
  }
}
// texto da resposta da Responses API: só a ÚLTIMA mensagem do assistente
// (juntar todas as partes duplicava o JSON quando a API devolvia mais de uma mensagem)
function textoResposta(data) {
  const msgs = ((data && data.output) || []).filter(o => o && o.type === 'message' && Array.isArray(o.content));
  const ult = msgs.length ? msgs[msgs.length - 1].content.map(c => (c && c.text) || '').join('') : '';
  if (ult.trim()) return ult;
  if (data && typeof data.output_text === 'string' && data.output_text.trim()) return data.output_text;
  return ((data && data.output) || []).flatMap(o => o.content || []).map(c => c.text || '').join('');
}

// prazo de cada chamada à IA: sem isso o fetch espera até 5 min e o robô fica mudo
const PRAZO_IA = 90000, PRAZO_ARQUIVO = 120000;
function erroPrazo(e, rotulo, ms) {
  if (e && (e.name === 'TimeoutError' || e.name === 'AbortError')) { const x = new Error((rotulo || 'Grok') + ': sem resposta em ' + Math.round(ms / 1000) + 's'); x.status = 504; return x; }
  return e;
}
async function post(apiKey, rota, body, base, rotulo, prazo) {
  const ms = prazo || PRAZO_IA;
  let resp;
  try {
    resp = await fetch((base || BASE) + rota, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + apiKey },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(ms),
    });
  } catch (e) { throw erroPrazo(e, rotulo, ms); }
  const txt = await resp.text();
  let data = {};
  try { data = JSON.parse(txt); } catch (e) { data = { raw: txt }; }
  if (!resp.ok) {
    const msg = (data.error && (data.error.message || data.error)) || data.message || txt.slice(0, 200);
    const err = new Error((rotulo || 'Grok') + ' ' + resp.status + ': ' + (typeof msg === 'string' ? msg : JSON.stringify(msg)));
    err.status = resp.status;
    throw err;
  }
  return data;
}

/**
 * Pergunta ao Grok e devolve o JSON interpretado.
 * @param {{apiKey:string, modelo?:string}} cfg
 * @param {{system:string, texto:string, imagens?:{buffer:Buffer, mimeType:string}[]}} entrada
 */
async function perguntarJson(cfg, entrada) {
  const reserva = cfg && cfg.reserva && cfg.reserva.apiKey ? cfg.reserva : null;
  if (!cfg || !cfg.apiKey) {
    if (reserva) return perguntarNvidia(reserva, entrada);
    throw new Error('Chave da API do Grok não configurada');
  }
  try { return await perguntarGrok(cfg, entrada); }
  catch (e0) {
    let e = e0;
    // Grok lotado ("at capacity", 429 sem ser crédito) ou fora do ar (5xx): espera um pouco e tenta de novo antes da reserva
    const lotado = (e.status === 429 && !/credit|quota|limit exceeded/i.test(e.message)) || e.status >= 500 || /capacity/i.test(e.message);
    if (lotado) {
      await new Promise(r => setTimeout(r, cfg.esperaRetentativa === undefined ? 5000 : cfg.esperaRetentativa));
      try { return await perguntarGrok(cfg, entrada); } catch (e1) { e = e1; }
    }
    if (!reserva) throw e;
    if (typeof cfg.onReserva === 'function') { try { cfg.onReserva(e); } catch (x) {} }
    try { return await perguntarNvidia(reserva, entrada); }
    catch (e2) { throw new Error(e.message + ' | reserva: ' + e2.message); }
  }
}

// NVIDIA: sem response_format (nem todo modelo aceita); o JSON é extraído da resposta
async function perguntarNvidia(cfg, entrada) {
  const modelo = cfg.modelo || NV_MODELO;
  const imagens = (entrada.imagens || []).filter(i => i && i.buffer && /^image\/(jpe?g|png)$/i.test(i.mimeType));
  const user = imagens.length
    ? imagens.map(img => ({ type: 'image_url', image_url: { url: 'data:' + img.mimeType + ';base64,' + img.buffer.toString('base64') } })).concat([{ type: 'text', text: entrada.texto + '\n\nResponda somente com o JSON.' }])
    : entrada.texto + '\n\nResponda somente com o JSON.';
  const data = await post(cfg.apiKey, '/chat/completions', {
    model: modelo,
    messages: [{ role: 'system', content: entrada.system }, { role: 'user', content: user }],
    temperature: 0, max_tokens: 4096,
  }, NV_BASE, 'NVIDIA');
  return parseJson(data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content);
}

async function perguntarGrok(cfg, entrada) {
  const modelo = cfg.modelo || MODELO_PADRAO;
  const imagens = (entrada.imagens || []).filter(i => i && i.buffer && /^image\/(jpe?g|png)$/i.test(i.mimeType));
  const partes = [];
  for (const img of imagens) partes.push({ type: 'image_url', image_url: { url: 'data:' + img.mimeType + ';base64,' + img.buffer.toString('base64'), detail: 'high' } });
  partes.push({ type: 'text', text: entrada.texto });
  const body = {
    model: modelo,
    messages: [{ role: 'system', content: entrada.system }, { role: 'user', content: partes }],
    response_format: { type: 'json_object' },
    temperature: 0,
  };
  try {
    const data = await post(cfg.apiKey, '/chat/completions', body);
    return parseJson(data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content);
  } catch (e) {
    // Alguns modelos/versões só aceitam imagem pela Responses API — tenta o formato alternativo
    if (imagens.length && e.status && e.status >= 400 && e.status < 500 && e.status !== 401 && e.status !== 429) {
      const input = [{ role: 'user', content: imagens.map(img => ({ type: 'input_image', image_url: 'data:' + img.mimeType + ';base64,' + img.buffer.toString('base64') })).concat([{ type: 'input_text', text: entrada.system + '\n\n' + entrada.texto + '\n\nResponda somente com o JSON.' }]) }];
      const data = await post(cfg.apiKey, '/responses', { model: modelo, input });
      return parseJson(textoResposta(data));
    }
    throw e;
  }
}

// Áudio → texto (Voice API do xAI: POST /v1/stt, multipart; o campo "file" tem de ser o último)
const EXT_AUDIO = { 'audio/ogg': 'ogg', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/aac': 'aac', 'audio/wav': 'wav', 'audio/webm': 'webm', 'audio/flac': 'flac', 'audio/opus': 'opus' };
async function transcreverAudio(cfg, buffer, mimeType) {
  if (!cfg || !cfg.apiKey) throw new Error('Chave da API do Grok não configurada');
  const mime = String(mimeType || 'audio/ogg').split(';')[0].toLowerCase();
  const tentativas = [{ language: 'pt', format: 'true' }, { language: 'pt' }, {}];
  let ultimo;
  for (const extra of tentativas) {
    const fd = new FormData();
    fd.append('model', 'grok-voice-transcribe-2.0');
    for (const k of Object.keys(extra)) fd.append(k, extra[k]);
    fd.append('file', new Blob([buffer], { type: mime }), 'audio.' + (EXT_AUDIO[mime] || 'ogg'));
    const resp = await fetch(BASE + '/stt', { method: 'POST', headers: { Authorization: 'Bearer ' + cfg.apiKey }, body: fd });
    const txt = await resp.text();
    let data = {}; try { data = JSON.parse(txt); } catch (e) {}
    if (resp.ok) return String(data.text || '').trim();
    const msg = (data.error && (data.error.message || data.error)) || data.message || txt.slice(0, 200);
    ultimo = new Error('Grok (áudio) ' + resp.status + ': ' + (typeof msg === 'string' ? msg : JSON.stringify(msg)));
    ultimo.status = resp.status;
    if (resp.status !== 400) break; // 400 pode ser idioma/formatação não aceitos: tenta sem eles
  }
  throw ultimo;
}

// PDF (inclusive escaneado) → resposta JSON: sobe em /v1/files, pergunta em /v1/responses e apaga o arquivo
async function perguntarPdfJson(cfg, buffer, nome, instrucao) {
  if (!cfg || !cfg.apiKey) throw new Error('Chave da API do Grok não configurada');
  const fd = new FormData();
  fd.append('purpose', 'assistants');
  fd.append('expires_after', '3600');
  fd.append('file', new Blob([buffer], { type: 'application/pdf' }), (nome && /\.pdf$/i.test(nome) ? nome : 'documento.pdf'));
  let up;
  try { up = await fetch(BASE + '/files', { method: 'POST', headers: { Authorization: 'Bearer ' + cfg.apiKey }, body: fd, signal: AbortSignal.timeout(60000) }); }
  catch (e) { throw erroPrazo(e, 'Grok (envio do PDF)', 60000); }
  const upTxt = await up.text();
  let arq = {}; try { arq = JSON.parse(upTxt); } catch (e) {}
  if (!up.ok || !arq.id) throw new Error('Grok (envio do PDF) ' + up.status + ': ' + ((arq.error && (arq.error.message || arq.error)) || upTxt.slice(0, 200)));
  try {
    const modelos = [...new Set([cfg.modelo || MODELO_PADRAO, 'grok-4.7'])];
    if (modelos.length === 1) modelos.push(modelos[0]); // uma segunda tentativa se a resposta vier quebrada
    let erro;
    for (const modelo of modelos) {
      try {
        const data = await post(cfg.apiKey, '/responses', { model: modelo, input: [{ role: 'user', content: [{ type: 'input_text', text: instrucao + '\n\nResponda somente com o JSON.' }, { type: 'input_file', file_id: arq.id }] }] }, null, 'Grok (leitura do PDF)', PRAZO_ARQUIVO);
        return parseJson(textoResposta(data));
      } catch (e) {
        erro = e;
        // tenta de novo (ou com o outro modelo) quando a resposta não veio em JSON ou o modelo recusou o pedido (4xx)
        const repetir = !e.status || (e.status >= 400 && e.status < 500 && e.status !== 401 && e.status !== 429);
        if (!repetir) break;
      }
    }
    throw erro;
  } finally {
    fetch(BASE + '/files/' + encodeURIComponent(arq.id), { method: 'DELETE', headers: { Authorization: 'Bearer ' + cfg.apiKey } }).catch(() => {});
  }
}

async function testar(cfg, soReserva) {
  if (soReserva) {
    if (!cfg.reserva || !cfg.reserva.apiKey) throw new Error('Chave da NVIDIA não configurada');
    return { ok: true, resposta: await perguntarNvidia(cfg.reserva, { system: 'Responda apenas JSON.', texto: 'Devolva {"ok":true,"modelo":"<seu nome de modelo>"}' }) };
  }
  const r = await perguntarGrok(cfg, { system: 'Responda apenas JSON.', texto: 'Devolva {"ok":true,"modelo":"<seu nome de modelo>"}' });
  return { ok: true, resposta: r };
}

// Conversa com ferramentas (function calling): devolve a mensagem do assistente ({content, tool_calls})
async function chatFerramentas(cfg, { messages, tools, temperatura }) {
  if (!cfg || !cfg.apiKey) throw new Error('Chave da API do Grok não configurada');
  const body = { model: cfg.modelo || MODELO_PADRAO, messages, tools, tool_choice: 'auto', temperature: temperatura === undefined ? 0.5 : temperatura };
  let data;
  try { data = await post(cfg.apiKey, '/chat/completions', body); }
  catch (e) {
    const lotado = (e.status === 429 && !/credit|quota|limit exceeded/i.test(e.message)) || e.status >= 500 || /capacity/i.test(e.message);
    if (!lotado) throw e;
    await new Promise(r => setTimeout(r, cfg.esperaRetentativa === undefined ? 4000 : cfg.esperaRetentativa));
    data = await post(cfg.apiKey, '/chat/completions', body);
  }
  const m = data.choices && data.choices[0] && data.choices[0].message;
  if (!m) throw new Error('Grok: resposta vazia');
  return { content: m.content || '', tool_calls: (m.tool_calls || []).filter(c => c && c.function && c.function.name) };
}

// Busca de imagens na internet pela própria xAI (web_search com enable_image_search): devolve URLs de imagens
async function buscarImagens(cfg, consulta) {
  if (!cfg || !cfg.apiKey) throw new Error('Chave da API do Grok não configurada');
  const data = await post(cfg.apiKey, '/responses', {
    model: cfg.modelo || MODELO_PADRAO,
    input: [{ role: 'user', content: 'Procure FOTOS do produto abaixo, vendido no Brasil (loja virtual, fabricante, Mercado Livre, Magalu, Casas Bahia etc.). Quero foto do PRÓPRIO produto (mesma marca e modelo; se não houver modelo, a foto que melhor representa esse tipo de produto), de preferência foto de catálogo com fundo limpo. Mostre até 5 imagens em Markdown ![descrição](url_da_imagem), sem mais nada.\n\nProduto: ' + consulta }],
    tools: [{ type: 'web_search', enable_image_search: true }],
    include: ['no_inline_citations'],
  });
  const txt = (data.output || []).filter(o => o.type === 'message').flatMap(o => o.content || []).map(c => c.text || '').join('\n') || data.output_text || '';
  const urls = [...txt.matchAll(/!\[[^\]]*\]\((https?:\/\/[^)\s]+)\)/g)].map(m => m[1]);
  return [...new Set(urls)];
}

module.exports = { perguntarJson, transcreverAudio, perguntarPdfJson, chatFerramentas, buscarImagens, testar, MODELO_PADRAO, NV_MODELO, _parseJson: parseJson, _textoResposta: textoResposta };
