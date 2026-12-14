// PDF "só imagem" → imagem PNG/JPEG da página, sem dependências (só zlib do Node).
// Vários bancos geram o comprovante como uma figura dentro do PDF, sem texto: Caixa (jsPDF), apps que
// imprimem pelo Chrome (Skia) etc. Em vez de mandar o PDF para a API de arquivos da IA (lenta e instável),
// tiramos a figura daqui e ela segue o mesmo caminho das fotos.
// Se o PDF tiver algo que não sabemos ler (CMYK, paleta, JPEG2000, 16 bits...), devolve [] e quem chamou usa o caminho antigo.
const zlib = require('zlib');

const MIN_PIXELS = 150000;        // menor que isso é logo/ícone, não a página
const MAX_IMAGENS = 4;
const LARGURA_MAX = 1600;          // acima disso reduz pela metade (texto continua legível e o arquivo fica leve)
const MAX_BYTES = 7 * 1024 * 1024; // limite de segurança por imagem

// ---------- PNG ----------
const CRC_TAB = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
function crc32(buf) { let c = 0xFFFFFFFF; for (let i = 0; i < buf.length; i++) c = CRC_TAB[(c ^ buf[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
function chunk(tipo, dados) {
  const len = Buffer.alloc(4); len.writeUInt32BE(dados.length);
  const td = Buffer.concat([Buffer.from(tipo, 'latin1'), dados]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function montarPng(largura, altura, canais, pixels) {
  const linha = largura * canais, cru = Buffer.alloc(altura * (linha + 1));
  for (let y = 0; y < altura; y++) pixels.copy(cru, y * (linha + 1) + 1, y * linha, (y + 1) * linha); // filtro 0 em cada linha
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(largura, 0); ihdr.writeUInt32BE(altura, 4);
  ihdr[8] = 8; ihdr[9] = canais === 1 ? 0 : 2; // 8 bits, cinza ou RGB
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(cru, { level: 6 })), chunk('IEND', Buffer.alloc(0))]);
}

// ---------- leitura do PDF cru ----------
// dicionário << ... >> a partir de pos (conta os << >> aninhados)
function lerDict(s, pos) {
  const ini = s.indexOf('<<', pos);
  if (ini === -1 || ini - pos > 40) return null;
  let nivel = 0;
  for (let i = ini; i < s.length - 1; i++) {
    if (s[i] === '<' && s[i + 1] === '<') { nivel++; i++; continue; }
    if (s[i] === '>' && s[i + 1] === '>') { nivel--; i++; if (nivel === 0) return { texto: s.slice(ini, i + 1), fim: i + 1 }; }
  }
  return null;
}
function lerObjetos(s) {
  const pos = {}; const re = /(\d+)\s+(\d+)\s+obj\b/g; let m;
  while ((m = re.exec(s))) pos[m[1]] = m.index + m[0].length;
  return pos;
}
// bytes do stream logo depois do dicionário
function lerStream(buf, s, dict, fimDict, objs) {
  let i = fimDict;
  while (i < s.length && /\s/.test(s[i])) i++;
  if (s.slice(i, i + 6) !== 'stream') return null;
  i += 6;
  if (s[i] === '\r' && s[i + 1] === '\n') i += 2; else if (s[i] === '\n' || s[i] === '\r') i += 1;
  let len = null;
  const direto = dict.match(/\/Length\s+(\d+)(?!\s+\d+\s+R)/);
  const indireto = dict.match(/\/Length\s+(\d+)\s+(\d+)\s+R/);
  if (direto) len = +direto[1];
  else if (indireto && objs[indireto[1]] !== undefined) { const v = s.slice(objs[indireto[1]], objs[indireto[1]] + 40).match(/^\s*(\d+)/); if (v) len = +v[1]; }
  if (len !== null && /^\s*endstream/.test(s.slice(i + len, i + len + 20))) return buf.subarray(i, i + len);
  const fim = s.indexOf('endstream', i);
  if (fim === -1) return null;
  let f = fim;
  if (s[f - 1] === '\n') f--;
  if (s[f - 1] === '\r') f--;
  return buf.subarray(i, f);
}
function num(dict, chave) { const m = dict.match(new RegExp('\\/' + chave + '\\s+(\\d+)')); return m ? +m[1] : null; }
function filtroDe(dict) {
  const m = dict.match(/\/Filter\s*(\[[^\]]*\]|\/\w+)/);
  if (!m) return '';
  const nomes = m[1].match(/\/\w+/g) || [];
  return nomes.length === 1 ? nomes[0].slice(1) : nomes.length ? 'VARIOS' : '';
}
function inflar(dados) {
  try { return zlib.inflateSync(dados); }
  catch (e) { return zlib.inflateSync(dados, { finishFlush: zlib.constants.Z_SYNC_FLUSH }); }
}
// desfaz os preditores PNG (DecodeParms /Predictor 10–15): cada linha começa com o tipo de filtro
function desfiltrarPng(dados, largura, altura, canais) {
  const linha = largura * canais, out = Buffer.alloc(linha * altura);
  let prev = Buffer.alloc(linha);
  for (let y = 0; y < altura; y++) {
    const base = y * (linha + 1), ft = dados[base], cur = out.subarray(y * linha, (y + 1) * linha);
    for (let x = 0; x < linha; x++) {
      const r = dados[base + 1 + x], a = x >= canais ? cur[x - canais] : 0, b = prev[x], c = x >= canais ? prev[x - canais] : 0;
      let v;
      if (ft === 0) v = r;
      else if (ft === 1) v = r + a;
      else if (ft === 2) v = r + b;
      else if (ft === 3) v = r + ((a + b) >> 1);
      else if (ft === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v = r + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c); }
      else throw new Error('filtro PNG desconhecido: ' + ft);
      cur[x] = v & 0xFF;
    }
    prev = cur;
  }
  return out;
}
// pixels de 8 bits (1 ou 3 canais) de uma imagem Flate; null se não for um formato simples
function pixelsFlate(dados, dict, largura, altura) {
  if ((num(dict, 'BitsPerComponent') || 8) !== 8) return null;
  if (/\/Indexed|\/DeviceCMYK|\/Separation|\/DeviceN|\/Lab\b/.test(dict)) return null;
  let raw = inflar(dados), canais;
  const pred = num(dict, 'Predictor') || 1;
  if (pred >= 10) {
    canais = num(dict, 'Colors') || Math.round((raw.length / altura - 1) / largura);
    if (raw.length < altura * (largura * canais + 1)) return null;
    raw = desfiltrarPng(raw, largura, altura, canais);
  } else if (pred === 1) {
    canais = Math.round(raw.length / (largura * altura));
  } else return null; // preditor TIFF: raro, deixa para o caminho antigo
  if (canais !== 1 && canais !== 3) return null;
  if (raw.length < largura * altura * canais) return null;
  return { pixels: raw.subarray(0, largura * altura * canais), canais };
}
// aplica a transparência (SMask) sobre fundo branco — senão o fundo transparente vira preto
function aplicarMascara(px, largura, altura, canais, mascara) {
  const out = Buffer.alloc(px.length);
  for (let y = 0; y < altura; y++) {
    const my = Math.min(mascara.altura - 1, Math.floor(y * mascara.altura / altura));
    for (let x = 0; x < largura; x++) {
      const mx = Math.min(mascara.largura - 1, Math.floor(x * mascara.largura / largura));
      const a = mascara.pixels[my * mascara.largura + mx];
      for (let k = 0; k < canais; k++) { const i = (y * largura + x) * canais + k; out[i] = Math.round((px[i] * a + 255 * (255 - a)) / 255); }
    }
  }
  return out;
}
function reduzirMetade(px, largura, altura, canais) {
  const L = largura >> 1, A = altura >> 1, out = Buffer.alloc(L * A * canais);
  for (let y = 0; y < A; y++) for (let x = 0; x < L; x++) for (let k = 0; k < canais; k++) {
    const i = (y * 2 * largura + x * 2) * canais + k;
    out[(y * L + x) * canais + k] = (px[i] + px[i + canais] + px[i + largura * canais] + px[i + largura * canais + canais] + 2) >> 2;
  }
  return { pixels: out, largura: L, altura: A };
}
// corta faixas brancas grandes no alto e embaixo (página muito comprida atrapalha a leitura)
function cortarBranco(px, largura, altura, canais) {
  const linhaBranca = y => { const ini = y * largura * canais; for (let i = 0; i < largura * canais; i += canais * 4) if (px[ini + i] < 245) return false; return true; };
  let topo = 0, base = altura - 1;
  while (topo < base && linhaBranca(topo)) topo++;
  while (base > topo && linhaBranca(base)) base--;
  topo = Math.max(0, topo - 20); base = Math.min(altura - 1, base + 20);
  if (base - topo + 1 >= altura * 0.97) return { pixels: px, altura };
  return { pixels: px.subarray(topo * largura * canais, (base + 1) * largura * canais), altura: base - topo + 1 };
}

/**
 * Imagens de página de um PDF sem texto.
 * @param {Buffer} buf conteúdo do PDF
 * @returns {{buffer:Buffer, mimeType:string, largura:number, altura:number}[]} vazio se não conseguir
 */
function imagensDoPdf(buf) {
  try {
    if (!Buffer.isBuffer(buf) || buf.length < 100 || buf.subarray(0, 1024).toString('latin1').indexOf('%PDF') === -1) return [];
    const s = buf.toString('latin1');
    const objs = lerObjetos(s);
    const dicts = {};
    for (const n of Object.keys(objs)) { const d = lerDict(s, objs[n]); if (d && /\/Subtype\s*\/Image\b/.test(d.texto)) dicts[n] = d; }
    // máscaras (transparência) de outras imagens não são páginas
    const mascaras = new Set();
    for (const n of Object.keys(dicts)) for (const m of dicts[n].texto.matchAll(/\/(?:SMask|Mask)\s+(\d+)\s+\d+\s+R/g)) mascaras.add(m[1]);
    const achadas = [];
    for (const n of Object.keys(dicts)) {
      if (mascaras.has(n)) continue;
      const d = dicts[n];
      const largura = num(d.texto, 'Width'), altura = num(d.texto, 'Height');
      if (!largura || !altura || largura * altura < MIN_PIXELS) continue;
      const filtro = filtroDe(d.texto);
      const dados = lerStream(buf, s, d.texto, d.fim, objs);
      if (!dados) continue;
      if (filtro === 'DCTDecode') {
        if (/\/DeviceCMYK/.test(d.texto)) continue;
        achadas.push({ n: +n, buffer: Buffer.from(dados), mimeType: 'image/jpeg', largura, altura });
        continue;
      }
      if (filtro !== 'FlateDecode') continue;
      const img = pixelsFlate(dados, d.texto, largura, altura);
      if (!img) continue;
      let px = img.pixels, L = largura, A = altura;
      const sm = d.texto.match(/\/SMask\s+(\d+)\s+\d+\s+R/);
      if (sm && objs[sm[1]] !== undefined) {
        const dm = lerDict(s, objs[sm[1]]);
        const dadosM = dm && filtroDe(dm.texto) === 'FlateDecode' ? lerStream(buf, s, dm.texto, dm.fim, objs) : null;
        const lm = dm && num(dm.texto, 'Width'), am = dm && num(dm.texto, 'Height');
        const m = dadosM && lm && am ? pixelsFlate(dadosM, dm.texto.replace(/\/ColorSpace\s*\/\w+/, ''), lm, am) : null;
        if (m && m.canais === 1) px = aplicarMascara(px, L, A, img.canais, { pixels: m.pixels, largura: lm, altura: am });
      }
      const c = cortarBranco(px, L, A, img.canais); px = c.pixels; A = c.altura;
      if (A < 60) continue; // sobrou só branco
      if (L > LARGURA_MAX) { const r = reduzirMetade(px, L, A, img.canais); px = r.pixels; L = r.largura; A = r.altura; }
      achadas.push({ n: +n, buffer: montarPng(L, A, img.canais, px), mimeType: 'image/png', largura: L, altura: A });
    }
    return achadas.filter(i => i.buffer.length <= MAX_BYTES).sort((a, b) => a.n - b.n).slice(0, MAX_IMAGENS)
      .map(({ buffer, mimeType, largura, altura }) => ({ buffer, mimeType, largura, altura }));
  } catch (e) { return []; }
}

module.exports = { imagensDoPdf, _interno: { montarPng, desfiltrarPng, lerDict, crc32 } };
