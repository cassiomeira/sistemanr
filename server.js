const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const db = require('./database');
const multer = require('multer');
const upload = multer({ storage: multer.memoryStorage() });
const cron = require('node-cron');
const backup = require('./backup');

const app = express();
const PORT = process.env.PORT || 3000;
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

function uid() { return Date.now().toString(36) + Math.random().toString(36).substr(2, 5); }
const crypto = require('crypto');
const sessions = new Map();
function genToken() { return crypto.randomBytes(32).toString('hex'); }

// === PONTE INTERNEWS → ATENDIMENTO DE CLIENTES (sem login; protegida pela chave da ponte) ===
app.post('/ponte/internews', express.raw({ type: '*/*', limit: '80mb' }), (req, res) => {
  try {
    const chave = String(require('./whatsapp').lerConfig().ponte_chave || '');
    const veio = String(req.headers['x-chave-ponte'] || '');
    if (!chave || veio.length !== chave.length || !crypto.timingSafeEqual(Buffer.from(veio), Buffer.from(chave))) return res.status(403).json({ error: 'chave inválida' });
    res.json(require('./clientes_ia').receberSnapshot(req.body));
  } catch (e) { res.status(400).json({ error: e.message }); }
});

// === PONTE ETIQUETAS (Papai Noel): o PC da loja busca as confirmadas e devolve o horário da rota ===
function chavePonteOk(req) {
  const chave = Buffer.from(String(require('./whatsapp').lerConfig().ponte_chave || '')), veio = Buffer.from(String(req.headers['x-chave-ponte'] || ''));
  return chave.length > 0 && veio.length === chave.length && crypto.timingSafeEqual(veio, chave);
}
app.get('/ponte/etiquetas', (req, res) => { if (!chavePonteOk(req)) return res.status(403).json({ error: 'chave inválida' }); res.json({ etiquetas: require('./etiquetas').lista() }); });
app.post('/ponte/etiquetas/resultado', async (req, res) => {
  if (!chavePonteOk(req)) return res.status(403).json({ error: 'chave inválida' });
  if (require('./whatsapp').status().status !== 'conectado') return res.status(503).json({ error: 'WhatsApp desconectado' });
  try { await require('./etiquetas').resultados(req.body && req.body.itens); res.json({ ok: true }); } catch (e) { res.status(500).json({ error: e.message }); }
});

// === LOGIN (sem auth) ===
app.post('/api/login', (req, res) => {
  const { username, senha } = req.body;
  if (!username || !senha) return res.status(400).json({ error: 'Usuário e senha obrigatórios' });
  const user = db.authenticateUser(username, senha);
  if (!user) return res.status(401).json({ error: 'Usuário ou senha inválidos' });
  const token = genToken();
  sessions.set(token, user);
  res.json({ token, user: { id: user.id, username: user.username, nome: user.nome, role: user.role, permissoes: user.permissoes, empresas: user.empresas } });
});

// === EMPRESAS POR USUÁRIO ===
// Lista vazia (padrão) = todas. Admin sempre vê todas. Devolve null quando não há limite, ou os slugs liberados que ainda existem.
const ROTAS_SEM_EMPRESA = new Set(['/me', '/me/senha', '/logout', '/empresas']);
function empresasDoUsuario(user) {
  if (!user || user.role === 'admin' || !Array.isArray(user.empresas) || !user.empresas.length) return null;
  return db.getEmpresas().map(e => e.slug).filter(s => user.empresas.includes(s));
}
function empresasVisiveis(user) {
  const limite = empresasDoUsuario(user);
  return db.getEmpresas().filter(e => !limite || limite.includes(e.slug));
}
// Confere a lista que veio da tela: undefined = não mexer; null = inválida
function lerListaEmpresas(v) {
  if (v === undefined) return undefined;
  if (!Array.isArray(v)) return null;
  const existem = db.getEmpresas().map(e => e.slug), ok = existem.filter(s => v.includes(s));
  return v.length && !ok.length ? null : ok;
}
// O alerta de "já lançado em outra empresa" continua valendo, mas sem mostrar os dados de uma empresa que a pessoa não vê
function ocultarOutrasEmpresas(user, suspeitas) {
  const limite = empresasDoUsuario(user);
  if (!limite) return suspeitas;
  return suspeitas.map(x => !x.ref || !x.ref.empresa || limite.includes(x.ref.empresa) ? x
    : Object.assign({}, x, { ref: undefined, msg: x.regra === 'empresa_trocada' ? 'Esse fornecedor nunca foi lançado nesta empresa, mas costuma ser lançado em outra do grupo. Confira se a empresa está certa.'
      : 'Parece que essa conta já está lançada em outra empresa do grupo. Confirme com o administrador.' }));
}
function semLimite(req, res, next) { if (empresasDoUsuario(req.user)) return res.status(403).json({ error: 'Acesso negado' }); next(); }

// === AUTH MIDDLEWARE ===
app.use('/api', (req, res, next) => {
  const token = (req.headers.authorization || '').replace('Bearer ', '');
  if (!token || !sessions.has(token)) return res.status(401).json({ error: 'Não autenticado' });
  req.user = sessions.get(token);
  // usuário limitado a algumas empresas: qualquer outra é recusada aqui, antes de chegar nas rotas
  const limite = empresasDoUsuario(req.user);
  req.emp = req.headers['x-empresa'] || (limite ? limite[0] : 'nunesrocha');
  if (limite && !limite.includes(req.emp) && !ROTAS_SEM_EMPRESA.has(req.path)) return res.status(403).json({ error: 'Você não tem acesso a esta empresa', sem_empresa: true });
  next();
});

function adminOnly(req, res, next) { if (req.user.role !== 'admin') return res.status(403).json({ error: 'Acesso negado' }); next(); }

// === TRAVA DE LANÇAMENTOS SUSPEITOS ===
// Antes de gravar, procura sinais de erro (repetido, parcela paga 2x, valor fora do padrão, empresa trocada...).
// Achou → 409 com a lista; a tela pergunta e reenvia com _confirmar_trava=true (fica registrado na auditoria).
const trava = require('./trava');
trava.init({ query: (slug, sql, params) => db.query_raw(slug, sql, params), empresas: () => db.getEmpresas() });
function barrarSeSuspeito(req, res, tipo, item, opt) {
  const confirmado = req.body && req.body._confirmar_trava;
  if (req.body) delete req.body._confirmar_trava;
  let suspeitas = [];
  try { suspeitas = ocultarOutrasEmpresas(req.user, trava.verificar(req.emp, tipo, item, opt)); } catch (e) { console.error('Erro na trava:', e.message); return false; }
  if (!suspeitas.length) return false;
  if (confirmado) {
    db.addAuditLog(req.emp, req.user.nome, 'confirmou alerta', tipo === 'conta' ? 'Contas a Pagar' : 'Acerto', (item.descricao || '') + ' - ' + suspeitas.map(x => x.msg).join(' | '));
    return false;
  }
  res.status(409).json({ trava: true, suspeitas, error: 'Lançamento suspeito: ' + suspeitas.map(x => x.msg).join(' ') });
  return true;
}
app.post('/api/trava/verificar', (req, res) => {
  const { tipo, item, id } = req.body || {};
  const antes = id ? (tipo === 'conta' ? db.getContaPagarById(req.emp, id) : db.getAcertoById(req.emp, id)) : null;
  res.json({ suspeitas: ocultarOutrasEmpresas(req.user, trava.verificar(req.emp, tipo === 'acerto' ? 'acerto' : 'conta', antes ? Object.assign({}, antes, item) : (item || {}), { id, antes })) });
});

// === USUÁRIOS (admin only) ===
app.get('/api/me', (req, res) => res.json(req.user));
app.get('/api/usuarios', adminOnly, (req, res) => res.json(db.getUsuarios()));
app.post('/api/usuarios', adminOnly, (req, res) => {
  const { username, senha, nome, role, permissoes } = req.body;
  if (!username || !senha || !nome) return res.status(400).json({ error: 'Campos obrigatórios: username, senha, nome' });
  const empresas = lerListaEmpresas(req.body.empresas);
  if (empresas === null) return res.status(400).json({ error: 'Escolha pelo menos uma empresa válida' });
  const ok = db.addUsuario(username, senha, nome, role, permissoes, empresas);
  if (!ok) return res.status(400).json({ error: 'Usuário já existe' });
  res.json({ ok: true });
});
app.put('/api/usuarios/:id', adminOnly, (req, res) => {
  const empresas = lerListaEmpresas(req.body.empresas);
  if (empresas === null) return res.status(400).json({ error: 'Escolha pelo menos uma empresa válida' });
  db.updateUsuario(parseInt(req.params.id), Object.assign({}, req.body, { empresas }));
  for (const [t, u] of sessions) { if (u.id === parseInt(req.params.id)) { if (empresas) u.empresas = empresas; if (req.body.permissoes) u.permissoes = req.body.permissoes; if (req.body.nome) u.nome = req.body.nome; } }
  res.json({ ok: true });
});
app.delete('/api/usuarios/:id', adminOnly, (req, res) => {
  const ok = db.delUsuario(parseInt(req.params.id));
  if (!ok) return res.status(400).json({ error: 'Não pode excluir o administrador' });
  for (const [t, u] of sessions) { if (u.id === parseInt(req.params.id)) sessions.delete(t); }
  res.json({ ok: true });
});
app.put('/api/me/senha', (req, res) => {
  const { senhaAtual, senhaNova, novoUsername, novoNome } = req.body;
  if (!senhaAtual) return res.status(400).json({ error: 'Informe a senha atual para confirmar' });
  const user = db.authenticateUser(req.user.username, senhaAtual);
  if (!user) return res.status(401).json({ error: 'Senha atual incorreta' });
  const updates = {};
  if (novoUsername && novoUsername.trim().length >= 3) updates.username = novoUsername.trim();
  if (novoNome && novoNome.trim()) updates.nome = novoNome.trim();
  if (senhaNova && senhaNova.length >= 3) updates.senha = senhaNova;
  if (Object.keys(updates).length === 0) return res.status(400).json({ error: 'Nenhuma alteração informada' });
  db.updateUsuario(req.user.id, updates);
  // Update session data
  if (updates.username) req.user.username = updates.username;
  if (updates.nome) req.user.nome = updates.nome;
  res.json({ ok: true, user: { username: req.user.username, nome: req.user.nome } });
});
app.post('/api/logout', (req, res) => {
  const token = (req.headers.authorization || '').replace('Bearer ', '');
  sessions.delete(token);
  res.json({ ok: true });
});

// === LEMBRETES ===
app.get('/api/lembretes', (req, res) => res.json(db.getLembretes(req.emp, req.user.username)));
app.post('/api/lembretes', (req, res) => {
  if (!req.body.texto) return res.status(400).json({ error: 'Texto obrigatório' });
  const item = { id: uid(), username: req.user.username, texto: req.body.texto };
  db.addLembrete(req.emp, item);
  res.json({ ok: true, id: item.id });
});
app.put('/api/lembretes/:id/toggle', (req, res) => {
  db.toggleLembrete(req.emp, req.params.id, req.body.concluido);
  res.json({ ok: true });
});
app.delete('/api/lembretes/:id', (req, res) => {
  db.delLembrete(req.emp, req.params.id);
  res.json({ ok: true });
});

// === EMPRESAS ===
app.get('/api/empresas', (req, res) => res.json(empresasVisiveis(req.user)));
app.post('/api/empresas', semLimite, (req, res) => {
  const { slug, nome } = req.body;
  if (!slug || !nome) return res.status(400).json({ error: 'slug e nome obrigatórios' });
  const ok = db.addEmpresa(slug.toLowerCase().replace(/[^a-z0-9]/g, ''), nome);
  res.json({ ok });
});
app.delete('/api/empresas/:slug', semLimite, (req, res) => {
  const ok = db.delEmpresa(req.params.slug);
  res.json({ ok });
});
app.put('/api/empresas/:slug/cor', (req, res) => {
  if (!empresasVisiveis(req.user).some(e => e.slug === req.params.slug)) return res.status(403).json({ error: 'Acesso negado' });
  const { cor, fundo } = req.body;
  const list = db.getEmpresas();
  const emp = list.find(e => e.slug === req.params.slug);
  if (!emp) return res.json({ ok: false });
  if (cor) emp.cor = cor;
  if (fundo) emp.fundo = fundo;
  db.saveEmpresasList(list);
  res.json({ ok: true });
});

// === CONTROLE FISCAL ===
app.get('/api/fiscal', (req, res) => res.json(db.getFiscal(req.emp, req.query.mes)));
app.post('/api/fiscal', (req, res) => {
  const item = { id: uid(), ...req.body };
  db.addFiscal(req.emp, item);
  db.addAuditLog(req.emp, req.user.nome, 'criou', 'Controle Fiscal', 'ID: ' + item.id + ' - Entrada: ' + (item.nota_entrada || 0) + ' Saída: ' + (item.nota_saida || 0) + (item.observacao ? ' - ' + item.observacao : ''));
  res.json({ ok: true, id: item.id });
});
app.put('/api/fiscal/:id', (req, res) => {
  db.updateFiscal(req.emp, req.params.id, req.body);
  db.addAuditLog(req.emp, req.user.nome, 'alterou', 'Controle Fiscal', 'ID: ' + req.params.id + ' - ' + JSON.stringify(req.body));
  res.json({ ok: true });
});
app.delete('/api/fiscal/:id', (req, res) => {
  db.delFiscal(req.emp, req.params.id);
  db.addAuditLog(req.emp, req.user.nome, 'excluiu', 'Controle Fiscal', 'ID: ' + req.params.id);
  res.json({ ok: true });
});

// === ACERTO FINANCEIRO ===
app.get('/api/acerto', (req, res) => res.json(db.getAcerto(req.emp, req.query.mes)));
app.post('/api/acerto', (req, res) => {
  const b = req.body;
  if (barrarSeSuspeito(req, res, 'acerto', b)) return;
  const item = { id: uid(), ...b };
  db.addAcerto(req.emp, item);
  db.addAuditLog(req.emp, req.user.nome, 'criou', 'Acerto', 'ID: ' + item.id + ' - ' + b.descricao + ' - Entrada: ' + (b.entrada||0) + ' Saída: ' + (b.saida||0));
  res.json({ ok: true, id: item.id });
});
app.put('/api/acerto/:id', (req, res) => {
  const antes = db.getAcertoById(req.emp, req.params.id);
  if (antes && barrarSeSuspeito(req, res, 'acerto', Object.assign({}, antes, req.body), { id: antes.id, antes })) return;
  db.updateAcerto(req.emp, req.params.id, req.body);
  db.addAuditLog(req.emp, req.user.nome, 'alterou', 'Acerto', 'ID: ' + req.params.id + ' - ' + JSON.stringify(req.body));
  res.json({ ok: true });
});
app.delete('/api/acerto/:id', (req, res) => {
  db.delAcerto(req.emp, req.params.id);
  db.addAuditLog(req.emp, req.user.nome, 'excluiu', 'Acerto', 'ID: ' + req.params.id);
  res.json({ ok: true });
});

// === FAT (RECORRENTES) ===
// Fat = lançamentos diretos (tabela própria, NÃO entram no acerto) + itens marcados recorrentes no acerto
app.get('/api/fat', (req, res) => {
  const diretos = db.getFatDireto(req.emp, req.query.mes).map(i => ({ ...i, saida: i.valor, recorrente: 1, origem: 'fat' }));
  const doAcerto = db.getRecorrentes(req.emp, req.query.mes).map(i => ({ ...i, origem: 'acerto' }));
  res.json([...diretos, ...doAcerto].sort((a, b) => String(b.data).localeCompare(String(a.data))));
});
app.post('/api/fat', (req, res) => {
  const b = req.body;
  if (!b.descricao || !b.data) return res.status(400).json({ error: 'Data e descrição são obrigatórias' });
  const item = { id: uid(), data: b.data, descricao: b.descricao, valor: parseFloat(b.valor) || 0, categoria: b.categoria || 'Outros', tipo_nota: b.tipo_nota || '' };
  db.addFatDireto(req.emp, item);
  db.addAuditLog(req.emp, req.user.nome, 'criou', 'Fat', item.descricao + ' - ' + item.valor);
  res.json({ ok: true, id: item.id });
});
app.put('/api/fat/:id', (req, res) => {
  const b = { ...req.body };
  if (b.saida !== undefined && b.valor === undefined) b.valor = b.saida; // edição inline usa "saida"
  db.updateFatDireto(req.emp, req.params.id, b);
  db.addAuditLog(req.emp, req.user.nome, 'alterou', 'Fat', 'ID: ' + req.params.id + ' - ' + JSON.stringify(req.body));
  res.json({ ok: true });
});
app.delete('/api/fat/:id', (req, res) => {
  db.delFatDireto(req.emp, req.params.id);
  db.addAuditLog(req.emp, req.user.nome, 'excluiu', 'Fat', 'ID: ' + req.params.id);
  res.json({ ok: true });
});

// === ABASTECIMENTOS ===
app.get('/api/abastecimentos', (req, res) => res.json(db.getAbastecimentos(req.emp, req.query.mes)));

// === VEICULOS ===
app.get('/api/veiculos', (req, res) => res.json(db.getVeiculos(req.emp)));
app.post('/api/veiculos', (req, res) => {
  const item = { id: uid(), ...req.body };
  db.addVeiculo(req.emp, item);
  res.json({ ok: true, id: item.id });
});
app.put('/api/veiculos/:id', (req, res) => { db.updateVeiculo(req.emp, req.params.id, req.body); res.json({ ok: true }); });
app.delete('/api/veiculos/:id', (req, res) => { db.delVeiculo(req.emp, req.params.id); res.json({ ok: true }); });

// === CATEGORIAS GRÁFICO ===
app.get('/api/categorias-grafico', (req, res) => res.json(db.getCategoriasSummary(req.emp, req.query.mes)));
app.get('/api/fornecedores-grafico', (req, res) => res.json(db.getFornecedoresSummary(req.emp, req.query.mes)));

// === CONTAS A PAGAR ===
app.get('/api/contas-pagar', (req, res) => res.json(db.getContasPagar(req.emp, req.query.mes)));
app.post('/api/contas-pagar', (req, res) => {
  const b = req.body;
  console.log('POST /contas-pagar body:', JSON.stringify({recorrente: b.recorrente, boleto_chegou: b.boleto_chegou, a_chegar: b.a_chegar}));
  if (barrarSeSuspeito(req, res, 'conta', b)) return;
  const item = { id: uid(), ...b };
  db.addContaPagar(req.emp, item);
  db.addAuditLog(req.emp, req.user.nome, 'criou', 'Contas a Pagar', 'ID: ' + item.id + ' - ' + b.descricao + ' - R$ ' + b.valor);
  res.json({ ok: true, id: item.id });
});
// Atualiza uma conta a pagar aplicando as regras de negócio (acerto ao marcar pago, débito/crédito de caixa).
// Usada pela rota PUT e pelo módulo WhatsApp.
// opt.ia = { q: quem mandou a mensagem, evento: false p/ não registrar } quando quem altera é o robô do WhatsApp (marca "feito pela IA")
function aplicarAlteracaoConta(slug, id, b, quem, opt) {
  const ia = opt && opt.ia;
  console.log(`PUT /contas-pagar/${id}`, b);
  // Ler estado ANTERIOR antes de atualizar (importante para lógica de caixa)
  let contaAnterior = null;
  if (b.caixa_id !== undefined || b.pago_por !== undefined || ia) {
    contaAnterior = db.getContaPagarById(slug, id);
  }
  // Atualizar o registro
  db.updateContaPagar(slug, id, b);
  // Se marcou boleto_chegou e pertence a um grupo, propagar para todas do grupo
  if (b.boleto_chegou !== undefined) {
    const conta = db.getContaPagarById(slug, id);
    if (conta && conta.grupo_parcela) {
      db.run_raw(slug, 'UPDATE contas_pagar SET boleto_chegou=? WHERE grupo_parcela=?', [b.boleto_chegou ? 1 : 0, conta.grupo_parcela]);
    }
  }
  // Se marcou "pago_por" com um colaborador → gera saída no acerto (se ainda não existe)
  if (b.pago_por && b.pago_por !== '' && b.pago_por !== 'A Pagar') {
    try {
      const conta = contaAnterior || db.getContaPagarById(slug, id);
      console.log('Conta para acerto:', conta ? conta.id : 'NÃO ENCONTRADA');
      if (conta) {
        const jaExiste = db.acertoJaExiste(slug, conta.id);
        console.log('Acerto já existe?', jaExiste);
        if (!jaExiste) {
          const novo = {
            id: uid(), data: new Date().toISOString().split('T')[0],
            descricao: (/\(cart[aã]o\)/i.test(conta.descricao) ? 'Cartão: ' : 'Boleto: ') + conta.descricao + ' (pago por ' + b.pago_por + ')',
            entrada: 0, saida: conta.valor, categoria: conta.categoria || 'Outros',
            fornecedor: conta.fornecedor || '',
            recorrente: conta.recorrente ? 1 : 0,
            tipo_nota: conta.tipo_nota || '',
            origem_conta_pagar: conta.id
          };
          db.addAcerto(slug, novo, ia ? db.juntarIA('', { a: 'criou', d: 'saída da conta paga, pago por ' + b.pago_por, q: ia.q }) : '');
          db.addAuditLog(slug, quem, 'criou', 'Acerto', 'ID: ' + novo.id + ' - ' + novo.descricao + ' - Saída: ' + novo.saida + ' (conta a pagar ' + conta.id + ' paga)');
          console.log('✅ Acerto criado para conta', conta.id);
        }
      }
    } catch(err) { console.error('❌ Erro ao criar acerto:', err.message); }
  }
  // Lógica de débito/crédito do caixa
  if (b.caixa_id !== undefined && contaAnterior) {
    const novoCaixa = parseInt(b.caixa_id) || 0;
    const antigoCaixa = contaAnterior.caixa_id || 0;
    console.log(`Caixa: antigo=${antigoCaixa}, novo=${novoCaixa}, valor=${contaAnterior.valor}`);
    // Se tinha um caixa anterior diferente do novo, creditar de volta
    if (antigoCaixa > 0 && antigoCaixa !== novoCaixa) {
      db.run_raw(slug, 'UPDATE caixas SET saldo=saldo+? WHERE id=?', [contaAnterior.valor, antigoCaixa]);
      console.log(`✅ Creditado ${contaAnterior.valor} de volta ao caixa antigo ${antigoCaixa}`);
    }
    // Se o novo caixa é válido e diferente do antigo, debitar
    if (novoCaixa > 0 && novoCaixa !== antigoCaixa) {
      db.debitCaixa(slug, novoCaixa, contaAnterior.valor);
      console.log(`✅ Debitado ${contaAnterior.valor} do caixa ${novoCaixa}`);
    }
  }
  if (ia && ia.evento !== false) {
    try { const ev = db.eventoIAConta(contaAnterior, b); if (ev) db.registrarIA(slug, 'contas_pagar', id, Object.assign(ev, { q: ia.q })); }
    catch (err) { console.error('Marca da IA:', err.message); }
  }
  db.addAuditLog(slug, quem, 'alterou', 'Contas a Pagar', 'ID: ' + id + ' - ' + JSON.stringify(b));
}
// "WhatsApp (Cassio)" -> "Cassio" (quem mandou a mensagem para o robô)
const quemDoRobo = q => String(q || '').replace(/^WhatsApp \(([\s\S]*)\)$/, '$1');
app.put('/api/contas-pagar/:id', (req, res) => {
  const antes = db.getContaPagarById(req.emp, req.params.id);
  if (antes) {
    const b = req.body || {};
    const confirmado = b._confirmar_trava;
    if (barrarSeSuspeito(req, res, 'conta', Object.assign({}, antes, b), { id: antes.id, antes })) return;
    // marcar como paga gera saída no Acerto: confere se essa saída já não existe (parcela paga 2 vezes)
    const pagando = b.pago_por && b.pago_por !== 'A Pagar' && !(antes.pago_por && antes.pago_por !== 'A Pagar') && !db.acertoJaExiste(req.emp, antes.id);
    if (pagando) {
      req.body._confirmar_trava = confirmado;
      const desc = (/\(cart[aã]o\)/i.test(antes.descricao) ? 'Cartão: ' : 'Boleto: ') + (b.descricao || antes.descricao) + ' (pago por ' + b.pago_por + ')';
      if (barrarSeSuspeito(req, res, 'acerto', { data: new Date(Date.now() - 3 * 3600000).toISOString().substring(0, 10), descricao: desc, saida: b.valor || antes.valor, entrada: 0, fornecedor: antes.fornecedor, origem_conta_pagar: antes.id, categoria: antes.categoria }, {})) return;
    }
  }
  aplicarAlteracaoConta(req.emp, req.params.id, req.body, req.user.nome);
  res.json({ ok: true });
});
// Comprovante de pagamento anexado à conta (arquivo em data/comprovantes/<empresa>/)
app.post('/api/contas-pagar/:id/comprovante', upload.single('arquivo'), (req, res) => {
  const conta = db.getContaPagarById(req.emp, req.params.id);
  if (!conta) return res.status(404).json({ error: 'Conta não encontrada' });
  if (!req.file) return res.status(400).json({ error: 'Envie o arquivo' });
  const mime = (req.file.mimetype || '').toLowerCase();
  if (!/^(image\/(jpe?g|png)|application\/pdf)$/.test(mime)) return res.status(400).json({ error: 'Envie JPG, PNG ou PDF' });
  const rel = whatsapp.salvarComprovante(req.emp, conta.id, { buffer: req.file.buffer, mimeType: mime });
  db.updateContaPagar(req.emp, conta.id, { comprovante: rel });
  db.addAuditLog(req.emp, req.user.nome, 'alterou', 'Contas a Pagar', 'ID: ' + conta.id + ' - anexou comprovante');
  res.json({ ok: true, comprovante: rel });
});
app.get('/api/contas-pagar/:id/comprovante', (req, res) => {
  const conta = db.getContaPagarById(req.emp, req.params.id);
  const abs = conta && whatsapp.comprovantePath(conta.comprovante);
  if (!abs || !fs.existsSync(abs)) return res.status(404).json({ error: 'Comprovante não encontrado' });
  const ext = path.extname(abs).toLowerCase();
  res.setHeader('Content-Type', ext === '.pdf' ? 'application/pdf' : (ext === '.png' ? 'image/png' : 'image/jpeg'));
  res.setHeader('Content-Disposition', 'inline; filename="comprovante_' + conta.id + ext + '"');
  res.send(fs.readFileSync(abs));
});
app.post('/api/acerto/:id/comprovante', upload.single('arquivo'), (req, res) => {
  const a = db.getAcertoById(req.emp, req.params.id);
  if (!a) return res.status(404).json({ error: 'Lançamento não encontrado' });
  if (!req.file) return res.status(400).json({ error: 'Envie o arquivo' });
  const mime = (req.file.mimetype || '').toLowerCase();
  if (!/^(image\/(jpe?g|png)|application\/pdf)$/.test(mime)) return res.status(400).json({ error: 'Envie JPG, PNG ou PDF' });
  const ant = whatsapp.comprovantePath(a.comprovante);
  if (ant && fs.existsSync(ant)) { try { fs.unlinkSync(ant); } catch (e) {} }
  const rel = whatsapp.salvarComprovante(req.emp, a.id, { buffer: req.file.buffer, mimeType: mime }, 'acerto_');
  db.setAcertoComprovante(req.emp, a.id, rel);
  db.addAuditLog(req.emp, req.user.nome, 'alterou', 'Acerto', 'ID: ' + a.id + ' - anexou comprovante');
  res.json({ ok: true, comprovante: rel });
});
// Comprovante de um lançamento do Acerto (próprio ou da conta a pagar que gerou a saída)
app.get('/api/acerto/:id/comprovante', (req, res) => {
  const a = db.getAcertoById(req.emp, req.params.id);
  let rel = a && a.comprovante;
  if (a && !rel && a.origem_conta_pagar) { const c = db.getContaPagarById(req.emp, a.origem_conta_pagar); rel = c && c.comprovante; }
  const abs = rel && whatsapp.comprovantePath(rel);
  if (!abs || !fs.existsSync(abs)) return res.status(404).json({ error: 'Comprovante não encontrado' });
  const ext = path.extname(abs).toLowerCase();
  res.setHeader('Content-Type', ext === '.pdf' ? 'application/pdf' : (ext === '.png' ? 'image/png' : 'image/jpeg'));
  res.setHeader('Content-Disposition', 'inline; filename="comprovante_' + a.id + ext + '"');
  res.send(fs.readFileSync(abs));
});
// Boleto recebido pelo WhatsApp (arquivo guardado junto dos comprovantes)
// Pedido de compra / OS / nota anexado à conta (WhatsApp)
app.get('/api/contas-pagar/:id/pedido', (req, res) => {
  const conta = db.getContaPagarById(req.emp, req.params.id);
  const abs = conta && whatsapp.comprovantePath(conta.pedido_arquivo);
  if (!abs || !fs.existsSync(abs)) return res.status(404).json({ error: 'Pedido não encontrado' });
  const ext = path.extname(abs).toLowerCase();
  res.setHeader('Content-Type', ext === '.pdf' ? 'application/pdf' : (ext === '.png' ? 'image/png' : 'image/jpeg'));
  res.setHeader('Content-Disposition', 'inline; filename="pedido_' + conta.id + ext + '"');
  res.send(fs.readFileSync(abs));
});
// Pedido de compra / OS / nota anexado à conta (WhatsApp)
app.get('/api/contas-pagar/:id/pedido', (req, res) => {
  const conta = db.getContaPagarById(req.emp, req.params.id);
  const abs = conta && whatsapp.comprovantePath(conta.pedido_arquivo);
  if (!abs || !fs.existsSync(abs)) return res.status(404).json({ error: 'Pedido não encontrado' });
  const ext = path.extname(abs).toLowerCase();
  res.setHeader('Content-Type', ext === '.pdf' ? 'application/pdf' : (ext === '.png' ? 'image/png' : 'image/jpeg'));
  res.setHeader('Content-Disposition', 'inline; filename="pedido_' + conta.id + ext + '"');
  res.send(fs.readFileSync(abs));
});
app.get('/api/contas-pagar/:id/boleto', (req, res) => {
  const conta = db.getContaPagarById(req.emp, req.params.id);
  const abs = conta && whatsapp.comprovantePath(conta.boleto_arquivo);
  if (!abs || !fs.existsSync(abs)) return res.status(404).json({ error: 'Boleto não encontrado' });
  const ext = path.extname(abs).toLowerCase();
  res.setHeader('Content-Type', ext === '.pdf' ? 'application/pdf' : (ext === '.png' ? 'image/png' : 'image/jpeg'));
  res.setHeader('Content-Disposition', 'inline; filename="boleto_' + conta.id + ext + '"');
  res.send(fs.readFileSync(abs));
});
app.delete('/api/contas-pagar/:id/comprovante', (req, res) => {
  const conta = db.getContaPagarById(req.emp, req.params.id);
  if (!conta) return res.status(404).json({ error: 'Conta não encontrada' });
  const abs = whatsapp.comprovantePath(conta.comprovante);
  if (abs && fs.existsSync(abs)) { try { fs.unlinkSync(abs); } catch (e) {} }
  db.updateContaPagar(req.emp, conta.id, { comprovante: '' });
  res.json({ ok: true });
});
app.delete('/api/contas-pagar/:id', (req, res) => {
  db.delContaPagar(req.emp, req.params.id);
  db.addAuditLog(req.emp, req.user.nome, 'excluiu', 'Contas a Pagar', 'ID: ' + req.params.id);
  res.json({ ok: true });
});
app.get('/api/contas-pagar/grupo/:grupo', (req, res) => {
  res.json(db.getContasPagarByGrupo(req.emp, req.params.grupo));
});
app.post('/api/contas-pagar/excluir-multi', (req, res) => {
  const ids = req.body.ids || [];
  if (!ids.length) return res.status(400).json({ error: 'Nenhum ID informado' });
  const count = db.delContasPagarMulti(req.emp, ids);
  db.addAuditLog(req.emp, req.user.nome, 'excluiu', 'Contas a Pagar', 'Excluiu ' + count + ' parcelas: ' + ids.join(', '));
  res.json({ ok: true, count });
});
app.delete('/api/contas-pagar/grupo/:grupo', (req, res) => {
  const count = db.delContasPagarGrupo(req.emp, req.params.grupo);
  db.addAuditLog(req.emp, req.user.nome, 'excluiu grupo', 'Contas a Pagar', 'Grupo: ' + req.params.grupo + ' (' + count + ' parcelas)');
  res.json({ ok: true, count });
});
// Enviar conta existente para o acerto (forçar criação)
app.post('/api/contas-pagar/:id/enviar-acerto', (req, res) => {
  const conta = db.getContaPagarById(req.emp, req.params.id);
  if (!conta) return res.json({ ok: false, error: 'Conta não encontrada' });
  if (!conta.pago_por || conta.pago_por === '' || conta.pago_por === 'A Pagar') {
    return res.json({ ok: false, error: 'Conta não está marcada como paga' });
  }
  const jaExiste = db.acertoJaExiste(req.emp, conta.id);
  if (jaExiste) return res.json({ ok: false, error: 'Já existe no acerto' });
  db.addAcerto(req.emp, {
    id: uid(), data: new Date().toISOString().split('T')[0],
    descricao: (/\(cart[aã]o\)/i.test(conta.descricao) ? 'Cartão: ' : 'Boleto: ') + conta.descricao + ' (pago por ' + conta.pago_por + ')',
    entrada: 0, saida: conta.valor, categoria: conta.categoria || 'Outros',
    fornecedor: conta.fornecedor || '',
    recorrente: conta.recorrente ? 1 : 0,
    tipo_nota: conta.tipo_nota || '',
    origem_conta_pagar: conta.id
  });
  res.json({ ok: true });
});
app.get('/api/a-chegar', (req, res) => res.json(db.getAChegar(req.emp)));
app.put('/api/contas-pagar/:id/chegou', (req, res) => {
  const conta = db.getContaPagarById(req.emp, req.params.id);
  if (conta && conta.grupo_parcela) {
    db.marcarChegou(req.emp, conta.grupo_parcela);
  } else {
    db.updateContaPagar(req.emp, req.params.id, { a_chegar: false });
  }
  res.json({ ok: true });
});
app.put('/api/contas-pagar/:id/a-chegar', (req, res) => {
  const conta = db.getContaPagarById(req.emp, req.params.id);
  if (conta && conta.grupo_parcela) {
    db.marcarAChegar(req.emp, conta.grupo_parcela);
  } else {
    db.updateContaPagar(req.emp, req.params.id, { a_chegar: true });
  }
  res.json({ ok: true });
});
app.put('/api/acerto/:id/chegou', (req, res) => {
  db.updateAcerto(req.emp, req.params.id, { a_chegar: false });
  db.addAuditLog(req.emp, req.user.nome, 'alterou', 'Acerto', 'Produto marcado como chegou - ID: ' + req.params.id);
  res.json({ ok: true });
});
app.put('/api/acerto/:id/a-chegar', (req, res) => {
  const conta = db.getAcertoById(req.emp, req.params.id);
  if (conta) {
    const novoStatus = !conta.a_chegar;
    db.updateAcerto(req.emp, req.params.id, { a_chegar: novoStatus });
    db.addAuditLog(req.emp, req.user.nome, 'alterou', 'Acerto', 'Produto ' + (novoStatus ? 'marcado como a chegar' : 'desmarcado como a chegar') + ' - ID: ' + req.params.id);
  }
  res.json({ ok: true });
});
// === DROGARIA ===
app.get('/api/drogaria', (req, res) => res.json(db.getLancamentos(req.emp, 'drogaria', req.query.mes)));
app.post('/api/drogaria', (req, res) => {
  const item = { id: uid(), origem: 'drogaria', ...req.body };
  db.addLancamento(req.emp, item);
  db.addAuditLog(req.emp, req.user.nome, 'criou', 'Drogaria', 'ID: ' + item.id + ' - ' + (item.descricao || '') + ' - R$ ' + (item.valor || 0));
  res.json({ ok: true, id: item.id });
});
app.delete('/api/drogaria/:id', (req, res) => {
  db.delLancamento(req.emp, req.params.id);
  db.addAuditLog(req.emp, req.user.nome, 'excluiu', 'Drogaria', 'ID: ' + req.params.id);
  res.json({ ok: true });
});
app.put('/api/drogaria/:id', (req, res) => {
  db.updateLancamento(req.emp, req.params.id, req.body);
  db.addAuditLog(req.emp, req.user.nome, 'alterou', 'Drogaria', 'ID: ' + req.params.id + ' - ' + JSON.stringify(req.body));
  res.json({ ok: true });
});

// === CHEQUES ===
app.get('/api/cheques', (req, res) => res.json(db.getCheques(req.emp, req.query.mes)));
app.get('/api/cheques/busca', (req, res) => res.json(db.searchCheques(req.emp, req.query.q || '')));
app.post('/api/cheques', (req, res) => {
  const b = req.body;
  const dias = b.dias || Math.max(Math.round((new Date(b.vencimento) - new Date(b.data)) / 86400000), 1);
  const item = { id: uid(), numero: b.numero || '', data: b.data, cliente: b.cliente, valor: b.valor, taxa: b.taxa, dias: dias, lucro: b.valor * b.taxa / 100 * dias / 30, bom_para: b.bom_para || '', origem_dinheiro: b.origem_dinheiro, vencimento: b.vencimento, status: b.status || 'pendente', dono_cheque: b.dono_cheque || '', juros_antecipado: b.juros_antecipado ? 1 : 0 };
  db.addCheque(req.emp, item);
  // Se saiu do caixa da empresa, Celso deve à empresa
  if (item.origem_dinheiro === 'caixa-empresa') {
    const valorDebito = item.juros_antecipado ? (item.valor - item.lucro) : item.valor;
    db.addContaDono(req.emp, { id: uid(), data: item.data, tipo: 'debito', descricao: 'Troca de cheque (caixa empresa) - ' + item.cliente, valor: valorDebito, origem_cheque: item.id });
  }
  db.addAuditLog(req.emp, req.user.nome, 'criou', 'Cheques', 'ID: ' + item.id + ' - ' + b.cliente + ' - R$ ' + b.valor);
  res.json({ ok: true, id: item.id });
});
app.delete('/api/cheques/:id', (req, res) => {
  db.delContaDonoByCheque(req.emp, req.params.id);
  db.delCheque(req.emp, req.params.id);
  db.addAuditLog(req.emp, req.user.nome, 'excluiu', 'Cheques', 'ID: ' + req.params.id);
  res.json({ ok: true });
});
app.put('/api/cheques/:id/compensar', (req, res) => {
  const cheque = db.compensarCheque(req.emp, req.params.id);
  // Ao compensar, Celso devolve o dinheiro à empresa
  if (cheque && cheque.origem_dinheiro === 'caixa-empresa') {
    db.addContaDono(req.emp, { id: uid(), data: new Date().toISOString().split('T')[0], tipo: 'credito', descricao: 'Cheque compensado - ' + cheque.cliente, valor: cheque.valor, origem_cheque: cheque.id });
  }
  res.json({ ok: true });
});
app.put('/api/cheques/:id/destino', (req, res) => { db.updateChequeDestino(req.emp, req.params.id, req.body.destino || ''); res.json({ ok: true }); });
app.put('/api/cheques/:id', (req, res) => {
  db.updateCheque(req.emp, req.params.id, req.body);
  db.addAuditLog(req.emp, req.user.nome, 'alterou', 'Cheques', 'ID: ' + req.params.id + ' - ' + JSON.stringify(req.body));
  res.json({ ok: true });
});

// === CONTA DONO ===
app.get('/api/conta-dono', (req, res) => res.json(db.getContaDono(req.emp, req.query.mes)));
app.post('/api/conta-dono', (req, res) => {
  console.log('📥 POST /api/conta-dono:', JSON.stringify(req.body));
  const b = req.body;
  const item = { id: uid(), ...b };
  db.addContaDono(req.emp, item);
  db.addAuditLog(req.emp, req.user.nome, 'criou', 'Conta Dono', 'ID: ' + item.id + ' - ' + b.descricao + ' - R$ ' + b.valor);
  res.json({ ok: true, id: item.id });
});
app.delete('/api/conta-dono/:id', (req, res) => {
  db.delContaDono(req.emp, req.params.id);
  db.addAuditLog(req.emp, req.user.nome, 'excluiu', 'Conta Dono', 'ID: ' + req.params.id);
  res.json({ ok: true });
});
app.put('/api/conta-dono/:id', (req, res) => {
  db.updateContaDono(req.emp, req.params.id, req.body);
  db.addAuditLog(req.emp, req.user.nome, 'alterou', 'Conta Dono', 'ID: ' + req.params.id + ' - ' + JSON.stringify(req.body));
  res.json({ ok: true });
});

// === COLABORADORES ===
app.get('/api/colaboradores', (req, res) => res.json(db.getColaboradores(req.emp)));
app.post('/api/colaboradores', (req, res) => {
  const b = req.body;
  const id = db.addColaborador(req.emp, b);
  db.addAuditLog(req.emp, req.user.nome, 'criou', 'Colaboradores', 'ID: '+id+' - '+b.nome);
  res.json({ ok: true, id });
});
app.put('/api/colaboradores/:id', (req, res) => {
  db.updateColaborador(req.emp, parseInt(req.params.id), req.body);
  res.json({ ok: true });
});
app.delete('/api/colaboradores/:id', (req, res) => { db.delColaborador(req.emp, parseInt(req.params.id)); res.json({ ok: true }); });

// === FOLHA DE PAGAMENTO ===
app.get('/api/folha', (req, res) => res.json(db.getFolha(req.emp, req.query.mes)));
app.post('/api/folha', (req, res) => {
  const b = req.body; b.id = uid();
  db.addFolha(req.emp, b);
  res.json({ ok: true, id: b.id });
});
app.put('/api/folha/:id', (req, res) => {
  db.updateFolha(req.emp, req.params.id, req.body);
  res.json({ ok: true });
});
app.delete('/api/folha/:id', (req, res) => {
  db.delFolha(req.emp, req.params.id);
  res.json({ ok: true });
});

// === EMPRÉSTIMOS DOS COLABORADORES ===
app.get('/api/emprestimos', (req, res) => res.json(db.getEmprestimos(req.emp)));
app.post('/api/emprestimos', (req, res) => {
  const e = { id: uid(), ...req.body };
  if (!e.colaborador_id) return res.status(400).json({ error: 'Colaborador obrigatório' });
  db.addEmprestimo(req.emp, e);
  db.addAuditLog(req.emp, req.user.nome, 'criou', 'Empréstimos', 'ID: ' + e.id + ' - ' + (e.descricao || 'Empréstimo') + ' - contrato ' + (e.contrato || '-'));
  res.json({ ok: true, id: e.id });
});
app.put('/api/emprestimos/:id', (req, res) => {
  db.updateEmprestimo(req.emp, req.params.id, req.body);
  db.addAuditLog(req.emp, req.user.nome, 'alterou', 'Empréstimos', 'ID: ' + req.params.id + ' - ' + JSON.stringify(req.body));
  res.json({ ok: true });
});
app.delete('/api/emprestimos/:id', (req, res) => {
  db.delEmprestimo(req.emp, req.params.id);
  db.addAuditLog(req.emp, req.user.nome, 'excluiu', 'Empréstimos', 'ID: ' + req.params.id);
  res.json({ ok: true });
});

// === VERBAS (catálogo da folha) ===
app.get('/api/verbas', (req, res) => res.json(db.getVerbas(req.emp)));
app.post('/api/verbas', (req, res) => {
  const v = { id: 'vb_' + uid(), nome: (req.body.nome || '').trim(), tipo: req.body.tipo === 'desconto' ? 'desconto' : 'provento' };
  if (!v.nome) return res.status(400).json({ error: 'Nome obrigatório' });
  db.addVerba(req.emp, v);
  res.json({ ok: true, id: v.id });
});
app.delete('/api/verbas/:id', (req, res) => { db.delVerba(req.emp, req.params.id); res.json({ ok: true }); });

// === FOLHA (valores por verba) ===
app.get('/api/folha-valores', (req, res) => res.json(db.getFolhaValores(req.emp, req.query.mes)));
app.put('/api/folha-valores', (req, res) => {
  const b = req.body;
  if (!b.colaborador_id || !b.mes || !b.verba_id) return res.status(400).json({ error: 'Dados incompletos' });
  db.setFolhaValor(req.emp, parseInt(b.colaborador_id), b.mes, b.verba_id, parseFloat(b.valor) || 0);
  res.json({ ok: true });
});
app.delete('/api/folha-valores/:colabId/:mes', (req, res) => {
  db.delFolhaColabMes(req.emp, parseInt(req.params.colabId), req.params.mes);
  res.json({ ok: true });
});
// === PAGAMENTO AUXILIAR (distribuição do total da folha) ===
app.get('/api/folha-aux', (req, res) => res.json(db.getFolhaAux(req.emp, req.query.mes)));
app.put('/api/folha-aux', (req, res) => {
  const b = req.body;
  if (!b.colaborador_id || !b.mes || !b.coluna) return res.status(400).json({ error: 'Dados incompletos' });
  db.setFolhaAuxValor(req.emp, parseInt(b.colaborador_id), b.mes, b.coluna, parseFloat(b.valor) || 0);
  res.json({ ok: true });
});

app.post('/api/folha-valores/copiar-mes', (req, res) => {
  const destino = req.body.mes;
  if (!destino) return res.status(400).json({ error: 'Mês obrigatório' });
  const [a, m] = destino.split('-').map(Number);
  const d = new Date(a, m - 2, 1);
  const origem = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
  const copiados = db.copiarFolhaMes(req.emp, origem, destino);
  db.addAuditLog(req.emp, req.user.nome, 'criou', 'Folha Pagamento', 'Copiou ' + copiados + ' valor(es) da folha de ' + origem + ' para ' + destino);
  res.json({ ok: true, copiados, origem });
});

// === HOLERITES ===
const { PDFParse } = require('pdf-parse');
async function pdfParse(buffer) {
  const parser = new PDFParse({ data: new Uint8Array(buffer) });
  try {
    const result = await parser.getText();
    return { text: result.text };
  } finally {
    await parser.destroy().catch(() => {});
  }
}
app.get('/api/holerites', (req, res) => res.json(db.getHolerites(req.emp, req.query.mes)));
app.post('/api/holerites/upload', upload.array('pdfs', 50), async (req, res) => {
  try {
  const mes = req.body.mes;
  if (!mes) return res.status(400).json({ error: 'Mês obrigatório' });
  const results = [];
  for (const file of (req.files || [])) {
    try {
      console.log('Parsing PDF:', file.originalname, 'size:', file.size);
      const pdf = await pdfParse(file.buffer);
      const blocks = splitHolerites(pdf.text);
      console.log('Holerites encontrados no PDF:', blocks.length);
      const seen = new Set();
      for (const block of blocks) {
        const parsed = parseHolerite(block);
        console.log('Parsed:', JSON.stringify({nome: parsed.nome, cadastro: parsed.cadastro, liquido: parsed.liquido, salario_base: parsed.salario_base}));
        if (!parsed.nome) { results.push({ ok: false, file: file.originalname, error: 'Nome não identificado em um bloco' }); continue; }
        // Holerite geralmente vem em 2 vias iguais - deduplicar
        const key = parsed.cadastro + '|' + parsed.cpf + '|' + parsed.nome;
        if (seen.has(key)) continue;
        seen.add(key);
        parsed.id = uid();
        parsed.mes = mes;
        parsed.nome_pdf = file.originalname;
        // Se já importou este colaborador neste mês, substituir
        db.run_raw(req.emp, 'DELETE FROM holerites WHERE mes=? AND UPPER(TRIM(nome))=UPPER(TRIM(?))', [mes, parsed.nome]);
        // Vincular a colaborador existente pelo nome
        const colab = db.findColaboradorByNome(req.emp, parsed.nome);
        if (colab) {
          parsed.colaborador_id = colab.id;
          // Atualizar dados cadastrais que estiverem vazios
          const upd = {};
          if (!colab.cpf && parsed.cpf) upd.cpf = parsed.cpf;
          if (!colab.cargo && parsed.cargo) upd.cargo = parsed.cargo;
          if (!colab.cbo && parsed.cbo) upd.cbo = parsed.cbo;
          if (!colab.data_admissao && parsed.data_admissao) upd.data_admissao = parsed.data_admissao;
          if (!colab.salario_base && parsed.salario_base) upd.salario_base = parsed.salario_base;
          if (!colab.cadastro && parsed.cadastro) upd.cadastro = parsed.cadastro;
          if (!colab.departamento && parsed.departamento) upd.departamento = parsed.departamento;
          if (Object.keys(upd).length) db.updateColaborador(req.emp, colab.id, upd);
        } else {
          let colabId = db.addColaborador(req.emp, {
            nome: parsed.nome, cpf: parsed.cpf, cargo: parsed.cargo,
            cbo: parsed.cbo, data_admissao: parsed.data_admissao,
            salario_base: parsed.salario_base, departamento: parsed.departamento || '',
            cadastro: parsed.cadastro, dependentes: parsed.dependentes,
            faixa: parsed.faixa, registrado: 1
          });
          if (!colabId) {
            const novo = db.findColaboradorByNome(req.emp, parsed.nome);
            colabId = novo ? novo.id : null;
          }
          parsed.colaborador_id = colabId;
        }
        db.addHolerite(req.emp, parsed);
        // Registrar/atualizar empréstimos consignados detectados no holerite
        if (parsed.emprestimos && parsed.emprestimos.length && parsed.colaborador_id) {
          for (const e of parsed.emprestimos) {
            try { db.upsertEmprestimoHolerite(req.emp, parsed.colaborador_id, e, mes); } catch (er) { console.error('Erro upsert empréstimo:', er.message); }
          }
        }
        // Atualizar o Pagamento Auxiliar (a Folha Mensal NÃO é alterada pela importação):
        // se o Salário do mês está vazio, herda o do MÊS ANTERIOR — assim o novo líquido do
        // holerite (coluna Líq. Holerite) é comparado com ele e qualquer alteração fica visível
        // para o usuário autorizar. Primeira vez (sem mês anterior), usa o próprio líquido.
        if (parsed.colaborador_id && (parsed.liquido || 0) > 0) {
          try {
            if (db.getFolhaAuxValor(req.emp, parsed.colaborador_id, mes, 'Salário') === null) {
              const [a, m] = mes.split('-').map(Number);
              const d = new Date(a, m - 2, 1);
              const mesAnterior = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
              const anterior = db.getFolhaAuxValor(req.emp, parsed.colaborador_id, mesAnterior, 'Salário');
              db.setFolhaAuxValor(req.emp, parsed.colaborador_id, mes, 'Salário', anterior !== null ? anterior : parsed.liquido);
            }
          } catch (e) { console.error('Erro atualizando pagamento auxiliar:', e.message); }
        }
        results.push({ ok: true, nome: parsed.nome, file: file.originalname });
      }
      if (!blocks.length) results.push({ ok: false, file: file.originalname, error: 'Nenhum holerite reconhecido no PDF' });
    } catch (e) {
      console.error('Erro parsing holerite:', file.originalname, e.message);
      results.push({ ok: false, file: file.originalname, error: e.message });
    }
  }
  db.addAuditLog(req.emp, req.user.nome, 'importou', 'Folha Pagamento', 'Importou ' + results.filter(r => r.ok).length + ' holerite(s)');
  res.json(results);
  } catch(globalErr) {
    console.error('Erro global upload holerites:', globalErr);
    res.status(500).json({ error: globalErr.message });
  }
});

// Divide o texto do PDF em blocos, um por holerite
function splitHolerites(text) {
  const lines = text.split('\n');
  const blocks = [];
  let cur = [];
  for (const line of lines) {
    if (/Demonstrativo de Pagamento de Sal[aá]rio/i.test(line) && cur.length) {
      blocks.push(cur.join('\n'));
      cur = [];
    }
    cur.push(line);
  }
  if (cur.length) blocks.push(cur.join('\n'));
  return blocks.filter(b => /Demonstrativo de Pagamento de Sal[aá]rio/i.test(b));
}
app.delete('/api/holerites/:id', (req, res) => {
  db.delHolerite(req.emp, req.params.id);
  res.json({ ok: true });
});

function parseVal(s) { return parseFloat((s || '0').replace(/\./g, '').replace(',', '.')) || 0; }

function parseHolerite(text) {
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
  const result = { nome: '', cpf: '', cargo: '', cbo: '', data_admissao: '', salario_base: 0,
    total_proventos: 0, total_descontos: 0, liquido: 0, fgts_mes: 0, inss: 0, irrf: 0,
    sal_cont_inss: 0, bas_calc_fgts: 0, faixa: 0, dependentes: 0, cadastro: '', departamento: '',
    proventos: [], descontos: [] };

  // CPF
  const cpfM = text.match(/CPF[:\s]*(\d{3}\.?\d{3}\.?\d{3}-?\d{2})/i);
  if (cpfM) result.cpf = cpfM[1];

  // Linha de identificação após o cabeçalho "Cadastro Nome do Funcionário CBO Empresa Local Departamento FL"
  // Ex: "53 ALESSANDRA DE MORAIS OLIVEIRA 521110 47 1 000.000.999 01"
  for (let i = 0; i < lines.length; i++) {
    if (/Cadastro\s+Nome\s+do\s+Funcion/i.test(lines[i])) {
      const identLine = lines[i + 1] || '';
      const m = identLine.match(/^(\d+)\s+(.+?)\s+(\d{6})\s+(\d+)\s+(\d+)\s+([\d.]+)\s+(\d+)\s*$/);
      if (m) {
        result.cadastro = m[1];
        result.nome = m[2].trim();
        result.cbo = m[3];
        result.departamento = m[6];
      } else {
        // Fallback: cadastro + nome até o primeiro bloco numérico
        const m2 = identLine.match(/^(\d+)\s+([A-ZÀ-Ú][A-ZÀ-Úa-zà-ú\s]+?)(?=\s+\d)/);
        if (m2) { result.cadastro = m2[1]; result.nome = m2[2].trim(); }
      }
      // Linha seguinte: "BALCONISTA Data Admissão: 01/03/2017"
      const cargoLine = lines[i + 2] || '';
      const cm = cargoLine.match(/^(.*?)\s*Data\s+Admiss[ãa]o[:\s]*(\d{2}\/\d{2}\/\d{4})/i);
      if (cm) { result.cargo = cm[1].trim(); result.data_admissao = cm[2]; }
      break;
    }
  }
  // Data admissão fallback (pode estar em outra linha)
  if (!result.data_admissao) {
    const admM = text.match(/Data\s+Admiss[ãa]o[:\s]*(\d{2}\/\d{2}\/\d{4})/i);
    if (admM) result.data_admissao = admM[1];
  }

  // Tabela de eventos (proventos/descontos)
  let inEv = false;
  for (const line of lines) {
    if (/^Ev\s+Descri/i.test(line)) { inEv = true; continue; }
    if (inEv) {
      if (/^Total\b/i.test(line)) {
        const tm = line.match(/^Total\s+([\d.,]+)(?:\s+([\d.,]+))?\s*$/i);
        if (tm) {
          result.total_proventos = parseVal(tm[1]);
          result.total_descontos = tm[2] !== undefined ? parseVal(tm[2]) : 0;
        }
        inEv = false; continue;
      }
      // Ex: "1 Horas Normais Diurnas 30 Dias 1.621,00" | "1950 INSS 7,50 % 121,57" | "890 Desconto Adiantamento Férias 1.991,14"
      const em = line.match(/^(\d+)\s+(.+?)\s+([\d.]+,\d{2})\s*$/);
      if (em) {
        let desc = em[2].trim();
        // Remove a referência do final da descrição ("30 Dias", "7,50 %", "2,00")
        desc = desc.replace(/\s+[\d.,]+\s*(Dias|%|Hrs|Hs|Horas)?\s*$/i, '').trim();
        const valor = parseVal(em[3]);
        const isDesconto = /INSS|IRRF|Desconto|Adiant|Falta|Vale|Atraso|Contribui|Pens[aã]o|Empr[eé]st|Conv[eê]nio|Farm[aá]cia/i.test(desc);
        if (isDesconto) result.descontos.push({ ev: em[1], descricao: desc, valor });
        else result.proventos.push({ ev: em[1], descricao: desc, valor });
      }
    }
  }

  // INSS destacado
  const inssItem = result.descontos.find(d => /INSS/i.test(d.descricao));
  if (inssItem) result.inss = inssItem.valor;

  // Empréstimos consignados: "Contrato: 000000105687889 | IF: 935 | 2/36 345,35"
  result.emprestimos = [];
  const reEmp = /Contrato:\s*(\d+)\s*\|\s*IF:\s*(\d+)\s*\|\s*(\d+)\/(\d+)\s*([\d.]+,\d{2})?/g;
  const vistos = new Set();
  let em;
  while ((em = reEmp.exec(text)) !== null) {
    if (vistos.has(em[1])) continue;
    vistos.add(em[1]);
    result.emprestimos.push({
      contrato: em[1], banco: 'IF ' + em[2],
      parcela_atual: parseInt(em[3]), total_parcelas: parseInt(em[4]),
      valor_parcela: em[5] ? parseVal(em[5]) : 0,
    });
  }
  if (result.emprestimos.length) {
    const evEmp = result.descontos.find(d => /Empr[eé]stimo/i.test(d.descricao));
    result.emprestimos.forEach(e => {
      if (!e.valor_parcela && evEmp) e.valor_parcela = evEmp.valor;
      if (evEmp) e.descricao = evEmp.descricao;
    });
  }

  // Total Líquido — valor vem ANTES do rótulo: "1.499,43	Total Líquido"
  let liqM = text.match(/([\d.]+,\d{2})\s*Total\s+L[ií]quido/i);
  if (!liqM) liqM = text.match(/Total\s+L[ií]quido\s*([\d.]+,\d{2})/i);
  if (liqM) result.liquido = parseVal(liqM[1]);

  // Rodapé: "Salário Base Sal Cont INSS Bas Cálc FGTS FGTS Mês Bas Cálc IRRF Faixa Dep"
  // Valores podem estar na mesma linha, na linha seguinte ou na anterior
  for (let i = 0; i < lines.length; i++) {
    if (/Sal[aá]rio\s+Base/i.test(lines[i]) && /FGTS/i.test(text.substring(text.indexOf(lines[i])))) {
      const candidates = [lines[i], lines[i + 1] || '', lines[i - 1] || '', (lines[i] + ' ' + (lines[i + 1] || ''))];
      for (const cand of candidates) {
        const nums = cand.match(/[\d.]+,\d{2}/g) || [];
        if (nums.length >= 4) {
          result.salario_base = parseVal(nums[0]);
          result.sal_cont_inss = parseVal(nums[1]);
          result.bas_calc_fgts = parseVal(nums[2]);
          result.fgts_mes = parseVal(nums[3]);
          if (nums[4] !== undefined) result.irrf = parseVal(nums[4]);
          if (nums[5] !== undefined) result.faixa = parseVal(nums[5]);
          const depM = cand.match(/(\d{1,2})\s*$/);
          if (depM && !cand.trim().endsWith(nums[nums.length-1])) result.dependentes = parseInt(depM[1]);
          break;
        }
      }
      if (result.salario_base) break;
    }
  }

  return result;
}

// === NF-e (NOTAS EMITIDAS CONTRA O CNPJ) ===
const nfe = require('./nfe');
const whatsapp = require('./whatsapp');
const grok = require('./grok');
app.get('/api/nfe/config', adminOnly, (req, res) => {
  const cfg = nfe.getNfeConfig(req.emp);
  const cert = cfg.temCert ? nfe.certInfo(req.emp) : {};
  res.json({ cnpj: cfg.cnpj, uf: cfg.uf, auto: cfg.auto, temCert: cfg.temCert, temSenha: !!cfg.senha, ultNSU: cfg.ultNSU, ultimaConsulta: cfg.ultimaConsulta, ultimoErro: cfg.ultimoErro, proxConsulta: cfg.proxConsulta,
    certNome: cert.nome || '', certCnpj: cert.cnpj || '', certValidoAte: cert.validoAte || '', certErro: cert.erro || '' });
});
app.post('/api/nfe/config', adminOnly, upload.single('pfx'), (req, res) => {
  try {
    const atual = nfe.getNfeConfig(req.emp);
    const senha = req.body.senha || atual.senha;
    let cnpj = req.body.cnpj !== undefined ? (req.body.cnpj || '').replace(/\D/g, '') : atual.cnpj;
    // Confere certificado + senha antes de gravar qualquer coisa
    let buf = req.file ? req.file.buffer : null;
    if (!buf && atual.temCert) { try { buf = fs.readFileSync(nfe.certPath(req.emp)); } catch (e) {} }
    if (buf && (req.file || req.body.senha)) {
      const info = nfe.lerCertificado(buf, senha);
      if (info.erro) return res.status(400).json({ error: info.erro });
      if (info.cnpj) {
        if (!cnpj || cnpj.length !== 14) cnpj = info.cnpj;
        else if (info.cnpj.slice(0, 8) !== cnpj.slice(0, 8)) return res.status(400).json({ error: 'Este certificado é do CNPJ ' + info.cnpj + ' (' + info.nome + '), diferente do CNPJ informado ' + cnpj + '.' });
      }
    } else if (buf && cnpj && cnpj.length !== 14) {
      const info = nfe.lerCertificado(buf, senha);
      if (info.cnpj) cnpj = info.cnpj;
    }
    if (cnpj && cnpj.length !== 14) return res.status(400).json({ error: 'CNPJ deve ter 14 dígitos (informado: ' + cnpj.length + ').' });
    if (req.file) fs.writeFileSync(nfe.certPath(req.emp), req.file.buffer);
    if (req.body.senha) db.updateConfig(req.emp, 'nfe_senha', req.body.senha);
    if (cnpj !== atual.cnpj) db.updateConfig(req.emp, 'nfe_cnpj', cnpj);
    // Certificado/CNPJ novo: limpa erro e espera antigos para a próxima consulta automática tentar já
    if (req.file || cnpj !== atual.cnpj) { db.updateConfig(req.emp, 'nfe_ultimo_erro', ''); db.updateConfig(req.emp, 'nfe_prox_consulta', ''); }
    if (req.body.uf) db.updateConfig(req.emp, 'nfe_uf', req.body.uf);
    if (req.body.auto !== undefined) db.updateConfig(req.emp, 'nfe_auto', req.body.auto === '1' || req.body.auto === true || req.body.auto === 'true' ? '1' : '0');
    db.addAuditLog(req.emp, req.user.nome, 'alterou', 'Notas CNPJ', 'Atualizou configuração NF-e' + (req.file ? ' (novo certificado)' : ''));
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});
app.post('/api/nfe/consultar', async (req, res) => {
  try {
    const r = await nfe.consultarNotas(req.emp);
    res.json(r);
  } catch (e) { res.status(500).json({ error: e.message }); }
});
app.get('/api/notas-recebidas', (req, res) => res.json(db.getNotasRecebidas(req.emp)));
app.put('/api/notas-recebidas/:id', (req, res) => {
  const allowed = {};
  if (req.body.status) allowed.status = req.body.status;
  db.updateNotaRecebida(req.emp, req.params.id, allowed);
  res.json({ ok: true });
});
app.get('/api/notas-recebidas/:id/xml', (req, res) => {
  const nota = db.getNotaRecebidaById(req.emp, req.params.id);
  if (!nota || !nota.xml) return res.status(404).json({ error: 'XML não disponível' });
  res.setHeader('Content-Type', 'application/xml');
  res.setHeader('Content-Disposition', 'attachment; filename="NFe' + nota.chave + '.xml"');
  res.send(nota.xml);
});
// Contas parecidas com a nota (aviso de duplicidade)
app.get('/api/notas-recebidas/:id/similares', (req, res) => {
  const nota = db.getNotaRecebidaById(req.emp, req.params.id);
  if (!nota) return res.status(404).json({ error: 'Nota não encontrada' });
  let dups = [];
  try { dups = JSON.parse(nota.duplicatas_json || '[]'); } catch (e) {}
  if (!dups.length) dups = [{ vencimento: nota.data_emissao, valor: nota.valor }];
  const similares = [];
  const vistos = new Set();
  for (const d of dups) {
    for (const c of db.findContasSimilares(req.emp, d.vencimento, d.valor, nota.emitente)) {
      if (!vistos.has(c.id)) { vistos.add(c.id); similares.push(c); }
    }
  }
  res.json(similares);
});
// Aprovar várias notas de uma vez (usa as parcelas do XML)
app.post('/api/notas-recebidas/aprovar-multi', (req, res) => {
  const ids = req.body.ids || [];
  let aprovadas = 0, semXml = 0, duplicadas = 0;
  for (const id of ids) {
    const nota = db.getNotaRecebidaById(req.emp, id);
    if (!nota || nota.status !== 'nova') continue;
    if (nota.tipo !== 'completa') { semXml++; continue; }
    let dups = [];
    try { dups = JSON.parse(nota.duplicatas_json || '[]'); } catch (e) {}
    if (!dups.length) dups = [{ vencimento: nota.data_emissao, valor: nota.valor }];
    // Pular se já existe conta parecida (possível duplicidade)
    let temSimilar = false;
    for (const d of dups) { if (db.findContasSimilares(req.emp, d.vencimento, d.valor, nota.emitente).length) { temSimilar = true; break; } }
    if (temSimilar) { duplicadas++; continue; }
    const grupo = dups.length > 1 ? 'grp_nfe_' + nota.id : '';
    const descBase = (nota.emitente || 'Nota') + (nota.numero ? ' NF ' + nota.numero : '');
    const temBoleto = /Boleto|Duplicata/i.test(nota.forma_pagamento || '');
    dups.forEach((d, i) => {
      db.addContaPagar(req.emp, {
        id: uid(), vencimento: d.vencimento || nota.data_emissao, valor: d.valor,
        descricao: descBase + (dups.length > 1 ? ' ' + (i + 1) + '/' + dups.length : ''),
        categoria: 'Fornecedor', fornecedor: nota.emitente, recorrente: false, tipo_nota: 'D',
        boleto_chegou: temBoleto, a_chegar: false, grupo_parcela: grupo,
      });
    });
    // Lançar automaticamente como nota de entrada no Controle Fiscal
    db.addFiscal(req.emp, {
      id: uid(), data: nota.data_emissao || new Date().toISOString().split('T')[0],
      nota_entrada: nota.valor || 0, nota_saida: 0,
      observacao: 'NF-e ' + (nota.numero || '') + ' - ' + nota.emitente,
    });
    db.updateNotaRecebida(req.emp, id, { status: 'lancada' });
    aprovadas++;
  }
  if (aprovadas) db.addAuditLog(req.emp, req.user.nome, 'criou', 'Contas a Pagar', 'Aprovou ' + aprovadas + ' nota(s) NF-e em lote (D, nota entrada fiscal)');
  res.json({ ok: true, aprovadas, semXml, duplicadas });
});
// Ignorar/restaurar várias
app.put('/api/notas-recebidas-multi', (req, res) => {
  const ids = req.body.ids || [];
  const status = req.body.status === 'nova' ? 'nova' : 'ignorada';
  for (const id of ids) db.updateNotaRecebida(req.emp, id, { status });
  res.json({ ok: true, count: ids.length });
});

// === TRANSPARÊNCIA MUNICIPAL (PNCP + portal da cidade) ===
const transparencia = require('./transparencia');
app.get('/api/transparencia/config', (req, res) => res.json(transparencia.getCfgTransp(req.emp)));
app.put('/api/transparencia/config', adminOnly, (req, res) => {
  const b = req.body || {};
  const cfg = {
    municipio: (b.municipio || '').trim(),
    ibge: (b.ibge || '').replace(/\D/g, ''),
    cnpj_orgao: (b.cnpj_orgao || '').replace(/\D/g, ''),
    codigo: (b.codigo || '').trim(),
    entidade: (b.entidade || '1').trim(),
    exercicio: (b.exercicio || String(new Date().getFullYear())).trim(),
  };
  db.updateConfig(req.emp, 'transp_portal', JSON.stringify(cfg));
  db.addAuditLog(req.emp, req.user.nome, 'alterou', 'Transparência', 'Configurou município ' + cfg.municipio);
  res.json({ ok: true, cfg });
});
app.get('/api/transparencia/analise', async (req, res) => {
  try { res.json(await transparencia.analisarMunicipio(req.emp, parseInt(req.query.meses) || 12)); }
  catch (e) { res.status(500).json({ error: e.message }); }
});
app.get('/api/transparencia/servidores', async (req, res) => {
  try { res.json(await transparencia.listarServidores(req.emp, req.query)); }
  catch (e) { res.status(500).json({ error: e.message }); }
});
app.get('/api/transparencia/servidor/:matricula', async (req, res) => {
  try { res.json(await transparencia.fichaServidor(req.emp, req.params.matricula, req.query.exercicio)); }
  catch (e) { res.status(500).json({ error: e.message }); }
});
app.get('/api/transparencia/sem-contrato', async (req, res) => {
  try { res.json(await transparencia.semContrato(req.emp, req.query.exercicio, parseInt(req.query.meses) || 24)); }
  catch (e) { res.status(500).json({ error: e.message }); }
});
app.get('/api/transparencia/resumo-fornecedor', async (req, res) => {
  try { res.json(await transparencia.resumoFornecedor(req.emp, req.query.doc, req.query.exercicio)); }
  catch (e) { res.status(500).json({ error: e.message }); }
});
app.get('/api/transparencia/produtos-fornecedor', async (req, res) => {
  try { res.json(await transparencia.produtosFornecedor(req.emp, req.query.doc, parseInt(req.query.meses) || 24)); }
  catch (e) { res.status(500).json({ error: e.message }); }
});
app.get('/api/transparencia/itens-fornecedor', async (req, res) => {
  try { res.json(await transparencia.itensPorFornecedor(req.emp, req.query.doc, parseInt(req.query.meses) || 24)); }
  catch (e) { res.status(500).json({ error: e.message }); }
});
app.get('/api/transparencia/comparar-precos', async (req, res) => {
  try { res.json(await transparencia.compararPrecos(req.emp, req.query.termo, parseInt(req.query.meses) || 24)); }
  catch (e) { res.status(500).json({ error: e.message }); }
});
app.get('/api/transparencia/dispensas', async (req, res) => {
  try { res.json(await transparencia.analiseDispensas(req.emp, req.query.exercicio, parseInt(req.query.meses) || 36)); }
  catch (e) { res.status(500).json({ error: e.message }); }
});
app.get('/api/transparencia/pagamentos', async (req, res) => {
  try { res.json(await transparencia.pagamentosDetalhados(req.emp, req.query.exercicio, req.query.doc)); }
  catch (e) { res.status(500).json({ error: e.message }); }
});
app.get('/api/transparencia/cargos', async (req, res) => {
  try { res.json(await transparencia.padraoRemuneratorio(req.emp)); }
  catch (e) { res.status(500).json({ error: e.message }); }
});

// === CONSULTA PÚBLICA DE CNPJ (dados abertos da Receita) ===
const cnpjConsulta = require('./cnpj');
app.get('/api/cnpj/:cnpj', async (req, res) => {
  try { res.json(await cnpjConsulta.consultarCnpj(req.params.cnpj)); }
  catch (e) { res.status(500).json({ error: e.message }); }
});

// === FORNECEDORES (CADASTRO COMPLETO) ===
app.get('/api/fornecedores-cad', (req, res) => res.json(db.getFornecedoresCad(req.emp)));
app.post('/api/fornecedores-cad', (req, res) => {
  const f = { id: uid(), ...req.body, origem: 'manual' };
  db.addFornecedorCad(req.emp, f);
  db.addAuditLog(req.emp, req.user.nome, 'criou', 'Fornecedores', 'ID: ' + f.id + ' - ' + (f.razao || f.fantasia));
  res.json({ ok: true, id: f.id });
});
app.put('/api/fornecedores-cad/:id', (req, res) => {
  db.updateFornecedorCad(req.emp, req.params.id, req.body);
  res.json({ ok: true });
});
app.delete('/api/fornecedores-cad/:id', (req, res) => {
  db.delFornecedorCad(req.emp, req.params.id);
  res.json({ ok: true });
});

// === BOLETO (bipe + importar PDF) ===
const boleto = require('./boleto');
app.post('/api/boleto/analisar', (req, res) => {
  const dec = boleto.decodeLinhaDigitavel(req.body.linha || '');
  if (!dec.valido && !dec.valor) return res.status(400).json({ error: 'Código não reconhecido. Confira se bipou/colou a linha completa do boleto.' });
  const enr = boleto.enriquecer(req.emp, { valor: dec.valor, vencimento: dec.vencimento, cnpj: '', beneficiario: '', linha: dec.linha, banco: dec.banco, tipo: dec.tipo });
  res.json(enr);
});
app.post('/api/boleto/importar-pdf', upload.single('pdf'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Nenhum arquivo enviado' });
    let lista = [];
    let viaIA = false;
    // 1) Leitura por texto (PDFs normais): rápida e gratuita
    if (req.file.mimetype === 'application/pdf') {
      try {
        const pdf = await pdfParse(req.file.buffer);
        lista = boleto.parseBoletosPdf(pdf.text);
      } catch (e) { /* PDF ilegível por texto — tenta IA abaixo */ }
    }
    // 2) Fallback com IA (PDF escaneado/imagem ou foto do boleto)
    if (!lista.length) {
      const r = await pedidosIA.lerBoletos(req.file.buffer, req.file.mimetype, req.emp);
      if (r.error) return res.status(422).json({ error: 'Não consegui ler por texto e a IA também não conseguiu: ' + r.error });
      if (!r.boletos.length) return res.status(422).json({ error: 'A IA não encontrou boletos neste arquivo. Tente uma imagem mais nítida.' });
      lista = r.boletos;
      viaIA = true;
    }
    const boletos = lista.map(d => boleto.enriquecer(req.emp, d));
    // Compatibilidade: mantém os campos do primeiro boleto na raiz da resposta
    res.json({ ...boletos[0], boletos, total: boletos.length, via_ia: viaIA });
  } catch (e) {
    console.error('Erro importar boleto PDF:', e.message);
    res.status(500).json({ error: e.message });
  }
});

// === DOCUMENTOS DA EMPRESA (arquivo morto) ===
const fsDocs = require('fs');
const pathDocs = require('path');
function docsDir(slug) {
  const d = pathDocs.join(db.getDataDir(), 'documentos', slug);
  if (!fsDocs.existsSync(d)) fsDocs.mkdirSync(d, { recursive: true });
  return d;
}
app.get('/api/documentos', (req, res) => res.json(db.getDocumentos(req.emp)));
app.post('/api/documentos', upload.single('arquivo'), (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Nenhum arquivo enviado' });
    const descricao = (req.body.descricao || '').trim();
    if (!descricao) return res.status(400).json({ error: 'Informe a descrição do documento' });
    const id = uid();
    fsDocs.writeFileSync(pathDocs.join(docsDir(req.emp), id), req.file.buffer);
    db.addDocumento(req.emp, { id, descricao, nome_arquivo: req.file.originalname, mime: req.file.mimetype || '', tamanho: req.file.size || 0 });
    db.addAuditLog(req.emp, req.user.nome, 'criou', 'Documentos', descricao + ' (' + req.file.originalname + ')');
    res.json({ ok: true, id });
  } catch (e) {
    console.error('Erro ao arquivar documento:', e.message);
    res.status(500).json({ error: e.message });
  }
});
app.get('/api/documentos/:id/download', (req, res) => {
  const doc = db.getDocumento(req.emp, req.params.id);
  if (!doc) return res.status(404).json({ error: 'Documento não encontrado' });
  const file = pathDocs.join(docsDir(req.emp), doc.id);
  if (!fsDocs.existsSync(file)) return res.status(404).json({ error: 'Arquivo não encontrado no servidor' });
  res.setHeader('Content-Type', doc.mime || 'application/octet-stream');
  res.setHeader('Content-Disposition', 'attachment; filename="' + encodeURIComponent(doc.nome_arquivo) + '"');
  res.send(fsDocs.readFileSync(file));
});
app.put('/api/documentos/:id', (req, res) => {
  const descricao = (req.body.descricao || '').trim();
  if (!descricao) return res.status(400).json({ error: 'Descrição não pode ficar vazia' });
  db.updateDocumento(req.emp, req.params.id, descricao);
  db.addAuditLog(req.emp, req.user.nome, 'alterou', 'Documentos', 'ID: ' + req.params.id + ' - ' + descricao);
  res.json({ ok: true });
});
app.delete('/api/documentos/:id', (req, res) => {
  const doc = db.getDocumento(req.emp, req.params.id);
  if (doc) {
    const file = pathDocs.join(docsDir(req.emp), doc.id);
    try { if (fsDocs.existsSync(file)) fsDocs.unlinkSync(file); } catch (e) {}
  }
  db.delDocumento(req.emp, req.params.id);
  db.addAuditLog(req.emp, req.user.nome, 'excluiu', 'Documentos', doc ? doc.descricao + ' (' + doc.nome_arquivo + ')' : 'ID: ' + req.params.id);
  res.json({ ok: true });
});

// === ANÁLISE FISCAL DE COMPRAS ===
const fiscal = require('./fiscal');
app.get('/api/analise-fiscal/fornecedor/:cnpj', (req, res) => {
  try {
    const p = fiscal.perfilFornecedor(req.emp, req.params.cnpj);
    if (!p) return res.status(404).json({ error: 'Fornecedor sem histórico de notas com XML' });
    res.json(p);
  } catch (e) { res.status(500).json({ error: e.message }); }
});
app.get('/api/analise-fiscal/fornecedores', (req, res) => {
  try { res.json(fiscal.listarPerfis(req.emp)); } catch (e) { res.status(500).json({ error: e.message }); }
});
app.get('/api/analise-fiscal/alertas', (req, res) => {
  try {
    const mes = req.query.mes || new Date().toISOString().substring(0, 7);
    res.json(fiscal.alertasMes(req.emp, mes));
  } catch (e) { res.status(500).json({ error: e.message }); }
});
app.post('/api/analise-fiscal/reprocessar', (req, res) => {
  try {
    const r = fiscal.reprocessarTudo(req.emp);
    db.addAuditLog(req.emp, req.user.nome, 'reprocessou', 'Análise Fiscal', r.notas + ' notas, ' + r.itens + ' itens');
    res.json({ ok: true, ...r });
  } catch (e) { res.status(500).json({ error: e.message }); }
});
app.get('/api/pedidos/:id/analise', (req, res) => {
  try {
    const pedido = db.getPedido(req.emp, req.params.id);
    if (!pedido) return res.status(404).json({ error: 'Pedido não encontrado' });
    res.json(fiscal.analisarPedido(req.emp, pedido));
  } catch (e) { console.error('Erro análise fiscal:', e.message); res.status(500).json({ error: e.message }); }
});

// === PEDIDOS (aguardando faturamento) ===
const pedidosIA = require('./pedidos');
function pedidosDir(slug) {
  const d = pathDocs.join(db.getDataDir(), 'pedidos', slug);
  if (!fsDocs.existsSync(d)) fsDocs.mkdirSync(d, { recursive: true });
  return d;
}
app.get('/api/pedidos', (req, res) => res.json(db.getPedidos(req.emp)));
app.post('/api/pedidos/importar', upload.single('arquivo'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Nenhum arquivo enviado' });
    const r = await pedidosIA.lerPedido(req.file.buffer, req.file.mimetype, req.emp);
    if (r.error) return res.status(422).json(r);
    // guarda o arquivo temporariamente junto com um id de preview
    const previewId = uid();
    fsDocs.writeFileSync(pathDocs.join(pedidosDir(req.emp), 'tmp_' + previewId), req.file.buffer);
    res.json({ ...r, previewId, arquivo: req.file.originalname, mime: req.file.mimetype });
  } catch (e) {
    console.error('Erro importar pedido:', e.message);
    res.status(500).json({ error: e.message });
  }
});
app.post('/api/pedidos', (req, res) => {
  const b = req.body;
  const id = uid();
  const item = {
    id, data: b.data || '', numero: b.numero || '', fornecedor: (b.fornecedor || '').trim(),
    descricao: (b.descricao || '').trim(), valor: parseFloat(b.valor) || 0,
    itens: b.itens || [], observacoes: (b.observacoes || '').trim(),
    arquivo: b.arquivo || '', mime: b.mime || '',
    forma_pagamento: ['cheque', 'boleto'].includes(b.forma_pagamento) ? b.forma_pagamento : '',
  };
  if (!item.fornecedor && !item.descricao) return res.status(400).json({ error: 'Informe pelo menos o fornecedor ou a descrição' });
  // move o arquivo temporário do preview para o definitivo
  if (b.previewId) {
    const tmp = pathDocs.join(pedidosDir(req.emp), 'tmp_' + b.previewId);
    if (fsDocs.existsSync(tmp)) fsDocs.renameSync(tmp, pathDocs.join(pedidosDir(req.emp), id));
  }
  db.addPedido(req.emp, item);
  db.addAuditLog(req.emp, req.user.nome, 'criou', 'Pedidos', item.fornecedor + ' - ' + item.valor);
  res.json({ ok: true, id });
});
app.put('/api/pedidos/:id', (req, res) => {
  if (req.body.forma_pagamento !== undefined && !['cheque', 'boleto', ''].includes(req.body.forma_pagamento)) req.body.forma_pagamento = '';
  db.updatePedido(req.emp, req.params.id, req.body);
  db.addAuditLog(req.emp, req.user.nome, 'alterou', 'Pedidos', 'ID: ' + req.params.id + ' - ' + JSON.stringify(req.body));
  res.json({ ok: true });
});
app.put('/api/pedidos/:id/faturar', (req, res) => {
  const p = db.getPedido(req.emp, req.params.id);
  if (!p) return res.status(404).json({ error: 'Pedido não encontrado' });
  const data = req.body.data || new Date().toISOString().split('T')[0];
  db.faturarPedido(req.emp, req.params.id, data);
  db.addAuditLog(req.emp, req.user.nome, 'faturou', 'Pedidos', p.fornecedor + ' - ' + p.valor);
  res.json({ ok: true });
});
app.put('/api/pedidos/:id/desfaturar', (req, res) => {
  db.desfaturarPedido(req.emp, req.params.id);
  res.json({ ok: true });
});
app.get('/api/pedidos/:id/arquivo', (req, res) => {
  const p = db.getPedido(req.emp, req.params.id);
  if (!p || !p.arquivo) return res.status(404).json({ error: 'Arquivo não encontrado' });
  const file = pathDocs.join(pedidosDir(req.emp), p.id);
  if (!fsDocs.existsSync(file)) return res.status(404).json({ error: 'Arquivo não encontrado no servidor' });
  res.setHeader('Content-Type', p.mime || 'application/octet-stream');
  res.setHeader('Content-Disposition', 'attachment; filename="' + encodeURIComponent(p.arquivo) + '"');
  res.send(fsDocs.readFileSync(file));
});
app.delete('/api/pedidos/:id', (req, res) => {
  const p = db.getPedido(req.emp, req.params.id);
  if (p) { try { const f = pathDocs.join(pedidosDir(req.emp), p.id); if (fsDocs.existsSync(f)) fsDocs.unlinkSync(f); } catch (e) {} }
  db.delPedido(req.emp, req.params.id);
  db.addAuditLog(req.emp, req.user.nome, 'excluiu', 'Pedidos', p ? p.fornecedor + ' - ' + p.valor : 'ID: ' + req.params.id);
  res.json({ ok: true });
});

// === FECHAMENTOS DE FRETE (TRANSPORTES) ===
const fechamento = require('./fechamento');
app.get('/api/fechamentos', (req, res) => res.json(db.getFechamentos(req.emp)));
app.post('/api/fechamentos/importar-pdf', upload.single('pdf'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Nenhum PDF enviado' });
    const r = await fechamento.parseFechamentoPdf(req.file.buffer);
    if (r.error) return res.status(422).json(r);
    const jaExiste = r.conjunto && r.mes ? db.getFechamentoByConjuntoMes(req.emp, r.conjunto, r.mes) : null;
    res.json({ ...r, arquivo: req.file.originalname, jaImportado: !!jaExiste });
  } catch (e) {
    console.error('Erro importar fechamento PDF:', e.message);
    res.status(500).json({ error: e.message });
  }
});
app.post('/api/fechamentos', (req, res) => {
  const b = req.body;
  if (!b.mes || !b.conjunto) return res.status(400).json({ error: 'Mês e conjunto são obrigatórios' });
  if (db.getFechamentoByConjuntoMes(req.emp, b.conjunto, b.mes)) {
    return res.status(400).json({ error: 'Fechamento do conjunto ' + b.conjunto + ' no mês ' + b.mes + ' já foi importado' });
  }
  const item = { id: uid(), mes: b.mes, conjunto: b.conjunto, bruto: b.bruto || 0, liquido: b.liquido || 0, viagens: b.viagens || [], despesas: b.despesas || [], arquivo: b.arquivo || '' };
  db.addFechamento(req.emp, item);
  db.addAuditLog(req.emp, req.user.nome, 'criou', 'Fechamentos', 'Conjunto ' + item.conjunto + ' mês ' + item.mes + ' - Líquido: ' + item.liquido);
  res.json({ ok: true, id: item.id });
});
app.put('/api/fechamentos/:id/receber', (req, res) => {
  const f = db.getFechamento(req.emp, req.params.id);
  if (!f) return res.status(404).json({ error: 'Fechamento não encontrado' });
  if (f.status === 'recebido') return res.status(400).json({ error: 'Este fechamento já foi marcado como recebido' });
  const data = req.body.data || new Date().toISOString().split('T')[0];
  const mesBr = f.mes.split('-')[1] + '/' + f.mes.split('-')[0];
  db.receberFechamento(req.emp, req.params.id, data);
  const acertoItem = {
    id: uid(), data, descricao: 'Fechamento frete ' + f.conjunto + ' (' + mesBr + ')',
    entrada: f.liquido, saida: 0, categoria: 'Frete', tipo_nota: '',
  };
  db.addAcerto(req.emp, acertoItem);
  db.addAuditLog(req.emp, req.user.nome, 'recebeu', 'Fechamentos', 'Conjunto ' + f.conjunto + ' mês ' + f.mes + ' - Entrada no acerto: ' + f.liquido);
  res.json({ ok: true, acertoId: acertoItem.id });
});
app.delete('/api/fechamentos/:id', (req, res) => {
  const f = db.getFechamento(req.emp, req.params.id);
  db.delFechamento(req.emp, req.params.id);
  db.addAuditLog(req.emp, req.user.nome, 'excluiu', 'Fechamentos', f ? 'Conjunto ' + f.conjunto + ' mês ' + f.mes : 'ID: ' + req.params.id);
  res.json({ ok: true });
});

// === LICITAÇÕES (PNCP) ===
const licitacoes = require('./licitacoes');
app.get('/api/licitacoes', (req, res) => res.json(db.getLicitacoes(req.emp)));
app.put('/api/licitacoes/:id', (req, res) => {
  db.updateLicitacao(req.emp, req.params.id, { status: req.body.status });
  res.json({ ok: true });
});
app.put('/api/licitacoes-multi', (req, res) => {
  const ids = req.body.ids || [];
  const status = ['nova', 'vista', 'ignorada'].includes(req.body.status) ? req.body.status : 'vista';
  for (const id of ids) db.updateLicitacao(req.emp, id, { status });
  res.json({ ok: true, count: ids.length });
});
app.post('/api/licitacoes/consultar', async (req, res) => {
  try { res.json(await licitacoes.consultarLicitacoes(req.emp)); }
  catch (e) { res.status(500).json({ error: e.message }); }
});
// Análise do edital (varinha mágica)
app.post('/api/licitacoes/:id/analisar', async (req, res) => {
  try {
    const lic = db.getLicitacaoById(req.emp, req.params.id);
    if (!lic) return res.status(404).json({ error: 'Licitação não encontrada' });
    const r = await licitacoes.analisarEdital(req.emp, lic, !!(req.body && req.body.force));
    if (r.ok) db.addAuditLog(req.emp, req.user.nome, 'criou', 'Licitações', 'Analisou edital de ' + lic.municipio + ': ' + (lic.objeto || '').substring(0, 80));
    res.json(r);
  } catch (e) { res.status(500).json({ error: e.message }); }
});
app.get('/api/licitacoes/:id/analise', (req, res) => {
  const lic = db.getLicitacaoById(req.emp, req.params.id);
  if (!lic) return res.status(404).json({ error: 'Licitação não encontrada' });
  let analise = null;
  try { analise = JSON.parse(lic.analise_json || 'null'); } catch (e) {}
  res.json({ analise, docs: db.getLicitDocs(req.emp, req.params.id) });
});
app.post('/api/licitacoes/:id/docs', (req, res) => {
  const documento = (req.body.documento || '').trim();
  if (!documento) return res.status(400).json({ error: 'Documento vazio' });
  const d = { id: uid(), licitacao_id: req.params.id, documento, origem: 'manual', ordem: 99 };
  db.addLicitDoc(req.emp, d);
  res.json({ ok: true, id: d.id });
});
app.put('/api/licitacoes/docs/:docId', (req, res) => {
  db.updateLicitDoc(req.emp, req.params.docId, req.body.pronto ? 1 : 0);
  res.json({ ok: true });
});
app.delete('/api/licitacoes/docs/:docId', (req, res) => {
  db.delLicitDoc(req.emp, req.params.docId);
  res.json({ ok: true });
});

app.get('/api/licitacoes/cidades', (req, res) => res.json(licitacoes.getCidades(req.emp)));
app.post('/api/licitacoes/cidades', async (req, res) => {
  try {
    const { nome, uf, ibge } = req.body;
    if (!nome || !uf) return res.status(400).json({ error: 'Informe cidade e UF' });
    // Se o navegador já mandou o código IBGE (resolvido pela lista oficial), usa direto
    const cidade = (ibge && /^\d{7}$/.test(String(ibge)))
      ? { nome, uf: uf.toUpperCase(), ibge: String(ibge) }
      : await licitacoes.resolverIbge(nome, uf);
    const lista = licitacoes.getCidades(req.emp);
    if (lista.some(c => c.ibge === cidade.ibge)) return res.status(409).json({ error: 'Cidade já monitorada' });
    lista.push(cidade);
    db.updateConfig(req.emp, 'licit_cidades', JSON.stringify(lista));
    db.addAuditLog(req.emp, req.user.nome, 'criou', 'Licitações', 'Monitorando ' + cidade.nome + '/' + cidade.uf + ' (IBGE ' + cidade.ibge + ')');
    res.json({ ok: true, cidade });
  } catch (e) { res.status(500).json({ error: e.message }); }
});
app.delete('/api/licitacoes/cidades/:ibge', (req, res) => {
  const lista = licitacoes.getCidades(req.emp).filter(c => c.ibge !== req.params.ibge);
  db.updateConfig(req.emp, 'licit_cidades', JSON.stringify(lista));
  res.json({ ok: true });
});

// === ALERTAS (dashboard) ===
app.get('/api/alertas', (req, res) => {
  const hoje = new Date();
  const amanha = new Date(hoje.getTime() + 86400000);
  const f = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const notasNovas = db.getNotasRecebidas(req.emp).filter(n => n.status === 'nova').length;
  const licitacoesNovas = db.getLicitacoes(req.emp).filter(l => l.status === 'nova').length;
  const vencendo = db.getContasVencendo(req.emp, f(hoje), f(amanha));
  const hojeStr = f(hoje);
  res.json({
    notasNovas,
    licitacoesNovas,
    boletosHoje: vencendo.filter(c => c.vencimento === hojeStr),
    boletosAmanha: vencendo.filter(c => c.vencimento !== hojeStr),
  });
});

// === TELEGRAM ===
const telegram = require('./telegram');
// === WHATSAPP (global, só admin) ===
app.get('/api/whatsapp/status', adminOnly, (req, res) => res.json(Object.assign(whatsapp.status(), { empresas: db.getEmpresas() })));
app.post('/api/whatsapp/conectar', adminOnly, async (req, res) => {
  whatsapp.salvarConfig({ ativo: true });
  whatsapp.conectar().catch(() => {});
  setTimeout(() => res.json(whatsapp.status()), 1500);
});
app.post('/api/whatsapp/desconectar', adminOnly, async (req, res) => {
  await whatsapp.desconectar(!!req.body.apagarSessao);
  res.json(whatsapp.status());
});
app.post('/api/whatsapp/grupos', adminOnly, async (req, res) => { await whatsapp.atualizarGrupos(); res.json(whatsapp.status()); });
app.post('/api/whatsapp/config', adminOnly, (req, res) => {
  const b = req.body || {};
  const novo = {};
  if (b.grupos && typeof b.grupos === 'object') novo.grupos = b.grupos;
  if (Array.isArray(b.autorizados)) novo.autorizados = b.autorizados.map(a => ({ numero: String(a.numero || '').replace(/\D/g, ''), nome: String(a.nome || '').trim() })).filter(a => a.numero);
  if (b.empresa_padrao !== undefined) novo.empresa_padrao = String(b.empresa_padrao || '');
  if (b.grupos_padrao && typeof b.grupos_padrao === 'object') {
    novo.grupos_padrao = {};
    for (const [jid, p] of Object.entries(b.grupos_padrao)) {
      const tn = p && (p.tipo_nota === 'D' || p.tipo_nota === 'F') ? p.tipo_nota : '';
      const pp = p && p.pago_por ? String(p.pago_por).trim() : '';
      if (tn || pp) novo.grupos_padrao[jid] = { tipo_nota: tn, pago_por: pp };
    }
  }
  if (b.resumo_diario !== undefined) novo.resumo_diario = !!b.resumo_diario;
  if (b.alertas_ia !== undefined) novo.alertas_ia = !!b.alertas_ia;
  if (b.resumo_mensal_ia !== undefined) novo.resumo_mensal_ia = !!b.resumo_mensal_ia;
  if (b.apelidos && typeof b.apelidos === 'object') {
    novo.apelidos = {};
    for (const [slug, lista] of Object.entries(b.apelidos)) if (Array.isArray(lista)) novo.apelidos[String(slug)] = lista.map(x => String(x).trim()).filter(Boolean).slice(0, 50);
  }
  if (b.grok_model !== undefined) novo.grok_model = String(b.grok_model || '').trim();
  if (b.grok_api_key) novo.grok_api_key = String(b.grok_api_key).trim();
  if (b.nvidia_model !== undefined) novo.nvidia_model = String(b.nvidia_model || '').trim();
  if (b.nvidia_api_key) novo.nvidia_api_key = String(b.nvidia_api_key).trim();
  whatsapp.salvarConfig(novo);
  db.addAuditLog(req.emp, req.user.nome, 'alterou', 'WhatsApp', 'Atualizou configuração do WhatsApp/Grok');
  res.json({ ok: true });
});
app.post('/api/whatsapp/resumo-agora', adminOnly, async (req, res) => {
  try { res.json(await whatsapp.enviarResumoDiario(true)); } catch (e) { res.json({ error: e.message }); }
});
app.post('/api/whatsapp/testar-grok', adminOnly, async (req, res) => {
  try {
    const cfg = whatsapp.grokCfg();
    if (req.body && req.body.grok_api_key) cfg.apiKey = String(req.body.grok_api_key).trim();
    if (req.body && req.body.grok_model) cfg.modelo = String(req.body.grok_model).trim();
    if (req.body && req.body.nvidia_api_key) cfg.reserva.apiKey = String(req.body.nvidia_api_key).trim();
    if (req.body && req.body.nvidia_model) cfg.reserva.modelo = String(req.body.nvidia_model).trim();
    res.json(await grok.testar(cfg, !!(req.body && req.body.reserva)));
  } catch (e) { res.json({ error: e.message }); }
});

// === IA: PERGUNTE AO SISTEMA, ALERTAS E RESUMO DO MÊS ===
const iaConsulta = require('./ia_consulta');
const iaRel = require('./ia_relatorios');
iaConsulta.init({ query: (s, sql, p) => db.query_raw(s, sql, p), empresas: () => db.getEmpresas(), grokCfg: () => whatsapp.grokCfg(), grok });
iaRel.init({ query: (s, sql, p) => db.query_raw(s, sql, p), empresas: () => db.getEmpresas(), grokCfg: () => whatsapp.grokCfg(), grok, trava, dataDir: db.getDataDir() });
app.post('/api/ia/perguntar', async (req, res) => {
  try {
    const r = await iaConsulta.perguntar({ pergunta: req.body && req.body.pergunta, empresaTela: req.emp, admin: req.user.role === 'admin', empresas: empresasVisiveis(req.user) });
    db.addAuditLog(req.emp, req.user.nome, 'perguntou', 'IA', String(req.body.pergunta || '').slice(0, 300));
    res.json(r);
  } catch (e) { res.json({ error: e.message }); }
});
const extrato = require('./extrato');
extrato.init({ query: (s, sql, p) => db.query_raw(s, sql, p), grokCfg: () => whatsapp.grokCfg(), grok });
app.post('/api/ia/extrato', upload.single('arquivo'), async (req, res) => {
  try {
    if (!req.file) return res.json({ error: 'Envie o arquivo do extrato' });
    const lido = await extrato.lerArquivo(req.file.buffer, (req.file.mimetype || '').toLowerCase(), req.file.originalname || '');
    if (!lido.trans.length) return res.json({ error: 'Não encontrei lançamentos nesse arquivo' });
    const r = extrato.conferir(req.emp, lido.trans, { dias: Math.min(10, Math.max(0, parseInt(req.body.dias) || 3)) });
    db.addAuditLog(req.emp, req.user.nome, 'conferiu extrato', 'IA', (req.file.originalname || '') + ' - ' + lido.trans.length + ' lançamentos');
    res.json(Object.assign(r, { conta: lido.conta, via: lido.via }));
  } catch (e) { res.json({ error: e.message }); }
});
app.get('/api/ia/alertas', (req, res) => {
  try {
    const a = iaRel.alertas({ slug: req.query.todas ? '' : req.emp, slugs: empresasDoUsuario(req.user), dias: parseInt(req.query.dias) || 60 });
    for (const r of a.empresas) r.suspeitos = ocultarOutrasEmpresas(req.user, r.suspeitos);
    res.json(a);
  } catch (e) { res.json({ error: e.message }); }
});
// "Este alerta está errado / não precisa": o alerta some do quadro e do WhatsApp; fica guardado (quem e quando) e dá para restaurar
app.post('/api/ia/alertas/dispensar', (req, res) => {
  try {
    const r = iaRel.dispensar(((req.body && req.body.itens) || []).filter(i => i && empresasVisiveis(req.user).some(e => e.slug === i.empresa)), req.user.nome);
    const porEmp = {};
    for (const it of r.itens) (porEmp[it.empresa] = porEmp[it.empresa] || []).push(it);
    for (const slug of Object.keys(porEmp)) db.addAuditLog(slug, req.user.nome, 'dispensou alerta', 'Assistente IA', porEmp[slug].map(i => (i.titulo || i.chave) + (i.detalhe ? ' (' + i.detalhe + ')' : '')).join(' | ').slice(0, 900));
    res.json({ ok: true, dispensados: r.dispensados });
  } catch (e) { res.json({ error: e.message }); }
});
app.post('/api/ia/alertas/restaurar', (req, res) => {
  try {
    const r = iaRel.restaurar(String((req.body && req.body.chave) || ''), empresasDoUsuario(req.user));
    if (r.ok) db.addAuditLog(r.item.empresa, req.user.nome, 'restaurou alerta', 'Assistente IA', ((r.item.titulo || r.item.chave) + (r.item.detalhe ? ' (' + r.item.detalhe + ')' : '')).slice(0, 900));
    res.json(r.ok ? { ok: true } : { error: r.error });
  } catch (e) { res.json({ error: e.message }); }
});
app.post('/api/ia/resumo-mes', async (req, res) => {
  try { res.json(await iaRel.resumoMes({ slug: req.body.todas ? '*' : req.emp, slugs: empresasDoUsuario(req.user), mes: req.body.mes })); } catch (e) { res.json({ error: e.message }); }
});
app.post('/api/ia/enviar-whatsapp', adminOnly, async (req, res) => {
  try {
    const t = String(req.body.texto || '').trim();
    if (!t) return res.json({ error: 'Nada para enviar' });
    res.json(await whatsapp.enviarAoDono(t.slice(0, 6000), 'IA'));
  } catch (e) { res.json({ error: e.message }); }
});
// Alertas automáticos no WhatsApp do dono: todo dia só o que é NOVO (pendente suspeito ainda não avisado); segunda-feira o quadro completo
const alertadosPath = require('path').join(db.getDataDir(), 'ia_alertados.json');
async function enviarAlertasWhatsApp(completo) {
  const cfgW = whatsapp.lerConfig();
  if (cfgW.alertas_ia === false) return { ok: false, motivo: 'alertas desligados' };
  const a = iaRel.alertas({});
  let vistos = {}; try { vistos = JSON.parse(fs.readFileSync(alertadosPath, 'utf8')); } catch (e) {}
  const chave = x => x.empresa + '|' + x.id + '|' + x.regra;
  if (!completo) {
    for (const r of a.empresas) { r.suspeitos = r.suspeitos.filter(x => !x.pago && !vistos[chave(x)]); r.categorias = []; r.aumentos = []; }
  }
  const txt = iaRel.alertasTexto(a, !completo);
  for (const r of a.empresas) for (const x of r.suspeitos) vistos[chave(x)] = new Date().toISOString().substring(0, 10);
  try { fs.writeFileSync(alertadosPath, JSON.stringify(vistos)); } catch (e) {}
  if (!txt) return { ok: true, nada: true };
  return whatsapp.enviarAoDono(txt, 'Alertas');
}
app.post('/api/ia/alertas-whatsapp', adminOnly, async (req, res) => {
  try { res.json(await enviarAlertasWhatsApp(true)); } catch (e) { res.json({ error: e.message }); }
});

// === ATENDIMENTO DE CLIENTES (IA) ===
const clientesIA = require('./clientes_ia');
app.get('/api/clientes-ia/status', adminOnly, (req, res) => {
  const c = whatsapp.lerConfig();
  res.json({ snapshot: clientesIA.info(), modo: c.clientes_modo || 'desligado', teste: c.clientes_teste || [], loja: c.clientes_loja_info || '', aviso: c.clientes_aviso_numero || '', temChave: !!c.ponte_chave });
});
app.post('/api/clientes-ia/config', adminOnly, (req, res) => {
  const b = req.body || {}, novo = {};
  if (['desligado', 'teste', 'todos'].includes(b.modo)) novo.clientes_modo = b.modo;
  if (Array.isArray(b.teste)) novo.clientes_teste = b.teste.map(x => String(x).replace(/\D/g, '')).filter(x => x.length >= 10).slice(0, 30);
  if (b.loja !== undefined) novo.clientes_loja_info = String(b.loja || '').slice(0, 3000);
  if (b.aviso !== undefined) novo.clientes_aviso_numero = String(b.aviso || '').replace(/\D/g, '');
  let chave = null;
  if (b.gerar_chave) { chave = crypto.randomBytes(24).toString('hex'); novo.ponte_chave = chave; }
  whatsapp.salvarConfig(novo);
  db.addAuditLog(req.emp, req.user.nome, 'alterou', 'WhatsApp', 'Atendimento de clientes: ' + JSON.stringify(Object.assign({}, novo, { ponte_chave: chave ? '(nova chave)' : undefined })));
  res.json({ ok: true, chave });
});
// Simula uma conversa (sem WhatsApp): mostra o que o robô responderia a um cliente com esse número
app.get('/api/clientes-ia/modelos', adminOnly, async (req, res) => { try { const k = whatsapp.grokCfg().apiKey; const r = await fetch('https://api.x.ai/v1/models', { headers: { Authorization: 'Bearer ' + k } }); const d = await r.json(); res.json((d.data || []).map(m => m.id)); } catch (e) { res.json({ error: e.message }); } });
app.post('/api/clientes-ia/testar-foto', adminOnly, async (req, res) => { try { res.json(await clientesIA.testarFoto(String(req.body.busca || ''), req.body.modelo || '')); } catch (e) { res.json({ error: e.message }); } });
app.post('/api/clientes-ia/simular', adminOnly, async (req, res) => {
  try {
    const saida = [];
    const numero = String(req.body.numero || '').replace(/\D/g, '');
    const r = await clientesIA.atender({ jid: 'simulacao-' + numero, numero, texto: String(req.body.texto || 'oi'), nomeContato: '', simulado: false, enviarFn: t => saida.push(t) });
    res.json({ respostas: saida, autor: r && r.autor === 'ia' ? 'IA (Grok)' : (saida.length ? 'texto pronto' : '') });
  } catch (e) { res.json({ error: e.message }); }
});

app.post('/api/telegram/testar', adminOnly, async (req, res) => {
  const r = await telegram.sendTelegram(req.emp, '✅ Teste de notificação do Sistema Nunes Rocha funcionando!');
  res.json(r);
});

app.post('/api/notas-recebidas/:id/lancar', (req, res) => {
  const nota = db.getNotaRecebidaById(req.emp, req.params.id);
  if (!nota) return res.status(404).json({ error: 'Nota não encontrada' });
  const b = req.body;
  const parcelas = b.parcelas || [];
  if (!parcelas.length) return res.status(400).json({ error: 'Nenhuma parcela informada' });
  const grupo = parcelas.length > 1 ? 'grp_nfe_' + nota.id : '';
  let criadas = 0;
  for (const p of parcelas) {
    const item = {
      id: uid(), vencimento: p.vencimento, descricao: p.descricao, valor: p.valor,
      categoria: b.categoria || 'Fornecedor', fornecedor: b.fornecedor || nota.emitente,
      tipo_nota: b.tipo_nota || '',
      recorrente: !!b.recorrente, boleto_chegou: !!b.boleto_chegou, a_chegar: !!b.a_chegar,
      grupo_parcela: grupo,
    };
    db.addContaPagar(req.emp, item);
    criadas++;
  }
  // Também lançar como nota de entrada no Controle Fiscal
  let fiscal = false;
  if (b.fiscal_entrada) {
    db.addFiscal(req.emp, {
      id: uid(), data: nota.data_emissao || new Date().toISOString().split('T')[0],
      nota_entrada: nota.valor || 0, nota_saida: 0,
      observacao: 'NF-e ' + (nota.numero || '') + ' - ' + nota.emitente,
    });
    fiscal = true;
  }
  db.updateNotaRecebida(req.emp, req.params.id, { status: 'lancada' });
  db.addAuditLog(req.emp, req.user.nome, 'criou', 'Contas a Pagar', 'Lançou NF-e ' + (nota.numero || nota.chave) + ' de ' + nota.emitente + ' em ' + criadas + ' parcela(s)' + (fiscal ? ' + nota entrada fiscal' : ''));
  res.json({ ok: true, criadas, fiscal });
});

// === CLEAR ALL (admin only) ===
app.delete('/api/clear/acerto', adminOnly, (req, res) => { db.clearAcerto(req.emp); db.addAuditLog(req.emp, req.user.nome, 'limpou tudo', 'Acerto', ''); res.json({ ok: true }); });
app.delete('/api/clear/fat', adminOnly, (req, res) => { db.clearFat(req.emp); db.addAuditLog(req.emp, req.user.nome, 'limpou tudo', 'FAT', ''); res.json({ ok: true }); });
app.delete('/api/clear/contas-pagar', adminOnly, (req, res) => { db.clearContasPagar(req.emp); db.addAuditLog(req.emp, req.user.nome, 'limpou tudo', 'Contas a Pagar', ''); res.json({ ok: true }); });
app.delete('/api/clear/drogaria', adminOnly, (req, res) => { db.clearDrogaria(req.emp); db.addAuditLog(req.emp, req.user.nome, 'limpou tudo', 'Drogaria', ''); res.json({ ok: true }); });
app.delete('/api/clear/cheques', adminOnly, (req, res) => { db.clearCheques(req.emp); db.addAuditLog(req.emp, req.user.nome, 'limpou tudo', 'Cheques', ''); res.json({ ok: true }); });
app.delete('/api/clear/conta-dono', adminOnly, (req, res) => { db.clearContaDono(req.emp); db.addAuditLog(req.emp, req.user.nome, 'limpou tudo', 'Conta Dono', ''); res.json({ ok: true }); });

// === CONFIG ===
app.get('/api/config', (req, res) => res.json(db.getConfig(req.emp)));
app.put('/api/config', (req, res) => {
  // nomes de lista com espaço repetido somem do <select> (o navegador junta os espaços ao gravar) — normaliza e tira repetidos
  for (const k of ['categoriasLoja', 'categoriasDrog', 'fornecedores']) {
    if (Array.isArray(req.body[k])) req.body[k] = [...new Set(req.body[k].map(c => typeof c === 'string' ? c.replace(/\s+/g, ' ').trim() : c).filter(c => c !== ''))];
  }
  for(let k in req.body){
    if(req.body[k] !== undefined) {
      db.updateConfig(req.emp, k, req.body[k]);
    }
  }
  res.json({ ok: true });
});

// === DASHBOARD ===
// === CAIXAS ===
app.get('/api/caixas', (req, res) => res.json(db.getCaixas(req.emp)));
app.post('/api/caixas', (req, res) => {
  db.addCaixa(req.emp, req.body.nome, req.body.saldo || 0);
  db.addAuditLog(req.emp, req.user.nome, 'criou', 'Caixas', req.body.nome);
  res.json({ ok: true });
});
app.put('/api/caixas/:id', (req, res) => { db.updateCaixaSaldo(req.emp, parseInt(req.params.id), req.body.saldo); res.json({ ok: true }); });
app.delete('/api/caixas/:id', (req, res) => { db.delCaixa(req.emp, parseInt(req.params.id)); res.json({ ok: true }); });
app.delete('/api/clear/caixas', adminOnly, (req, res) => { db.clearCaixas(req.emp); db.addAuditLog(req.emp, req.user.nome, 'limpou tudo', 'Caixas', ''); res.json({ ok: true }); });

// === MOVIMENTAÇÃO ===
app.get('/api/movimentacao', (req, res) => res.json(db.getMovimentacao(req.emp, req.query.mes)));
app.post('/api/movimentacao', (req, res) => {
  const b = req.body;
  const item = { id: uid(), data: b.data, descricao: b.descricao, entrada: b.entrada || 0, saida: b.saida || 0, diferenca: b.diferenca || 0 };
  db.addMovimentacao(req.emp, item);
  db.addAuditLog(req.emp, req.user.nome, 'criou', 'Movimentação', 'ID: ' + item.id + ' - ' + (b.descricao || '') + ' - Entrada: ' + (b.entrada || 0) + ' Saída: ' + (b.saida || 0));
  res.json({ ok: true, id: item.id });
});
app.put('/api/movimentacao/:id/diferenca', (req, res) => {
  db.updateMovimentacaoDiferenca(req.emp, req.params.id, parseFloat(req.body.diferenca) || 0);
  db.addAuditLog(req.emp, req.user.nome, 'alterou', 'Movimentação', 'ID: ' + req.params.id + ' - Diferença: ' + (parseFloat(req.body.diferenca) || 0));
  res.json({ ok: true });
});
app.put('/api/movimentacao/:id', (req, res) => {
  db.updateMovimentacao(req.emp, req.params.id, req.body);
  db.addAuditLog(req.emp, req.user.nome, 'alterou', 'Movimentação', 'ID: ' + req.params.id + ' - ' + JSON.stringify(req.body));
  res.json({ ok: true });
});
app.delete('/api/movimentacao/:id', (req, res) => {
  db.delMovimentacao(req.emp, req.params.id);
  db.addAuditLog(req.emp, req.user.nome, 'excluiu', 'Movimentação', 'ID: ' + req.params.id);
  res.json({ ok: true });
});
app.delete('/api/clear/movimentacao', adminOnly, (req, res) => { db.clearMovimentacao(req.emp); db.addAuditLog(req.emp, req.user.nome, 'limpou tudo', 'Movimentação', ''); res.json({ ok: true }); });
app.get('/api/movimentacao/config', (req, res) => res.json(db.getMovConfig(req.emp, req.query.mes)));
app.put('/api/movimentacao/config', (req, res) => {
  const b = req.body;
  db.setMovConfig(req.emp, b.mes, parseFloat(b.saldo_anterior) || 0, parseFloat(b.diferenca) || 0);
  res.json({ ok: true });
});

app.get('/api/dashboard', (req, res) => {
  const summary = db.getSummary(req.emp, req.query.mes);
  const config = db.getConfig(req.emp);
  const colaboradores = db.getColaboradores(req.emp);
  const caixas = db.getCaixas(req.emp);
  res.json({ summary, config, colaboradores, caixas });
});

// === BACKUP / RESTORE ===
app.get('/api/backup', (req, res) => {
  const dbPath = db.getDbPath(req.emp);
  res.download(dbPath, `${req.emp}_backup.db`);
});
app.post('/api/restore', upload.single('dbfile'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Nenhum arquivo enviado' });
  db.replaceDB(req.emp, req.file.buffer);
  res.json({ ok: true });
});

// === DASHBOARD GERAL (ALERTAS CROSS-EMPRESA) ===
app.get('/api/alertas-geral', (req, res) => {
  const empresas = empresasVisiveis(req.user);
  const dias = parseInt(req.query.dias) || 0;
  const hoje = new Date();
  const limite = new Date(hoje);
  limite.setDate(limite.getDate() + dias);
  const limiteStr = limite.toISOString().split('T')[0];
  const hojeStr = hoje.toISOString().split('T')[0];
  const contas = [];
  const mercadorias = [];
  for (const emp of empresas) {
    try {
      const pendentes = db.getContasPendentesAte(emp.slug, limiteStr);
      if (pendentes.length) {
        contas.push({ empresa: emp.nome, slug: emp.slug, contas: pendentes, hoje: hojeStr });
      }
    } catch(e) {}
    try {
      const achegar = db.getAChegar(emp.slug);
      if (achegar.length) {
        mercadorias.push({ empresa: emp.nome, slug: emp.slug, items: achegar });
      }
    } catch(e) {}
  }
  res.json({ contas, mercadorias });
});

// === BACKUP ===
function getBackupConfig() {
  try {
    const cfg = db.getConfig('nunesrocha');
    return {
      ftp_host: cfg.ftp_host || '',
      ftp_user: cfg.ftp_user || '',
      ftp_pass: cfg.ftp_pass || '',
      ftp_path: cfg.ftp_path || '/backups',
      google_credentials: cfg.google_credentials || '',
      google_folder_id: cfg.google_folder_id || ''
    };
  } catch(e) { return {}; }
}
// === BACKUP COMPLETO (todas as empresas em um ZIP) ===
const AdmZip = require('adm-zip');
app.get('/api/backup-completo', adminOnly, async (req, res) => {
  try {
    const { zipPath, zipName } = await backup.createBackupZip();
    res.download(zipPath, zipName);
    db.addAuditLog(req.emp, req.user.nome, 'criou', 'Backup', 'Baixou backup completo ' + zipName);
  } catch (e) { res.status(500).json({ error: e.message }); }
});
app.post('/api/backup-completo/restaurar', adminOnly, upload.single('zip'), (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Nenhum arquivo enviado' });
    const modo = req.body.modo || 'tudo';
    const zip = new AdmZip(req.file.buffer);
    const entries = zip.getEntries();
    const dataDir = db.getDataDir();
    let empresasRestauradas = [], extras = [];

    if (modo === 'tudo') {
      for (const en of entries) {
        const nome = en.entryName;
        if (nome.endsWith('.db') && nome !== 'usuarios.db' && !nome.includes('/')) {
          db.replaceDB(nome.replace(/\.db$/, ''), en.getData());
          empresasRestauradas.push(nome.replace(/\.db$/, ''));
        } else if (nome === 'usuarios.db') {
          fs.writeFileSync(path.join(dataDir, 'usuarios.db'), en.getData());
          db.reloadUsersDB();
          extras.push('usuários');
        } else if (nome === 'empresas.json') {
          fs.writeFileSync(path.join(dataDir, 'empresas.json'), en.getData());
          extras.push('cadastro de empresas');
        } else if (nome.startsWith('certs/') && nome.length > 6) {
          const certsDir = path.join(dataDir, 'certs');
          if (!fs.existsSync(certsDir)) fs.mkdirSync(certsDir, { recursive: true });
          fs.writeFileSync(path.join(certsDir, path.basename(nome)), en.getData());
          extras.push('certificado ' + path.basename(nome));
        }
      }
      if (!empresasRestauradas.length) return res.status(422).json({ error: 'Nenhum banco de empresa encontrado no ZIP' });
    } else {
      // Restaurar apenas uma empresa específica de dentro do ZIP
      const alvo = entries.find(en => en.entryName === modo + '.db');
      if (!alvo) return res.status(404).json({ error: 'Empresa "' + modo + '" não encontrada no ZIP. Bancos disponíveis: ' + entries.filter(e => e.entryName.endsWith('.db') && !e.entryName.includes('/')).map(e => e.entryName.replace('.db', '')).join(', ') });
      db.replaceDB(modo, alvo.getData());
      empresasRestauradas.push(modo);
    }
    db.addAuditLog(req.emp, req.user.nome, 'alterou', 'Backup', 'Restaurou backup: ' + empresasRestauradas.join(', ') + (extras.length ? ' + ' + extras.join(', ') : ''));
    res.json({ ok: true, empresas: empresasRestauradas, extras });
  } catch (e) {
    console.error('Erro restaurando backup completo:', e);
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/backup/status', adminOnly, (req, res) => res.json(backup.getBackupStatus()));
app.post('/api/backup/manual', adminOnly, async (req, res) => {
  try {
    const status = await backup.runBackup(getBackupConfig);
    res.json({ ok: true, status });
  } catch(e) { res.status(500).json({ error: e.message }); }
});

// === SOMAS (RASCUNHOS COMPARTILHADOS) ===
app.get('/api/somas', (req, res) => res.json(db.getSomas(req.emp)));
app.post('/api/somas', (req, res) => {
  const item = { id: uid(), titulo: req.body.titulo || 'Sem título', criado_por: req.user.nome };
  db.addSoma(req.emp, item);
  res.json({ ok: true, id: item.id });
});
app.put('/api/somas/:id', (req, res) => {
  db.updateSomaTitulo(req.emp, req.params.id, req.body.titulo);
  res.json({ ok: true });
});
app.delete('/api/somas/:id', (req, res) => {
  db.delSoma(req.emp, req.params.id);
  res.json({ ok: true });
});
app.post('/api/somas/:id/itens', (req, res) => {
  const item = { id: uid(), soma_id: req.params.id, descricao: req.body.descricao || '', valor: parseFloat(req.body.valor) || 0 };
  db.addSomaItem(req.emp, item);
  res.json({ ok: true, id: item.id });
});
app.put('/api/soma-itens/:id', (req, res) => {
  const fields = {};
  if (req.body.descricao !== undefined) fields.descricao = req.body.descricao;
  if (req.body.valor !== undefined) fields.valor = parseFloat(req.body.valor);
  db.updateSomaItem(req.emp, req.params.id, fields);
  res.json({ ok: true });
});
app.delete('/api/soma-itens/:id', (req, res) => {
  db.delSomaItem(req.emp, req.params.id);
  res.json({ ok: true });
});

// === AUDITORIA ===
app.get('/api/auditoria', adminOnly, (req, res) => {
  const filtros = { usuario: req.query.usuario, secao: req.query.secao, dataInicio: req.query.dataInicio, dataFim: req.query.dataFim };
  res.json(db.getAuditLogs(req.emp, filtros));
});
app.get('/api/auditoria/item', (req, res) => {
  const { secao, id } = req.query;
  if (!secao || !id) return res.status(400).json({ error: 'secao e id obrigatórios' });
  res.json(db.getAuditByItem(req.emp, secao, id));
});

app.get('*', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

db.init().then(() => {
  app.listen(PORT, '0.0.0.0', () => console.log(`✅ Sistema rodando em http://0.0.0.0:${PORT}`));
  whatsapp.init({
    // tudo o que o robô grava sai com a marca "feito pela IA" (coluna ia_log)
    atualizarConta: (slug, id, fields, quem, opt) => aplicarAlteracaoConta(slug, id, fields, quem, { ia: { q: quemDoRobo(quem), evento: !(opt && opt.semEvento) } }),
    criarConta: (slug, item, quem, opt) => {
      const ev = Object.assign({ a: 'criou' }, (opt && opt.evento) || {}, { q: quemDoRobo(quem) });
      db.addContaPagar(slug, item, db.juntarIA(item.ia_log || '', ev));
      db.addAuditLog(slug, quem, 'criou', 'Contas a Pagar', 'ID: ' + item.id + ' - ' + item.descricao + ' - R$ ' + item.valor);
    },
    verificarTrava: (slug, tipo, item, opt) => { try { return trava.verificar(slug, tipo, item, opt); } catch (e) { return []; } },
    excluirConta: (slug, id, quem) => { db.delContaPagar(slug, id); db.addAuditLog(slug, quem, 'excluiu', 'Contas a Pagar', 'ID: ' + id + ' (desfeito pelo WhatsApp)'); },
  });
  // Resumo diário das contas a pagar no WhatsApp do dono (1º número autorizado)
  cron.schedule('0 7 * * *', () => {
    whatsapp.enviarResumoDiario().then(r => console.log('⏰ Resumo WhatsApp:', JSON.stringify(r))).catch(e => console.error('Erro resumo WhatsApp:', e.message));
  }, { timezone: 'America/Sao_Paulo' });
  console.log('⏰ Resumo diário WhatsApp: 07:00 (Brasília)');
  // Alertas da IA: todo dia 07:05 só os novos; segunda 07:05 o quadro completo
  cron.schedule('5 7 * * *', () => {
    enviarAlertasWhatsApp(new Date(Date.now() - 3 * 3600000).getUTCDay() === 1).then(r => console.log('⏰ Alertas IA:', JSON.stringify(r))).catch(e => console.error('Erro alertas IA:', e.message));
  }, { timezone: 'America/Sao_Paulo' });
  // Resumo do mês anterior (todas as empresas) no dia 1 às 08:00
  cron.schedule('0 8 1 * *', async () => {
    try {
      if (whatsapp.lerConfig().resumo_mensal_ia === false) return;
      const mes = iaRel.mesAnterior(new Date(Date.now() - 3 * 3600000).toISOString().substring(0, 7));
      const r = await iaRel.resumoMes({ slug: '*', mes });
      console.log('⏰ Resumo mensal IA:', JSON.stringify(await whatsapp.enviarAoDono('📊 *Resumo de ' + mes.split('-').reverse().join('/') + '*\n\n' + r.texto, 'Resumo mensal')));
    } catch (e) { console.error('Erro resumo mensal IA:', e.message); }
  }, { timezone: 'America/Sao_Paulo' });
  // Backup automático: 7h, 12h, 16h e 20h (horário do servidor)
  cron.schedule('0 7,12,16,20 * * *', () => {
    console.log('⏰ Backup agendado iniciando...');
    backup.runBackup(getBackupConfig);
  });
  console.log('⏰ Backup agendado: 07:00, 12:00, 16:00, 20:00');
  cron.schedule('15 * * * *', () => {
    console.log('⏰ Consulta NF-e agendada iniciando...');
    nfe.consultarTodasEmpresas().catch(e => console.error('Erro consulta NF-e:', e.message));
  });
  console.log('⏰ Consulta NF-e agendada: a cada hora (minuto 15)');
  cron.schedule('0 8 * * *', () => {
    console.log('⏰ Aviso de boletos vencendo (Telegram)...');
    telegram.notificarTodasEmpresas().catch(e => console.error('Erro Telegram:', e.message));
  });
  console.log('⏰ Aviso Telegram de boletos: 08:00');
  cron.schedule('30 7,13,19 * * *', () => {
    console.log('⏰ Consulta de licitações (PNCP)...');
    licitacoes.consultarTodasEmpresas().catch(e => console.error('Erro licitações:', e.message));
  });
  console.log('⏰ Consulta de licitações: 07:30, 13:30, 19:30');
}).catch(err => { console.error('Erro ao iniciar banco:', err); process.exit(1); });
