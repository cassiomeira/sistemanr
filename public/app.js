(function(){
'use strict';
let CFG={pctAdmin:23,pctDono:36,pctReserva:30,categoriasLoja:[],categoriasDrog:[]},COLABS=[];
let currentEmpresa='nunesrocha';
let empresasList=[],chequePagContaId='',chequePagContas=[],chequePagContext='contas-pagar',acertoFinanceiroGeral=[],ocultarContasPagas=true;
let currentUser=null,authToken=localStorage.getItem('authToken')||'';
const MENU_MAP={'dashboard':'Painel Geral','acerto':'Acerto Financeiro','abastecimentos':'Abastecimentos','fat':'Fat (Recorrentes)','contas-pagar':'Contas a Pagar','a-chegar':'Produtos a Chegar','fechamentos':'Fechamentos (Frete)','documentos':'Documentos','pedidos':'Pedidos','movimentacao':'Movimentação','drogaria':'Drogaria','cheques':'Troca de Cheques','conta-dono':'Conta do Celso','distribuicao':'Distribuição','notas-nfe':'Notas CNPJ','licitacoes':'Licitações','transparencia':'Transparência','fornecedores-cad':'Fornecedores','folha':'Folha Pagamento','colaboradores':'Comissionados','assistente':'Assistente IA','relatorios':'Relatórios','configuracoes':'Configurações','caixas':'Caixas','somas':'Somas','usuarios':'Usuários'};
const MENU_ICONS={'dashboard':'fa-chart-pie','acerto':'fa-cash-register','abastecimentos':'fa-gas-pump','fat':'fa-redo','contas-pagar':'fa-file-invoice-dollar','a-chegar':'fa-truck-loading','fechamentos':'fa-truck','documentos':'fa-folder-open','pedidos':'fa-clipboard-list','movimentacao':'fa-exchange-alt','drogaria':'fa-pills','cheques':'fa-money-check-alt','conta-dono':'fa-user-tie','distribuicao':'fa-percentage','notas-nfe':'fa-file-download','licitacoes':'fa-gavel','transparencia':'fa-search-dollar','fornecedores-cad':'fa-address-book','folha':'fa-file-invoice-dollar','colaboradores':'fa-users','assistente':'fa-robot','relatorios':'fa-file-alt','configuracoes':'fa-cog','caixas':'fa-cash-register','somas':'fa-calculator','usuarios':'fa-users-cog'};
const COLORS=['#00d4aa','#3b82f6','#f59e0b','#ec4899','#8b5cf6','#06b6d4','#f43f5e','#14b8a6','#6366f1'];
function fmt(v){return'R$ '+Number(v||0).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2});}
function fD(d){if(!d)return'-';d=d.split('T')[0];let p=d.split('-');return p.length===3?p[2]+'/'+p[1]+'/'+p[0]:d;}
function gM(){return document.getElementById('monthSelector').value;}
function toast(m,t){t=t||'success';let c=document.getElementById('toastContainer'),e=document.createElement('div');e.className='toast toast-'+t;e.textContent=m;c.appendChild(e);setTimeout(()=>e.remove(),3000);}
let recarregandoEmpresa=false;
async function api(method,path,body,empresaOverride){
  const o={method,headers:{'Content-Type':'application/json','X-Empresa':empresaOverride||currentEmpresa}, cache:'no-store'};
  if(authToken)o.headers['Authorization']='Bearer '+authToken;
  if(body)o.body=JSON.stringify(body);
  const resp=await fetch(path,o);
  if(resp.status===401){showLogin();throw new Error('unauthorized');}
  if(resp.status===403){
    const d=await resp.clone().json().catch(()=>({}));
    if(d.sem_empresa){ // o administrador mudou as empresas deste usuário enquanto a tela estava aberta
      if(!recarregandoEmpresa){recarregandoEmpresa=true;toast(d.error,'error');setTimeout(()=>location.reload(),1500);}
      const e=new Error('sem_empresa');e.trava=true;throw e;
    }
  }
  if(resp.status===409){
    const d=await resp.json().catch(()=>({}));
    if(d&&d.trava){
      // Trava de lançamento suspeito: mostra o motivo e só grava se a pessoa confirmar
      const g=body&&body.grupo_parcela;
      if(g&&travaConfirmadas.has(g))return api(method,path,Object.assign({},body,{_confirmar_trava:true}),empresaOverride);
      const ok=await confirmarTrava(d.suspeitas||[],body);
      if(!ok){toast('Não gravado — lançamento suspeito cancelado','error');const e=new Error('trava');e.trava=true;throw e;}
      if(g)travaConfirmadas.add(g);
      return api(method,path,Object.assign({},body||{},{_confirmar_trava:true}),empresaOverride);
    }
    return d;
  }
  return resp.json();
}
const travaConfirmadas=new Set();
window.addEventListener('unhandledrejection',e=>{if(e.reason&&e.reason.trava)e.preventDefault();});
// janela de confirmação da trava (sem depender de CSS externo)
function confirmarTrava(suspeitas,body){
  return new Promise(resolve=>{
    const fundo=document.createElement('div');
    fundo.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.55);z-index:99999;display:flex;align-items:center;justify-content:center;padding:16px';
    const caixa=document.createElement('div');
    caixa.style.cssText='background:var(--surface,#fff);color:var(--text,#222);border:1px solid var(--red,#d9534f);max-width:560px;width:100%;border-radius:12px;padding:20px;box-shadow:0 10px 40px rgba(0,0,0,.4);font-size:14px;line-height:1.45;border-top:6px solid #d9534f';
    const esc=t=>String(t).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
    const titulo=body&&body.descricao?'<div style="opacity:.8;margin-bottom:8px">'+esc(body.descricao)+(body.valor||body.saida||body.entrada?' — '+fmt(body.valor||body.saida||body.entrada):'')+'</div>':'';
    caixa.innerHTML='<div style="font-size:17px;font-weight:700;margin-bottom:6px">🚫 Trava: lançamento suspeito</div>'+titulo
      +'<ul style="margin:6px 0 14px 18px;padding:0">'+suspeitas.map(x=>'<li style="margin-bottom:6px">'+esc(x.msg)+'</li>').join('')+'</ul>'
      +'<div style="font-size:12px;opacity:.75;margin-bottom:14px">Se estiver certo, confirme — fica registrado na auditoria.</div>'
      +'<div style="display:flex;gap:10px;justify-content:flex-end;flex-wrap:wrap"><button type="button" data-r="0" class="btn btn-secondary" style="padding:8px 16px">Cancelar (não gravar)</button><button type="button" data-r="1" class="btn btn-danger" style="padding:8px 16px;background:#d9534f;color:#fff;border:0;border-radius:6px">Confirmar mesmo assim</button></div>';
    fundo.appendChild(caixa);document.body.appendChild(fundo);
    caixa.querySelectorAll('button').forEach(b=>b.addEventListener('click',()=>{fundo.remove();resolve(b.dataset.r==='1');}));
  });
}
// === AUTH ===
document.getElementById('formLogin').addEventListener('submit',async function(e){
  e.preventDefault();
  let errEl=document.getElementById('login-erro');
  errEl.style.display='none';
  try{
    const resp=await fetch('/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:document.getElementById('login-user').value,senha:document.getElementById('login-senha').value})});
    const data=await resp.json();
    if(!resp.ok){errEl.textContent=data.error||'Erro ao fazer login';errEl.style.display='block';return;}
    authToken=data.token;currentUser=data.user;
    localStorage.setItem('authToken',authToken);
    showApp();
  }catch(err){errEl.textContent='Erro de conexão';errEl.style.display='block';}
});
function showLogin(){
  authToken='';currentUser=null;localStorage.removeItem('authToken');
  document.getElementById('loginOverlay').style.display='flex';
  document.getElementById('sidebar').style.display='none';
  document.getElementById('mainContent').style.display='none';
  document.getElementById('login-user').value='';document.getElementById('login-senha').value='';
  document.getElementById('login-erro').style.display='none';
}
function showApp(){
  document.getElementById('loginOverlay').style.display='none';
  document.getElementById('sidebar').style.display='';
  document.getElementById('mainContent').style.display='';
  document.getElementById('topbarUserName').textContent=currentUser.nome;
  applyPermissions();
  loadEmpresas().then(()=>{
    if(!empresasList.length){toast('Seu usuário não tem nenhuma empresa liberada. Fale com o administrador.','error');return;}
    refreshAll();
  });
}
function applyPermissions(){
  let perms=currentUser.permissoes||[],isAdmin=currentUser.role==='admin';
  document.querySelectorAll('.nav-link').forEach(link=>{
    let s=link.dataset.section;
    link.parentElement.style.display=(isAdmin||perms.includes(s))?'':'none';
  });
}
async function logout(){try{await api('POST','/api/logout');}catch(e){}showLogin();toast('Sessão encerrada','info');}
async function checkAuth(){
  if(!authToken){showLogin();return;}
  try{currentUser=await api('GET','/api/me');showApp();}
  catch(e){showLogin();}
}
// === EMPRESA SELECTOR ===
const THEME_COLORS=[
  {nome:'Verde',cor:'#00d4aa'},{nome:'Azul',cor:'#3b82f6'},{nome:'Roxo',cor:'#8b5cf6'},
  {nome:'Laranja',cor:'#f59e0b'},{nome:'Rosa',cor:'#ec4899'},{nome:'Vermelho',cor:'#ef4444'},
  {nome:'Ciano',cor:'#06b6d4'},{nome:'Teal',cor:'#14b8a6'},{nome:'Índigo',cor:'#6366f1'},
  {nome:'Lime',cor:'#84cc16'},{nome:'Âmbar',cor:'#d97706'},{nome:'Fúcsia',cor:'#d946ef'},
  {nome:'Esmeralda',cor:'#10b981'},{nome:'Céu',cor:'#0ea5e9'},{nome:'Coral',cor:'#f97316'}
];
const THEME_BGS=[
  {nome:'Padrão',bg:'#0f1117',bg2:'#1a1d27',bg3:'#242833',surface:'#1e2130',border:'#2e3348'},
  {nome:'Marinho',bg:'#0a1628',bg2:'#111d35',bg3:'#1a2a45',surface:'#142236',border:'#243656'},
  {nome:'Grafite',bg:'#171717',bg2:'#1f1f1f',bg3:'#2a2a2a',surface:'#222222',border:'#383838'},
  {nome:'Petróleo',bg:'#0f1a1a',bg2:'#142424',bg3:'#1d3030',surface:'#182828',border:'#2a4040'},
  {nome:'Roxo Noite',bg:'#12101f',bg2:'#1b1730',bg3:'#25203f',surface:'#1e1a2f',border:'#342d50'},
  {nome:'Vinho',bg:'#1a0f14',bg2:'#261520',bg3:'#33202c',surface:'#201520',border:'#442838'},
  {nome:'Floresta',bg:'#0f1712',bg2:'#152018',bg3:'#1e2c22',surface:'#172418',border:'#2a3e2e'},
  {nome:'Chocolate',bg:'#18140f',bg2:'#221c14',bg3:'#2e261c',surface:'#1e1a14',border:'#403624'},
  {nome:'Preto Puro',bg:'#000000',bg2:'#0a0a0a',bg3:'#141414',surface:'#0e0e0e',border:'#222222'},
  {nome:'Azul Escuro',bg:'#0b1222',bg2:'#10192e',bg3:'#18243e',surface:'#121d30',border:'#203050'}
];
function applyThemeColor(cor){
  if(!cor)cor='#00d4aa';
  document.documentElement.style.setProperty('--green',cor);
  document.documentElement.style.setProperty('--green-bg',cor+'1f');
}
function applyThemeBg(bgKey){
  let t=THEME_BGS.find(b=>b.nome===bgKey)||THEME_BGS[0];
  document.documentElement.style.setProperty('--bg',t.bg);
  document.documentElement.style.setProperty('--bg2',t.bg2);
  document.documentElement.style.setProperty('--bg3',t.bg3);
  document.documentElement.style.setProperty('--surface',t.surface);
  document.documentElement.style.setProperty('--border',t.border);
}
async function loadEmpresas(){
  empresasList=await api('GET','/api/empresas');
  // usuário limitado: abre direto na primeira empresa liberada
  if(empresasList.length&&!empresasList.some(e=>e.slug===currentEmpresa))currentEmpresa=empresasList[0].slug;
  let sel=document.getElementById('empresaSelector');
  // criar/excluir empresa não é para usuário limitado (o servidor também recusa)
  let limitado=currentUser&&currentUser.role!=='admin'&&(currentUser.empresas||[]).length>0;
  document.querySelectorAll('[onclick^="NR.novaEmpresa"],[onclick^="NR.delEmpresa"]').forEach(b=>b.style.display=limitado?'none':'');
  sel.innerHTML=empresasList.map(e=>'<option value="'+e.slug+'"'+(e.slug===currentEmpresa?' selected':'')+'>'+e.nome+'</option>').join('');
  let emp=empresasList.find(e=>e.slug===currentEmpresa);
  document.getElementById('empresaNome').textContent=emp?emp.nome:'Sistema';
  document.title=(emp?emp.nome:'Sistema')+' — Controle Financeiro';
  applyThemeColor(emp?emp.cor:null);
  applyThemeBg(emp?emp.fundo:null);
  renderCorPicker();
}
function renderCorPicker(){
  let box=document.getElementById('corPickerBox');
  if(!box||!currentUser||currentUser.role!=='admin')return;
  let emp=empresasList.find(e=>e.slug===currentEmpresa);
  let corAtual=emp?emp.cor:'#00d4aa';
  let fundoAtual=emp?emp.fundo:'Padrão';
  let h='<label style="font-size:.75rem;color:var(--text3);text-transform:uppercase;letter-spacing:.5px;font-weight:600;display:block;margin-bottom:8px">Cor do Tema</label><div style="display:flex;flex-wrap:wrap;gap:6px">';
  h+=THEME_COLORS.map(c=>'<button onclick="NR.setCor(\''+c.cor+'\')" title="'+c.nome+'" style="width:28px;height:28px;border-radius:50%;border:2px solid '+(c.cor===corAtual?'#fff':'transparent')+';background:'+c.cor+';cursor:pointer;transition:all .2s;box-shadow:'+(c.cor===corAtual?'0 0 8px '+c.cor:'none')+'"></button>').join('');
  h+='</div>';
  h+='<label style="font-size:.75rem;color:var(--text3);text-transform:uppercase;letter-spacing:.5px;font-weight:600;display:block;margin:16px 0 8px">Fundo</label><div style="display:flex;flex-wrap:wrap;gap:6px">';
  h+=THEME_BGS.map(b=>'<button onclick="NR.setFundo(\''+b.nome+'\')" title="'+b.nome+'" style="width:40px;height:28px;border-radius:6px;border:2px solid '+(b.nome===fundoAtual?'#fff':'transparent')+';background:linear-gradient(135deg,'+b.bg+','+b.bg3+');cursor:pointer;transition:all .2s;font-size:0;box-shadow:'+(b.nome===fundoAtual?'0 0 8px rgba(255,255,255,.3)':'none')+'"></button>').join('');
  h+='</div>';
  box.innerHTML=h;
}
async function setCor(cor){
  await api('PUT','/api/empresas/'+currentEmpresa+'/cor',{cor});
  applyThemeColor(cor);
  let emp=empresasList.find(e=>e.slug===currentEmpresa);
  if(emp)emp.cor=cor;
  renderCorPicker();
  toast('Cor do tema alterada!');
}
async function setFundo(nome){
  await api('PUT','/api/empresas/'+currentEmpresa+'/cor',{fundo:nome});
  applyThemeBg(nome);
  let emp=empresasList.find(e=>e.slug===currentEmpresa);
  if(emp)emp.fundo=nome;
  renderCorPicker();
  toast('Fundo alterado!');
}
document.getElementById('empresaSelector').addEventListener('change',function(){
  currentEmpresa=this.value;
  let emp=empresasList.find(e=>e.slug===currentEmpresa);
  document.getElementById('empresaNome').textContent=emp?emp.nome:'Sistema';
  document.title=(emp?emp.nome:'Sistema')+' — Controle Financeiro';
  applyThemeColor(emp?emp.cor:null);
  applyThemeBg(emp?emp.fundo:null);
  toast('Empresa: '+(emp?emp.nome:currentEmpresa),'info');
  refreshAll();
});
async function novaEmpresa(){
  let nome=prompt('Nome da nova empresa:');
  if(!nome||!nome.trim())return;
  nome=nome.trim();
  let slug=nome.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,'');
  if(!slug){toast('Nome inválido','error');return;}
  let res=await api('POST','/api/empresas',{slug,nome});
  if(res.ok){toast('Empresa "'+nome+'" criada!');currentEmpresa=slug;await loadEmpresas();refreshAll();}
  else{toast('Empresa já existe','error');}
}
async function delEmpresa(){
  if(currentEmpresa==='nunesrocha'){toast('Não pode excluir a empresa padrão','error');return;}
  let emp=empresasList.find(e=>e.slug===currentEmpresa);
  confirmClear('Empresa "'+(emp?emp.nome:currentEmpresa)+'" e TODOS os dados','__empresa__');
}
// NAV
document.querySelectorAll('.nav-link').forEach(l=>{l.addEventListener('click',e=>{e.preventDefault();let s=l.dataset.section;document.querySelectorAll('.nav-link').forEach(x=>x.classList.remove('active'));l.classList.add('active');document.querySelectorAll('.content-section').forEach(x=>x.classList.remove('active'));document.getElementById('section-'+s).classList.add('active');document.getElementById('pageTitle').textContent=MENU_MAP[s]||s;document.getElementById('sidebar').classList.remove('open');if(s==='transparencia')try{restaurarTransparencia();}catch(e){}});});
document.getElementById('menuToggle').addEventListener('click',()=>document.getElementById('sidebar').classList.toggle('open'));
let now=new Date(),ms=document.getElementById('monthSelector');
ms.value=now.getFullYear()+'-'+(now.getMonth()+1).toString().padStart(2,'0');
ms.addEventListener('change',()=>{updateMonthDisplay();refreshAll();});
// Month display bar
const MONTH_NAMES=['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
function updateMonthDisplay(){
  let v=ms.value;if(!v)return;
  let [y,m]=v.split('-').map(Number);
  document.getElementById('monthDisplayText').textContent=MONTH_NAMES[m-1]+' '+y;
}
updateMonthDisplay();
document.getElementById('monthPrev').addEventListener('click',()=>{
  let [y,m]=ms.value.split('-').map(Number);m--;if(m<1){m=12;y--;}
  ms.value=y+'-'+String(m).padStart(2,'0');updateMonthDisplay();refreshAll();
});
document.getElementById('monthNext').addEventListener('click',()=>{
  let [y,m]=ms.value.split('-').map(Number);m++;if(m>12){m=1;y++;}
  ms.value=y+'-'+String(m).padStart(2,'0');updateMonthDisplay();refreshAll();
});
function setToday(id){let e=document.getElementById(id);if(e)e.value=now.toISOString().split('T')[0];}
['ac-data','drog-data','chq-data','chq-venc','dono-data','cp-venc','mov-data','fat-data'].forEach(setToday);
function populateCats(){
  let catDatalistOpts=CFG.categoriasLoja.map(c=>'<option value="'+c+'">').join('');
  let acCatList=document.getElementById('ac-cat-list'); if(acCatList) acCatList.innerHTML=catDatalistOpts;
  let cpCatList=document.getElementById('cp-cat-list'); if(cpCatList) cpCatList.innerHTML=catDatalistOpts;
  let fatCatList=document.getElementById('fat-cat-list'); if(fatCatList) fatCatList.innerHTML=catDatalistOpts;
  let movAcCatList=document.getElementById('mov-ac-cat-list'); if(movAcCatList) movAcCatList.innerHTML=catDatalistOpts;
  let drogCat=document.getElementById('drog-cat');if(drogCat)drogCat.innerHTML='<option value="">—</option>'+CFG.categoriasDrog.map(c=>'<option>'+c+'</option>').join('');
  document.getElementById('rel-cat').innerHTML='<option value="">Todas</option>'+CFG.categoriasLoja.map(c=>'<option value="'+c+'">'+c+'</option>').join('');
  let fornDatalistOpts=(CFG.fornecedores||[]).map(f=>'<option value="'+f+'">').join('');
  let acFornList=document.getElementById('ac-forn-list'); if(acFornList) acFornList.innerHTML=fornDatalistOpts;
  let cpFornList=document.getElementById('cp-forn-list'); if(cpFornList) cpFornList.innerHTML=fornDatalistOpts;
  let movAcFornList=document.getElementById('mov-ac-forn-list'); if(movAcFornList) movAcFornList.innerHTML=fornDatalistOpts;
}
async function addCatInline(selId,tipo){
  let v=prompt('Nome da nova categoria:');if(!v||!v.trim())return;v=v.trim();
  if(tipo==='loja'){CFG.categoriasLoja.push(v);await api('PUT','/api/config',{categoriasLoja:CFG.categoriasLoja});}else{CFG.categoriasDrog.push(v);await api('PUT','/api/config',{categoriasDrog:CFG.categoriasDrog});}
  populateCats();document.getElementById(selId).value=v;toast('Categoria "'+v+'" adicionada!');
}
async function addFornInline(selId){
  selId=selId||'ac-forn';
  let v=prompt('Nome do novo fornecedor:');if(!v||!v.trim())return;v=v.trim();
  if(!CFG.fornecedores)CFG.fornecedores=[];CFG.fornecedores.push(v);
  await api('PUT','/api/config',{fornecedores:CFG.fornecedores});
  populateCats();document.getElementById(selId).value=v;toast('Fornecedor "'+v+'" adicionado!');
}
// ACERTO FINANCEIRO
const showAbastecimento = function(){document.getElementById('abastecimentoFields').style.display=this.value==='Abastecimento'?'block':'none';};
document.getElementById('ac-cat').addEventListener('change',showAbastecimento);
document.getElementById('ac-cat').addEventListener('input',showAbastecimento);
document.getElementById('formAcerto').addEventListener('submit',async function(e){e.preventDefault();let body={data:document.getElementById('ac-data').value,descricao:document.getElementById('ac-desc').value,entrada:parseFloat(document.getElementById('ac-entrada').value)||0,saida:parseFloat(document.getElementById('ac-saida').value)||0,categoria:document.getElementById('ac-cat').value,fornecedor:document.getElementById('ac-forn').value,recorrente:document.getElementById('ac-rec').value==='1',tipo_nota:document.getElementById('ac-nota').value,a_chegar:document.getElementById('ac-achegar').value==='1'};if(body.categoria==='Abastecimento'){let sel=document.getElementById('ac-veiculo');body.veiculo_id=sel.value;body.veiculo=sel.options[sel.selectedIndex]?.text||'';body.placa=document.getElementById('ac-placa').value.trim().toUpperCase();body.km=document.getElementById('ac-km').value.trim();body.localidade=document.getElementById('ac-localidade').value.trim();body.condutor=document.getElementById('ac-condutor').value.trim();}await api('POST','/api/acerto',body);this.reset();setToday('ac-data');populateCats();document.getElementById('abastecimentoFields').style.display='none';toast('Lançamento salvo!');refreshAll();});
let acFiltro=document.getElementById('ac-filtro');
// === MARCA "FEITO PELA IA" (robô do WhatsApp) ===
// ia_log = lista JSON gravada só pelo robô: [{a: criou|quitou|anexou|alterou|moveu, d: detalhe, q: quem mandou a mensagem, em: data ISO}]
let soIAContas=false;
function iaEventos(t){try{let a=JSON.parse(t||'[]');return Array.isArray(a)?a:[];}catch(e){return[];}}
const IA_ACOES={criou:'lançou',quitou:'marcou como paga',anexou:'anexou',alterou:'alterou',moveu:'trouxe de outra empresa'};
function iaLinhas(evs){return evs.map(e=>{let dt=e.em?new Date(e.em):null,q='';if(dt&&!isNaN(dt))q=' em '+dt.toLocaleDateString('pt-BR')+' '+dt.toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'});return'• '+(IA_ACOES[e.a]||e.a)+(e.d?' ('+e.d+')':'')+q+(e.q?' — mensagem de '+e.q:'');}).join('\n');}
function escIA(t){return String(t).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
// selo cheio = a própria linha foi lançada pela IA; selo claro = a IA só mexeu (ou lançou a conta a pagar de origem)
function seloIA(evs,origem){
  let evsO=(origem&&origem.evs)||[];
  if(!evs.length&&!evsO.length)return'';
  let criou=evs.some(e=>e.a==='criou'||e.a==='moveu');
  let txt=evs.length?(criou?'Lançado pela IA no WhatsApp (não foi digitado à mão no sistema):':'A IA alterou este lançamento pelo WhatsApp:')+'\n'+iaLinhas(evs):'';
  if(evsO.length)txt+=(txt?'\n\n':'')+origem.titulo+'\n'+iaLinhas(evsO);
  return'<span class="selo-ia'+(criou?'':' selo-ia-leve')+'" title="'+escIA(txt)+'" onclick="event.stopPropagation();NR.verIA(this)"><i class="fas fa-robot"></i> IA</span>';
}
function seloUsuarioIA(u){return /^WhatsApp \(/.test(u||'')?'<span class="selo-ia" title="Feito pela IA no WhatsApp, a partir da mensagem dessa pessoa"><i class="fas fa-robot"></i> IA</span>':'';}
function verIA(el){alert(el.getAttribute('title'));}
function toggleSoIA(){soIAContas=!soIAContas;renderContasPagar();}
acFiltro.addEventListener('change',()=>renderAcerto());
async function renderAcerto(){
  let items=await api('GET','/api/acerto?mes='+gM()),f=acFiltro.value,te=0,ts=0;
  if(f==='D')items=items.filter(i=>i.tipo_nota==='D');
  else if(f==='F')items=items.filter(i=>i.tipo_nota==='F');
  else if(f==='rec')items=items.filter(i=>i.recorrente);
  else if(f==='ia')items=items.filter(i=>iaEventos(i.ia_log).length||iaEventos(i.ia_conta).length);
  let tb=document.querySelector('#tabelaAcerto tbody');
  acertoFinanceiroGeral=items;
  tb.innerHTML=items.map(i=>{
    te+=i.entrada||0;ts+=i.saida||0;
    let pago = i.origem_conta_pagar && i.origem_conta_pagar.includes('Cheques:');
    let chqBtn = (i.saida > 0 && !pago) ? '<button class="btn-cheque-pay" style="padding:4px 8px;font-size:11px;margin-right:4px" onclick="NR.openChequePag(\''+i.id+'\',\'acerto\')" title="Pagar com cheque"><i class="fas fa-money-check-alt"></i></button>' : (pago ? '<span style="font-size:11px;color:var(--green);margin-right:4px" title="'+i.origem_conta_pagar+'"><i class="fas fa-check"></i> Chq</span>' : '');
    let achegar=i.a_chegar?'<span style="background:var(--amber);color:#000;padding:1px 6px;border-radius:4px;font-size:10px;font-weight:700;margin-left:4px"><i class="fas fa-truck-loading"></i> A CHEGAR</span>':'';
    let chegarBtn='';
    if(i.saida > 0) {
      chegarBtn=i.a_chegar?'<button class="btn btn-sm" style="background:var(--green);color:#fff;font-size:10px;margin-right:4px" onclick="NR.marcarChegou(\''+i.id+'\',\'acerto\')" title="Marcar como chegou"><i class="fas fa-check"></i> Chegou</button> ':'<button class="btn btn-sm" style="background:var(--bg3);color:var(--amber);font-size:10px;border:1px solid var(--amber);margin-right:4px" onclick="NR.toggleAChegar(\''+i.id+'\',\'acerto\')" title="Marcar como produto a chegar"><i class="fas fa-truck-loading"></i></button> ';
    }
    let catSel='<select class="inline-select" onchange="NR.setAcField(\''+i.id+'\',\'categoria\',this.value)"><option value=""'+((!i.categoria||i.categoria==='')?' selected':'')+'>—</option>'+CFG.categoriasLoja.map(c=>'<option'+(c===i.categoria?' selected':'')+'>'+c+'</option>').join('')+'</select>';
    let fornSel='<select class="inline-select" onchange="NR.setAcField(\''+i.id+'\',\'fornecedor\',this.value)"><option value=""'+((!i.fornecedor||i.fornecedor==='')?' selected':'')+'>—</option>'+(CFG.fornecedores||[]).map(f=>'<option'+(f===i.fornecedor?' selected':'')+'>'+f+'</option>').join('')+'</select>';
    let recSel='<select class="inline-select" onchange="NR.setAcField(\''+i.id+'\',\'recorrente\',this.value)"><option value="0"'+(i.recorrente?'':' selected')+'>Não</option><option value="1"'+(i.recorrente?' selected':'')+'>Sim</option></select>';
    let dfSel='<select class="inline-select" onchange="NR.setAcField(\''+i.id+'\',\'tipo_nota\',this.value)"><option value=""'+(!i.tipo_nota?' selected':'')+'>—</option><option value="D"'+(i.tipo_nota==='D'?' selected':'')+'>D</option><option value="F"'+(i.tipo_nota==='F'?' selected':'')+'>F</option></select>';
    return'<tr data-id="'+i.id+'" data-row="'+encodeURIComponent(JSON.stringify(i))+'"><td>'+fD(i.data)+'</td><td>'+i.descricao+achegar+seloIA(iaEventos(i.ia_log),{titulo:'Na conta a pagar de origem:',evs:iaEventos(i.ia_conta)})+'</td><td class="tipo-entrada">'+(i.entrada?fmt(i.entrada):'')+'</td><td class="tipo-saida">'+(i.saida?fmt(i.saida):'')+'</td><td>'+catSel+'</td><td>'+fornSel+'</td><td>'+recSel+'</td><td>'+dfSel+'</td><td><div style="display:flex;align-items:center">'+(i.pedido_conta?'<button class="btn btn-sm" style="background:#ea580c;color:#fff;font-size:10px;margin-right:4px" onclick="NR.verPedidoWa(\''+i.origem_conta_pagar+'\')" title="Ver pedido de compra / OS / nota"><i class="fas fa-file-invoice"></i></button>':'')+(i.documento_conta?'<button class="btn btn-sm" style="background:#2563eb;color:#fff;font-size:10px;margin-right:4px" onclick="NR.verBoletoWa(\''+i.origem_conta_pagar+'\')" title="Ver boleto"><i class="fas fa-barcode"></i></button>':'')+(i.comprovante_conta?'<button class="btn btn-sm" style="background:var(--green);color:#fff;font-size:10px;margin-right:4px" onclick="NR.verComprovanteAcerto(\''+i.id+'\')" title="Ver comprovante de pagamento"><i class="fas fa-paperclip"></i></button>':'')+chqBtn+chegarBtn+'<button class="btn-edit" onclick="NR.editRow(\'acerto\',\''+i.id+'\')"><i class="fas fa-edit"></i></button><button class="btn btn-sm btn-danger" onclick="NR.delAc(\''+i.id+'\')"><i class="fas fa-trash"></i></button></div></td></tr>';}).join('');
  document.getElementById('ac-total-ent').textContent=fmt(te);
  document.getElementById('ac-total-sai').textContent=fmt(ts);
  document.getElementById('ac-saldo').textContent=fmt(te-ts);
  // Chart
  let cats=await api('GET','/api/categorias-grafico?mes='+gM()),ch=document.getElementById('chartCategorias');
  if(!cats.length){ch.innerHTML='<p style="color:var(--text3)">Sem dados</p>';}
  else{let max=Math.max(...cats.map(c=>c.total));
  ch.innerHTML=cats.map((c,i)=>'<div class="chart-bar-row"><span class="chart-bar-label">'+c.categoria+'</span><div class="chart-bar-track"><div class="chart-bar-fill" style="width:'+Math.max(c.total/max*100,5)+'%;background:'+COLORS[i%COLORS.length]+'">'+Math.round(c.total/max*100)+'%</div></div><span class="chart-bar-value">'+fmt(c.total)+'</span></div>').join('');}
  // Chart fornecedores
  let forns=await api('GET','/api/fornecedores-grafico?mes='+gM()),chf=document.getElementById('chartFornecedores');
  if(!forns.length){chf.innerHTML='<p style="color:var(--text3)">Sem dados</p>';}
  else{let maxf=Math.max(...forns.map(f=>f.total));
  chf.innerHTML=forns.map((f,i)=>'<div class="chart-bar-row"><span class="chart-bar-label">'+f.fornecedor+'</span><div class="chart-bar-track"><div class="chart-bar-fill" style="width:'+Math.max(f.total/maxf*100,5)+'%;background:'+COLORS[(i+3)%COLORS.length]+'">'+Math.round(f.total/maxf*100)+'%</div></div><span class="chart-bar-value">'+fmt(f.total)+'</span></div>').join('');}
}
document.getElementById('formFat').addEventListener('submit',async function(e){
  e.preventDefault();
  // Lançamento direto no Fat: vai para a tabela própria do Fat, NÃO entra no Acerto
  const r=await api('POST','/api/fat',{data:document.getElementById('fat-data').value,descricao:document.getElementById('fat-desc').value,valor:parseFloat(document.getElementById('fat-valor').value)||0,categoria:document.getElementById('fat-cat').value,tipo_nota:document.getElementById('fat-nota').value});
  if(r.error){toast(r.error,'error');return;}
  this.reset();setToday('fat-data');populateCats();toast('Lançado no Fat (não entra no Acerto)!');refreshAll();
});
async function renderFat(){
  let items=await api('GET','/api/fat?mes='+gM()),total=0;
  document.querySelector('#tabelaFat tbody').innerHTML=items.map(i=>{total+=i.saida||0;
    let direto=i.origem==='fat';
    let selo=direto?'<span class="badge badge-purple" style="font-size:.62rem;padding:1px 7px;margin-left:6px" title="Lançado direto no Fat — não entra no Acerto">Fat</span>':'<span class="badge" style="font-size:.62rem;padding:1px 7px;margin-left:6px;background:var(--bg3);color:var(--text3)" title="Marcado como recorrente no Acerto Financeiro">Acerto</span>';
    let acoes=direto
      ?'<button class="btn-edit" onclick="NR.editRow(\'fat-direto\',\''+i.id+'\')"><i class="fas fa-edit"></i></button><button class="btn btn-sm btn-danger" onclick="NR.delFatDir(\''+i.id+'\')"><i class="fas fa-trash"></i></button>'
      :'<button class="btn-edit" onclick="NR.editRow(\'fat\',\''+i.id+'\')"><i class="fas fa-edit"></i></button><button class="btn btn-sm btn-danger" onclick="NR.delAc(\''+i.id+'\')"><i class="fas fa-trash"></i></button>';
    return'<tr data-id="'+i.id+'" data-row="'+encodeURIComponent(JSON.stringify(i))+'"><td>'+fD(i.data)+'</td><td>'+i.descricao+selo+'</td><td class="tipo-saida">'+fmt(i.saida)+'</td><td>'+i.categoria+'</td><td>'+acoes+'</td></tr>';}).join('');
  document.getElementById('fat-total').textContent=fmt(total);
  // Chart por categoria
  let agr={};items.forEach(i=>{let c=i.categoria||'Outros';agr[c]=(agr[c]||0)+(i.saida||0);});
  let cats=Object.entries(agr).map(([categoria,total])=>({categoria,total})).sort((a,b)=>b.total-a.total);
  let ch=document.getElementById('chartFat');
  if(!cats.length){ch.innerHTML='<p style="color:var(--text3)">Sem dados recorrentes</p>';return;}
  let max=Math.max(...cats.map(c=>c.total));
  ch.innerHTML=cats.map((c,i)=>'<div class="chart-bar-row"><span class="chart-bar-label">'+c.categoria+'</span><div class="chart-bar-track"><div class="chart-bar-fill" style="width:'+Math.max(c.total/max*100,5)+'%;background:'+COLORS[i%COLORS.length]+'">'+Math.round(c.total/max*100)+'%</div></div><span class="chart-bar-value">'+fmt(c.total)+'</span></div>').join('');
}
// CONTAS A PAGAR
document.getElementById('formContaPagar').addEventListener('submit',async function(e){e.preventDefault();await api('POST','/api/contas-pagar',{vencimento:document.getElementById('cp-venc').value,descricao:document.getElementById('cp-desc').value,valor:parseFloat(document.getElementById('cp-valor').value),categoria:document.getElementById('cp-cat').value,fornecedor:document.getElementById('cp-forn').value,recorrente:document.getElementById('cp-rec').value==='1',tipo_nota:document.getElementById('cp-nota').value,a_chegar:document.getElementById('cp-achegar').value==='1'});this.reset();setToday('cp-venc');populateCats();toast('Conta salva!');refreshAll();});
async function renderContasPagar(){
  let items=await api('GET','/api/contas-pagar?mes='+gM()),tp=0,tpg=0;
  let caixas=await api('GET','/api/caixas');
  chequePagContas=items;
  if(soIAContas)items=items.filter(i=>iaEventos(i.ia_log).length);
  const btnIA=document.getElementById('btnSoIA');
  if(btnIA){btnIA.classList.toggle('btn-primary',soIAContas);btnIA.classList.toggle('btn-outline',!soIAContas);}
  const btn = document.getElementById('btnToggleOcultarPagas');
  if (btn) {
    btn.innerHTML = ocultarContasPagas 
      ? '<i class="fas fa-eye-slash"></i> Ocultando Pagas' 
      : '<i class="fas fa-eye"></i> Mostrando Pagas';
  }
  let colabOpts='<option value="">—</option><option value="A Pagar">A Pagar</option>'+COLABS.map(c=>'<option value="'+c.nome+'">'+c.nome+'</option>').join('');
  let caixaOpts='<option value="0">—</option>'+caixas.map(cx=>'<option value="'+cx.id+'">'+cx.nome+' ('+fmt(cx.saldo)+')</option>').join('');
  let tb=document.querySelector('#tabelaContasPagar tbody');
  tb.innerHTML=items.map(i=>{
    let pago=i.pago_por&&i.pago_por!==''&&i.pago_por!=='A Pagar';
    let boletoN=!i.boleto_chegou;
    let cls=pago?'row-pago':(boletoN?'row-boleto-pendente':'');
    if(pago)tpg+=i.valor;else tp+=i.valor;
    if(ocultarContasPagas && pago)return'';
    let chqBtn=pago?'':'<button class="btn-cheque-pay" onclick="NR.openChequePag(\''+i.id+'\')" title="Pagar com cheque"><i class="fas fa-money-check-alt"></i> Cheque</button> ';
    let cxSel='<select class="inline-select" onchange="NR.setCaixaPago(\''+i.id+'\',this.value)">'+caixaOpts.replace('value="'+(i.caixa_id||0)+'"','value="'+(i.caixa_id||0)+'" selected')+'</select>';
    let achegar=i.a_chegar?'<span style="background:var(--amber);color:#000;padding:1px 6px;border-radius:4px;font-size:10px;font-weight:700;margin-left:4px"><i class="fas fa-truck-loading"></i> A CHEGAR</span>':'';
    let chegarBtn=i.a_chegar?'<button class="btn btn-sm" style="background:var(--green);color:#fff;font-size:10px" onclick="NR.marcarChegou(\''+i.id+'\')" title="Marcar como chegou"><i class="fas fa-check"></i> Chegou</button> ':'<button class="btn btn-sm" style="background:var(--bg3);color:var(--amber);font-size:10px;border:1px solid var(--amber)" onclick="NR.toggleAChegar(\''+i.id+'\')" title="Marcar como produto a chegar"><i class="fas fa-truck-loading"></i></button> ';
    let cb=pago?'<td></td>':'<td><input type="checkbox" class="cp-sel-cb" data-id="'+i.id+'" data-valor="'+i.valor+'" onchange="NR.updateCpBatch()"></td>';
    return'<tr data-id="'+i.id+'" data-row="'+encodeURIComponent(JSON.stringify(i))+'" class="'+cls+'">'+cb+'<td>'+fD(i.vencimento)+'</td><td>'+i.descricao+achegar+seloIA(iaEventos(i.ia_log))+'</td><td>'+fmt(i.valor)+'</td><td>'+i.categoria+'</td><td>'+(i.fornecedor||'—')+'</td><td>'+(i.recorrente?'Sim':'Não')+'</td><td>'+(i.tipo_nota||'—')+'</td><td><button class="inline-toggle '+(i.boleto_chegou?'is-yes':'is-no')+'" onclick="NR.toggleBoleto(\''+i.id+'\','+(! i.boleto_chegou?1:0)+')">'+(i.boleto_chegou?'Sim':'Não')+'</button></td><td><select class="inline-select" onchange="NR.setPago(\''+i.id+'\',this.value)">'+colabOpts.replace('value="'+(i.pago_por||'')+'"','value="'+(i.pago_por||'')+'" selected')+'</select></td><td>'+cxSel+'</td><td>'+(i.comprovante?'<button class="btn btn-sm" style="background:var(--green);color:#fff;font-size:10px" onclick="NR.verComprovante(\''+i.id+'\')" title="Ver comprovante"><i class="fas fa-paperclip"></i></button> ':'<button class="btn btn-sm" style="background:var(--bg3);color:var(--text3);font-size:10px;border:1px solid var(--border)" onclick="NR.anexarComprovante(\''+i.id+'\')" title="Anexar comprovante"><i class="fas fa-paperclip"></i></button> ')+(i.pedido_arquivo?'<button class="btn btn-sm" style="background:#ea580c;color:#fff;font-size:10px" onclick="NR.verPedidoWa(\''+i.id+'\')" title="Ver pedido de compra / OS / nota"><i class="fas fa-file-invoice"></i></button> ':'')+(i.boleto_arquivo?'<button class="btn btn-sm" style="background:#2563eb;color:#fff;font-size:10px" onclick="NR.verBoletoWa(\''+i.id+'\')" title="Ver boleto'+(i.linha_digitavel?' - linha: '+i.linha_digitavel:'')+'"><i class="fas fa-barcode"></i></button> ':'')+chegarBtn+'<button class="btn-edit" onclick="NR.editRow(\'contas-pagar\',\''+i.id+'\')"><i class="fas fa-edit"></i></button> '+chqBtn+'<button class="btn btn-sm btn-danger" onclick="NR.delCP(\''+i.id+'\')"><i class="fas fa-trash"></i></button></td></tr>';
  }).join('');
  document.getElementById('cp-total-pend').textContent=fmt(tp);
  document.getElementById('cp-total-pago').textContent=fmt(tpg);
  // Atualizar pagador do batch bar
  let batchSel=document.getElementById('cpBatchPagador');
  batchSel.innerHTML='<option value="">— Escolha —</option>'+COLABS.map(c=>'<option value="'+c.nome+'">'+c.nome+'</option>').join('');
  document.getElementById('cpBatchBar').style.display='none';
  document.getElementById('cpSelectAll').checked=false;
}
function toggleOcultarPagas(){
  ocultarContasPagas=!ocultarContasPagas;
  renderContasPagar();
}
function updateCpBatch(){
  let cbs=document.querySelectorAll('.cp-sel-cb:checked');
  let total=0;cbs.forEach(cb=>total+=parseFloat(cb.dataset.valor)||0);
  let bar=document.getElementById('cpBatchBar');
  if(cbs.length>0){bar.style.display='flex';document.getElementById('cpBatchCount').textContent=cbs.length;document.getElementById('cpBatchTotal').textContent=fmt(total);}
  else{bar.style.display='none';}
}
function toggleAllCp(checked){
  document.querySelectorAll('.cp-sel-cb').forEach(cb=>{cb.checked=checked;});
  updateCpBatch();
}
function limparSelecaoCp(){
  document.querySelectorAll('.cp-sel-cb').forEach(cb=>{cb.checked=false;});
  document.getElementById('cpSelectAll').checked=false;
  updateCpBatch();
}
async function pagarSelecionadas(){
  let pagador=document.getElementById('cpBatchPagador').value;
  if(!pagador){toast('Escolha quem vai pagar!','error');return;}
  let cbs=document.querySelectorAll('.cp-sel-cb:checked');
  if(!cbs.length){toast('Nenhuma conta selecionada','error');return;}
  let total=0;cbs.forEach(cb=>total+=parseFloat(cb.dataset.valor)||0);
  if(!confirm('Pagar '+cbs.length+' contas no valor total de '+fmt(total)+' por '+pagador+'?'))return;
  let promises=[];
  cbs.forEach(cb=>promises.push(api('PUT','/api/contas-pagar/'+cb.dataset.id,{pago_por:pagador})));
  await Promise.all(promises);
  toast(cbs.length+' contas pagas por '+pagador+'!');
  refreshAll();
}
// PRODUTOS A CHEGAR
async function renderAChegar(){
  let items=await api('GET','/api/a-chegar');
  let badge=document.getElementById('badge-achegar');
  if(items.length){badge.textContent=items.length;badge.style.display='inline';}else{badge.style.display='none';}
  document.getElementById('achegar-total').textContent=items.length;
  let tb=document.querySelector('#tabelaAChegar tbody');
  if(!items.length){tb.innerHTML='<tr><td colspan="5" style="text-align:center;padding:20px;color:var(--text3)"><i class="fas fa-check-circle" style="font-size:2rem;margin-bottom:8px;display:block;color:var(--green)"></i>Todos os produtos chegaram!</td></tr>';return;}
  tb.innerHTML=items.map(i=>'<tr><td>'+fD(i.vencimento)+'</td><td>'+i.descricao+'</td><td>'+fmt(i.valor)+'</td><td>'+(i.fornecedor||'—')+'</td><td><button class="btn btn-sm" style="background:var(--green);color:#fff" onclick="NR.marcarChegou(\''+i.id+'\',\''+i.origem+'\')"><i class="fas fa-check"></i> Chegou</button></td></tr>').join('');
}
async function marcarChegou(id, origem='contas-pagar'){
  let msg = origem==='acerto' ? 'Marcar produto como chegou?' : 'Marcar produto como chegou? (Todas as parcelas do mesmo produto serão desmarcadas)';
  if(!confirm(msg))return;
  if(origem==='acerto'){
    await api('PUT','/api/acerto/'+id+'/chegou');
  } else {
    await api('PUT','/api/contas-pagar/'+id+'/chegou');
  }
  toast('Produto marcado como chegou!');
  refreshAll();
}
async function toggleAChegar(id, origem='contas-pagar'){
  if(origem==='acerto'){
    await api('PUT','/api/acerto/'+id+'/a-chegar');
  } else {
    await api('PUT','/api/contas-pagar/'+id+'/a-chegar');
  }
  toast('Marcado como produto a chegar!');
  refreshAll();
}
// PAGAR COM CHEQUE (MODAL)
async function openChequePag(contaId, context='contas-pagar'){
  chequePagContext=context;
  let conta=null;
  if(context==='contas-pagar') conta=chequePagContas.find(c=>c.id===contaId);
  else conta=acertoFinanceiroGeral.find(c=>c.id===contaId);
  if(!conta)return;
  chequePagContaId=contaId;
  let valor = context==='contas-pagar' ? conta.valor : conta.saida;
  document.getElementById('chequePagInfo').innerHTML=
    '<div class="cpag-info-line"><span>Descrição:</span><b>'+conta.descricao+'</b></div>'+
    '<div class="cpag-info-line"><span>Fornecedor:</span><b>'+(conta.fornecedor||'—')+'</b></div>'+
    '<div class="cpag-info-line"><span>Valor:</span><b style="color:var(--red);font-size:1.1rem">'+fmt(valor)+'</b></div>';
  let cheques=await api('GET','/api/cheques?mes='+gM());
  let pendentes=cheques.filter(c=>c.status==='pendente');
  let list=document.getElementById('chequePagList');
  list.innerHTML=pendentes.length ? pendentes.map(c=>
    '<label style="display:flex;align-items:center;gap:8px;padding:6px;border-bottom:1px solid var(--border);cursor:pointer;font-size:13px">' +
    '<input type="checkbox" class="chq-pag-cb" value="'+c.id+'" data-valor="'+c.valor+'" data-label="'+(c.numero?'Nº '+c.numero:c.cliente)+'" onchange="NR.calcChequePag()"> ' +
    (c.numero?'Nº '+c.numero+' — ':'')+c.cliente+(c.dono_cheque?' ('+c.dono_cheque+')':'')+' — '+fmt(c.valor)+(c.bom_para?' (Bom p/ '+fD(c.bom_para)+')':'')+' ['+c.dias+'d]' +
    '</label>'
  ).join('') : '<div style="color:var(--text3);font-size:13px;text-align:center;padding:10px">Nenhum cheque disponível</div>';
  list.dataset.contaValor=valor;
  list.dataset.contaForn=conta.fornecedor||conta.descricao;
  document.getElementById('chequePagCalc').style.display='none';
  document.getElementById('btnConfirmChequePag').disabled=true;
  document.getElementById('modalCheque').style.display='flex';
}
function calcChequePag(){
  let list=document.getElementById('chequePagList'),calc=document.getElementById('chequePagCalc'),btn=document.getElementById('btnConfirmChequePag');
  let cbs=Array.from(document.querySelectorAll('.chq-pag-cb:checked'));
  if(cbs.length===0){calc.style.display='none';btn.disabled=true;return;}
  let chequeV=cbs.reduce((sum,cb)=>sum+parseFloat(cb.dataset.valor),0);
  let contaV=parseFloat(list.dataset.contaValor)||0;
  let resto=contaV-chequeV;
  calc.style.display='';
  btn.disabled=false;
  calc.innerHTML='<div class="cpag-calc-box">'+
    '<div class="cpag-calc-line"><span>Valor da Conta:</span><b style="color:var(--text)">'+fmt(contaV)+'</b></div>'+
    '<div class="cpag-calc-line"><span>Valor do(s) Cheque(s) ('+cbs.length+'):</span><b style="color:var(--green)">- '+fmt(chequeV)+'</b></div>'+
    '<div class="cpag-calc-line result"><span>'+(resto>0?'💵 Pagar em Dinheiro:':'✅ Cheques cobrem tudo')+'</span><b style="color:'+(resto>0?'var(--amber)':'var(--green)')+'">'+
    (resto>0?fmt(resto):(resto<0?'Troco: '+fmt(Math.abs(resto)):'R$ 0,00'))+'</b></div></div>';
}
async function confirmChequePag(){
  let list=document.getElementById('chequePagList');
  let cbs=Array.from(document.querySelectorAll('.chq-pag-cb:checked'));
  if(cbs.length===0||!chequePagContaId)return;
  let forn=list.dataset.contaForn;
  let chequeV=cbs.reduce((sum,cb)=>sum+parseFloat(cb.dataset.valor),0);
  let contaV=parseFloat(list.dataset.contaValor)||0;
  let resto=contaV-chequeV;
  for(let cb of cbs){
    await api('PUT','/api/cheques/'+cb.value+'/destino',{destino:forn});
  }
  let labels=cbs.map(cb=>cb.dataset.label).join(', ');
  let pagLabel='Cheques: '+labels;
  if(chequePagContext==='contas-pagar'){
    await api('PUT','/api/contas-pagar/'+chequePagContaId,{pago_por:pagLabel});
  }else{
    await api('PUT','/api/acerto/'+chequePagContaId,{origem_conta_pagar:pagLabel});
  }
  closeChequePag();
  let msg='Conta paga com cheque(s)!';
  if(resto>0)msg+=' Falta '+fmt(resto)+' em dinheiro.';
  toast(msg);refreshAll();
}
function closeChequePag(){document.getElementById('modalCheque').style.display='none';chequePagContaId='';}
document.getElementById('btnConfirmChequePag').addEventListener('click',confirmChequePag);
// DROGARIA
document.getElementById('formDrogaria').addEventListener('submit',async function(e){e.preventDefault();await api('POST','/api/drogaria',{data:document.getElementById('drog-data').value,tipo:document.getElementById('drog-tipo').value,descricao:document.getElementById('drog-desc').value,valor:parseFloat(document.getElementById('drog-valor').value),categoria:'Geral'});this.reset();setToday('drog-data');toast('Salvo!');refreshAll();});
async function renderDrogaria(){
  let items=await api('GET','/api/drogaria?mes='+gM()),te=0,ts=0,saldo=0;
  document.querySelector('#tabelaDrogaria tbody').innerHTML=items.map(i=>{
    if(i.tipo==='entrada'){te+=i.valor;saldo+=i.valor;}else{ts+=i.valor;saldo-=i.valor;}
    let tipoLabel=i.tipo==='entrada'?'Crédito':'Débito';
    let tipoClass=i.tipo==='entrada'?'tipo-entrada':'tipo-saida';
    return'<tr data-id="'+i.id+'" data-row="'+encodeURIComponent(JSON.stringify(i))+'"><td>'+fD(i.data)+'</td><td class="'+tipoClass+'">'+(i.tipo==='entrada'?'↑ ':'↓ ')+tipoLabel+'</td><td>'+i.descricao+'</td><td class="'+tipoClass+'">'+fmt(i.valor)+'</td><td style="color:'+(saldo>=0?'var(--green)':'var(--red)')+'">'+fmt(saldo)+'</td><td><button class="btn-edit" onclick="NR.editRow(\'drogaria\',\''+i.id+'\')"><i class="fas fa-edit"></i></button><button class="btn btn-sm btn-danger" onclick="NR.del(\'drogaria\',\''+i.id+'\')"><i class="fas fa-trash"></i></button></td></tr>';
  }).join('');
  document.getElementById('drog-total-ent').textContent=fmt(te);
  document.getElementById('drog-total-sai').textContent=fmt(ts);
  document.getElementById('drog-saldo').textContent=fmt(te-ts);
  let s=te-ts,card=document.getElementById('drogSaldoCard');
  if(s>0)card.innerHTML='<h2 style="color:var(--green);font-size:2rem">'+fmt(s)+'</h2><p style="color:var(--text3)">Loja deve para Drogaria</p>';
  else if(s<0)card.innerHTML='<h2 style="color:var(--red);font-size:2rem">'+fmt(Math.abs(s))+'</h2><p style="color:var(--text3)">Drogaria deve para Loja</p>';
  else card.innerHTML='<h2 style="color:var(--text2);font-size:2rem">R$ 0,00</h2><p style="color:var(--text3)">Sem saldo pendente</p>';
}
// CHEQUES
let cv=document.getElementById('chq-valor'),ct=document.getElementById('chq-taxa'),cl=document.getElementById('chq-lucro'),cd=document.getElementById('chq-dias'),cdata=document.getElementById('chq-data'),cvenc=document.getElementById('chq-venc'),cbom=document.getElementById('chq-bompara'),cte=document.getElementById('chq-taxa-extra');
function calcChqDias(){let d1=cdata.value,d2=cvenc.value;if(d1&&d2){let dias=Math.max(Math.round((new Date(d2)-new Date(d1))/(86400000)),1);cd.value=dias;return dias;}cd.value='';return 0;}
function calcChqLucro(){let dias=calcChqDias(),v=parseFloat(cv.value)||0,t=parseFloat(ct.value)||0,extra=parseFloat(cte.value)||0;if(dias>0&&v>0){let lucro=v*t/100*dias/30+extra;cl.value=fmt(lucro);updateValorPassar();}else{cl.value='';document.getElementById('chq-valor-passar').value='';}}
function updateValorPassar(){let v=parseFloat(cv.value)||0,lucroStr=cl.value.replace(/[^\d,.-]/g,'').replace('.','').replace(',','.'),lucro=parseFloat(lucroStr)||0;let vp=document.getElementById('chq-valor-passar');if(document.getElementById('chq-juros-ant').checked){vp.value=fmt(v-lucro);vp.style.color='var(--green)';vp.style.fontWeight='bold';}else{vp.value='';vp.style.color='';}}
cv.addEventListener('input',calcChqLucro);
ct.addEventListener('input',calcChqLucro);
cdata.addEventListener('change',calcChqLucro);
cvenc.addEventListener('change',calcChqLucro);
cte.addEventListener('input',calcChqLucro);
document.getElementById('chq-juros-ant').addEventListener('change',updateValorPassar);
document.getElementById('formCheque').addEventListener('submit',async function(e){e.preventDefault();let dias=calcChqDias();let extra=parseFloat(cte.value)||0;await api('POST','/api/cheques',{numero:document.getElementById('chq-numero').value,data:cdata.value,cliente:document.getElementById('chq-cliente').value,dono_cheque:document.getElementById('chq-dono').value,valor:parseFloat(cv.value),taxa:parseFloat(ct.value),dias:dias,bom_para:cbom.value,origem_dinheiro:document.getElementById('chq-origem').value,vencimento:cvenc.value,status:document.getElementById('chq-status').value,juros_antecipado:document.getElementById('chq-juros-ant').checked,taxa_extra:extra});this.reset();setToday('chq-data');setToday('chq-venc');setToday('chq-bompara');ct.value='5';cte.value='0';cl.value='';cd.value='';document.getElementById('chq-valor-passar').value='';toast('Cheque salvo!');refreshAll();});
function renderChequesRow(i){
  let hoje=new Date().toISOString().split('T')[0];
  let dias=i.dias||Math.max(Math.round((new Date(i.vencimento)-new Date(i.data))/86400000),1);
  let bp=i.bom_para?fD(i.bom_para):fD(i.data);
  let bpClass='';
  if(i.status==='pendente'){bpClass=i.bom_para&&i.bom_para>hoje?' style="color:var(--amber)"':' style="color:var(--green)"';}
  let destCell='<input type="text" class="inline-input" value="'+(i.destino||'').replace(/"/g,'&quot;')+'" placeholder="p/ quem?" onchange="NR.setDest(\''+i.id+'\',this.value)" style="width:100px;padding:4px 6px;background:var(--card);border:1px solid var(--border);border-radius:4px;color:var(--text1);font-size:12px">';
  let statusLabel={'pendente':'A Retirar','retirado':'Retirado','compensado':'Compensado','devolvido':'Devolvido'};
  let sl=i.status||'pendente';
  let jaLabel=i.juros_antecipado?'<span style="font-size:.6rem;background:var(--amber);color:#000;padding:1px 5px;border-radius:4px;margin-left:4px">JA</span>':'';
  let extraLabel=(i.taxa_extra&&i.taxa_extra>0)?'<span style="font-size:.6rem;background:var(--purple);color:#fff;padding:1px 5px;border-radius:4px;margin-left:4px">+'+fmt(i.taxa_extra)+'</span>':'';
  return'<tr data-id="'+i.id+'" data-row="'+encodeURIComponent(JSON.stringify(i))+'"><td><input type="checkbox" class="chq-sel" data-id="'+i.id+'" onchange="NR.updateChqSelCount()" style="accent-color:var(--green);width:16px;height:16px;cursor:pointer"></td><td><b>'+(i.numero||'\u2014')+'</b></td><td>'+fD(i.data)+'</td><td>'+i.cliente+'</td><td>'+(i.dono_cheque||'—')+'</td><td>'+fmt(i.valor)+jaLabel+'</td><td>'+destCell+'</td><td'+bpClass+'>'+bp+'</td><td>'+dias+'d</td><td>'+i.taxa+'%/m'+extraLabel+'</td><td class="tipo-entrada">'+fmt(i.lucro)+'</td><td>'+(i.origem_dinheiro==='caixa-empresa'?'Caixa':'Celso')+'</td><td>'+fD(i.vencimento)+'</td><td class="status-'+sl+'">'+(statusLabel[sl]||sl)+'</td><td>'+'<button class="btn-edit" onclick="NR.editRow(\'cheques\',\''+i.id+'\')"><i class="fas fa-edit"></i></button><button class="btn btn-sm" style="background:var(--blue);color:#fff" onclick="NR.printRecibo(\''+i.id+'\')" title="Imprimir recibo"><i class="fas fa-print"></i></button>'+(sl==='pendente'?'<button class="btn btn-sm btn-primary" onclick="NR.comp(\''+i.id+'\')">'+'<i class="fas fa-check"></i></button>':'')+'<button class="btn btn-sm btn-danger" onclick="NR.del(\'cheques\',\''+i.id+'\')">'+'<i class="fas fa-trash"></i></button></td></tr>';
}
async function renderCheques(){
  let items=await api('GET','/api/cheques?mes='+gM());chequesCache=items;let tt=0,tl=0,pn=0;
  let filtro=document.getElementById('chq-filtro-status').value;
  let hoje=new Date().toISOString().split('T')[0],dispQ=0,dispV=0,preQ=0,preV=0,pendQ=0,pendV=0,lucroT=0;
  // Calcular totais com TODOS os itens antes de filtrar
  items.forEach(i=>{
    tt+=i.valor;tl+=i.lucro;
    if(i.status==='pendente'){
      pn++;pendQ++;pendV+=i.valor;lucroT+=i.lucro;
      let bp=i.bom_para||i.data;
      if(bp<=hoje){dispQ++;dispV+=i.valor;}else{preQ++;preV+=i.valor;}
    }
  });
  // Aplicar filtro
  let filtered=items;
  if(filtro!=='todos') filtered=items.filter(i=>i.status===filtro);
  document.querySelector('#tabelaCheques tbody').innerHTML=filtered.map(i=>renderChequesRow(i)).join('')||
    '<tr><td colspan="14" style="text-align:center;padding:20px;color:var(--text3)">Nenhum cheque neste filtro</td></tr>';
  document.getElementById('chq-total-trocado').textContent=fmt(tt);
  document.getElementById('chq-total-lucro').textContent=fmt(tl);
  document.getElementById('chq-pendentes').textContent=pn;
  document.getElementById('chq-disp-qtd').textContent=dispQ;
  document.getElementById('chq-disp-val').textContent=fmt(dispV);
  document.getElementById('chq-pre-qtd').textContent=preQ;
  document.getElementById('chq-pre-val').textContent=fmt(preV);
  document.getElementById('chq-pend-qtd').textContent=pendQ;
  document.getElementById('chq-pend-val').textContent=fmt(pendV);
  document.getElementById('chq-lucro-total').textContent=fmt(lucroT);
}
document.getElementById('chq-filtro-status').addEventListener('change',()=>renderCheques());
let chqBuscaTimer;
document.getElementById('chq-busca').addEventListener('input',function(){
  clearTimeout(chqBuscaTimer);
  let q=this.value.trim();
  document.getElementById('chq-busca-limpar').style.display=q?'inline-flex':'none';
  chqBuscaTimer=setTimeout(()=>chqBusca(),300);
});
async function chqBusca(){
  let q=document.getElementById('chq-busca').value.trim();
  if(!q){renderCheques();return;}
  let items=await api('GET','/api/cheques/busca?q='+encodeURIComponent(q));
  document.querySelector('#tabelaCheques tbody').innerHTML=items.length?items.map(i=>renderChequesRow(i)).join(''):'<tr><td colspan="14" style="text-align:center;padding:20px;color:var(--text3)">Nenhum cheque encontrado para "'+q+'"</td></tr>';
}
async function setDest(id,v){await api('PUT','/api/cheques/'+id+'/destino',{destino:v});toast('Destino salvo!');}
// SELEÇÃO MÚLTIPLA DE CHEQUES
function toggleAllChq(checked){document.querySelectorAll('.chq-sel').forEach(cb=>cb.checked=checked);updateChqSelCount();}
function updateChqSelCount(){
  let sels=document.querySelectorAll('.chq-sel:checked');
  let btn=document.getElementById('btnPrintSelecionados');
  document.getElementById('chqSelCount').textContent=sels.length;
  btn.style.display=sels.length>0?'inline-flex':'none';
}
function printSelecionados(){
  let ids=[];document.querySelectorAll('.chq-sel:checked').forEach(cb=>ids.push(cb.dataset.id));
  if(!ids.length){toast('Selecione ao menos um cheque','error');return;}
  let selecionados=chequesCache.filter(c=>ids.includes(c.id));
  let totalValor=0,totalLucro=0;
  selecionados.forEach(c=>{totalValor+=c.valor;totalLucro+=c.lucro;});
  let rows=selecionados.map((c,idx)=>{
    let valorPassar=c.juros_antecipado?(c.valor-c.lucro):c.valor;
    return'<tr>'
      +'<td style="padding:6px 10px;border-bottom:1px solid #ddd;text-align:center">'+(idx+1)+'</td>'
      +'<td style="padding:6px 10px;border-bottom:1px solid #ddd">'+(c.numero||'—')+'</td>'
      +'<td style="padding:6px 10px;border-bottom:1px solid #ddd">'+c.cliente+'</td>'
      +'<td style="padding:6px 10px;border-bottom:1px solid #ddd">'+(c.dono_cheque||'—')+'</td>'
      +'<td style="padding:6px 10px;border-bottom:1px solid #ddd;text-align:right">'+fmt(c.valor)+'</td>'
      +'<td style="padding:6px 10px;border-bottom:1px solid #ddd;text-align:center">'+c.taxa+'%'+(c.taxa_extra>0?' + '+fmt(c.taxa_extra):'')+'</td>'
      +'<td style="padding:6px 10px;border-bottom:1px solid #ddd;text-align:right;color:#16a34a;font-weight:bold">'+fmt(c.lucro)+'</td>'
      +'<td style="padding:6px 10px;border-bottom:1px solid #ddd;text-align:right">'+fmt(valorPassar)+(c.juros_antecipado?' (JA)':'')+'</td>'
      +'<td style="padding:6px 10px;border-bottom:1px solid #ddd">'+(c.bom_para?fD(c.bom_para):'—')+'</td>'
      +'<td style="padding:6px 10px;border-bottom:1px solid #ddd">'+fD(c.vencimento)+'</td>'
      +'</tr>';
  }).join('');
  let w=window.open('','_blank','width=900,height=700');
  w.document.write('<html><head><title>Resumo de Cheques Selecionados</title></head><body style="font-family:Arial,sans-serif;padding:20px;color:#222">'
    +'<div style="text-align:center;margin-bottom:20px"><h2 style="margin:0">Resumo de Cheques</h2><p style="color:#666;margin:4px 0">Data: '+new Date().toLocaleDateString('pt-BR')+' — '+selecionados.length+' cheque(s)</p></div>'
    +'<table style="width:100%;border-collapse:collapse;font-size:13px">'
    +'<thead><tr style="background:#1e293b;color:#fff"><th style="padding:8px 10px;text-align:center">#</th><th style="padding:8px 10px">Nº Cheque</th><th style="padding:8px 10px">Responsável</th><th style="padding:8px 10px">Dono</th><th style="padding:8px 10px;text-align:right">Valor</th><th style="padding:8px 10px;text-align:center">Taxa</th><th style="padding:8px 10px;text-align:right">Lucro</th><th style="padding:8px 10px;text-align:right">Valor Passado</th><th style="padding:8px 10px">Bom Para</th><th style="padding:8px 10px">Vencimento</th></tr></thead>'
    +'<tbody>'+rows+'</tbody>'
    +'<tfoot><tr style="background:#f1f5f9;font-weight:bold;font-size:14px">'
    +'<td colspan="4" style="padding:10px;text-align:right">TOTAIS:</td>'
    +'<td style="padding:10px;text-align:right">'+fmt(totalValor)+'</td>'
    +'<td style="padding:10px"></td>'
    +'<td style="padding:10px;text-align:right;color:#16a34a">'+fmt(totalLucro)+'</td>'
    +'<td style="padding:10px;text-align:right">'+fmt(totalValor-totalLucro)+'</td>'
    +'<td colspan="2" style="padding:10px"></td>'
    +'</tr></tfoot></table>'
    +'<div style="margin-top:30px;display:flex;justify-content:space-between;font-size:12px;color:#666">'
    +'<span>Total de cheques: '+selecionados.length+'</span>'
    +'<span>Valor total: '+fmt(totalValor)+'</span>'
    +'<span>Lucro total: '+fmt(totalLucro)+'</span>'
    +'</div>'
    +'</body></html>');
  w.document.close();
  w.focus();
  setTimeout(()=>w.print(),500);
}
// CONTA DONO
document.getElementById('formDono').addEventListener('submit',async function(e){e.preventDefault();await api('POST','/api/conta-dono',{data:document.getElementById('dono-data').value,tipo:document.getElementById('dono-tipo').value,descricao:document.getElementById('dono-desc').value,valor:parseFloat(document.getElementById('dono-valor').value)});this.reset();setToday('dono-data');toast('Salvo!');refreshAll();});
async function renderContaDono(){let items=await api('GET','/api/conta-dono?mes='+gM()),td=0,tc=0,sa=0;document.querySelector('#tabelaDono tbody').innerHTML=items.map(i=>{if(i.tipo==='debito'){td+=i.valor;sa+=i.valor;}else{tc+=i.valor;sa-=i.valor;}return'<tr data-id="'+i.id+'" data-row="'+encodeURIComponent(JSON.stringify(i))+'"><td>'+fD(i.data)+'</td><td class="tipo-'+i.tipo+'">'+(i.tipo==='debito'?'↑ Débito':'↓ Crédito')+'</td><td>'+i.descricao+seloIA(iaEventos(i.ia_log))+'</td><td class="tipo-'+i.tipo+'">'+fmt(i.valor)+'</td><td>'+fmt(Math.abs(sa))+'</td><td><button class="btn-edit" onclick="NR.editRow(\'conta-dono\',\''+i.id+'\')"><i class="fas fa-edit"></i></button><button class="btn btn-sm btn-danger" onclick="NR.del(\'conta-dono\',\''+i.id+'\')"><i class="fas fa-trash"></i></button></td></tr>';}).join('');document.getElementById('dono-total-deb').textContent=fmt(td);document.getElementById('dono-total-cred').textContent=fmt(tc);let s=td-tc;document.getElementById('dono-saldo').textContent=fmt(Math.abs(s))+(s>0?' (Deve)':s<0?' (A receber)':' (Zerado)');}
// COLABORADORES
document.getElementById('formColab').addEventListener('submit',async function(e){e.preventDefault();await api('POST','/api/colaboradores',{nome:document.getElementById('colab-nome').value.trim(),percentual:parseFloat(document.getElementById('colab-pct').value)});this.reset();toast('Adicionado!');refreshAll();});
async function renderColaboradores(){COLABS=await api('GET','/api/colaboradores');let d=await api('GET','/api/dashboard?mes='+gM()),l=d.summary.lojaEnt-d.summary.lojaSai,tp=0;COLABS.forEach(c=>tp+=c.percentual);document.getElementById('colabList').innerHTML=COLABS.map(c=>{let v=l*c.percentual/100,ini=c.nome.split(' ').map(w=>w[0]).join('').substring(0,2).toUpperCase();return'<div class="colab-card"><div class="avatar">'+ini+'</div><div class="colab-info"><div class="name">'+c.nome+'</div><div class="pct">'+c.percentual+'%</div><div class="commission">'+fmt(v)+'</div></div><button class="btn btn-sm btn-outline" onclick="NR.editColab('+c.id+')" title="Editar" style="margin-right:4px;padding:4px 8px"><i class="fas fa-edit"></i></button><button class="btn btn-sm btn-outline" onclick="NR.openReciboColab('+c.id+')" title="Imprimir recibo" style="margin-right:4px;padding:4px 8px"><i class="fas fa-print"></i></button><button class="btn-remove" onclick="NR.delC('+c.id+')"><i class="fas fa-times"></i></button></div>';}).join('');document.getElementById('colab-total-pct').textContent=tp.toFixed(1)+'%';document.getElementById('colab-base-valor').textContent=fmt(l);}
// DISTRIBUIÇÃO
async function renderDistribuicao(){let d=await api('GET','/api/dashboard?mes='+gM()),s=d.summary,c=d.config,co=d.colaboradores;let ll=s.lojaEnt-s.lojaSai,ld=s.drogEnt-s.drogSai,lm=s.movEnt-s.movSai,lt=ll+ld+s.chqLucro-s.cpPago+lm;let vA=ll*c.pctAdmin/100,vD=ll*c.pctDono/100,vR=ll*c.pctReserva/100,tc=0;co.forEach(x=>tc+=ll*x.percentual/100);document.getElementById('distribGrid').innerHTML='<div class="distrib-item"><div class="distrib-bar" style="--pct:'+c.pctAdmin+'%;--clr:#00d4aa"><span>'+c.pctAdmin+'%</span></div><p>Cássio</p><h2>'+fmt(vA)+'</h2></div><div class="distrib-item"><div class="distrib-bar" style="--pct:'+c.pctDono+'%;--clr:#f59e0b"><span>'+c.pctDono+'%</span></div><p>Celso</p><h2>'+fmt(vD)+'</h2></div><div class="distrib-item"><div class="distrib-bar" style="--pct:'+c.pctReserva+'%;--clr:#6366f1"><span>'+c.pctReserva+'%</span></div><p>Reserva</p><h2>'+fmt(vR)+'</h2></div><div class="distrib-item" style="border-color:var(--pink)"><p>Comissões</p><h2 style="color:var(--pink)">'+fmt(tc)+'</h2><small style="color:var(--text3)">Base: Lucro Loja</small></div>';let h='<div class="line"><span>Receita Loja</span><b>'+fmt(s.lojaEnt)+'</b></div><div class="line"><span>(-) Despesas Loja</span><b>'+fmt(s.lojaSai)+'</b></div><div class="line"><span>= Lucro Loja</span><b>'+fmt(ll)+'</b></div><div class="line"><span>Lucro Drogaria</span><b>'+fmt(ld)+'</b></div><div class="line"><span>Lucro Cheques</span><b>'+fmt(s.chqLucro)+'</b></div><div class="line"><span>(-) Contas Pagas</span><b style="color:var(--red)">-'+fmt(s.cpPago)+'</b></div><div class="line"><span>Movimentação</span><b>'+fmt(lm)+'</b></div><div class="line total"><span>LUCRO TOTAL</span><b>'+fmt(lt)+'</b></div>';co.forEach(x=>h+='<div class="line comissao"><span>→ '+x.nome+' ('+x.percentual+'%)</span><b>'+fmt(ll*x.percentual/100)+'</b></div>');document.getElementById('calcSummary').innerHTML=h;}
// DASHBOARD
async function renderDashboard(){let d=await api('GET','/api/dashboard?mes='+gM()),s=d.summary,c=d.config,co=d.colaboradores,caixas=d.caixas||[];let ll=s.lojaEnt-s.lojaSai,ld=s.drogEnt-s.drogSai,lm=s.movEnt-s.movSai,lt=ll+ld+s.chqLucro-s.cpPago+lm,tc=0;co.forEach(x=>tc+=ll*x.percentual/100);document.getElementById('dash-receita-loja').textContent=fmt(ll);document.getElementById('dash-receita-drogaria').textContent=fmt(ld);document.getElementById('dash-lucro-cheques').textContent=fmt(s.chqLucro);document.getElementById('dash-lucro-total').textContent=fmt(lt);document.getElementById('dash-parte-admin').textContent=fmt(ll*c.pctAdmin/100);document.getElementById('dash-parte-dono').textContent=fmt(ll*c.pctDono/100);document.getElementById('dash-parte-colab').textContent=fmt(tc);document.getElementById('dash-reserva').textContent=fmt(ll*c.pctReserva/100);document.getElementById('dash-label-admin').textContent='Parte Cássio ('+c.pctAdmin+'%)';document.getElementById('dash-label-dono').textContent='Parte Celso ('+c.pctDono+'%)';  let sd=s.donoDeb-s.donoCred;
  let elPessoal=document.getElementById('dash-saldo-celso-pessoal');
  if(elPessoal){
    elPessoal.textContent=fmt(Math.abs(sd))+(sd>0?' (Celso deve)':sd<0?' (Crédito Celso)':' (Zerado)');
    elPessoal.style.color=sd>0?'var(--red)':'var(--green)';
  }
  let elDrog=document.getElementById('dash-saldo-celso-drogaria');
  if(elDrog){
    elDrog.textContent=fmt(Math.abs(ld))+(ld>0?' (Crédito Drog.)':ld<0?' (Drogaria deve)':' (Zerado)');
    elDrog.style.color=ld>0?'var(--green)':'var(--red)';
  }
  let totalDebt=sd-ld;
  let elTotal=document.getElementById('dash-saldo-celso-total');
  if(elTotal){
    elTotal.textContent=fmt(Math.abs(totalDebt))+(totalDebt>0?' (Celso deve)':totalDebt<0?' (Empresa deve)':' (Zerado)');
    elTotal.style.color=totalDebt>0?'var(--red)':'var(--green)';
  }
  // Caixas no dashboard
  let dc=document.getElementById('dashCaixasCards');
  if(!caixas.length){dc.innerHTML='<p style="color:var(--text3)">Nenhum caixa cadastrado</p>';return;}
  dc.innerHTML=caixas.map(cx=>{let cor=cx.saldo>=0?'card-green':'card-red';return'<div class="card '+cor+'"><div class="card-icon"><i class="fas fa-cash-register"></i></div><div class="card-info"><span class="card-label">'+cx.nome+'</span><span class="card-value">'+fmt(cx.saldo)+'</span></div></div>';}).join('');
}
// CONFIG
async function renderConfig(){CFG=await api('GET','/api/config');if(CFG.categoriasLoja)CFG.categoriasLoja.sort((a,b)=>a.localeCompare(b));if(CFG.categoriasDrog)CFG.categoriasDrog.sort((a,b)=>a.localeCompare(b));if(CFG.fornecedores)CFG.fornecedores.sort((a,b)=>a.localeCompare(b));document.getElementById('cfg-pct-admin').value=CFG.pctAdmin;document.getElementById('cfg-pct-dono').value=CFG.pctDono;document.getElementById('cfg-pct-reserva').value=CFG.pctReserva;let t=CFG.pctAdmin+CFG.pctDono+CFG.pctReserva;document.getElementById('cfg-pct-total').value=t.toFixed(1)+'%'+(t===100?' ✓':t<100?' (falta '+(100-t).toFixed(1)+'%)':' (excede)');document.getElementById('catLojaList').innerHTML=CFG.categoriasLoja.map((c,i)=>'<div class="tag-item"><span>'+c+'</span><button class="tag-remove" onclick="NR.delCL('+i+')"><i class="fas fa-times"></i></button></div>').join('');document.getElementById('catDrogList').innerHTML=CFG.categoriasDrog.map((c,i)=>'<div class="tag-item"><span>'+c+'</span><button class="tag-remove" onclick="NR.delCD('+i+')"><i class="fas fa-times"></i></button></div>').join('');document.getElementById('fornList').innerHTML=(CFG.fornecedores||[]).map((f,i)=>'<div class="tag-item"><span>'+f+'</span><button class="tag-remove" onclick="NR.delForn('+i+')"><i class="fas fa-times"></i></button></div>').join('');populateCats();document.getElementById('cfg-gemini-key').value=CFG.gemini_api_key||'';document.getElementById('cfg-gemini-model').value=CFG.gemini_model||'';document.getElementById('cfg-fiscal-cbs').value=CFG.fiscal_cbs_aliq||'';document.getElementById('cfg-fiscal-alerta').value=CFG.fiscal_alerta_preco_pct||'';let avisoGem=document.getElementById('pedidoGeminiAviso');if(avisoGem)avisoGem.style.display='none';document.getElementById('cfg-ftp-host').value=CFG.ftp_host||'';document.getElementById('cfg-ftp-user').value=CFG.ftp_user||'';document.getElementById('cfg-ftp-pass').value=CFG.ftp_pass||'';document.getElementById('cfg-ftp-path').value=CFG.ftp_path||'/backups';document.getElementById('cfg-google-credentials').value=CFG.google_credentials||'';document.getElementById('cfg-google-folder').value=CFG.google_folder_id||'';loadBackupStatus();}
document.getElementById('formPercentuais').addEventListener('submit',async function(e){e.preventDefault();await api('PUT','/api/config',{pctAdmin:parseFloat(document.getElementById('cfg-pct-admin').value),pctDono:parseFloat(document.getElementById('cfg-pct-dono').value),pctReserva:parseFloat(document.getElementById('cfg-pct-reserva').value)});toast('Salvo!');refreshAll();});
document.getElementById('formCatLoja').addEventListener('submit',async function(e){e.preventDefault();let v=document.getElementById('cfg-cat-loja').value.trim();if(!v)return;CFG.categoriasLoja.push(v);await api('PUT','/api/config',{categoriasLoja:CFG.categoriasLoja});document.getElementById('cfg-cat-loja').value='';toast('Adicionada!');refreshAll();});
document.getElementById('formCatDrog').addEventListener('submit',async function(e){e.preventDefault();let v=document.getElementById('cfg-cat-drog').value.trim();if(!v)return;CFG.categoriasDrog.push(v);await api('PUT','/api/config',{categoriasDrog:CFG.categoriasDrog});document.getElementById('cfg-cat-drog').value='';toast('Adicionada!');refreshAll();});
document.getElementById('formFornecedor').addEventListener('submit',async function(e){e.preventDefault();let v=document.getElementById('cfg-forn').value.trim();if(!v)return;if(!CFG.fornecedores)CFG.fornecedores=[];CFG.fornecedores.push(v);await api('PUT','/api/config',{fornecedores:CFG.fornecedores});document.getElementById('cfg-forn').value='';toast('Fornecedor adicionado!');refreshAll();});
// BACKUP CONFIG
document.getElementById('formBackupFTP').addEventListener('submit',async function(e){e.preventDefault();await api('PUT','/api/config',{ftp_host:document.getElementById('cfg-ftp-host').value.trim(),ftp_user:document.getElementById('cfg-ftp-user').value.trim(),ftp_pass:document.getElementById('cfg-ftp-pass').value.trim(),ftp_path:document.getElementById('cfg-ftp-path').value.trim()||'/backups'});toast('Configuração FTP salva!');});
document.getElementById('formBackupGDrive').addEventListener('submit',async function(e){e.preventDefault();await api('PUT','/api/config',{google_credentials:document.getElementById('cfg-google-credentials').value.trim(),google_folder_id:document.getElementById('cfg-google-folder').value.trim()});toast('Configuração Google Drive salva!');});
async function backupManual(){toast('Iniciando backup...','info');try{let r=await api('POST','/api/backup/manual');if(r.ok){let s=r.status;let msg='Backup concluído! FTP: '+(s.ftp||'?')+', GDrive: '+(s.gdrive||'?');toast(msg);loadBackupStatus();}else{toast('Erro no backup','error');}}catch(e){toast('Erro: '+e.message,'error');}}
async function loadBackupStatus(){try{let s=await api('GET','/api/backup/status');let box=document.getElementById('backupStatusBox');if(!s||!s.time){box.innerHTML='<i class="fas fa-info-circle"></i> Nenhum backup realizado ainda.';}else{let dt=new Date(s.time).toLocaleString('pt-BR');box.innerHTML='<div style="display:flex;gap:16px;align-items:center;flex-wrap:wrap"><span><i class="fas fa-clock" style="color:var(--blue)"></i> Último: <b>'+dt+'</b></span><span><i class="fas fa-server" style="color:'+(s.ftp==='ok'?'var(--green)':'var(--red)')+'"></i> FTP: <b>'+(s.ftp||'—')+'</b></span><span><i class="fab fa-google-drive" style="color:'+(s.gdrive==='ok'?'var(--green)':'var(--red)')+'"></i> GDrive: <b>'+(s.gdrive||'—')+'</b></span>'+(s.error?'<span style="color:var(--red)"><i class="fas fa-exclamation-triangle"></i> '+s.error+'</span>':'')+'</div>';}}catch(e){}}
// ACTIONS
async function del(c,id){if(!confirm('Excluir?'))return;await api('DELETE','/api/'+c+'/'+id);toast('Excluído!','info');refreshAll();}
async function delAc(id){if(!confirm('Excluir?'))return;await api('DELETE','/api/acerto/'+id);toast('Excluído!','info');refreshAll();}
async function delC(id){if(!confirm('Remover?'))return;await api('DELETE','/api/colaboradores/'+id);toast('Removido!','info');refreshAll();}
async function delFatDir(id){if(!confirm('Excluir este lançamento do Fat?'))return;await api('DELETE','/api/fat/'+id);toast('Excluído!','info');refreshAll();}
async function delCP(id){
  let conta=chequePagContas.find(c=>c.id===id);
  if(conta&&conta.grupo_parcela){
    let parcelas=await api('GET','/api/contas-pagar/grupo/'+encodeURIComponent(conta.grupo_parcela));
    if(!parcelas||!parcelas.length){if(!confirm('Excluir?'))return;await api('DELETE','/api/contas-pagar/'+id);toast('Excluído!','info');refreshAll();return;}
    let tbody=document.getElementById('delParcList');
    tbody.innerHTML=parcelas.map(p=>'<tr data-id="'+p.id+'"><td><input type="checkbox" class="delparc-cb" value="'+p.id+'" '+(p.id===id?'checked':'')+' style="width:16px;height:16px"></td><td><input type="date" class="dp-venc" value="'+p.vencimento+'" style="background:var(--bg3);border:1px solid var(--border);border-radius:4px;color:var(--text);padding:4px 6px;font-size:.82rem;width:130px" data-orig="'+p.vencimento+'"></td><td><input type="text" class="dp-desc" value="'+(p.descricao||'').replace(/"/g,'&quot;')+'" style="background:var(--bg3);border:1px solid var(--border);border-radius:4px;color:var(--text);padding:4px 6px;font-size:.82rem;width:100%" data-orig="'+(p.descricao||'').replace(/"/g,'&quot;')+'"></td><td><input type="number" class="dp-valor" value="'+p.valor+'" step="0.01" style="background:var(--bg3);border:1px solid var(--border);border-radius:4px;color:var(--text);padding:4px 6px;font-size:.82rem;width:90px;text-align:right" data-orig="'+p.valor+'"></td><td>'+(p.pago_por&&p.pago_por!=='A Pagar'?'<span style="color:var(--green)">Pago</span>':'<span style="color:var(--amber)">A Pagar</span>')+'</td></tr>').join('');
    document.getElementById('btnSalvarParcEdit').style.display='none';
    document.getElementById('delParc-all').checked=false;
    updateDelParcCount();
    document.getElementById('modalDelParcelas').style.display='flex';
  }else{
    if(!confirm('Excluir?'))return;
    await api('DELETE','/api/contas-pagar/'+id);toast('Excluído!','info');refreshAll();
  }
}
function updateDelParcCount(){
  let cbs=document.querySelectorAll('.delparc-cb');
  let checked=document.querySelectorAll('.delparc-cb:checked').length;
  document.getElementById('delParc-count').textContent=checked+' selecionada(s)';
  document.getElementById('btnDelParcConfirm').disabled=checked===0;
  document.getElementById('delParc-all').checked=checked===cbs.length&&cbs.length>0;
}
function closeDelParcelas(){document.getElementById('modalDelParcelas').style.display='none';}
function checkParcEdited(){
  let edited=false;
  document.querySelectorAll('#delParcList tr').forEach(tr=>{
    ['dp-venc','dp-desc','dp-valor'].forEach(cls=>{
      let inp=tr.querySelector('.'+cls);
      if(inp&&inp.value!==inp.dataset.orig)edited=true;
    });
  });
  document.getElementById('btnSalvarParcEdit').style.display=edited?'':'none';
}
async function salvarEditParcelas(){
  let updates=[];
  document.querySelectorAll('#delParcList tr').forEach(tr=>{
    let id=tr.dataset.id;
    let venc=tr.querySelector('.dp-venc'),desc=tr.querySelector('.dp-desc'),val=tr.querySelector('.dp-valor');
    let changed={};
    if(venc&&venc.value!==venc.dataset.orig)changed.vencimento=venc.value;
    if(desc&&desc.value!==desc.dataset.orig)changed.descricao=desc.value;
    if(val&&val.value!==val.dataset.orig)changed.valor=parseFloat(val.value)||0;
    if(Object.keys(changed).length)updates.push({id,changed});
  });
  if(!updates.length){toast('Nenhuma alteração detectada','info');return;}
  for(let u of updates)await api('PUT','/api/contas-pagar/'+u.id,u.changed);
  toast(updates.length+' parcela(s) atualizada(s)!');
  closeDelParcelas();refreshAll();
}
async function confirmarDelParcelas(){
  let ids=[...document.querySelectorAll('.delparc-cb:checked')].map(cb=>cb.value);
  if(!ids.length){toast('Selecione ao menos uma parcela','error');return;}
  if(!confirm('Excluir '+ids.length+' parcela(s)?'))return;
  await api('POST','/api/contas-pagar/excluir-multi',{ids});
  toast(ids.length+' parcela(s) excluída(s)!','info');
  closeDelParcelas();refreshAll();
}
async function comp(id){await api('PUT','/api/cheques/'+id+'/compensar');toast('Compensado!');refreshAll();}
async function toggleBoleto(id,v){await api('PUT','/api/contas-pagar/'+id,{boleto_chegou:v});refreshAll();}
async function setPago(id,v){await api('PUT','/api/contas-pagar/'+id,{pago_por:v});toast(v&&v!=='A Pagar'?'Pago por '+v:'Status atualizado');refreshAll();}
async function setAcField(id,campo,valor){let body={};if(campo==='recorrente')body.recorrente=valor==='1';else body[campo]=valor;await api('PUT','/api/acerto/'+id,body);refreshAll();}
async function delCL(i){if(CFG.categoriasLoja[i]==='Abastecimento'){toast('A categoria "Abastecimento" não pode ser excluída','error');return;}CFG.categoriasLoja.splice(i,1);await api('PUT','/api/config',{categoriasLoja:CFG.categoriasLoja});refreshAll();}
async function delCD(i){CFG.categoriasDrog.splice(i,1);await api('PUT','/api/config',{categoriasDrog:CFG.categoriasDrog});refreshAll();}
async function delForn(i){if(!confirm('Excluir fornecedor "'+CFG.fornecedores[i]+'"?'))return;CFG.fornecedores.splice(i,1);await api('PUT','/api/config',{fornecedores:CFG.fornecedores});refreshAll();}
// EXPORT
document.getElementById('btnExport').addEventListener('click',async()=>{let m=gM(),ac=await api('GET','/api/acerto?mes='+m),dr=await api('GET','/api/drogaria?mes='+m),ch=await api('GET','/api/cheques?mes='+m),dn=await api('GET','/api/conta-dono?mes='+m),cp=await api('GET','/api/contas-pagar?mes='+m);let csv='NUNES ROCHA - '+m+'\n\nACERTO\nData;Desc;Entrada;Saída;Cat;Rec;D/F\n';ac.forEach(i=>csv+=i.data+';'+i.descricao+';'+i.entrada+';'+i.saida+';'+i.categoria+';'+(i.recorrente?'S':'N')+';'+i.tipo_nota+'\n');csv+='\nDROGARIA\nData;Tipo;Desc;Cat;Valor\n';dr.forEach(i=>csv+=i.data+';'+i.tipo+';'+i.descricao+';'+i.categoria+';'+i.valor+'\n');csv+='\nCHEQUES\nData;Cliente;Valor;Taxa;Lucro;Status\n';ch.forEach(i=>csv+=i.data+';'+i.cliente+';'+i.valor+';'+i.taxa+';'+i.lucro+';'+i.status+'\n');csv+='\nCONTA DONO\nData;Tipo;Desc;Valor\n';dn.forEach(i=>csv+=i.data+';'+i.tipo+';'+i.descricao+';'+i.valor+'\n');csv+='\nCONTAS A PAGAR\nVenc;Desc;Valor;Boleto;Pago por\n';cp.forEach(i=>csv+=i.vencimento+';'+i.descricao+';'+i.valor+';'+(i.boleto_chegou?'S':'N')+';'+i.pago_por+'\n');let b=new Blob([csv],{type:'text/csv'}),a=document.createElement('a');a.href=URL.createObjectURL(b);a.download='nunes_rocha_'+m+'.csv';a.click();toast('Exportado!');});
// RELATÓRIOS
let relData=[];
document.getElementById('btnGerarRel').addEventListener('click',async()=>{
  let items=await api('GET','/api/acerto?mes='+gM()),fn=document.getElementById('rel-nota').value,fc=document.getElementById('rel-cat').value,fr=document.getElementById('rel-rec').value;
  if(fn)items=items.filter(i=>i.tipo_nota===fn);
  if(fc)items=items.filter(i=>i.categoria===fc);
  if(fr!=='')items=items.filter(i=>fr==='1'?i.recorrente:!i.recorrente);
  relData=items;let te=0,ts=0;
  document.querySelector('#tabelaRel tbody').innerHTML=items.map(i=>{te+=i.entrada||0;ts+=i.saida||0;return'<tr><td>'+fD(i.data)+'</td><td>'+i.descricao+'</td><td class="tipo-entrada">'+(i.entrada?fmt(i.entrada):'')+'</td><td class="tipo-saida">'+(i.saida?fmt(i.saida):'')+'</td><td>'+i.categoria+'</td><td>'+(i.recorrente?'✓':'')+'</td><td>'+(i.tipo_nota||'—')+'</td></tr>';}).join('');
  document.getElementById('rel-tot-ent').textContent=fmt(te);
  document.getElementById('rel-tot-sai').textContent=fmt(ts);
  document.getElementById('rel-saldo').textContent=fmt(te-ts);
  document.getElementById('rel-count').textContent=items.length;
  document.getElementById('relResultPanel').style.display='block';
  toast('Relatório gerado: '+items.length+' registros');
});
document.getElementById('btnPrintRel').addEventListener('click',()=>{
  let w=window.open('','','width=900,height=700');
  w.document.write('<html><head><title>Relatório Nunes Rocha</title><style>body{font-family:Arial;padding:20px}table{width:100%;border-collapse:collapse}th,td{border:1px solid #ccc;padding:6px 10px;text-align:left;font-size:12px}th{background:#333;color:#fff}.green{color:green}.red{color:red}h2{margin-bottom:4px}</style></head><body>');
  w.document.write('<h2>Relatório Nunes Rocha — '+gM()+'</h2>');
  let fn=document.getElementById('rel-nota').value,fc=document.getElementById('rel-cat').value,fr=document.getElementById('rel-rec').value;
  let filtros=[];if(fn)filtros.push('D/F: '+fn);if(fc)filtros.push('Cat: '+fc);if(fr!=='')filtros.push('Rec: '+(fr==='1'?'Sim':'Não'));
  if(filtros.length)w.document.write('<p>Filtros: '+filtros.join(' | ')+'</p>');
  w.document.write('<table><tr><th>Data</th><th>Descrição</th><th>Entrada</th><th>Saída</th><th>Cat.</th><th>Rec.</th><th>D/F</th></tr>');
  let te=0,ts=0;relData.forEach(i=>{te+=i.entrada||0;ts+=i.saida||0;w.document.write('<tr><td>'+fD(i.data)+'</td><td>'+i.descricao+'</td><td class="green">'+(i.entrada?fmt(i.entrada):'')+'</td><td class="red">'+(i.saida?fmt(i.saida):'')+'</td><td>'+i.categoria+'</td><td>'+(i.recorrente?'S':'')+'</td><td>'+(i.tipo_nota||'')+'</td></tr>');});
  w.document.write('</table><p><b>Entradas: '+fmt(te)+' | Saídas: '+fmt(ts)+' | Saldo: '+fmt(te-ts)+'</b></p></body></html>');
  w.document.close();w.print();
});
document.getElementById('btnCsvRel').addEventListener('click',()=>{
  let csv='Data;Descrição;Entrada;Saída;Categoria;Recorrente;D/F\n';
  relData.forEach(i=>csv+=i.data+';'+i.descricao+';'+i.entrada+';'+i.saida+';'+i.categoria+';'+(i.recorrente?'S':'N')+';'+i.tipo_nota+'\n');
  let b=new Blob([csv],{type:'text/csv'}),a=document.createElement('a');a.href=URL.createObjectURL(b);a.download='relatorio_'+gM()+'.csv';a.click();toast('CSV exportado!');});
// DASHBOARD GERAL
async function renderDashboardGeral(){
  let dias=parseInt(document.getElementById('alertaDias').value)||0;
  let resp=await api('GET','/api/alertas-geral?dias='+dias);
  let data=resp.contas||[];let mercs=resp.mercadorias||[];
  let container=document.getElementById('alertasContainer');
  let badge=document.getElementById('badge-alertas');
  let semAlertas=document.getElementById('panelSemAlertas');
  let totalContas=0;data.forEach(e=>totalContas+=e.contas.length);
  let totalMercs=0;mercs.forEach(e=>totalMercs+=e.items.length);
  let veiculosAlerta=VEICULOS.filter(v=>(v.km_proxima_troca-v.km_atual)<=100);
  let totalAlertas=totalContas+totalMercs+veiculosAlerta.length;
  if(!totalAlertas){container.innerHTML='';semAlertas.style.display='block';badge.style.display='none';return;}
  semAlertas.style.display='none';badge.textContent=totalAlertas;badge.style.display='inline';
  let html='';
  data.forEach(emp=>{let hoje=emp.hoje;let atrasadas=emp.contas.filter(c=>c.vencimento<hoje);let dodia=emp.contas.filter(c=>c.vencimento===hoje);let proximas=emp.contas.filter(c=>c.vencimento>hoje);
    if(atrasadas.length){html+='<div class="alerta-empresa atrasado"><div class="alerta-header"><i class="fas fa-exclamation-triangle" style="color:#ef4444"></i><span class="empresa-nome">'+emp.empresa+'</span><span class="alerta-count">'+atrasadas.length+' atrasada'+(atrasadas.length>1?'s':'')+'</span></div><div class="alerta-lista">';atrasadas.forEach(c=>{let d=Math.floor((new Date(hoje)-new Date(c.vencimento))/(86400000));let dTxt=isNaN(d)?'sem data de vencimento':(d+' dia'+(d>1?'s':'')+' atrás');html+='<div class="alerta-item"><span style="background:var(--bg1);color:var(--cyan);font-size:11px;font-weight:700;padding:2px 6px;border-radius:4px;margin-right:8px;white-space:nowrap">'+emp.empresa+'</span><span class="desc">'+c.descricao+'</span><span class="valor">'+fmt(c.valor)+'</span><span class="forn">'+(c.fornecedor||'')+'</span><span class="dias atrasado">'+dTxt+'</span><button class="btn-remove" onclick="NR.delContaAlerta(\''+emp.slug+'\',\''+c.id+'\',\''+(c.descricao||'').replace(/'/g,'')+'\')" title="Excluir esta conta" style="background:none;border:none;color:var(--text3);cursor:pointer;margin-left:8px"><i class="fas fa-trash"></i></button></div>';});html+='</div></div>';}
    if(dodia.length){html+='<div class="alerta-empresa hoje"><div class="alerta-header"><i class="fas fa-bell" style="color:#f59e0b"></i><span class="empresa-nome">'+emp.empresa+'</span><span class="alerta-count hoje">'+dodia.length+' para hoje</span></div><div class="alerta-lista">';dodia.forEach(c=>{html+='<div class="alerta-item"><span style="background:var(--bg1);color:var(--cyan);font-size:11px;font-weight:700;padding:2px 6px;border-radius:4px;margin-right:8px;white-space:nowrap">'+emp.empresa+'</span><span class="desc">'+c.descricao+'</span><span class="valor">'+fmt(c.valor)+'</span><span class="forn">'+(c.fornecedor||'')+'</span><span class="dias hoje">Vence hoje</span></div>';});html+='</div></div>';}
    if(proximas.length){html+='<div class="alerta-empresa" style="border-left-color:#3b82f6;background:rgba(59,130,246,.06)"><div class="alerta-header"><i class="fas fa-calendar-day" style="color:#3b82f6"></i><span class="empresa-nome">'+emp.empresa+'</span><span class="alerta-count" style="background:#3b82f6;animation:none">'+proximas.length+' próxima'+(proximas.length>1?'s':'')+'</span></div><div class="alerta-lista">';proximas.forEach(c=>{let d=Math.floor((new Date(c.vencimento)-new Date(hoje))/(86400000));html+='<div class="alerta-item"><span style="background:var(--bg1);color:var(--cyan);font-size:11px;font-weight:700;padding:2px 6px;border-radius:4px;margin-right:8px;white-space:nowrap">'+emp.empresa+'</span><span class="desc">'+c.descricao+'</span><span class="valor">'+fmt(c.valor)+'</span><span class="forn">'+(c.fornecedor||'')+'</span><span class="dias" style="background:rgba(59,130,246,.15);color:#3b82f6">em '+d+' dia'+(d>1?'s':'')+'</span></div>';});html+='</div></div>';}
  });
  if(mercs.length){html+='<h3 style="margin:20px 0 10px;color:var(--text1)"><i class="fas fa-truck-loading" style="color:var(--amber)"></i> Mercadorias a Chegar</h3>';
    mercs.forEach(emp=>{html+='<div class="alerta-empresa" style="border-left-color:var(--amber);background:rgba(245,158,11,.06)"><div class="alerta-header"><i class="fas fa-truck-loading" style="color:var(--amber)"></i><span class="empresa-nome">'+emp.empresa+'</span><span class="alerta-count" style="background:var(--amber);color:#000;animation:none">'+emp.items.length+' produto'+(emp.items.length>1?'s':'')+'</span></div><div class="alerta-lista">';
      emp.items.forEach(m=>{html+='<div class="alerta-item"><span style="background:var(--bg1);color:var(--amber);font-size:11px;font-weight:700;padding:2px 6px;border-radius:4px;margin-right:8px;white-space:nowrap">'+emp.empresa+'</span><span class="desc">'+m.descricao+'</span><span class="valor">'+fmt(m.valor)+'</span><span class="forn">'+(m.fornecedor||'')+'</span><span class="dias" style="background:rgba(245,158,11,.15);color:#d97706">'+fD(m.vencimento)+'</span></div>';});
      html+='</div></div>';});
  }
  if(veiculosAlerta.length){html+='<h3 style="margin:20px 0 10px;color:var(--text1)"><i class="fas fa-car" style="color:var(--red)"></i> Troca de Óleo Pendente</h3>';
    html+='<div class="alerta-empresa atrasado"><div class="alerta-header"><i class="fas fa-oil-can" style="color:#ef4444"></i><span class="empresa-nome">Frota</span><span class="alerta-count">'+veiculosAlerta.length+' veículo'+(veiculosAlerta.length>1?'s':'')+'</span></div><div class="alerta-lista">';
    veiculosAlerta.forEach(v=>{let diff=v.km_proxima_troca-v.km_atual;let msg=diff<=0?('Atrasado '+(diff*-1)+' km'):('Faltam '+diff+' km');html+='<div class="alerta-item"><span style="background:var(--bg1);color:var(--cyan);font-size:11px;font-weight:700;padding:2px 6px;border-radius:4px;margin-right:8px;white-space:nowrap">'+v.placa+'</span><span class="desc">'+v.nome+'</span><span class="valor" style="font-size:12px;color:var(--text2)">KM: '+v.km_atual+'</span><span class="dias atrasado">'+msg+'</span></div>';});
    html+='</div></div>';
  }
  container.innerHTML=html;
}
function renderDashGeral(){renderDashboardGeral();}
async function delContaAlerta(slug,id,desc){
  if(!confirm('Excluir definitivamente a conta "'+desc+'"?\n\nEla será removida das Contas a Pagar da empresa.'))return;
  await api('DELETE','/api/contas-pagar/'+id,null,slug);
  toast('Conta excluída!','info');
  renderDashboardGeral();
}
// === DOCUMENTOS DA EMPRESA ===
let DOCUMENTOS=[];
function fmtBytes(b){if(!b)return'-';if(b<1024)return b+' B';if(b<1048576)return(b/1024).toFixed(1)+' KB';return(b/1048576).toFixed(1)+' MB';}
async function renderDocumentos(){
  try{DOCUMENTOS=await api('GET','/api/documentos');}catch(e){return;}
  let tb=document.querySelector('#tabelaDocumentos tbody');if(!tb)return;
  document.getElementById('doc-total').textContent=DOCUMENTOS.length;
  if(!DOCUMENTOS.length){tb.innerHTML='<tr><td colspan="5" style="text-align:center;color:var(--text3)">Nenhum documento arquivado ainda</td></tr>';return;}
  tb.innerHTML=DOCUMENTOS.map(d=>{
    let dt=d.criado_em?fD(String(d.criado_em).split(' ')[0]):'-';
    return '<tr><td><b>'+d.descricao+'</b></td><td style="color:var(--text2)"><i class="fas fa-file" style="margin-right:6px;color:var(--blue)"></i>'+d.nome_arquivo+'</td><td>'+fmtBytes(d.tamanho)+'</td><td>'+dt+'</td>'
      +'<td><button class="btn btn-sm btn-outline" onclick="NR.baixarDocumento(\''+d.id+'\')" title="Baixar"><i class="fas fa-download"></i> Baixar</button> '
      +'<button class="btn-edit" onclick="NR.editarDocumento(\''+d.id+'\')" title="Editar descrição"><i class="fas fa-edit"></i></button> '
      +'<button class="btn btn-sm btn-danger" onclick="NR.delDocumento(\''+d.id+'\')" title="Excluir"><i class="fas fa-trash"></i></button></td></tr>';
  }).join('');
}
document.getElementById('formDocumento').addEventListener('submit',async function(e){
  e.preventDefault();
  let desc=document.getElementById('doc-descricao').value.trim();
  let input=document.getElementById('doc-arquivo');
  if(!input.files.length){toast('Selecione um arquivo','error');return;}
  const fd=new FormData();fd.append('arquivo',input.files[0]);fd.append('descricao',desc);
  toast('Enviando documento...','info');
  try{
    const resp=await fetch('/api/documentos',{method:'POST',headers:{'Authorization':'Bearer '+authToken,'X-Empresa':currentEmpresa},body:fd});
    const r=await resp.json();
    if(r.error){toast(r.error,'error');return;}
    toast('Documento arquivado!');this.reset();renderDocumentos();
  }catch(err){toast('Erro ao enviar: '+err.message,'error');}
});
async function baixarDocumento(id){
  let d=DOCUMENTOS.find(x=>x.id===id);if(!d)return;
  try{
    const resp=await fetch('/api/documentos/'+id+'/download',{headers:{'Authorization':'Bearer '+authToken,'X-Empresa':currentEmpresa}});
    if(!resp.ok){toast('Arquivo não disponível','error');return;}
    const blob=await resp.blob();
    const a=document.createElement('a');
    a.href=URL.createObjectURL(blob);
    a.download=d.nome_arquivo;
    document.body.appendChild(a);a.click();a.remove();URL.revokeObjectURL(a.href);
  }catch(e){toast('Erro ao baixar: '+e.message,'error');}
}
async function editarDocumento(id){
  let d=DOCUMENTOS.find(x=>x.id===id);if(!d)return;
  let nova=prompt('Descrição do documento:',d.descricao);
  if(nova===null)return;
  nova=nova.trim();
  if(!nova){toast('Descrição não pode ficar vazia','error');return;}
  const r=await api('PUT','/api/documentos/'+id,{descricao:nova});
  if(r.error){toast(r.error,'error');return;}
  toast('Descrição atualizada!');renderDocumentos();
}
async function delDocumento(id){
  let d=DOCUMENTOS.find(x=>x.id===id);if(!d)return;
  if(!confirm('Excluir o documento "'+d.descricao+'" ('+d.nome_arquivo+')?\n\nO arquivo será apagado do servidor.'))return;
  await api('DELETE','/api/documentos/'+id);
  toast('Documento excluído!','info');renderDocumentos();
}
// === PEDIDOS (aguardando faturamento) ===
let PEDIDOS=[],pedPreview=null,pedQueue=[];
async function renderPedidos(){
  try{PEDIDOS=await api('GET','/api/pedidos');}catch(e){return;}
  let tb=document.querySelector('#tabelaPedidos tbody');if(!tb)return;
  let aguardando=PEDIDOS.filter(p=>p.status==='aguardando');
  let totalAg=aguardando.reduce((s,p)=>s+p.valor,0);
  document.getElementById('ped-total-aguardando').textContent=fmt(totalAg);
  document.getElementById('ped-total-faturado').textContent=PEDIDOS.filter(p=>p.status==='faturado').length;
  let badge=document.getElementById('badge-pedidos');
  if(badge){if(aguardando.length){badge.textContent=aguardando.length;badge.style.display='inline';}else{badge.style.display='none';}}
  let filtro=document.getElementById('pedFiltro')?document.getElementById('pedFiltro').value:'aguardando';
  let lista=filtro==='todos'?PEDIDOS:PEDIDOS.filter(p=>p.status===filtro);
  if(!lista.length){tb.innerHTML='<tr><td colspan="6" style="text-align:center;color:var(--text3)">Nenhum pedido '+(filtro==='aguardando'?'aguardando faturamento':filtro==='faturado'?'faturado':'')+'</td></tr>';return;}
  tb.innerHTML=lista.map(p=>{
    let st=p.status==='faturado'?'<span class="badge badge-green" style="font-size:.7rem">Faturado '+fD(p.data_faturado)+'</span>':'<span class="badge badge-orange" style="font-size:.7rem">Aguardando</span>';
    let desc=(p.descricao||'')+(p.numero?(p.descricao?' • ':'')+'Nº '+p.numero:'');
    let fp=p.forma_pagamento==='cheque'?' <span class="badge badge-purple" style="font-size:.65rem;padding:2px 8px">Cheque</span>':p.forma_pagamento==='boleto'?' <span class="badge badge-blue" style="font-size:.65rem;padding:2px 8px">Boleto</span>':'';
    return '<tr'+(p.status==='faturado'?' style="opacity:.65"':'')+'><td>'+fD(p.data)+'</td><td><b>'+(p.fornecedor||'-')+'</b>'+fp+'</td><td style="color:var(--text2)">'+(desc||'-')+'</td><td><b>'+fmt(p.valor)+'</b></td><td>'+st+'</td>'
      +'<td><button class="btn btn-sm btn-outline" onclick="NR.verPedido(\''+p.id+'\')" title="Ver detalhes"><i class="fas fa-eye"></i></button> '
      +'<button class="btn-edit" onclick="NR.editPed(\''+p.id+'\')" title="Editar"><i class="fas fa-edit"></i></button> '
      +'<button class="btn btn-sm btn-outline" onclick="NR.analisePed(\''+p.id+'\')" title="Análise fiscal: custo líquido após créditos" style="color:var(--teal);border-color:var(--teal)"><i class="fas fa-balance-scale"></i></button> '
      +(p.arquivo?'<button class="btn btn-sm btn-outline" onclick="NR.baixarPedArquivo(\''+p.id+'\')" title="Baixar arquivo original"><i class="fas fa-download"></i></button> ':'')
      +(p.status==='aguardando'?'<button class="btn btn-sm btn-primary" onclick="NR.faturarPed(\''+p.id+'\')" title="Marcar como faturado"><i class="fas fa-check"></i> Faturado</button> ':'<button class="btn btn-sm btn-outline" onclick="NR.desfaturarPed(\''+p.id+'\')" title="Voltar para aguardando"><i class="fas fa-undo"></i></button> ')
      +'<button class="btn btn-sm btn-danger" onclick="NR.delPed(\''+p.id+'\')" title="Excluir"><i class="fas fa-trash"></i></button></td></tr>';
  }).join('');
}
document.getElementById('pedFiltro').addEventListener('change',renderPedidos);
document.getElementById('formPedido').addEventListener('submit',async function(e){
  e.preventDefault();
  const r=await api('POST','/api/pedidos',{
    data:document.getElementById('ped-data').value,
    fornecedor:document.getElementById('ped-fornecedor').value.trim(),
    descricao:document.getElementById('ped-descricao').value.trim(),
    valor:parseFloat(document.getElementById('ped-valor').value)||0,
    forma_pagamento:document.getElementById('ped-forma').value,
  });
  if(r.error){toast(r.error,'error');return;}
  toast('Pedido lançado!');this.reset();renderPedidos();
});
document.getElementById('pedidoArquivoInput').addEventListener('change',function(){
  pedQueue=Array.from(this.files);this.value='';
  processNextPed();
});
async function processNextPed(){
  if(!pedQueue.length)return;
  const file=pedQueue.shift();
  const fd=new FormData();fd.append('arquivo',file);
  toast('Lendo '+file.name+' com IA...','info');
  try{
    const resp=await fetch('/api/pedidos/importar',{method:'POST',headers:{'Authorization':'Bearer '+authToken,'X-Empresa':currentEmpresa},body:fd});
    const r=await resp.json();
    if(r.error){toast(r.error,'error');processNextPed();return;}
    abrirPreviewPed(r);
  }catch(e){toast('Erro ao importar: '+e.message,'error');processNextPed();}
}
function abrirPreviewPed(r){
  pedPreview=r;
  let modal=document.getElementById('modalPedPreview');
  if(!modal){modal=document.createElement('div');modal.id='modalPedPreview';modal.className='modal-overlay';document.body.appendChild(modal);}
  let itensHtml=(r.itens&&r.itens.length)?r.itens.map(i=>'<tr><td>'+i.produto+'</td><td style="text-align:right">'+(i.qtd||'')+'</td><td style="text-align:right">'+(i.valor_unit?fmt(i.valor_unit):'')+'</td><td style="text-align:right">'+fmt(i.valor)+'</td></tr>').join(''):'<tr><td colspan="4" style="color:var(--text3)">Itens não identificados</td></tr>';
  modal.innerHTML='<div class="modal-card" style="width:640px">'
    +'<div class="modal-header"><h3><i class="fas fa-robot" style="color:var(--green)"></i> Pedido lido pela IA — confira os dados</h3><button class="modal-close" onclick="NR.fecharPreviewPed()"><i class="fas fa-times"></i></button></div>'
    +'<div style="padding:16px 24px">'
    +'<div class="form-grid">'
    +'<div class="form-group"><label>Fornecedor</label><input type="text" id="pedprev-fornecedor" value="'+(r.fornecedor||'').replace(/"/g,'&quot;')+'"></div>'
    +'<div class="form-group"><label>Data do Pedido</label><input type="date" id="pedprev-data" value="'+(r.data||'')+'"></div>'
    +'<div class="form-group"><label>Nº do Pedido</label><input type="text" id="pedprev-numero" value="'+(r.numero||'').replace(/"/g,'&quot;')+'"></div>'
    +'<div class="form-group"><label>Valor Total (R$)</label><input type="number" id="pedprev-valor" step="0.01" value="'+(r.valor||0)+'"></div>'
    +'<div class="form-group"><label>Pagamento Combinado</label><select id="pedprev-forma"><option value="">— Não definido —</option><option value="cheque">Cheque</option><option value="boleto">Boleto</option></select></div>'
    +'</div>'
    +'<div class="form-group" style="margin-top:10px"><label>Observações</label><input type="text" id="pedprev-obs" value="'+(r.observacoes||'').replace(/"/g,'&quot;')+'"></div>'
    +'<h4 style="margin:14px 0 6px">Itens identificados ('+(r.itens?r.itens.length:0)+')</h4>'
    +'<div class="table-wrap" style="max-height:220px;overflow-y:auto"><table class="data-table" style="min-width:0"><thead><tr><th>Produto</th><th style="text-align:right">Qtd</th><th style="text-align:right">Vl. Unit</th><th style="text-align:right">Valor</th></tr></thead><tbody>'+itensHtml+'</tbody></table></div>'
    +'</div>'
    +'<div class="modal-footer"><button class="btn btn-outline" onclick="NR.fecharPreviewPed()">Cancelar</button><button class="btn btn-primary" onclick="NR.salvarPedidoPreview()"><i class="fas fa-save"></i> Salvar Pedido</button></div>'
    +'</div>';
  modal.style.display='flex';
}
function fecharPreviewPed(){let m=document.getElementById('modalPedPreview');if(m)m.style.display='none';pedPreview=null;processNextPed();}
async function salvarPedidoPreview(){
  if(!pedPreview)return;
  const r=await api('POST','/api/pedidos',{
    data:document.getElementById('pedprev-data').value,
    fornecedor:document.getElementById('pedprev-fornecedor').value.trim(),
    numero:document.getElementById('pedprev-numero').value.trim(),
    valor:parseFloat(document.getElementById('pedprev-valor').value)||0,
    observacoes:document.getElementById('pedprev-obs').value.trim(),
    forma_pagamento:document.getElementById('pedprev-forma').value,
    itens:pedPreview.itens||[],
    previewId:pedPreview.previewId,
    arquivo:pedPreview.arquivo,
    mime:pedPreview.mime,
  });
  if(r.error){toast(r.error,'error');return;}
  toast('Pedido salvo! Aguardando faturamento.');
  let m=document.getElementById('modalPedPreview');if(m)m.style.display='none';pedPreview=null;
  await renderPedidos();
  processNextPed();
}
function verPedido(id){
  let p=PEDIDOS.find(x=>x.id===id);if(!p)return;
  let modal=document.getElementById('modalPedVer');
  if(!modal){modal=document.createElement('div');modal.id='modalPedVer';modal.className='modal-overlay';document.body.appendChild(modal);}
  let itensHtml=(p.itens&&p.itens.length)?p.itens.map(i=>'<tr><td>'+i.produto+'</td><td style="text-align:right">'+(i.qtd||'')+'</td><td style="text-align:right">'+(i.valor_unit?fmt(i.valor_unit):'')+'</td><td style="text-align:right">'+fmt(i.valor)+'</td></tr>').join(''):'<tr><td colspan="4" style="color:var(--text3)">Sem itens registrados</td></tr>';
  modal.innerHTML='<div class="modal-card" style="width:620px">'
    +'<div class="modal-header"><h3><i class="fas fa-clipboard-list"></i> '+(p.fornecedor||'Pedido')+'</h3><button class="modal-close" onclick="NR.fecharVerPed()"><i class="fas fa-times"></i></button></div>'
    +'<div class="cpag-info-box">'
    +'<div class="cpag-info-line"><span>Data do Pedido</span><b>'+fD(p.data)+'</b></div>'
    +(p.numero?'<div class="cpag-info-line"><span>Nº do Pedido</span><b>'+p.numero+'</b></div>':'')
    +'<div class="cpag-info-line"><span>Valor</span><b style="color:var(--green)">'+fmt(p.valor)+'</b></div>'
    +'<div class="cpag-info-line"><span>Status</span><b>'+(p.status==='faturado'?'Faturado em '+fD(p.data_faturado):'Aguardando faturamento')+'</b></div>'
    +'<div class="cpag-info-line"><span>Pagamento Combinado</span><b>'+(p.forma_pagamento==='cheque'?'Cheque':p.forma_pagamento==='boleto'?'Boleto':'Não definido')+'</b></div>'
    +(p.observacoes?'<div class="cpag-info-line"><span>Observações</span><b>'+p.observacoes+'</b></div>':'')
    +(p.descricao?'<div class="cpag-info-line"><span>Descrição</span><b>'+p.descricao+'</b></div>':'')
    +'</div>'
    +'<div style="padding:0 24px 16px"><h4 style="margin:0 0 6px">Itens</h4>'
    +'<div class="table-wrap" style="max-height:240px;overflow-y:auto"><table class="data-table" style="min-width:0"><thead><tr><th>Produto</th><th style="text-align:right">Qtd</th><th style="text-align:right">Vl. Unit</th><th style="text-align:right">Valor</th></tr></thead><tbody>'+itensHtml+'</tbody></table></div></div>'
    +'<div class="modal-footer">'+(p.arquivo?'<button class="btn btn-outline" onclick="NR.baixarPedArquivo(\''+p.id+'\')"><i class="fas fa-download"></i> Baixar Original</button>':'')+'<button class="btn btn-primary" onclick="NR.fecharVerPed()">Fechar</button></div>'
    +'</div>';
  modal.style.display='flex';
}
function fecharVerPed(){let m=document.getElementById('modalPedVer');if(m)m.style.display='none';}
function editPed(id){
  let p=PEDIDOS.find(x=>x.id===id);if(!p)return;
  let modal=document.getElementById('modalPedEdit');
  if(!modal){modal=document.createElement('div');modal.id='modalPedEdit';modal.className='modal-overlay';document.body.appendChild(modal);}
  modal.innerHTML='<div class="modal-card" style="width:560px">'
    +'<div class="modal-header"><h3><i class="fas fa-edit" style="color:var(--blue)"></i> Editar Pedido</h3><button class="modal-close" onclick="NR.fecharEditPed()"><i class="fas fa-times"></i></button></div>'
    +'<div style="padding:16px 24px">'
    +'<div class="form-grid">'
    +'<div class="form-group"><label>Fornecedor</label><input type="text" id="pededit-fornecedor" value="'+(p.fornecedor||'').replace(/"/g,'&quot;')+'"></div>'
    +'<div class="form-group"><label>Data do Pedido</label><input type="date" id="pededit-data" value="'+(p.data||'')+'"></div>'
    +'<div class="form-group"><label>Nº do Pedido</label><input type="text" id="pededit-numero" value="'+(p.numero||'').replace(/"/g,'&quot;')+'"></div>'
    +'<div class="form-group"><label>Valor Total (R$)</label><input type="number" id="pededit-valor" step="0.01" value="'+(p.valor||0)+'"></div>'
    +'<div class="form-group"><label>Pagamento Combinado</label><select id="pededit-forma"><option value="">— Não definido —</option><option value="cheque"'+(p.forma_pagamento==='cheque'?' selected':'')+'>Cheque</option><option value="boleto"'+(p.forma_pagamento==='boleto'?' selected':'')+'>Boleto</option></select></div>'
    +'<div class="form-group"><label>Descrição</label><input type="text" id="pededit-descricao" value="'+(p.descricao||'').replace(/"/g,'&quot;')+'"></div>'
    +'</div>'
    +'<div class="form-group" style="margin-top:10px"><label>Observações</label><input type="text" id="pededit-obs" value="'+(p.observacoes||'').replace(/"/g,'&quot;')+'"></div>'
    +'</div>'
    +'<div class="modal-footer"><button class="btn btn-outline" onclick="NR.fecharEditPed()">Cancelar</button><button class="btn btn-primary" onclick="NR.salvarEditPed(\''+p.id+'\')"><i class="fas fa-save"></i> Salvar Alterações</button></div>'
    +'</div>';
  modal.style.display='flex';
}
function fecharEditPed(){let m=document.getElementById('modalPedEdit');if(m)m.style.display='none';}
async function salvarEditPed(id){
  const r=await api('PUT','/api/pedidos/'+id,{
    fornecedor:document.getElementById('pededit-fornecedor').value.trim(),
    data:document.getElementById('pededit-data').value,
    numero:document.getElementById('pededit-numero').value.trim(),
    valor:parseFloat(document.getElementById('pededit-valor').value)||0,
    forma_pagamento:document.getElementById('pededit-forma').value,
    descricao:document.getElementById('pededit-descricao').value.trim(),
    observacoes:document.getElementById('pededit-obs').value.trim(),
  });
  if(r.error){toast(r.error,'error');return;}
  fecharEditPed();toast('Pedido atualizado!');renderPedidos();
}
function faturarPed(id){
  let p=PEDIDOS.find(x=>x.id===id);if(!p)return;
  let hoje=new Date().toISOString().split('T')[0];
  let modal=document.getElementById('modalPedFaturar');
  if(!modal){modal=document.createElement('div');modal.id='modalPedFaturar';modal.className='modal-overlay';document.body.appendChild(modal);}
  modal.innerHTML='<div class="modal-card" style="width:400px">'
    +'<div class="modal-header"><h3><i class="fas fa-check-circle" style="color:var(--green)"></i> Confirmar Faturamento</h3><button class="modal-close" onclick="NR.fecharFaturarPed()"><i class="fas fa-times"></i></button></div>'
    +'<div style="padding:16px 24px">'
    +'<p style="color:var(--text2);margin-bottom:12px">Pedido de <b>'+(p.fornecedor||'-')+'</b> no valor de <b style="color:var(--green)">'+fmt(p.valor)+'</b></p>'
    +'<div class="form-group"><label>Data do Faturamento</label><input type="date" id="pedFaturar-data" value="'+hoje+'" style="width:100%"></div>'
    +'</div>'
    +'<div class="modal-footer"><button class="btn btn-outline" onclick="NR.fecharFaturarPed()">Cancelar</button><button class="btn btn-primary" onclick="NR.confirmarFaturarPed(\''+p.id+'\')"><i class="fas fa-check"></i> Confirmar</button></div>'
    +'</div>';
  modal.style.display='flex';
}
function fecharFaturarPed(){let m=document.getElementById('modalPedFaturar');if(m)m.style.display='none';}
async function confirmarFaturarPed(id){
  let data=document.getElementById('pedFaturar-data').value;
  const r=await api('PUT','/api/pedidos/'+id+'/faturar',{data});
  if(r.error){toast(r.error,'error');return;}
  fecharFaturarPed();toast('Pedido faturado!');renderPedidos();
}
async function desfaturarPed(id){
  if(!confirm('Voltar este pedido para "aguardando faturamento"?'))return;
  await api('PUT','/api/pedidos/'+id+'/desfaturar');
  toast('Pedido voltou para aguardando','info');renderPedidos();
}
async function baixarPedArquivo(id){
  let p=PEDIDOS.find(x=>x.id===id);if(!p)return;
  try{
    const resp=await fetch('/api/pedidos/'+id+'/arquivo',{headers:{'Authorization':'Bearer '+authToken,'X-Empresa':currentEmpresa}});
    if(!resp.ok){toast('Arquivo não disponível','error');return;}
    const blob=await resp.blob();
    const a=document.createElement('a');
    a.href=URL.createObjectURL(blob);a.download=p.arquivo||'pedido';
    document.body.appendChild(a);a.click();a.remove();URL.revokeObjectURL(a.href);
  }catch(e){toast('Erro ao baixar: '+e.message,'error');}
}
async function delPed(id){
  let p=PEDIDOS.find(x=>x.id===id);if(!p)return;
  if(!confirm('Excluir o pedido de "'+(p.fornecedor||'-')+'" ('+fmt(p.valor)+')?'))return;
  await api('DELETE','/api/pedidos/'+id);
  toast('Pedido excluído!','info');renderPedidos();
}
document.getElementById('formGeminiCfg').addEventListener('submit',async function(e){
  e.preventDefault();
  await api('PUT','/api/config',{
    gemini_api_key:document.getElementById('cfg-gemini-key').value.trim(),
    gemini_model:document.getElementById('cfg-gemini-model').value.trim()||'gemini-flash-latest',
  });
  toast('Configuração da IA salva!');renderConfig();
});
// === ANÁLISE FISCAL DE COMPRAS ===
async function analisePed(id){
  let modal=document.getElementById('modalAnaliseFiscal');
  if(!modal){modal=document.createElement('div');modal.id='modalAnaliseFiscal';modal.className='modal-overlay';document.body.appendChild(modal);}
  modal.innerHTML='<div class="modal-card" style="width:760px"><div class="modal-header"><h3><i class="fas fa-balance-scale" style="color:var(--teal)"></i> Análise Fiscal da Compra</h3><button class="modal-close" onclick="NR.fecharAnalisePed()"><i class="fas fa-times"></i></button></div><div style="padding:24px;color:var(--text2)"><i class="fas fa-spinner fa-spin"></i> Analisando histórico fiscal do fornecedor...</div></div>';
  modal.style.display='flex';
  let a;
  try{a=await api('GET','/api/pedidos/'+id+'/analise');}catch(e){a={error:e.message};}
  if(a.error){modal.querySelector('.modal-card').innerHTML='<div class="modal-header"><h3>Análise Fiscal</h3><button class="modal-close" onclick="NR.fecharAnalisePed()"><i class="fas fa-times"></i></button></div><div style="padding:24px;color:var(--red)">'+a.error+'</div>';return;}
  let h='<div class="modal-header"><h3><i class="fas fa-balance-scale" style="color:var(--teal)"></i> Análise Fiscal — '+(a.fornecedor||'Pedido')+'</h3><button class="modal-close" onclick="NR.fecharAnalisePed()"><i class="fas fa-times"></i></button></div>';
  h+='<div style="padding:16px 24px;max-height:75vh;overflow-y:auto">';
  if(a.divergencia)h+='<div style="background:var(--red-bg);color:var(--red);padding:10px 14px;border-radius:8px;margin-bottom:12px"><i class="fas fa-exclamation-triangle"></i> '+a.divergencia+'</div>';
  if(a.regime==='sem_credito'){
    h+='<div style="background:var(--orange-bg);color:var(--orange);padding:12px 14px;border-radius:8px;margin-bottom:12px"><i class="fas fa-info-circle"></i> '+a.mensagem+'</div>';
    h+='<div style="background:var(--bg3);border-radius:8px;padding:14px;text-align:center;margin-bottom:12px"><div style="font-size:.8rem;color:var(--text3)">CUSTO = PREÇO (sem créditos)</div><div style="font-size:1.5rem;font-weight:800">'+fmt(a.valor)+'</div></div>';
  }else if(a.mensagem){
    h+='<div style="background:var(--orange-bg);color:var(--orange);padding:12px 14px;border-radius:8px;margin-bottom:12px"><i class="fas fa-info-circle"></i> '+a.mensagem+'</div>';
  }else{
    let p=a.perfil;
    h+='<div style="font-size:.85rem;color:var(--text2);margin-bottom:10px"><b>'+p.emitente+'</b> ('+p.uf+', CNPJ '+a.cnpj+') — base: '+p.notas+' notas / '+p.itens+' itens'
      +' <span class="badge badge-blue" style="font-size:.7rem">ICMS destacado '+p.aliq_icms_destacada+'%</span>'
      +(p.st_pct>0?' <span class="badge badge-orange" style="font-size:.7rem">ST '+Math.round(p.st_pct*100)+'%</span>':'')
      +' <span class="badge badge-purple" style="font-size:.7rem">IPI '+(p.ipi_efetivo*100).toFixed(2)+'%</span></div>';
    h+='<div style="display:flex;gap:12px;flex-wrap:wrap;margin-bottom:14px">';
    h+='<div style="flex:1;min-width:240px;background:var(--green-bg);border:1px solid var(--green);border-radius:10px;padding:14px;text-align:center"><div style="font-size:.75rem;color:var(--text3)">CUSTO LÍQUIDO ESTIMADO (HOJE)</div><div style="font-size:1.7rem;font-weight:900;color:var(--green)">'+fmt(a.custo_liquido)+'</div>'
      +'<div style="font-size:.78rem;color:var(--text2);margin-top:6px">'+fmt(a.valor)+' + IPI '+fmt(a.ipi_estimado)+' − crédito ICMS '+fmt(a.credito_icms)+'</div></div>';
    h+='<div style="flex:1;min-width:240px;background:var(--bg3);border:1px solid var(--border);border-radius:10px;padding:14px;text-align:center"><div style="font-size:.75rem;color:var(--text3)">SIMULAÇÃO 2027 (reforma)</div><div style="font-size:1.7rem;font-weight:900;color:var(--blue)">'+fmt(a.custo_liquido_2027)+'</div>'
      +'<div style="font-size:.78rem;color:var(--text2);margin-top:6px">IPI zerado − crédito ICMS − CBS '+a.cbs_aliq+'% ('+fmt(a.credito_cbs_2027)+')</div></div>';
    h+='</div>';
    h+='<h4 style="margin:8px 0 6px">Até onde vale negociar (nota cheia)</h4>';
    h+='<p style="font-size:.78rem;color:var(--text3);margin-bottom:6px">Com crédito de ICMS, cada 1% a mais no preço vira menos de 1% no custo líquido — a tabela mostra o custo real para cada acréscimo aceito na negociação.</p>';
    h+='<div class="table-wrap" style="max-height:180px;overflow-y:auto"><table class="data-table" style="min-width:0"><thead><tr><th>Acréscimo</th><th style="text-align:right">Preço</th><th style="text-align:right">Custo líquido</th></tr></thead><tbody>';
    for(const s of a.sensibilidade)h+='<tr'+(s.acrescimo===0?' style="background:var(--green-bg)"':'')+'><td>+'+s.acrescimo+'%</td><td style="text-align:right">'+fmt(s.preco)+'</td><td style="text-align:right"><b>'+fmt(s.custo_liquido)+'</b></td></tr>';
    h+='</tbody></table></div>';
  }
  // Simulador Nota Cheia × Meia Nota (usa as alíquotas do fornecedor; editáveis)
  if(a.regime!=='sem_credito'){
    let pIc=a.perfil?a.perfil.aliq_icms_destacada:12;
    let pIp=a.perfil?Math.round(a.perfil.ipi_efetivo*10000)/100:3.25;
    h+='<h4 style="margin:14px 0 6px">Simulador: Nota Cheia × Meia Nota</h4>';
    h+='<p style="font-size:.78rem;color:var(--text3);margin-bottom:8px">Digite as duas propostas do fornecedor. O crédito de ICMS e o IPI incidem apenas sobre o valor <b>documentado</b> — por isso a meia nota costuma sair mais cara do que parece. A nota cheia ainda documenta o estoque e evita risco fiscal.</p>';
    h+='<div class="form-grid" style="margin-bottom:8px">'
      +'<div class="form-group"><label>Preço com NOTA CHEIA (R$)</label><input type="number" id="sim-cheia" step="0.01" min="0" oninput="NR.calcSimNota()"></div>'
      +'<div class="form-group"><label>Preço na MEIA NOTA (R$)</label><input type="number" id="sim-meia" step="0.01" min="0" oninput="NR.calcSimNota()"></div>'
      +'<div class="form-group"><label>% documentado na meia nota</label><input type="number" id="sim-frac" step="5" min="0" max="100" value="50" oninput="NR.calcSimNota()"></div>'
      +'<div class="form-group"><label>ICMS destacado (%)</label><input type="number" id="sim-icms" step="0.1" min="0" value="'+pIc+'" oninput="NR.calcSimNota()"></div>'
      +'<div class="form-group"><label>IPI (%)</label><input type="number" id="sim-ipi" step="0.01" min="0" value="'+pIp+'" oninput="NR.calcSimNota()"></div>'
      +'</div><div id="simNotaResultado"></div>';
  }
  let itensComInfo=(a.itens||[]).filter(i=>i.badge||i.comparador.length||i.match);
  if(itensComInfo.length){
    h+='<h4 style="margin:14px 0 6px">Itens do pedido × histórico</h4>';
    for(const i of itensComInfo){
      h+='<div style="background:var(--bg3);border-radius:8px;padding:10px 12px;margin-bottom:8px">';
      h+='<div><b>'+i.produto+'</b>'+(i.badge?' <span class="badge badge-orange" style="font-size:.68rem">'+i.badge+'</span>':'')+(i.match?' <span style="color:var(--text3);font-size:.75rem">↔ '+i.match.descricao+' (NCM '+i.match.ncm+')</span>':'')+'</div>';
      if(i.comparador.length){
        h+='<div class="table-wrap" style="margin-top:6px"><table class="data-table" style="min-width:0;font-size:.8rem"><thead><tr><th>Fornecedor</th><th>UF</th><th>ICMS</th><th style="text-align:right">Preço mediano</th><th style="text-align:right">Último</th><th style="text-align:right">Custo líquido unit.</th></tr></thead><tbody>';
        i.comparador.forEach((c,ix)=>{h+='<tr><td>'+(ix===0?'<i class="fas fa-crown" style="color:var(--amber)"></i> ':'')+c.emitente+'</td><td>'+c.uf+'</td><td>'+c.aliq_icms+'%'+(c.st_pct>0?' <span style="color:var(--orange);font-size:.68rem">ST '+c.st_pct+'%</span>':'')+'</td><td style="text-align:right">'+fmt(c.preco_mediano)+'</td><td style="text-align:right" title="'+fD(c.ultima_data)+'">'+fmt(c.ultimo_preco)+'</td><td style="text-align:right"><b>'+fmt(c.custo_liquido_unit)+'</b></td></tr>';});
        h+='</tbody></table></div>';
      }
      h+='</div>';
    }
  }
  h+='</div><div class="modal-footer"><button class="btn btn-primary" onclick="NR.fecharAnalisePed()">Fechar</button></div>';
  modal.querySelector('.modal-card').innerHTML=h;
}
function fecharAnalisePed(){let m=document.getElementById('modalAnaliseFiscal');if(m)m.style.display='none';}
function calcSimNota(){
  let out=document.getElementById('simNotaResultado');if(!out)return;
  let P1=parseFloat(document.getElementById('sim-cheia').value);
  let P2=parseFloat(document.getElementById('sim-meia').value);
  let F=(parseFloat(document.getElementById('sim-frac').value)||0)/100;
  let i=(parseFloat(document.getElementById('sim-icms').value)||0)/100;
  let p=(parseFloat(document.getElementById('sim-ipi').value)||0)/100;
  if(isNaN(P1)&&isNaN(P2)){out.innerHTML='';return;}
  let h='<div style="display:flex;gap:10px;flex-wrap:wrap">';
  let custoA=null,custoB=null;
  if(!isNaN(P1)&&P1>0){
    custoA=P1*(1+p-i);
    h+='<div style="flex:1;min-width:220px;background:var(--bg3);border-radius:8px;padding:10px;text-align:center"><div style="font-size:.72rem;color:var(--text3)">NOTA CHEIA — custo líquido</div><div style="font-size:1.25rem;font-weight:800">'+fmt(custoA)+'</div><div style="font-size:.72rem;color:var(--text2)">crédito ICMS '+fmt(P1*i)+' • IPI '+fmt(P1*p)+'</div></div>';
  }
  if(!isNaN(P2)&&P2>0){
    custoB=P2*(1+F*(p-i));
    h+='<div style="flex:1;min-width:220px;background:var(--bg3);border-radius:8px;padding:10px;text-align:center"><div style="font-size:.72rem;color:var(--text3)">MEIA NOTA ('+Math.round(F*100)+'% documentado) — custo líquido</div><div style="font-size:1.25rem;font-weight:800">'+fmt(custoB)+'</div><div style="font-size:.72rem;color:var(--text2)">crédito ICMS '+fmt(P2*F*i)+' • IPI '+fmt(P2*F*p)+'</div></div>';
  }
  h+='</div>';
  if(custoA!==null&&custoB!==null){
    let dif=Math.abs(custoA-custoB);
    if(Math.abs(custoA-custoB)<0.005)h+='<div style="margin-top:8px;padding:10px;border-radius:8px;background:var(--bg3);text-align:center"><b>Empate técnico</b> — as duas formas custam o mesmo.</div>';
    else if(custoA<custoB)h+='<div style="margin-top:8px;padding:10px;border-radius:8px;background:var(--green-bg);color:var(--green);text-align:center"><i class="fas fa-trophy"></i> <b>NOTA CHEIA vence</b> — economia real de '+fmt(dif)+' apesar do preço maior</div>';
    else h+='<div style="margin-top:8px;padding:10px;border-radius:8px;background:var(--orange-bg);color:var(--orange);text-align:center"><b>Meia nota sai '+fmt(dif)+' mais barata no caixa</b> — mas sem documentação do estoque e com risco fiscal; considere também o preço de equilíbrio abaixo.</div>';
  }
  if(custoB!==null&&(1+p-i)>0){
    let equil=custoB/(1+p-i);
    h+='<div style="margin-top:6px;font-size:.8rem;color:var(--text2);text-align:center">Preço de equilíbrio: pagando até <b>'+fmt(equil)+'</b> com nota cheia, você empata ou ganha da proposta de meia nota.</div>';
  }
  out.innerHTML=h;
}
async function renderAnaliseFiscal(){
  let el=document.getElementById('painelAnaliseFiscal');if(!el)return;
  try{
    let a=await api('GET','/api/analise-fiscal/alertas?mes='+gM());
    let h='<div style="display:flex;gap:12px;flex-wrap:wrap;margin-bottom:10px">';
    if(a.regime==='presumido_icms'){
      h+='<div style="flex:1;min-width:200px;background:var(--green-bg);border-radius:10px;padding:12px;text-align:center"><div style="font-size:.72rem;color:var(--text3)">CRÉDITO DE ICMS GERADO NO MÊS</div><div style="font-size:1.4rem;font-weight:800;color:var(--green)">'+fmt(a.credito_icms_mes)+'</div></div>';
      h+='<div style="flex:1;min-width:200px;background:var(--bg3);border-radius:10px;padding:12px;text-align:center"><div style="font-size:.72rem;color:var(--text3)">COMPRAS (BASE) NO MÊS</div><div style="font-size:1.4rem;font-weight:800">'+fmt(a.compras_mes)+'</div></div>';
      h+='<div style="flex:1;min-width:200px;background:var(--bg3);border-radius:10px;padding:12px;text-align:center"><div style="font-size:.72rem;color:var(--text3)">IPI (CUSTO) NO MÊS</div><div style="font-size:1.4rem;font-weight:800;color:var(--orange)">'+fmt(a.ipi_mes)+'</div></div>';
    }else{
      h+='<div style="flex:1;background:var(--orange-bg);border-radius:10px;padding:12px;color:var(--orange)"><i class="fas fa-info-circle"></i> Empresa sem créditos fiscais (ST/monofásico) — decisão de compra apenas por preço e prazo.</div>';
    }
    h+='</div>';
    if(a.alertas.length){
      h+='<h4 style="margin:6px 0"><i class="fas fa-exclamation-triangle" style="color:var(--red)"></i> Alertas de conformidade</h4>';
      h+='<div class="table-wrap"><table class="data-table" style="min-width:0;font-size:.8rem"><thead><tr><th>NF</th><th>Fornecedor</th><th>Produto</th><th style="text-align:right">Preço na nota</th><th style="text-align:right">Mediana hist.</th><th></th></tr></thead><tbody>';
      for(const al of a.alertas)h+='<tr><td>'+al.numero+'</td><td>'+al.emitente+'</td><td>'+al.produto+'</td><td style="text-align:right;color:var(--red)"><b>'+fmt(al.vunit)+'</b> ('+al.pct+'%)</td><td style="text-align:right">'+fmt(al.mediana)+'</td><td style="color:var(--red);font-size:.75rem">'+al.msg+'</td></tr>';
      h+='</tbody></table></div>';
    }else{
      h+='<p style="color:var(--text3);font-size:.82rem"><i class="fas fa-check-circle" style="color:var(--green)"></i> Nenhum alerta de preço no mês ('+a.notas_processadas+' notas no histórico fiscal).</p>';
    }
    el.innerHTML=h;
  }catch(e){el.innerHTML='<p style="color:var(--text3)">Análise fiscal indisponível.</p>';}
}
async function reprocessarFiscal(){
  toast('Reprocessando XMLs das notas...','info');
  const r=await api('POST','/api/analise-fiscal/reprocessar');
  if(r.error){toast(r.error,'error');return;}
  toast(r.notas+' notas processadas ('+r.itens+' itens fiscais)');
  renderAnaliseFiscal();
}
document.getElementById('formFiscalCfg').addEventListener('submit',async function(e){
  e.preventDefault();
  await api('PUT','/api/config',{
    fiscal_cbs_aliq:document.getElementById('cfg-fiscal-cbs').value||'8.8',
    fiscal_alerta_preco_pct:document.getElementById('cfg-fiscal-alerta').value||'60',
  });
  toast('Parâmetros fiscais salvos!');renderAnaliseFiscal();
});
// === FECHAMENTOS DE FRETE ===
let FECHAMENTOS=[],fechPreview=null,fechQueue=[];
async function renderFechamentos(){
  try{FECHAMENTOS=await api('GET','/api/fechamentos');}catch(e){return;}
  let list=document.getElementById('fechamentosList');if(!list)return;
  let tAg=0,tRec=0;
  FECHAMENTOS.forEach(f=>{if(f.status==='recebido')tRec+=f.liquido;else tAg+=f.liquido;});
  document.getElementById('fech-total-aguardando').textContent=fmt(tAg);
  document.getElementById('fech-total-recebido').textContent=fmt(tRec);
  if(!FECHAMENTOS.length){list.innerHTML='<p style="color:var(--text3);padding:12px">Nenhum fechamento importado ainda. Clique em "Selecionar PDF do Fechamento" acima.</p>';return;}
  list.innerHTML=FECHAMENTOS.map(f=>{
    let mesBr=f.mes.split('-')[1]+'/'+f.mes.split('-')[0];
    let recebido=f.status==='recebido';
    let totalDesp=f.despesas.reduce((s,d)=>s+d.valor,0);
    return '<div style="background:var(--bg3);border:1px solid var(--border);border-radius:12px;padding:18px;margin-bottom:14px;border-left:4px solid '+(recebido?'var(--green)':'var(--orange)')+'">'
      +'<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px">'
      +'<div><b style="font-size:1.05rem"><i class="fas fa-truck" style="color:var(--blue)"></i> '+f.conjunto+'</b> <span style="color:var(--text3)">— Mês '+mesBr+'</span>'
      +'<div style="font-size:.85rem;color:var(--text2);margin-top:4px">'+f.viagens.length+' viagens • Bruto: <b>'+fmt(f.bruto)+'</b> • Despesas descontadas (pagas): <b style="color:var(--red)">'+fmt(totalDesp)+'</b></div>'
      +'<div style="margin-top:6px;font-size:1.05rem">Líquido a receber: <b style="color:var(--green)">'+fmt(f.liquido)+'</b> '
      +(recebido?'<span class="badge badge-green" style="margin-left:8px"><i class="fas fa-check"></i> Recebido em '+fD(f.data_recebido)+'</span>':'<span class="badge badge-orange" style="margin-left:8px"><i class="fas fa-clock"></i> Aguardando PIX</span>')+'</div></div>'
      +'<div style="display:flex;gap:8px;flex-wrap:wrap">'
      +'<button class="btn btn-sm btn-outline" onclick="NR.verFechamento(\''+f.id+'\')"><i class="fas fa-eye"></i> Detalhes</button>'
      +(recebido?'':'<button class="btn btn-sm btn-primary" onclick="NR.receberFechamento(\''+f.id+'\')"><i class="fas fa-hand-holding-usd"></i> Recebemos (PIX)</button>')
      +'<button class="btn btn-sm btn-danger" onclick="NR.delFechamento(\''+f.id+'\')" title="Excluir fechamento"><i class="fas fa-trash"></i></button>'
      +'</div></div></div>';
  }).join('');
}
document.getElementById('fechamentoPdfInput').addEventListener('change',function(){
  fechQueue=Array.from(this.files);this.value='';
  processNextFech();
});
async function processNextFech(){
  if(!fechQueue.length)return;
  const file=fechQueue.shift();
  const fd=new FormData();fd.append('pdf',file);
  toast('Lendo '+file.name+'...','info');
  try{
    const resp=await fetch('/api/fechamentos/importar-pdf',{method:'POST',headers:{'Authorization':'Bearer '+authToken,'X-Empresa':currentEmpresa},body:fd});
    const r=await resp.json();
    if(r.error){toast(r.error,'error');processNextFech();return;}
    abrirPreviewFech(r,false);
  }catch(e){toast('Erro ao importar: '+e.message,'error');processNextFech();}
}
function abrirPreviewFech(r,readOnly){
  fechPreview=readOnly?null:r;
  let modal=document.getElementById('modalFechPreview');
  if(!modal){modal=document.createElement('div');modal.id='modalFechPreview';modal.className='modal-overlay';document.body.appendChild(modal);}
  let mesBr=r.mes?r.mes.split('-')[1]+'/'+r.mes.split('-')[0]:'?';
  let viagensHtml=r.viagens.map(v=>'<tr><td>'+fD(v.data)+'</td><td>'+v.unidade+'</td><td>'+v.motorista+'</td><td>'+v.peso+'</td><td style="text-align:right">'+fmt(v.valor)+'</td></tr>').join('');
  let despHtml=r.despesas.map(d=>'<tr><td>'+d.descricao+' <span class="badge badge-green" style="font-size:.65rem;padding:2px 8px">PAGA (descontada)</span></td><td style="text-align:right;color:var(--red)">'+fmt(d.valor)+'</td></tr>').join('');
  modal.innerHTML='<div class="modal-card" style="width:700px">'
    +'<div class="modal-header"><h3><i class="fas fa-truck"></i> Fechamento '+(r.conjunto||'?')+' — '+mesBr+'</h3><button class="modal-close" onclick="NR.fecharPreviewFech()"><i class="fas fa-times"></i></button></div>'
    +'<div style="padding:16px 24px">'
    +(!readOnly&&r.jaImportado?'<div style="background:var(--red-bg);color:var(--red);padding:10px 14px;border-radius:8px;margin-bottom:12px"><i class="fas fa-exclamation-triangle"></i> Este fechamento (conjunto + mês) já foi importado antes!</div>':'')
    +(r.confere===false?'<div style="background:var(--orange-bg);color:var(--orange);padding:10px 14px;border-radius:8px;margin-bottom:12px"><i class="fas fa-exclamation-triangle"></i> Atenção: bruto − despesas não bate exatamente com o líquido do PDF. Confira os valores.</div>':(readOnly?'':'<div style="background:var(--green-bg);color:var(--green);padding:10px 14px;border-radius:8px;margin-bottom:12px"><i class="fas fa-check-circle"></i> Valores conferem: bruto − despesas = líquido</div>'))
    +'<h4 style="margin:10px 0 6px">Viagens ('+r.viagens.length+')</h4>'
    +'<div class="table-wrap" style="max-height:220px;overflow-y:auto"><table class="data-table" style="min-width:0"><thead><tr><th>Data</th><th>Rota</th><th>Motorista</th><th>Peso</th><th style="text-align:right">Valor</th></tr></thead><tbody>'+viagensHtml+'</tbody></table></div>'
    +'<div style="text-align:right;font-weight:700;padding:8px 0">TOTAL BRUTO: '+fmt(r.bruto)+'</div>'
    +'<h4 style="margin:10px 0 6px">Despesas descontadas pela transportadora ('+r.despesas.length+')</h4>'
    +'<div class="table-wrap"><table class="data-table" style="min-width:0"><tbody>'+despHtml+'</tbody></table></div>'
    +'<div style="background:var(--bg3);border-radius:8px;padding:14px;margin-top:12px;text-align:center"><div style="font-size:.8rem;color:var(--text3)">LÍQUIDO A RECEBER</div><div style="font-size:1.6rem;font-weight:800;color:var(--green)">'+fmt(r.liquido)+'</div></div>'
    +'</div>'
    +'<div class="modal-footer"><button class="btn btn-outline" onclick="NR.fecharPreviewFech()">'+(readOnly?'Fechar':'Cancelar')+'</button>'
    +(readOnly?'':'<button class="btn btn-primary" onclick="NR.salvarFechamento()"'+(r.jaImportado?' disabled style="opacity:.5"':'')+'><i class="fas fa-save"></i> Salvar Fechamento</button>')
    +'</div></div>';
  modal.style.display='flex';
}
function fecharPreviewFech(){let m=document.getElementById('modalFechPreview');if(m)m.style.display='none';fechPreview=null;processNextFech();}
async function salvarFechamento(){
  if(!fechPreview)return;
  const r=await api('POST','/api/fechamentos',fechPreview);
  if(r.error){toast(r.error,'error');return;}
  toast('Fechamento salvo! Aguardando recebimento do PIX.');
  let m=document.getElementById('modalFechPreview');if(m)m.style.display='none';fechPreview=null;
  await renderFechamentos();
  processNextFech();
}
function verFechamento(id){
  let f=FECHAMENTOS.find(x=>x.id===id);if(!f)return;
  abrirPreviewFech(f,true);
}
function receberFechamento(id){
  let f=FECHAMENTOS.find(x=>x.id===id);if(!f)return;
  let hoje=new Date().toISOString().split('T')[0];
  let mesBr=f.mes.split('-')[1]+'/'+f.mes.split('-')[0];
  let modal=document.getElementById('modalFechReceber');
  if(!modal){modal=document.createElement('div');modal.id='modalFechReceber';modal.className='modal-overlay';document.body.appendChild(modal);}
  modal.innerHTML='<div class="modal-card" style="width:420px">'
    +'<div class="modal-header"><h3><i class="fas fa-hand-holding-usd" style="color:var(--green)"></i> Confirmar Recebimento</h3><button class="modal-close" onclick="NR.fecharReceberFech()"><i class="fas fa-times"></i></button></div>'
    +'<div style="padding:16px 24px">'
    +'<p style="color:var(--text2);margin-bottom:12px">Fechamento <b>'+f.conjunto+'</b> ('+mesBr+')</p>'
    +'<div style="background:var(--bg3);border-radius:8px;padding:14px;text-align:center;margin-bottom:14px"><div style="font-size:.8rem;color:var(--text3)">VALOR DO PIX</div><div style="font-size:1.5rem;font-weight:800;color:var(--green)">'+fmt(f.liquido)+'</div></div>'
    +'<div class="form-group"><label>Data do Recebimento</label><input type="date" id="fechReceber-data" value="'+hoje+'" style="width:100%"></div>'
    +'<p style="color:var(--text3);font-size:.8rem;margin-top:8px"><i class="fas fa-info-circle"></i> O valor será lançado como entrada no Acerto Financeiro na data informada.</p>'
    +'</div>'
    +'<div class="modal-footer"><button class="btn btn-outline" onclick="NR.fecharReceberFech()">Cancelar</button><button class="btn btn-primary" onclick="NR.confirmarReceberFech(\''+f.id+'\')"><i class="fas fa-check"></i> Confirmar Recebimento</button></div>'
    +'</div>';
  modal.style.display='flex';
}
function fecharReceberFech(){let m=document.getElementById('modalFechReceber');if(m)m.style.display='none';}
async function confirmarReceberFech(id){
  let data=document.getElementById('fechReceber-data').value;
  const r=await api('PUT','/api/fechamentos/'+id+'/receber',{data});
  if(r.error){toast(r.error,'error');return;}
  fecharReceberFech();
  toast('Recebimento confirmado! Entrada lançada no Acerto.');
  refreshAll();
}
async function delFechamento(id){
  let f=FECHAMENTOS.find(x=>x.id===id);if(!f)return;
  let aviso=f.status==='recebido'?'\n\nATENÇÃO: a entrada já lançada no Acerto NÃO será removida automaticamente.':'';
  if(!confirm('Excluir o fechamento '+f.conjunto+' ('+f.mes+')?'+aviso))return;
  await api('DELETE','/api/fechamentos/'+id);
  toast('Fechamento excluído!','info');
  renderFechamentos();
}
// === CONTROLE FISCAL ===
document.getElementById('formFiscal').addEventListener('submit',async function(e){
  e.preventDefault();
  await api('POST','/api/fiscal',{
    data:document.getElementById('fisc-data').value,
    nota_entrada:parseFloat(document.getElementById('fisc-entrada').value)||0,
    nota_saida:parseFloat(document.getElementById('fisc-saida').value)||0,
    banco_boleto:parseFloat(document.getElementById('fisc-boleto').value)||0,
    banco_deposito:parseFloat(document.getElementById('fisc-deposito').value)||0,
    banco_cartao:parseFloat(document.getElementById('fisc-cartao').value)||0,
    observacao:document.getElementById('fisc-obs').value
  });
  this.reset();setToday('fisc-data');['fisc-entrada','fisc-saida','fisc-boleto','fisc-deposito','fisc-cartao'].forEach(id=>document.getElementById(id).value='0');
  toast('Lançamento fiscal salvo!');renderFiscal();
});
async function renderFiscal(){
  let items=await api('GET','/api/fiscal?mes='+gM());
  let tEnt=0,tSai=0,tBol=0,tDep=0,tCar=0;
  document.querySelector('#tabelaFiscal tbody').innerHTML=items.map(i=>{
    let bol=i.banco_boleto||0,dep=i.banco_deposito||0,car=i.banco_cartao||0;
    let bancoTotal=bol+dep+car;
    let saldo=(i.nota_saida||0)-(i.nota_entrada||0);
    let aEmitir=bancoTotal-(i.nota_saida||0);
    tEnt+=i.nota_entrada||0;tSai+=i.nota_saida||0;tBol+=bol;tDep+=dep;tCar+=car;
    let saldoCls=saldo>=0?'tipo-entrada':'tipo-saida';
    let emitCls=aEmitir>0?'tipo-saida':'tipo-entrada';
    return '<tr data-id="'+i.id+'" data-row="'+encodeURIComponent(JSON.stringify(i))+'"><td>'+fD(i.data)+'</td><td class="tipo-saida">'+fmt(i.nota_entrada)+'</td><td class="tipo-entrada">'+fmt(i.nota_saida)+'</td><td>'+fmt(bol)+'</td><td>'+fmt(dep)+'</td><td>'+fmt(car)+'</td><td style="font-weight:600">'+fmt(bancoTotal)+'</td><td class="'+saldoCls+'">'+fmt(saldo)+'</td><td class="'+emitCls+'">'+(aEmitir>0?fmt(aEmitir):'✅ OK')+'</td><td style="font-size:.8rem;color:var(--text3)">'+((i.observacao||''))+'</td><td><button class="btn-edit" onclick="NR.editRow(\'fiscal\',\''+i.id+'\')"><i class="fas fa-edit"></i></button><button class="btn btn-danger btn-sm" onclick="NR.delFisc(\''+i.id+'\')"><i class="fas fa-trash"></i></button></td></tr>';
  }).join('');
  let tBanco=tBol+tDep+tCar;
  let saldoTotal=tSai-tEnt;
  let aEmitirTotal=tBanco-tSai;
  let meta30=tEnt*1.30;
  let faltaMeta=meta30-tSai;
  let metaOk=faltaMeta<=0;
  let pctAtual=tEnt>0?((tSai/tEnt-1)*100):0;
  document.getElementById('fiscalCards').innerHTML=
    '<div class="card card-blue"><div class="card-icon"><i class="fas fa-file-import"></i></div><div><span class="card-label">Notas Entrada</span><span class="card-value">'+fmt(tEnt)+'</span></div></div>'+
    '<div class="card card-green"><div class="card-icon"><i class="fas fa-file-export"></i></div><div><span class="card-label">Notas Saída</span><span class="card-value">'+fmt(tSai)+'</span></div></div>'+
    '<div class="card card-blue"><div class="card-icon"><i class="fas fa-barcode"></i></div><div><span class="card-label">Boletos</span><span class="card-value">'+fmt(tBol)+'</span></div></div>'+
    '<div class="card card-purple"><div class="card-icon"><i class="fas fa-piggy-bank"></i></div><div><span class="card-label">Depósitos</span><span class="card-value">'+fmt(tDep)+'</span></div></div>'+
    '<div class="card card-orange"><div class="card-icon"><i class="fas fa-credit-card"></i></div><div><span class="card-label">Cartões</span><span class="card-value">'+fmt(tCar)+'</span></div></div>'+
    '<div class="card card-cyan"><div class="card-icon"><i class="fas fa-university"></i></div><div><span class="card-label">Soma Banco</span><span class="card-value">'+fmt(tBanco)+'</span></div></div>'+
    '<div class="card card-'+(saldoTotal>=0?'green':'red')+'"><div class="card-icon"><i class="fas fa-balance-scale"></i></div><div><span class="card-label">Saldo Fiscal</span><span class="card-value">'+fmt(saldoTotal)+'</span></div></div>'+
    '<div class="card card-'+(aEmitirTotal>0?'red':'green')+'" style="'+(aEmitirTotal>0?'animation:pulse 1.5s infinite;border:2px solid #ef4444;box-shadow:0 0 20px rgba(239,68,68,0.4)':'border:2px solid #22c55e;box-shadow:0 0 15px rgba(34,197,94,0.3)')+'"><div class="card-icon" style="font-size:1.6rem"><i class="fas fa-'+(aEmitirTotal>0?'exclamation-triangle':'check-circle')+'"></i></div><div><span class="card-label" style="font-size:.95rem;font-weight:700">⚠️ A EMITIR</span><span class="card-value" style="font-size:1.4rem">'+(aEmitirTotal>0?fmt(aEmitirTotal):'✅ OK')+'</span></div></div>'+
    '<div class="card card-'+(metaOk?'green':'red')+'" style="'+(metaOk?'border:2px solid #22c55e;box-shadow:0 0 15px rgba(34,197,94,0.3)':'animation:pulse 1.5s infinite;border:2px solid #f59e0b;box-shadow:0 0 20px rgba(245,158,11,0.4)')+'"><div class="card-icon" style="font-size:1.6rem"><i class="fas fa-'+(metaOk?'trophy':'bullseye')+'"></i></div><div><span class="card-label" style="font-size:.95rem;font-weight:700">🎯 META 30%</span><span class="card-value" style="font-size:1.4rem">'+(metaOk?'✅ '+pctAtual.toFixed(0)+'%':'Falta '+fmt(faltaMeta))+'</span><span style="font-size:.75rem;color:var(--text3)">Meta: '+fmt(meta30)+' | Atual: '+pctAtual.toFixed(1)+'%</span></div></div>';
  document.getElementById('fiscalResumo').innerHTML=
    '<span class="badge badge-blue">Entradas: '+fmt(tEnt)+'</span>'+
    '<span class="badge badge-green">Saídas: '+fmt(tSai)+'</span>'+
    '<span class="badge badge-blue">Boletos: '+fmt(tBol)+'</span>'+
    '<span class="badge badge-purple">Depósitos: '+fmt(tDep)+'</span>'+
    '<span class="badge badge-orange">Cartões: '+fmt(tCar)+'</span>'+
    '<span class="badge badge-blue">Soma Banco: '+fmt(tBanco)+'</span>'+
    '<span class="badge badge-'+(saldoTotal>=0?'green':'red')+'">Saldo: '+fmt(saldoTotal)+'</span>'+
    '<span class="badge badge-'+(aEmitirTotal>0?'red':'green')+'">A Emitir: '+(aEmitirTotal>0?fmt(aEmitirTotal):'OK')+'</span>'+
    '<span class="badge badge-'+(metaOk?'green':'red')+'">Meta 30%: '+(metaOk?'✅ '+pctAtual.toFixed(0)+'%':'Falta '+fmt(faltaMeta))+'</span>';
}
async function delFisc(id){if(!confirm('Excluir lançamento fiscal?'))return;await api('DELETE','/api/fiscal/'+id);toast('Excluído!');renderFiscal();}
// REFRESH
async function refreshAll(){await renderConfig();COLABS=await api('GET','/api/colaboradores');await Promise.all([renderDashboardGeral(),renderAcerto(),renderFat(),renderContasPagar(),renderAChegar(),renderDrogaria(),renderCheques(),renderContaDono(),renderColaboradores(),renderCaixas(),renderMovimentacao(),renderFiscal(),renderLembretes(),renderVeiculos(),renderAbastecimentos(),renderSomas(),renderFolha(),renderNotasNfe(),renderFornecedoresCad(),renderAlertas(),renderLicitacoes(),renderFechamentos(),renderDocumentos(),renderPedidos(),renderAnaliseFiscal()]);fillTelegramCfg();await Promise.all([renderDistribuicao(),renderDashboard()]);if(currentUser&&currentUser.role==='admin'){renderUsuarios();renderAuditoria();}}

// === VEICULOS ===
let VEICULOS=[];
document.getElementById('formVeiculo').addEventListener('submit',async function(e){e.preventDefault();let id=document.getElementById('veiculo-id').value;let body={nome:document.getElementById('v-nome').value.trim(),placa:document.getElementById('v-placa').value.trim().toUpperCase(),km_atual:parseFloat(document.getElementById('v-kmatual').value)||0,km_proxima_troca:parseFloat(document.getElementById('v-kmtroca').value)||0};if(id){await api('PUT','/api/veiculos/'+id,body);toast('Veículo atualizado!');}else{await api('POST','/api/veiculos',body);toast('Veículo cadastrado!');}this.reset();document.getElementById('veiculo-id').value='';refreshAll();});
async function renderVeiculos(){
    VEICULOS=await api('GET','/api/veiculos');
    let tb=document.querySelector('#tabelaVeiculos tbody');
    if(!VEICULOS.length){tb.innerHTML='<tr><td colspan="6" style="text-align:center;color:var(--text3)">Nenhum veículo cadastrado</td></tr>';}else{
        tb.innerHTML=VEICULOS.map(v=>{
            let diff=v.km_proxima_troca-v.km_atual;
            let status='<span class="badge badge-green">OK ('+diff+' km)</span>';
            if(diff<=100)status='<span class="badge badge-red">Trocar Óleo!</span>';
            else if(diff<=500)status='<span class="badge badge-orange">Atenção ('+diff+' km)</span>';
            return '<tr><td>'+v.nome+'</td><td>'+v.placa+'</td><td>'+v.km_atual+'</td><td>'+v.km_proxima_troca+'</td><td>'+status+'</td>'+
            '<td><button class="btn btn-sm btn-outline" onclick="NR.editVeiculo(\''+v.id+'\')"><i class="fas fa-edit"></i></button> <button class="btn btn-sm btn-danger" onclick="NR.delVeiculo(\''+v.id+'\')"><i class="fas fa-trash"></i></button></td></tr>';
        }).join('');
    }
    // Preencher select do Acerto
    let sel=document.getElementById('ac-veiculo');
    let vAtual=sel.value;
    sel.innerHTML='<option value="">— Selecione —</option>'+VEICULOS.map(v=>'<option value="'+v.id+'" data-placa="'+v.placa+'">'+v.nome+'</option>').join('');
    if(vAtual)sel.value=vAtual;
}
function editVeiculo(id){
    console.log('editVeiculo chamando id:', id, typeof id);
    console.log('Veículos disponíveis:', VEICULOS);
    let v=VEICULOS.find(x=>x.id===id);
    if(!v){
        console.warn('Não encontrado com ===, tentando com ==');
        v=VEICULOS.find(x=>x.id==id);
    }
    console.log('Veículo encontrado:', v);
    if(!v)return;
    document.getElementById('veiculo-id').value=v.id;
    document.getElementById('v-nome').value=v.nome;
    document.getElementById('v-placa').value=v.placa;
    document.getElementById('v-kmatual').value=v.km_atual;
    document.getElementById('v-kmtroca').value=v.km_proxima_troca;
}
async function delVeiculo(id){if(!confirm('Excluir veículo?'))return;await api('DELETE','/api/veiculos/'+id);toast('Excluído!');refreshAll();}

// === ABASTECIMENTOS ===
async function renderAbastecimentos(){
    let items=await api('GET','/api/abastecimentos?mes='+gM());
    let total=0;
    items.forEach(i=>total+=i.saida||0);
    document.getElementById('abast-total').textContent=fmt(total);
    document.getElementById('abast-count').textContent=items.length;
    let tb=document.querySelector('#tabelaAbastecimentos tbody');
    if(!items.length){tb.innerHTML='<tr><td colspan="9" style="text-align:center;color:var(--text3)">Nenhum abastecimento no mês</td></tr>';return;}
    tb.innerHTML=items.map(i=>'<tr data-id="'+i.id+'" data-row="abastecimentos">'+
        '<td>'+i.data+'</td><td>'+i.descricao+'</td>'+
        '<td>'+(i.veiculo||'')+'</td><td>'+(i.placa||'')+'</td>'+
        '<td>'+(i.km||'')+'</td><td>'+(i.localidade||'')+'</td>'+
        '<td>'+(i.condutor||'')+'</td><td class="text-red">'+fmt(i.saida||0)+'</td>'+
        '<td><button class="btn btn-sm btn-danger" onclick="NR.delAc(\''+i.id+'\')"><i class="fas fa-trash"></i></button></td>'+
    '</tr>').join('');
}

// === LEMBRETES ===
async function renderLembretes(){
    if(!currentUser)return;
    const hideKey = 'hideLembretes_' + currentUser.username;
    if(localStorage.getItem(hideKey) === 'true'){
        document.getElementById('lembretesWrapper').style.display='none';
    }else{
        document.getElementById('lembretesWrapper').style.display='block';
    }
    const items = await api('GET','/api/lembretes');
    const container = document.getElementById('lembretesContainer');
    if(!items.length){
        container.innerHTML='<div style="padding:10px;color:var(--text3);font-size:13px;width:100%">Nenhum lembrete pendente.</div>';
        return;
    }
    container.innerHTML = items.map(i=>`
        <div class="lembrete-card ${i.concluido?'concluido':''}">
            <div class="lembrete-texto">${i.texto}</div>
            <div class="lembrete-actions">
                <button class="${i.concluido?'btn-desmarcar':'btn-concluir'}" onclick="NR.toggleStatusLembrete('${i.id}', ${i.concluido?0:1})" title="${i.concluido?'Desmarcar':'Concluir'}">
                    <i class="fas ${i.concluido?'fa-undo':'fa-check'}"></i>
                </button>
                <button class="btn-excluir" onclick="NR.delLembrete('${i.id}')" title="Excluir"><i class="fas fa-trash"></i></button>
            </div>
        </div>
    `).join('');
}
function toggleLembretes(){
    if(!currentUser)return;
    const hideKey = 'hideLembretes_' + currentUser.username;
    const wrapper = document.getElementById('lembretesWrapper');
    if(wrapper.style.display === 'none'){
        wrapper.style.display = 'block';
        localStorage.setItem(hideKey, 'false');
    }else{
        wrapper.style.display = 'none';
        localStorage.setItem(hideKey, 'true');
    }
}
async function toggleStatusLembrete(id, concluido){
    await api('PUT','/api/lembretes/'+id+'/toggle',{concluido});
    renderLembretes();
}
async function delLembrete(id){
    if(!confirm('Excluir este lembrete?'))return;
    await api('DELETE','/api/lembretes/'+id);
    renderLembretes();
}
document.getElementById('formLembrete').addEventListener('submit', async function(e){
    e.preventDefault();
    const texto = document.getElementById('novoLembreteText').value.trim();
    if(!texto)return;
    await api('POST','/api/lembretes',{texto});
    document.getElementById('novoLembreteText').value = '';
    renderLembretes();
});

// === USUÁRIOS ===
const ALL_PERMS=['dashboard-geral','dashboard','acerto','abastecimentos','fat','contas-pagar','a-chegar','fechamentos','documentos','pedidos','movimentacao','drogaria','cheques','conta-dono','distribuicao','notas-nfe','licitacoes','transparencia','fornecedores-cad','folha','colaboradores','assistente','relatorios','configuracoes','caixas','fiscal','somas'];
let newUserPerms=[...ALL_PERMS];
function renderPermsGrid(){
  document.getElementById('permsGrid').innerHTML=ALL_PERMS.map(p=>{
    let checked=newUserPerms.includes(p)?'checked':'';
    return'<label class="perm-item '+checked+'"><input type="checkbox" '+(checked?'checked':'')+' onchange="NR.togglePerm(\''+p+'\');"><i class="fas '+(MENU_ICONS[p]||'fa-circle')+'"></i><span>'+(MENU_MAP[p]||p)+'</span></label>';
  }).join('');
}
// Empresas que o usuário enxerga: [] = todas (padrão)
let newUserEmps=[],editEmpsData=[],todasEmpresas=[];
function empsGridHtml(lista,quem){
  const caixa=(slug,nome,icone,on)=>'<label class="perm-item '+(on?'checked':'')+'"><input type="checkbox" '+(on?'checked':'')+' onchange="NR.toggleEmpUser(\''+quem+'\',\''+slug+'\')"><i class="fas '+icone+'"></i><span>'+nome+'</span></label>';
  return caixa('*','Todas as empresas','fa-globe',!lista.length)+todasEmpresas.map(e=>caixa(e.slug,e.nome,'fa-building',lista.includes(e.slug))).join('');
}
function renderEmpsGrid(quem){
  const el=document.getElementById(quem==='novo'?'empsGrid':'editEmpsGrid');
  if(el)el.innerHTML=empsGridHtml(quem==='novo'?newUserEmps:editEmpsData,quem);
}
// "Todas" limpa a lista; marcar uma empresa tira o "Todas"; desmarcar a última volta para "Todas"
function toggleEmpUser(quem,slug){
  let l=quem==='novo'?newUserEmps:editEmpsData;
  l=slug==='*'?[]:(l.includes(slug)?l.filter(x=>x!==slug):l.concat(slug));
  if(quem==='novo')newUserEmps=l;else editEmpsData=l;
  renderEmpsGrid(quem);
}
const lerEmps=u=>{try{return JSON.parse(u.empresas||'[]');}catch(e){return[];}};
function togglePerm(p){if(newUserPerms.includes(p))newUserPerms=newUserPerms.filter(x=>x!==p);else newUserPerms.push(p);renderPermsGrid();}
renderPermsGrid();
document.getElementById('formUsuario').addEventListener('submit',async function(e){
  e.preventDefault();
  let nome=document.getElementById('usr-nome').value.trim();
  let login=document.getElementById('usr-login').value.trim().toLowerCase().replace(/[^a-z0-9]/g,'');
  let senha=document.getElementById('usr-senha').value;
  if(!nome||!login||!senha){toast('Preencha todos os campos','error');return;}
  try{
    let res=await api('POST','/api/usuarios',{username:login,senha:senha,nome:nome,role:'user',permissoes:newUserPerms,empresas:newUserEmps});
    if(res.error){toast(res.error,'error');return;}
    toast('Usuário criado!');this.reset();newUserPerms=[...ALL_PERMS];newUserEmps=[];renderPermsGrid();renderUsuarios();
  }catch(e){}
});
async function renderUsuarios(){
  try{
    let users=await api('GET','/api/usuarios');
    todasEmpresas=empresasList;renderEmpsGrid('novo');
    document.querySelector('#tabelaUsuarios tbody').innerHTML=users.map(u=>{
      let perms=JSON.parse(u.permissoes||'[]');
      let tags=perms.map(p=>'<span>'+(MENU_MAP[p]||p)+'</span>').join('');
      let isAdmin=u.role==='admin',emps=isAdmin?[]:lerEmps(u);
      let empTags=emps.length?emps.map(s=>'<span>'+((todasEmpresas.find(e=>e.slug===s)||{}).nome||s)+'</span>').join(''):'Todas';
      let editBtn=isAdmin?'':'<button class="btn btn-sm" style="background:var(--blue);color:#fff" onclick="NR.openEditPerms('+u.id+',\''+u.nome.replace(/'/g,"\\'")+'\',\''+u.username+'\')" title="Editar permissões"><i class="fas fa-edit"></i></button>';
      return'<tr><td><b>'+u.nome+'</b></td><td>'+u.username+'</td><td><span class="user-badge '+(isAdmin?'admin':'user')+'">'+(isAdmin?'Admin':'Usuário')+'</span></td><td><div class="user-perms-tags">'+empTags+'</div></td><td><div class="user-perms-tags">'+tags+'</div></td><td>'+editBtn+(isAdmin?'':'<button class="btn btn-sm btn-danger" onclick="NR.delUser('+u.id+')"><i class="fas fa-trash"></i></button>')+'</td></tr>';
    }).join('');
  }catch(e){}
}
async function delUser(id){if(!confirm('Excluir usuário?'))return;await api('DELETE','/api/usuarios/'+id);toast('Usuário excluído!','info');renderUsuarios();}
// === EDITAR PERMISSÕES ===
let editPermsUserId=null,editPermsData=[];
async function openEditPerms(id,nome,username){
  editPermsUserId=id;
  document.getElementById('editPermsUserName').textContent=nome+' ('+username+')';
  let users=await api('GET','/api/usuarios');
  let u=users.find(x=>x.id===id);
  editPermsData=u?JSON.parse(u.permissoes||'[]'):[...ALL_PERMS];
  todasEmpresas=empresasList;editEmpsData=u?lerEmps(u):[];renderEmpsGrid('edit');
  let grid=document.getElementById('editPermsGrid');
  grid.innerHTML=ALL_PERMS.map(p=>{
    let checked=editPermsData.includes(p)?'checked':'';
    let icon=MENU_ICONS[p]||'fas fa-circle';
    return'<label class="perm-item"><input type="checkbox" '+checked+' onchange="NR.toggleEditPerm(\''+p+'\',this.checked)"><i class="'+icon+'"></i> '+(MENU_MAP[p]||p)+'</label>';
  }).join('');
  document.getElementById('modalEditPerms').style.display='flex';
}
function closeEditPerms(){document.getElementById('modalEditPerms').style.display='none';editPermsUserId=null;}
function toggleEditPerm(p,checked){if(checked&&!editPermsData.includes(p))editPermsData.push(p);if(!checked)editPermsData=editPermsData.filter(x=>x!==p);}
async function saveEditPerms(){
  if(!editPermsUserId)return;
  const r=await api('PUT','/api/usuarios/'+editPermsUserId,{permissoes:editPermsData,empresas:editEmpsData});
  if(r&&r.error){toast(r.error,'error');return;}
  toast('Permissões atualizadas!');
  closeEditPerms();renderUsuarios();
}
// === ALTERAR SENHA ===
function openSenha(){document.getElementById('modalSenha').style.display='flex';document.getElementById('pwd-user').value='';document.getElementById('pwd-nome').value='';document.getElementById('pwd-atual').value='';document.getElementById('pwd-nova').value='';document.getElementById('pwd-confirma').value='';document.getElementById('pwd-erro').style.display='none';document.getElementById('pwd-user').placeholder=currentUser.username;document.getElementById('pwd-nome').placeholder=currentUser.nome||'';}
function closeSenha(){document.getElementById('modalSenha').style.display='none';}
document.getElementById('formAlterarSenha').addEventListener('submit',async function(e){
  e.preventDefault();
  let errEl=document.getElementById('pwd-erro');errEl.style.display='none';
  let atual=document.getElementById('pwd-atual').value;
  let nova=document.getElementById('pwd-nova').value;
  let confirma=document.getElementById('pwd-confirma').value;
  let novoUser=document.getElementById('pwd-user').value.trim();
  let novoNome=document.getElementById('pwd-nome').value.trim();
  if(!atual){errEl.textContent='A senha atual é obrigatória';errEl.style.display='block';return;}
  if(nova && nova!==confirma){errEl.textContent='As senhas não coincidem';errEl.style.display='block';return;}
  if(nova && nova.length<3){errEl.textContent='Senha deve ter pelo menos 3 caracteres';errEl.style.display='block';return;}
  if(!nova && !novoUser && !novoNome){errEl.textContent='Preencha pelo menos um campo para alterar';errEl.style.display='block';return;}
  try{
    let body={senhaAtual:atual};
    if(nova) body.senhaNova=nova;
    if(novoUser) body.novoUsername=novoUser;
    if(novoNome) body.novoNome=novoNome;
    let resp=await fetch('/api/me/senha',{method:'PUT',headers:{'Content-Type':'application/json','Authorization':'Bearer '+authToken},body:JSON.stringify(body)});
    let data=await resp.json();
    if(!resp.ok){errEl.textContent=data.error||'Erro ao alterar';errEl.style.display='block';return;}
    if(data.user){currentUser.username=data.user.username;currentUser.nome=data.user.nome;document.getElementById('userDisplay').textContent=data.user.nome||data.user.username;}
    closeSenha();toast('Conta atualizada com sucesso!');
  }catch(err){errEl.textContent='Erro de conexão';errEl.style.display='block';}
});
// === MOVIMENTAÇÃO ===
document.getElementById('formMov').addEventListener('submit',async function(e){
  e.preventDefault();
  let ent=parseFloat(document.getElementById('mov-entrada').value)||0;
  let sai=parseFloat(document.getElementById('mov-saida').value)||0;
  let dif=parseFloat(document.getElementById('mov-diferenca-form').value)||0;
  if(!ent&&!sai&&!dif){toast('Preencha entrada, saída ou diferença','error');return;}
  let data=document.getElementById('mov-data').value,desc=document.getElementById('mov-desc').value;
  let noAcerto=document.getElementById('mov-acerto').value==='1';
  let noDono=document.getElementById('mov-dono').value==='1';
  let donoValor=parseFloat(document.getElementById('mov-dono-valor').value)||ent||sai||0;
  if(noAcerto&&!ent&&!sai){toast('Para lançar no Acerto informe entrada ou saída','error');return;}
  if(noDono&&!donoValor){toast('Para lançar na Conta do Celso informe o valor','error');return;}
  await api('POST','/api/movimentacao',{data,descricao:desc,entrada:ent,saida:sai,diferenca:dif});
  if(noAcerto){
    await api('POST','/api/acerto',{data,descricao:desc,entrada:ent,saida:sai,categoria:document.getElementById('mov-ac-cat').value,fornecedor:document.getElementById('mov-ac-forn').value,recorrente:document.getElementById('mov-ac-rec').value==='1',tipo_nota:document.getElementById('mov-ac-nota').value,a_chegar:document.getElementById('mov-ac-achegar').value==='1'});
  }
  if(noDono){
    await api('POST','/api/conta-dono',{data,tipo:document.getElementById('mov-dono-tipo').value,descricao:desc,valor:donoValor});
  }
  this.reset();setToday('mov-data');document.getElementById('mov-entrada').value='0';document.getElementById('mov-saida').value='0';document.getElementById('mov-diferenca-form').value='0';
  document.getElementById('movAcertoFields').style.display='none';document.getElementById('movDonoFields').style.display='none';
  let destinos=['Movimentação'];if(noAcerto)destinos.push('Acerto');if(noDono)destinos.push('Conta do Celso');
  toast(destinos.length>1?'Lançado em: '+destinos.join(', ')+'!':'Lançamento salvo!');refreshAll();
});
function toggleMovDono(on){
  document.getElementById('movDonoFields').style.display=on?'block':'none';
  if(on){
    let ent=parseFloat(document.getElementById('mov-entrada').value)||0,sai=parseFloat(document.getElementById('mov-saida').value)||0;
    let v=document.getElementById('mov-dono-valor');if(!parseFloat(v.value))v.value=(ent||sai)?String(ent||sai):'';
  }
}
async function renderMovimentacao(){
  let mes=gM();
  let items=await api('GET','/api/movimentacao?mes='+mes);
  let cfg=await api('GET','/api/movimentacao/config?mes='+mes);
  let saldoAnt=cfg.saldo_anterior||0;
  let dif=cfg.diferenca||0;
  document.getElementById('mov-saldo-ant').value=saldoAnt.toFixed(2);
  document.getElementById('mov-diferenca').value=dif.toFixed(2);
  let totalEnt=0,totalSai=0,running=saldoAnt;
  let tb=document.querySelector('#tabelaMov tbody');
  let rows='<tr style="background:var(--bg3);font-weight:bold"><td>—</td><td>Saldo anterior</td><td></td><td></td><td></td><td class="tipo-entrada">'+fmt(saldoAnt)+'</td><td></td></tr>';
  items.forEach(i=>{
    totalEnt+=i.entrada;totalSai+=i.saida;
    let rDif = i.diferenca||0;
    running+=i.entrada-i.saida+rDif;
    let dia=i.data.split('-')[2];
    rows+='<tr data-id="'+i.id+'" data-row="'+encodeURIComponent(JSON.stringify(i))+'"><td>'+parseInt(dia)+'</td><td>'+i.descricao+seloIA(iaEventos(i.ia_log))+'</td>'
      +'<td class="tipo-entrada">'+(i.entrada?fmt(i.entrada):'')+'</td>'
      +'<td class="tipo-saida">'+(i.saida?fmt(i.saida):'')+'</td>'
      +'<td><input type="number" class="inline-input" value="'+rDif+'" step="0.01" style="width:80px" onchange="NR.updateMovDif(\''+i.id+'\',this.value)"></td>'
      +'<td style="font-weight:bold">'+fmt(running)+'</td>'
      +'<td><button class="btn-edit" onclick="NR.editRow(\'movimentacao\',\''+i.id+'\')"><i class="fas fa-edit"></i></button><button class="btn btn-sm btn-danger" onclick="NR.delMov(\''+i.id+'\')"><i class="fas fa-trash"></i></button></td></tr>';
  });
  if(dif!==0){
    rows+='<tr style="background:rgba(245,158,11,0.1);font-weight:bold"><td>—</td><td>Diferença do caixa</td><td class="'+(dif>0?'tipo-entrada':'tipo-saida')+'">'+fmt(Math.abs(dif))+'</td><td></td><td></td><td style="font-weight:bold;color:var(--amber)">'+fmt(running+dif)+'</td><td></td></tr>';
  }
  tb.innerHTML=rows||'<tr><td colspan="7" style="text-align:center;padding:20px;color:var(--text3)">Nenhum lançamento</td></tr>';
  document.getElementById('mov-total-ent').textContent=fmt(totalEnt);
  document.getElementById('mov-total-sai').textContent=fmt(totalSai);
  document.getElementById('mov-saldo-atual').textContent=fmt(running+dif);
}
async function saveMovConfig(){
  let mes=gM();
  let sa=parseFloat(document.getElementById('mov-saldo-ant').value)||0;
  let dif=parseFloat(document.getElementById('mov-diferenca').value)||0;
  await api('PUT','/api/movimentacao/config',{mes:mes,saldo_anterior:sa,diferenca:dif});
  toast('Configuração salva!');renderMovimentacao();
}
async function updateMovDif(id, val){
  await api('PUT','/api/movimentacao/'+id+'/diferenca',{diferenca:parseFloat(val)||0});
  toast('Diferença atualizada!');renderMovimentacao();
}
async function delMov(id){if(!confirm('Remover este lançamento?'))return;await api('DELETE','/api/movimentacao/'+id);toast('Removido!','info');refreshAll();}
// === CAIXAS ===
document.getElementById('formCaixa').addEventListener('submit',async function(e){
  e.preventDefault();
  let nome=document.getElementById('cx-nome').value.trim();
  let saldo=parseFloat(document.getElementById('cx-saldo').value)||0;
  if(!nome){toast('Digite um nome','error');return;}
  await api('POST','/api/caixas',{nome:nome,saldo:saldo});
  this.reset();document.getElementById('cx-saldo').value='0';
  toast('Caixa criado!');refreshAll();
});
async function renderCaixas(){
  let caixas=await api('GET','/api/caixas');
  let el=document.getElementById('caixasList');
  if(!caixas.length){el.innerHTML='<p style="color:var(--text3);padding:20px">Nenhum caixa cadastrado</p>';return;}
  el.innerHTML=caixas.map(cx=>{
    let cor=cx.saldo>=0?'var(--green)':'var(--red)';
    return'<div class="card" style="border-left:4px solid '+cor+';min-width:280px"><div class="card-icon" style="background:'+cor+'22;color:'+cor+'"><i class="fas fa-cash-register"></i></div><div class="card-info"><span class="card-label">'+cx.nome+'</span><span class="card-value" style="color:'+cor+'">'+fmt(cx.saldo)+'</span><div style="margin-top:8px;display:flex;gap:6px;align-items:center"><input type="number" step="0.01" value="'+cx.saldo.toFixed(2)+'" id="cx-saldo-'+cx.id+'" style="width:120px;padding:6px;background:var(--bg3);border:1px solid var(--border);border-radius:6px;color:var(--text);font-size:12px"><button class="btn btn-sm btn-primary" onclick="NR.updateCxSaldo('+cx.id+')" style="font-size:11px"><i class="fas fa-sync"></i></button><button class="btn btn-sm btn-danger" onclick="NR.delCaixa('+cx.id+')" style="font-size:11px"><i class="fas fa-trash"></i></button></div></div></div>';
  }).join('');
}
async function updateCxSaldo(id){
  let v=parseFloat(document.getElementById('cx-saldo-'+id).value);
  if(isNaN(v)){toast('Valor inválido','error');return;}
  await api('PUT','/api/caixas/'+id,{saldo:v});
  toast('Saldo atualizado!');refreshAll();
}
async function delCaixa(id){if(!confirm('Remover este caixa?'))return;await api('DELETE','/api/caixas/'+id);toast('Caixa removido!','info');refreshAll();}
async function setCaixaPago(contaId,caixaId){
  const cxId = parseInt(caixaId) || 0;
  if(cxId > 0 && !confirm('Debitar o valor desta conta do caixa selecionado?')){refreshAll();return;}
  if(cxId === 0) {
    // Verificar se tinha caixa antes - precisa enviar para reverter o débito
  }
  await api('PUT','/api/contas-pagar/'+contaId,{caixa_id:caixaId});
  toast(cxId > 0 ? 'Valor debitado do caixa!' : 'Caixa removido');refreshAll();
}
// === PRINT RECIBO CHEQUE ===
let chequesCache=[];
function printRecibo(id){
  let i=chequesCache.find(c=>c.id===id);
  if(!i){toast('Cheque não encontrado','error');return;}
  let valorPassar=i.juros_antecipado?(i.valor-i.lucro):i.valor;
  let html='<html><head><title>Recibo</title><style>*{margin:0;padding:0;box-sizing:border-box}body{font-family:Arial,sans-serif;padding:30px;color:#222;font-size:13px}.header{text-align:center;border-bottom:2px solid #333;padding-bottom:12px;margin-bottom:16px}.header h2{font-size:16px;margin-bottom:4px}.header small{color:#666}.row{display:flex;justify-content:space-between;padding:6px 0;border-bottom:1px dotted #ccc}.row .label{color:#555;font-weight:600}.row .val{font-weight:700;text-align:right}.total{background:#f0f0f0;padding:12px;border-radius:6px;margin-top:12px;text-align:center}.total .big{font-size:22px;font-weight:900;color:#006633}.total .sub{font-size:11px;color:#666;margin-top:4px}.ja{background:#fff3cd;padding:8px;border-radius:6px;margin-top:8px;text-align:center;font-size:11px;color:#856404;border:1px solid #ffc107}.footer{margin-top:20px;text-align:center;font-size:10px;color:#999;border-top:1px solid #ccc;padding-top:10px}</style></head><body>';
  html+='<div class="header"><h2>RECIBO DE TROCA DE CHEQUE</h2><small>'+new Date().toLocaleDateString('pt-BR')+'</small></div>';
  html+='<div class="row"><span class="label">Nº Cheque</span><span class="val">'+(i.numero||'—')+'</span></div>';
  html+='<div class="row"><span class="label">Responsável</span><span class="val">'+i.cliente+'</span></div>';
  html+='<div class="row"><span class="label">Dono do Cheque</span><span class="val">'+(i.dono_cheque||'—')+'</span></div>';
  html+='<div class="row"><span class="label">Data Operação</span><span class="val">'+fD(i.data)+'</span></div>';
  html+='<div class="row"><span class="label">Vencimento</span><span class="val">'+fD(i.vencimento)+'</span></div>';
  html+='<div class="row"><span class="label">Bom Para</span><span class="val">'+(i.bom_para?fD(i.bom_para):'—')+'</span></div>';
  html+='<div class="row"><span class="label">Prazo</span><span class="val">'+i.dias+' dias</span></div>';
  html+='<div class="row"><span class="label">Valor do Cheque</span><span class="val">'+fmt(i.valor)+'</span></div>';
  html+='<div class="row"><span class="label">Taxa</span><span class="val">'+i.taxa+'% ao mês</span></div>';
  html+='<div class="row"><span class="label">Juros</span><span class="val" style="color:#c00">'+fmt(i.lucro)+'</span></div>';
  if(i.juros_antecipado)html+='<div class="ja">⚠ Juros descontados antecipadamente do valor passado</div>';
  html+='<div class="total"><div class="sub">VALOR PASSADO AO CLIENTE</div><div class="big">'+fmt(valorPassar)+'</div></div>';
  html+='<div class="footer"><p>Documento sem valor fiscal — uso interno</p></div></body></html>';
  // Usar iframe oculto para evitar bloqueio de popup
  let iframe=document.getElementById('printFrame');
  if(!iframe){iframe=document.createElement('iframe');iframe.id='printFrame';iframe.style.cssText='position:fixed;top:-9999px;left:-9999px;width:450px;height:600px;border:none';document.body.appendChild(iframe);}
  iframe.contentDocument.open();iframe.contentDocument.write(html);iframe.contentDocument.close();
  setTimeout(function(){iframe.contentWindow.focus();iframe.contentWindow.print();},400);
}
// === RECIBO COMISSIONADO ===
function openReciboColab(id){
  let c=COLABS.find(x=>x.id===id);
  if(!c){toast('Colaborador não encontrado','error');return;}
  let mes=gM(),partes=mes.split('-'),dataHoje=new Date().toISOString().split('T')[0];
  let baseEl=document.getElementById('colab-base-valor');
  let baseText=baseEl?baseEl.textContent:'R$ 0,00';
  let baseVal=parseFloat(baseText.replace(/[^\d,.-]/g,'').replace('.','').replace(',','.'));
  if(isNaN(baseVal))baseVal=0;
  let comissaoVal=baseVal*c.percentual/100;
  let meses=['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
  let mesNome=meses[parseInt(partes[1])-1]+'/'+partes[0];
  let modal=document.getElementById('modalReciboColab');
  if(!modal){
    modal=document.createElement('div');modal.id='modalReciboColab';
    modal.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.6);display:flex;align-items:center;justify-content:center;z-index:9999';
    modal.innerHTML='<div style="background:var(--card);border-radius:16px;padding:28px;max-width:440px;width:95%;box-shadow:0 20px 60px rgba(0,0,0,.3)"><h3 style="margin:0 0 18px;color:var(--text1)"><i class="fas fa-print" style="color:var(--blue)"></i> Recibo de Comissão</h3>'
      +'<div class="form-group"><label>Data do Recibo</label><input type="date" id="reciboColab-data" style="width:100%"></div>'
      +'<div class="form-group"><label>Colaborador</label><input type="text" id="reciboColab-nome" readonly style="width:100%;background:var(--bg2)"></div>'
      +'<div class="form-group"><label>Percentual</label><input type="text" id="reciboColab-pct" readonly style="width:100%;background:var(--bg2)"></div>'
      +'<div class="form-group"><label>Base de Cálculo (Lucro Loja)</label><input type="text" id="reciboColab-base" readonly style="width:100%;background:var(--bg2)"></div>'
      +'<div class="form-group"><label>Valor da Comissão</label><input type="text" id="reciboColab-valor" readonly style="width:100%;background:var(--bg2);font-weight:700;color:var(--green);font-size:1.1rem"></div>'
      +'<div class="form-group"><label>Referência</label><input type="text" id="reciboColab-ref" readonly style="width:100%;background:var(--bg2)"></div>'
      +'<div style="display:flex;gap:10px;margin-top:18px"><button class="btn btn-primary" onclick="NR.printReciboColab()" style="flex:1"><i class="fas fa-print"></i> Imprimir</button><button class="btn btn-outline" onclick="NR.closeReciboColab()" style="flex:1">Cancelar</button></div></div>';
    document.body.appendChild(modal);
  }
  document.getElementById('reciboColab-data').value=dataHoje;
  document.getElementById('reciboColab-nome').value=c.nome;
  document.getElementById('reciboColab-pct').value=c.percentual+'%';
  document.getElementById('reciboColab-base').value=fmt(baseVal);
  document.getElementById('reciboColab-valor').value=fmt(comissaoVal);
  document.getElementById('reciboColab-ref').value=mesNome;
  modal._colab=c;modal._base=baseVal;modal._comissao=comissaoVal;
  modal.style.display='flex';
}
function closeReciboColab(){let m=document.getElementById('modalReciboColab');if(m)m.style.display='none';}
function printReciboColab(){
  let modal=document.getElementById('modalReciboColab');
  let c=modal._colab,base=modal._base,comissao=modal._comissao;
  let dataRecibo=document.getElementById('reciboColab-data').value;
  let ref=document.getElementById('reciboColab-ref').value;
  let dataFmt=fD(dataRecibo);
  let html='<html><head><title>Recibo de Comissão</title><style>'
    +'*{margin:0;padding:0;box-sizing:border-box}'
    +'body{font-family:Arial,sans-serif;padding:30px;color:#222;font-size:13px}'
    +'.header{text-align:center;border-bottom:2px solid #333;padding-bottom:14px;margin-bottom:18px}'
    +'.header h2{font-size:17px;margin-bottom:2px}'
    +'.header small{color:#666;font-size:12px}'
    +'.row{display:flex;justify-content:space-between;padding:8px 0;border-bottom:1px dotted #ccc}'
    +'.row .label{color:#555;font-weight:600}'
    +'.row .val{font-weight:700;text-align:right}'
    +'.total{background:#f0f0f0;padding:14px;border-radius:8px;margin-top:16px;text-align:center}'
    +'.total .big{font-size:24px;font-weight:900;color:#006633}'
    +'.total .sub{font-size:11px;color:#666;margin-top:2px}'
    +'.assinatura{margin-top:40px;display:flex;justify-content:space-between;gap:40px}'
    +'.assinatura div{flex:1;text-align:center;border-top:1px solid #333;padding-top:6px;font-size:11px;color:#555}'
    +'.footer{margin-top:24px;text-align:center;font-size:10px;color:#999;border-top:1px solid #ccc;padding-top:10px}'
    +'</style></head><body>';
  html+='<div class="header"><h2>RECIBO DE COMISSÃO</h2><small>'+dataFmt+'</small></div>';
  html+='<div class="row"><span class="label">Colaborador</span><span class="val">'+c.nome+'</span></div>';
  html+='<div class="row"><span class="label">Referência</span><span class="val">'+ref+'</span></div>';
  html+='<div class="row"><span class="label">Base de Cálculo (Lucro Loja)</span><span class="val">'+fmt(base)+'</span></div>';
  html+='<div class="row"><span class="label">Percentual</span><span class="val">'+c.percentual+'%</span></div>';
  html+='<div class="total"><div class="sub">VALOR DA COMISSÃO</div><div class="big">'+fmt(comissao)+'</div></div>';
  html+='<div class="assinatura"><div>Responsável</div><div>'+c.nome+'</div></div>';
  html+='<div class="footer"><p>Documento sem valor fiscal — uso interno</p></div></body></html>';
  let iframe=document.getElementById('printFrame');
  if(!iframe){iframe=document.createElement('iframe');iframe.id='printFrame';iframe.style.cssText='position:fixed;top:-9999px;left:-9999px;width:450px;height:600px;border:none';document.body.appendChild(iframe);}
  iframe.contentDocument.open();iframe.contentDocument.write(html);iframe.contentDocument.close();
  setTimeout(function(){iframe.contentWindow.focus();iframe.contentWindow.print();},400);
  closeReciboColab();
}
// === CONFIRMAR EXCLUSÃO MODAL ===
let confirmDelTarget='';
function confirmClear(label,target){
  confirmDelTarget=target;
  document.getElementById('confirmDelMsg').innerHTML='<b style="color:var(--red)">Atenção!</b> Você irá excluir todos os dados de <b>'+label+'</b>. Esta ação não pode ser desfeita.';
  document.getElementById('confirmDelInput').value='';
  let btn=document.getElementById('btnConfirmDel');btn.disabled=true;btn.style.opacity='.5';
  document.getElementById('modalConfirmDel').style.display='flex';
  document.getElementById('confirmDelInput').focus();
}
function closeConfirmDel(){document.getElementById('modalConfirmDel').style.display='none';confirmDelTarget='';}
document.getElementById('confirmDelInput').addEventListener('input',function(){
  let ok=this.value.toLowerCase().trim()==='deletar';
  let btn=document.getElementById('btnConfirmDel');btn.disabled=!ok;btn.style.opacity=ok?'1':'.5';
});
document.getElementById('btnConfirmDel').addEventListener('click',async function(){
  if(!confirmDelTarget)return;
  if(confirmDelTarget==='__empresa__'){
    await api('DELETE','/api/empresas/'+currentEmpresa);
    currentEmpresa='nunesrocha';await loadEmpresas();toast('Empresa excluída!','info');
  }else{
    await api('DELETE','/api/clear/'+confirmDelTarget);
    toast('Todos os dados foram excluídos!','info');
  }
  closeConfirmDel();refreshAll();
});
// === BACKUP / EXPORTAÇÃO ===
async function exportarPlanilhaGeral() {
  toast('Gerando planilha, aguarde...', 'info');
  try {
    const wb = XLSX.utils.book_new();
    const [acerto, fat, cp, cheques, drog, dono, mov, caixas] = await Promise.all([
      api('GET','/api/acerto'), api('GET','/api/fat'), api('GET','/api/contas-pagar'),
      api('GET','/api/cheques'), api('GET','/api/drogaria'), api('GET','/api/conta-dono'),
      api('GET','/api/movimentacao'), api('GET','/api/caixas')
    ]);
    const formatData = (data) => data.length ? data.map(({id, ia_log, ia_conta, ...rest}) => ia_log === undefined ? rest : Object.assign(rest, { feito_pela_ia: iaLinhas(iaEventos(ia_log)).replace(/• /g, '').replace(/\n/g, ' | ') })) : [{Aviso: 'Sem dados'}];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(formatData(acerto)), "Acerto");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(formatData(fat)), "FAT");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(formatData(cp)), "Contas a Pagar");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(formatData(cheques)), "Cheques");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(formatData(drog)), "Drogaria");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(formatData(dono)), "Conta Celso");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(formatData(mov)), "Movimentacao");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(formatData(caixas)), "Caixas");
    XLSX.writeFile(wb, `Backup_${currentEmpresa}_${new Date().toISOString().split('T')[0]}.xlsx`);
    toast('Planilha exportada com sucesso!');
  } catch (e) { console.error(e); toast('Erro ao exportar planilha', 'error'); }
}
async function backupDB() {
  toast('Baixando banco de dados...', 'info');
  try {
    const resp = await fetch('/api/backup', { headers: { 'Authorization': 'Bearer ' + authToken, 'X-Empresa': currentEmpresa } });
    if (!resp.ok) throw new Error('Falha');
    const blob = await resp.blob();
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${currentEmpresa}_backup_${new Date().toISOString().split('T')[0]}.db`;
    document.body.appendChild(a); a.click(); a.remove(); window.URL.revokeObjectURL(url);
  } catch(e) { toast('Erro ao fazer backup do banco', 'error'); }
}
async function restoreDB(input) {
  if(!input.files || input.files.length === 0) return;
  const file = input.files[0];
  if(!confirm(`ATENÇÃO!\n\nRestaurar a empresa "${currentEmpresa}" usando o arquivo:\n${file.name}\n\nISSO APAGARÁ OS DADOS ATUAIS. Continuar?`)){ input.value = ''; return; }
  toast('Restaurando banco de dados...', 'info');
  try {
    const formData = new FormData(); formData.append('dbfile', file);
    const resp = await fetch('/api/restore', { method: 'POST', headers: { 'Authorization': 'Bearer ' + authToken, 'X-Empresa': currentEmpresa }, body: formData });
    if(!resp.ok) throw new Error('Falha');
    toast('Restaurado! Recarregando...');
    setTimeout(() => window.location.reload(), 1500);
  } catch(e) { toast('Erro ao restaurar banco', 'error'); }
  input.value = '';
}

function baixarModelo() {
  const wb = XLSX.utils.book_new();
  const acertoEx = [{ data: '2026-05-01', descricao: 'Exemplo Café', entrada: 0, saida: 150.00, categoria: 'Fornecedor', fornecedor: 'Betano', recorrente: 'Sim', tipo_nota: 'D' }];
  const cpEx = [{ vencimento: '2026-05-10', descricao: 'Exemplo Conta Luz', valor: 350.00, categoria: 'Energia', fornecedor: 'CEMIG', recorrente: 'Não', boleto_chegou: 'Sim' }];
  const chqEx = [{ data: '2026-05-01', cliente: 'João Silva', valor: 1000, taxa: 5, vencimento: '2026-06-01', bom_para: '2026-06-01', origem_dinheiro: 'caixa-empresa', dono_cheque: '', juros_antecipado: 'Não' }];
  const movEx = [{ data: '2026-05-01', descricao: 'Venda do dia', entrada: 500, saida: 0, diferenca: 0 }];
  const donoEx = [{ data: '2026-05-01', tipo: 'debito', descricao: 'Retirada pessoal', valor: 200 }];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(acertoEx), "Acerto");
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(cpEx), "Contas a Pagar");
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(chqEx), "Cheques");
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(movEx), "Movimentacao");
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(donoEx), "Conta Celso");
  XLSX.writeFile(wb, 'Modelo_Importacao.xlsx');
  toast('Modelo baixado! Preencha e importe.');
}
async function importarPlanilha(input) {
  if (!input.files || !input.files.length) return;
  const file = input.files[0];
  toast('Lendo planilha...', 'info');
  const data = await file.arrayBuffer();
  const wb = XLSX.read(data, {cellStyles: true});
  let total = 0, erros = 0, pulados = 0;
  const sheetMap = {
    'Acerto': '/api/acerto',
    'Contas a Pagar': '/api/contas-pagar',
    'Cheques': '/api/cheques',
    'Movimentacao': '/api/movimentacao',
    'Conta Celso': '/api/conta-dono'
  };
  // Mapear nomes de abas flexíveis (caso o usuário nomeie diferente)
  const sheetAliases = {
    'conta celso': 'Conta Celso',
    'conta do celso': 'Conta Celso',
    'contacelso': 'Conta Celso',
    'celso': 'Conta Celso',
    'conta dono': 'Conta Celso',
    'acerto': 'Acerto',
    'acerto financeiro': 'Acerto',
    'contas a pagar': 'Contas a Pagar',
    'contaspagar': 'Contas a Pagar',
    'cheques': 'Cheques',
    'movimentacao': 'Movimentacao',
    'movimentação': 'Movimentacao'
  };
  // Resolver nomes de abas reais para os nomes do mapa
  const resolvedSheets = {};
  console.log('📋 Abas encontradas na planilha:', wb.SheetNames.join(', '));
  for (const realName of wb.SheetNames) {
    const normalized = realName.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    // Tentar match exato primeiro
    let mapped = sheetAliases[normalized] || Object.keys(sheetMap).find(k => k.toLowerCase() === normalized);
    // Se não achou, tentar match parcial (contém palavra-chave)
    if (!mapped) {
      if (normalized.includes('celso') || normalized.includes('dono')) mapped = 'Conta Celso';
      else if (normalized.includes('acerto')) mapped = 'Acerto';
      else if (normalized.includes('contas') || normalized.includes('pagar')) mapped = 'Contas a Pagar';
      else if (normalized.includes('cheque')) mapped = 'Cheques';
      else if (normalized.includes('moviment')) mapped = 'Movimentacao';
    }
    if (mapped && sheetMap[mapped]) {
      resolvedSheets[mapped] = wb.Sheets[realName];
      console.log(`✅ Aba "${realName}" mapeada para "${mapped}"`);
    } else {
      console.log(`⚠️ Aba "${realName}" não reconhecida (normalizado: "${normalized}")`);
    }
  }
  for (const [sheetName, endpoint] of Object.entries(sheetMap)) {
    const ws = resolvedSheets[sheetName];
    if (!ws) continue;
    const rows = XLSX.utils.sheet_to_json(ws);
    console.log(`📋 Processando aba "${sheetName}": ${rows.length} linhas`);
    // Detectar células amarelas na coluna A (vencimento) para Contas a Pagar
    let yellowRows = new Set();
    if (sheetName === 'Contas a Pagar') {
      const range = XLSX.utils.decode_range(ws['!ref'] || 'A1');
      for (let r = range.s.r + 1; r <= range.e.r; r++) {
        const cellAddr = XLSX.utils.encode_cell({r, c: 0}); // coluna A
        const cell = ws[cellAddr];
        if (cell && cell.s) {
          const s = cell.s;
          const isYellow = (s.patternType === 'solid' && s.fgColor && (
            (s.fgColor.rgb && (s.fgColor.rgb.toUpperCase().includes('FFFF00') || s.fgColor.rgb.toUpperCase().includes('FFC000') || s.fgColor.rgb.toUpperCase() === 'FFFFFF00')) ||
            (s.fgColor.theme !== undefined && s.fgColor.tint !== undefined)
          )) || (s.bgColor && s.bgColor.rgb && (s.bgColor.rgb.toUpperCase().includes('FFFF00') || s.bgColor.rgb.toUpperCase().includes('FFC000')));
          if (isYellow) {
            yellowRows.add(r - range.s.r - 1); // índice da linha de dados (0-based)
            console.log(`🟡 Linha ${r} tem fundo amarelo → boleto não chegou`);
          }
        }
      }
      console.log(`🟡 Total de linhas amarelas detectadas: ${yellowRows.size}`);
    }
    let rowIdx = 0;
    for (const row of rows) {
      try {
        // Função para converter número BR (1.234,56) para float
        const parseBR = (v) => {
          if (v === undefined || v === null || v === '') return 0;
          if (typeof v === 'number') return v;
          let s = v.toString().trim();
          // Se tem vírgula, é formato BR
          if (s.includes(',')) {
            s = s.replace(/\./g, '').replace(',', '.');
          }
          return parseFloat(s) || 0;
        };
        // Normalizar campos
        if (sheetName === 'Acerto') {
          row.entrada = parseBR(row.entrada);
          row.saida = parseBR(row.saida);
          if (row.entrada === 0 && row.saida === 0) { pulados++; continue; }
          row.descricao = (row.descricao || '').toString().trim() || 'Sem descrição';
          row.categoria = (row.categoria || '').toString().trim() || 'Outros';
          row.fornecedor = (row.fornecedor || '').toString().trim() || '';
          row.tipo_nota = (row.tipo_nota || '').toString().trim() || '';
          row.recorrente = (row.recorrente || '').toString().toLowerCase() === 'sim' || row.recorrente === '1' || row.recorrente === 1;
        }
        if (sheetName === 'Contas a Pagar') {
          row.valor = parseBR(row.valor);
          if (row.valor === 0) { pulados++; rowIdx++; continue; }
          row.descricao = (row.descricao || '').toString().trim() || 'Sem descrição';
          row.categoria = (row.categoria || '').toString().trim() || 'Outros';
          row.fornecedor = (row.fornecedor || '').toString().trim() || '';
          row.recorrente = (row.recorrente || '').toString().toLowerCase() === 'sim' || row.recorrente === '1' || row.recorrente === 1;
          // Detectar boleto_chegou: pela cor amarela OU pela coluna boleto_chegou
          if (row.boleto_chegou !== undefined) {
            const bc = (row.boleto_chegou || '').toString().trim().toLowerCase();
            row.boleto_chegou = (bc === 'sim' || bc === '1' || bc === 'true' || bc === 's') ? 1 : 0;
          } else {
            // Se a linha tem fundo amarelo → boleto NÃO chegou
            row.boleto_chegou = yellowRows.has(rowIdx) ? 0 : 1;
          }
        }
        if (sheetName === 'Cheques') {
          row.valor = parseBR(row.valor);
          if (row.valor === 0) { pulados++; continue; }
          row.taxa = parseBR(row.taxa) || 5;
          row.cliente = (row.cliente || '').toString().trim() || 'Sem nome';
          row.juros_antecipado = (row.juros_antecipado || '').toString().toLowerCase() === 'sim' || row.juros_antecipado === '1' || row.juros_antecipado === 1;
        }
        if (sheetName === 'Movimentacao') {
          row.entrada = parseBR(row.entrada);
          row.saida = parseBR(row.saida);
          row.diferenca = parseBR(row.diferenca);
          if (row.entrada === 0 && row.saida === 0) { pulados++; continue; }
          row.descricao = (row.descricao || '').toString().trim() || 'Sem descrição';
        }
        if (sheetName === 'Conta Celso') {
          row.valor = parseBR(row.valor);
          if (row.valor === 0) { pulados++; continue; }
          row.descricao = (row.descricao || '').toString().trim() || 'Sem descrição';
          row.tipo = (row.tipo || '').toString().trim().toLowerCase() || 'debito';
          // Aceitar variações: "crédito" → "credito", "débito" → "debito"
          row.tipo = row.tipo.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
          if (row.tipo !== 'credito' && row.tipo !== 'debito') row.tipo = 'debito';
        }
        // Converter datas do Excel (número serial) ou dia simples para string YYYY-MM-DD
        const mesSelecionado = gM(); // ex: "2026-05"
        ['data', 'vencimento', 'bom_para'].forEach(campo => {
          if (row[campo] && typeof row[campo] === 'number') {
            if (row[campo] >= 1 && row[campo] <= 31) {
              // Número pequeno = dia do mês selecionado
              row[campo] = mesSelecionado + '-' + String(Math.floor(row[campo])).padStart(2,'0');
            } else {
              // Número grande = data serial do Excel
              const dt = XLSX.SSF.parse_date_code(row[campo]);
              row[campo] = `${dt.y}-${String(dt.m).padStart(2,'0')}-${String(dt.d).padStart(2,'0')}`;
            }
          }
          if (row[campo] && typeof row[campo] === 'string') {
            // Limpar datas ISO (ex: 2026-06-01T03:00:00.000Z → 2026-06-01)
            row[campo] = row[campo].trim().split('T')[0];
          }
          // Se for objeto Date do JS
          if (row[campo] instanceof Date) {
            row[campo] = row[campo].toISOString().split('T')[0];
          }
        });
        console.log('Importando:', sheetName, JSON.stringify(row));
        await api('POST', endpoint, row);
        total++;
        rowIdx++;
      } catch (e) { erros++; console.error('Erro importando:', sheetName, row, e); }
    }
  }
  let msg = `Importação concluída! ${total} registros adicionados`;
  if (pulados) msg += `, ${pulados} linhas vazias puladas`;
  if (erros) msg += `, ${erros} erros`;
  toast(msg);
  input.value = '';
  refreshAll();
}
// === PARCELAS ===
let parcItems = [];
function openParcelas(){
  document.getElementById('modalParcelas').style.display='flex';
  document.getElementById('parc-desc').value='';
  document.getElementById('parc-valor').value='';
  document.getElementById('parc-qtd').value='6';
  let now=new Date();
  document.getElementById('parc-mes').value=now.getFullYear()+'-'+(now.getMonth()+1).toString().padStart(2,'0');
  // Populate selects
  document.getElementById('parc-cat').value='';
  document.getElementById('parc-forn').value='';
  let parcCatList=document.getElementById('parc-cat-list'); if(parcCatList) parcCatList.innerHTML=CFG.categoriasLoja.map(c=>'<option value="'+c+'">').join('');
  let parcFornList=document.getElementById('parc-forn-list'); if(parcFornList) parcFornList.innerHTML=(CFG.fornecedores||[]).map(f=>'<option value="'+f+'">').join('');
  document.getElementById('parc-intervalo').value='mensal';
  parcItems=[];
  renderParcelas();
}
function closeParcelas(){document.getElementById('modalParcelas').style.display='none';parcItems=[];}
function toYMD(d){return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');}
function gerarParcelas(){
  let desc=document.getElementById('parc-desc').value.trim();
  if(!desc){toast('Preencha a descrição do produto','error');return;}
  let qtd=parseInt(document.getElementById('parc-qtd').value)||1;
  let valor=parseFloat(document.getElementById('parc-valor').value)||0;
  let mesInicial=document.getElementById('parc-mes').value;
  let diaVenc=parseInt(document.getElementById('parc-dia').value)||15;
  let intervalo=document.getElementById('parc-intervalo').value;
  if(!mesInicial){toast('Selecione o mês inicial','error');return;}
  // Keep existing frete items
  let fretes=parcItems.filter(p=>p.frete);
  parcItems=fretes;
  let [ano,mes]=mesInicial.split('-').map(Number);
  if(intervalo==='mensal'){
    for(let i=0;i<qtd;i++){
      let m=mes+i,a=ano;
      while(m>12){m-=12;a++;}
      let ultimoDia=new Date(a,m,0).getDate();
      let dia=Math.min(diaVenc,ultimoDia);
      parcItems.push({
        data:a+'-'+String(m).padStart(2,'0')+'-'+String(dia).padStart(2,'0'),
        descricao:desc+' '+(i+1)+'/'+qtd,
        valor:valor,
        frete:false
      });
    }
  }else{
    let dias=parseInt(intervalo);
    let dt=new Date(ano,mes-1,diaVenc);
    for(let i=0;i<qtd;i++){
      parcItems.push({
        data:toYMD(dt),
        descricao:desc+' '+(i+1)+'/'+qtd,
        valor:valor,
        frete:false
      });
      dt=new Date(dt.getFullYear(),dt.getMonth(),dt.getDate()+dias);
    }
  }
  renderParcelas();
}
function addFreteParcela(){
  let desc=document.getElementById('parc-desc').value.trim()||'Produto';
  let mesInicial=document.getElementById('parc-mes').value;
  let diaVenc=String(parseInt(document.getElementById('parc-dia').value)||15).padStart(2,'0');
  if(!mesInicial){toast('Selecione o mês inicial','error');return;}
  parcItems.push({
    data:mesInicial+'-'+diaVenc,
    descricao:'Frete - '+desc,
    valor:0,
    frete:true
  });
  renderParcelas();
}
function removeParcela(idx){parcItems.splice(idx,1);renderParcelas();}
function renderParcelas(){
  let tb=document.getElementById('parcList');
  if(!parcItems.length){tb.innerHTML='<tr><td colspan="5" style="text-align:center;padding:16px;color:var(--text3)">Clique em "Gerar Parcelas" para criar as linhas</td></tr>';return;}
  tb.innerHTML=parcItems.map((p,i)=>{
    let label=p.frete?'<span style="background:var(--amber);color:#000;padding:2px 8px;border-radius:4px;font-size:11px;font-weight:600">FRETE</span>':'<b>'+(i+1)+'</b>';
    return '<tr>'
      +'<td>'+label+'</td>'
      +'<td><input type="date" class="inline-input" value="'+p.data+'" style="width:140px" onchange="NR.setParcField('+i+',\'data\',this.value)"></td>'
      +'<td><input type="text" class="inline-input" value="'+p.descricao+'" style="width:100%" onchange="NR.setParcField('+i+',\'descricao\',this.value)"></td>'
      +'<td><input type="number" class="inline-input" value="'+p.valor+'" step="0.01" style="width:90px" onchange="NR.setParcField('+i+',\'valor\',this.value)"></td>'
      +'<td><button class="btn btn-sm btn-danger" onclick="NR.removeParcela('+i+')"><i class="fas fa-times"></i></button></td>'
      +'</tr>';
  }).join('');
}
function setParcField(idx,campo,valor){
  if(campo==='valor')parcItems[idx][campo]=parseFloat(valor)||0;
  else parcItems[idx][campo]=valor;
}
async function salvarParcelas(){
  if(!parcItems.length){toast('Nenhuma parcela para salvar','error');return;}
  let cat=document.getElementById('parc-cat').value;
  let forn=document.getElementById('parc-forn').value;
  let aChegar=document.getElementById('parc-achegar').checked;
  let boletoChegou=document.getElementById('parc-boleto').checked;
  let recorrente=document.getElementById('parc-recorrente').checked;
  let grupo='grp_'+Date.now().toString(36)+Math.random().toString(36).substr(2,4);
  toast('Salvando '+parcItems.length+' parcelas...','info');
  let ok=0,errs=0;
  for(const p of parcItems){
    try{
      await api('POST','/api/contas-pagar',{vencimento:p.data,descricao:p.descricao,valor:p.valor,categoria:cat,fornecedor:forn,recorrente:recorrente,a_chegar:aChegar,boleto_chegou:boletoChegou,grupo_parcela:grupo});
      ok++;
    }catch(e){errs++;}
  }
  toast(ok+' parcelas salvas!'+(errs?' ('+errs+' erros)':''));
  closeParcelas();
  refreshAll();
}

// === INLINE EDITING ===
let editCache={};
function editRow(section,id){
  const tableMap = {'acerto':'#tabelaAcerto','fat':'#tabelaFat','fat-direto':'#tabelaFat','contas-pagar':'#tabelaContasPagar','drogaria':'#tabelaDrogaria','conta-dono':'#tabelaDono','movimentacao':'#tabelaMov','cheques':'#tabelaCheques','fiscal':'#tabelaFiscal'};
  const sel = tableMap[section] || '';
  const tr=document.querySelector(sel+' tr[data-id="'+id+'"]');
  if(!tr)return;
  let data;
  try{data=JSON.parse(decodeURIComponent(tr.dataset.row));}catch(e){toast('Erro ao editar','error');return;}
  editCache={section,id,data};
  tr.classList.add('row-editing');
  const fields=getEditFields(section,data);
  let cells=tr.querySelectorAll('td');
  fields.forEach((f,idx)=>{
    if(f.skip)return;
    let cell=cells[f.cellIndex!==undefined?f.cellIndex:idx];
    if(!cell)return;
    if(f.type==='select'){
      cell.innerHTML='<select class="edit-input" data-field="'+f.field+'">'+f.options.map(o=>'<option value="'+o.v+'"'+(o.v==f.value?' selected':'')+'>'+o.l+'</option>').join('')+'</select>';
    } else {
      cell.innerHTML='<input class="edit-input" type="'+f.type+'" data-field="'+f.field+'" value="'+(f.value||'')+'" '+(f.step?'step="'+f.step+'"':'')+'>';
    }
  });
  let lastCell=cells[cells.length-1];
  lastCell.innerHTML='<div style="display:flex;gap:4px"><button class="btn-save" onclick="NR.saveRow(\''+section+'\',\''+id+'\')" title="Salvar"><i class="fas fa-check"></i></button><button class="btn-cancel" onclick="NR.cancelEdit(\''+section+'\')" title="Cancelar"><i class="fas fa-times"></i></button></div>';
}
function getEditFields(section,d){
  // Garante que o valor atual do registro sempre exista como op\u00e7\u00e3o \u2014 sem isso,
  // um fornecedor/categoria fora da lista cadastrada era apagado ao salvar a edi\u00e7\u00e3o
  const comAtual=(opts,val)=>{val=val||'';return(val&&!opts.some(o=>o.v===val))?opts.concat([{v:val,l:val}]):opts;};
  const catOpts=comAtual([{v:'',l:'\u2014'}].concat(CFG.categoriasLoja.map(c=>({v:c,l:c}))),d.categoria);
  const fornOpts=comAtual([{v:'',l:'\u2014'}].concat((CFG.fornecedores||[]).map(f=>({v:f,l:f}))),d.fornecedor);
  const dfOpts=[{v:'',l:'\u2014'},{v:'D',l:'D'},{v:'F',l:'F'}];
  const recOpts=[{v:'0',l:'N\u00e3o'},{v:'1',l:'Sim'}];
  const tipoOpts=[{v:'entrada',l:'Cr\u00e9dito'},{v:'saida',l:'D\u00e9bito'}];
  const tipoDOpts=[{v:'debito',l:'D\u00e9bito'},{v:'credito',l:'Cr\u00e9dito'}];
  const origemOpts=[{v:'caixa-empresa',l:'Caixa'},{v:'dinheiro-dono',l:'Celso'}];
  switch(section){
    case 'fiscal':return[
      {field:'data',type:'date',value:d.data?d.data.split('T')[0]:'',cellIndex:0},
      {field:'nota_entrada',type:'number',value:d.nota_entrada||0,step:'0.01',cellIndex:1},
      {field:'nota_saida',type:'number',value:d.nota_saida||0,step:'0.01',cellIndex:2},
      {field:'banco_boleto',type:'number',value:d.banco_boleto||0,step:'0.01',cellIndex:3},
      {field:'banco_deposito',type:'number',value:d.banco_deposito||0,step:'0.01',cellIndex:4},
      {field:'banco_cartao',type:'number',value:d.banco_cartao||0,step:'0.01',cellIndex:5},
      {skip:true,cellIndex:6},
      {skip:true,cellIndex:7},
      {skip:true,cellIndex:8},
      {field:'observacao',type:'text',value:d.observacao||'',cellIndex:9}
    ];
    case 'acerto':return[
      {field:'data',type:'date',value:d.data?d.data.split('T')[0]:''},
      {field:'descricao',type:'text',value:d.descricao},
      {field:'entrada',type:'number',value:d.entrada||0,step:'0.01'},
      {field:'saida',type:'number',value:d.saida||0,step:'0.01'},
      {skip:true},{skip:true},{skip:true},{skip:true}
    ];
    case 'fat':return[
      {field:'data',type:'date',value:d.data?d.data.split('T')[0]:''},
      {field:'descricao',type:'text',value:d.descricao},
      {field:'saida',type:'number',value:d.saida||0,step:'0.01'},
      {field:'categoria',type:'select',value:d.categoria,options:catOpts},
      {skip:true}
    ];
    case 'fat-direto':return[
      {field:'data',type:'date',value:d.data?d.data.split('T')[0]:''},
      {field:'descricao',type:'text',value:d.descricao},
      {field:'valor',type:'number',value:d.valor||d.saida||0,step:'0.01'},
      {field:'categoria',type:'select',value:d.categoria,options:catOpts},
      {skip:true}
    ];
    case 'contas-pagar':return[
      {field:'vencimento',type:'date',value:d.vencimento?d.vencimento.split('T')[0]:''},
      {field:'descricao',type:'text',value:d.descricao},
      {field:'valor',type:'number',value:d.valor||0,step:'0.01'},
      {field:'categoria',type:'select',value:d.categoria,options:catOpts},
      {field:'fornecedor',type:'select',value:d.fornecedor||'',options:fornOpts},
      {field:'recorrente',type:'select',value:d.recorrente?'1':'0',options:recOpts},
      {field:'tipo_nota',type:'select',value:d.tipo_nota||'',options:dfOpts},
      {skip:true},{skip:true},{skip:true}
    ];
    case 'drogaria':return[
      {field:'data',type:'date',value:d.data?d.data.split('T')[0]:''},
      {field:'tipo',type:'select',value:d.tipo,options:tipoOpts},
      {field:'descricao',type:'text',value:d.descricao},
      {field:'valor',type:'number',value:d.valor||0,step:'0.01'},
      {skip:true}
    ];
    case 'conta-dono':return[
      {field:'data',type:'date',value:d.data?d.data.split('T')[0]:''},
      {field:'tipo',type:'select',value:d.tipo,options:tipoDOpts},
      {field:'descricao',type:'text',value:d.descricao},
      {field:'valor',type:'number',value:d.valor||0,step:'0.01'},
      {skip:true}
    ];
    case 'movimentacao':return[
      {field:'data',type:'date',value:d.data?d.data.split('T')[0]:'',cellIndex:0},
      {field:'descricao',type:'text',value:d.descricao,cellIndex:1},
      {field:'entrada',type:'number',value:d.entrada||0,step:'0.01',cellIndex:2},
      {field:'saida',type:'number',value:d.saida||0,step:'0.01',cellIndex:3},
      {field:'diferenca',type:'number',value:d.diferenca||0,step:'0.01',cellIndex:4},
    ];
    case 'cheques':return[
      {skip:true},
      {field:'numero',type:'text',value:d.numero||'',cellIndex:1},
      {field:'data',type:'date',value:d.data?d.data.split('T')[0]:'',cellIndex:2},
      {field:'cliente',type:'text',value:d.cliente,cellIndex:3},
      {field:'dono_cheque',type:'text',value:d.dono_cheque||'',cellIndex:4},
      {field:'valor',type:'number',value:d.valor||0,step:'0.01',cellIndex:5},
      {skip:true},
      {field:'bom_para',type:'date',value:d.bom_para?d.bom_para.split('T')[0]:'',cellIndex:7},
      {skip:true},
      {field:'taxa',type:'number',value:d.taxa||5,step:'0.1',cellIndex:9},
      {skip:true},
      {field:'origem_dinheiro',type:'select',value:d.origem_dinheiro||'caixa-empresa',options:origemOpts,cellIndex:11},
      {field:'vencimento',type:'date',value:d.vencimento?d.vencimento.split('T')[0]:'',cellIndex:12},
    ];
    default:return[];
  }
}
async function saveRow(section,id){
  const tableMap = {'acerto':'#tabelaAcerto','fat':'#tabelaFat','fat-direto':'#tabelaFat','contas-pagar':'#tabelaContasPagar','drogaria':'#tabelaDrogaria','conta-dono':'#tabelaDono','movimentacao':'#tabelaMov','cheques':'#tabelaCheques','fiscal':'#tabelaFiscal'};
  const sel = tableMap[section] || '';
  const tr=document.querySelector(sel+' tr[data-id="'+id+'"]');
  if(!tr)return;
  const inputs=tr.querySelectorAll('.edit-input');
  const updates={};
  inputs.forEach(inp=>{
    const field=inp.dataset.field;
    let val=inp.value;
    if(inp.type==='number')val=parseFloat(val)||0;
    updates[field]=val;
  });
  if(section==='cheques'&&(updates.data||updates.vencimento)){
    const d1=updates.data||editCache.data.data;
    const d2=updates.vencimento||editCache.data.vencimento;
    if(d1&&d2)updates.dias=Math.max(Math.round((new Date(d2)-new Date(d1))/86400000),1);
  }
  const apiMap={'acerto':'acerto','fat':'acerto','fat-direto':'fat','contas-pagar':'contas-pagar','drogaria':'drogaria','conta-dono':'conta-dono','movimentacao':'movimentacao','cheques':'cheques','fiscal':'fiscal'};
  const endpoint=apiMap[section];
  if(!endpoint)return;
  try{
    await api('PUT','/api/'+endpoint+'/'+id,updates);
    toast('Registro atualizado!');
    refreshAll();
  }catch(e){toast('Erro ao atualizar','error');}
}
function cancelEdit(section){refreshAll();}
// === AUDITORIA ===
async function buscarAuditoria(){
  let params=new URLSearchParams();
  let u=document.getElementById('audit-usuario').value;if(u)params.set('usuario',u);
  let s=document.getElementById('audit-secao').value;if(s)params.set('secao',s);
  let di=document.getElementById('audit-inicio').value;if(di)params.set('dataInicio',di);
  let df=document.getElementById('audit-fim').value;if(df)params.set('dataFim',df);
  let logs=await api('GET','/api/auditoria?'+params.toString());
  document.getElementById('audit-total').textContent=logs.length;
  let tb=document.querySelector('#tabelaAuditoria tbody');
  if(!logs.length){tb.innerHTML='<tr><td colspan="5" style="text-align:center;padding:30px;color:var(--text3)"><i class="fas fa-clipboard-check" style="font-size:2rem;display:block;margin-bottom:8px;color:var(--green)"></i>Nenhum registro encontrado</td></tr>';return;}
  const acaoIcons={'criou':'<span style="color:var(--green)"><i class="fas fa-plus-circle"></i> Criou</span>','alterou':'<span style="color:var(--amber)"><i class="fas fa-edit"></i> Alterou</span>','excluiu':'<span style="color:var(--red)"><i class="fas fa-trash"></i> Excluiu</span>','limpou tudo':'<span style="color:var(--red);font-weight:700"><i class="fas fa-eraser"></i> Limpou Tudo</span>'};
  tb.innerHTML=logs.map(l=>{
    let dt=new Date(l.data);
    let dataStr=dt.toLocaleDateString('pt-BR')+' '+dt.toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'});
    let acaoHtml=acaoIcons[l.acao]||('<span>'+l.acao+'</span>');
    let det=l.detalhes||'';if(det.length>80)det=det.substring(0,80)+'...';
    return'<tr><td style="white-space:nowrap">'+dataStr+'</td><td><b>'+l.usuario+'</b>'+seloUsuarioIA(l.usuario)+'</td><td>'+acaoHtml+'</td><td>'+l.secao+'</td><td style="font-size:12px;color:var(--text3);max-width:300px;overflow:hidden;text-overflow:ellipsis">'+det+'</td></tr>';
  }).join('');
}
async function renderAuditoria(){
  // Popular lista de usuários no filtro
  try{
    let users=await api('GET','/api/usuarios');
    let sel=document.getElementById('audit-usuario');
    sel.innerHTML='<option value="">Todos</option>'+users.map(u=>'<option value="'+u.nome+'">'+u.nome+'</option>').join('');
  }catch(e){}
  buscarAuditoria();
}
// === SOMAS / RASCUNHOS COMPARTILHADOS ===
let somaFocusTarget=null;
function calcExpr(str){
  str=(str||'').toString().replace(/,/g,'.').trim();
  let subtract=false;
  if(str.length>1&&str.endsWith('-')){subtract=true;str=str.slice(0,-1).trim();}
  str=str.replace(/[^0-9+\-*/.() ]/g,'').trim();
  if(!str)return 0;
  try{let r=Function('"use strict";return('+str+')')();if(!isFinite(r))r=parseFloat(str)||0;r=Math.round(Math.abs(r)*100)/100;return subtract?-r:r;}catch(e){let r=parseFloat(str)||0;return subtract?-Math.abs(r):r;}
}
function somaLocalTotal(card){
  let vals=card.querySelectorAll('.soma-val');
  let total=0;vals.forEach(function(v){total+=calcExpr(v.value);});
  let el=card.querySelector('.soma-total-display');
  if(el)el.textContent=fmt(total);
}
async function renderSomas(){
  let somas=await api('GET','/api/somas');
  let container=document.getElementById('somasContainer');
  if(!somas.length){container.innerHTML='<div style="text-align:center;padding:40px;color:var(--text3);width:100%"><i class="fas fa-calculator" style="font-size:2.5rem;display:block;margin-bottom:12px;opacity:.4"></i>Nenhuma soma criada ainda.<br>Clique em <b>Nova Soma</b> para começar.</div>';return;}
  container.innerHTML=somas.map(function(s){
    let itensHtml=s.itens.map(function(it){
      let isSub=it.valor<0;
      let displayVal=isSub?Math.abs(it.valor)+'-':it.valor;
      let valStyle='width:100%;padding:6px 8px;background:var(--bg3);border:1px solid '+(isSub?'var(--red)':'var(--border)')+';border-radius:4px;color:'+(isSub?'var(--red)':'var(--text)')+';font-size:13px;text-align:right;font-weight:600';
      return'<tr data-item-id="'+it.id+'">'+(isSub?'<td style="position:relative"><span style="position:absolute;left:4px;top:50%;transform:translateY(-50%);font-size:10px;color:var(--red);font-weight:700"><i class="fas fa-minus-circle"></i></span><input type="text" class="inline-input soma-desc" value="'+(it.descricao||'').replace(/"/g,'&quot;')+'" placeholder="Descrição (opcional)" data-id="'+it.id+'" style="width:100%;padding:6px 8px 6px 20px;background:var(--bg3);border:1px solid var(--red);border-radius:4px;color:var(--red);font-size:13px"></td>':'<td><input type="text" class="inline-input soma-desc" value="'+(it.descricao||'').replace(/"/g,'&quot;')+'" placeholder="Descrição (opcional)" data-id="'+it.id+'" style="width:100%;padding:6px 8px;background:var(--bg3);border:1px solid var(--border);border-radius:4px;color:var(--text);font-size:13px"></td>')+'<td style="width:140px"><input type="text" class="inline-input soma-val" value="'+displayVal+'" data-id="'+it.id+'" data-soma="'+s.id+'" placeholder="0 ou 5*3" style="'+valStyle+'"></td><td style="width:36px"><button class="btn btn-sm btn-danger" onclick="NR.delSomaItem(\''+it.id+'\',\''+s.id+'\')" style="padding:4px 6px"><i class="fas fa-times"></i></button></td></tr>';
    }).join('');
    let dt=new Date(s.data_criacao);
    let dataStr=dt.toLocaleDateString('pt-BR')+' '+dt.toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'});
    return'<div class="panel" style="flex:1;min-width:320px;max-width:500px;margin:0;border:1px solid var(--border)" data-soma-id="'+s.id+'">'
      +'<div class="panel-header" style="padding:12px 16px;display:flex;align-items:center;gap:8px">'
      +'<input type="text" class="soma-titulo" value="'+s.titulo.replace(/"/g,'&quot;')+'" data-id="'+s.id+'" style="flex:1;padding:6px 10px;background:var(--bg3);border:1px solid var(--border);border-radius:6px;color:var(--text);font-size:15px;font-weight:600">'
      +'<button class="btn btn-sm btn-danger" onclick="NR.delSoma(\''+s.id+'\')" title="Excluir soma"><i class="fas fa-trash"></i></button>'
      +'</div>'
      +'<div style="padding:0 16px 4px;font-size:.75rem;color:var(--text3)"><i class="fas fa-user"></i> '+s.criado_por+' — '+dataStr+'</div>'
      +'<div style="padding:4px 16px 4px;font-size:.7rem;color:var(--text3)"><i class="fas fa-info-circle"></i> Aceita expressões: 5*3, 100-20, 1500/3, 2+3</div>'
      +'<div style="padding:0 16px 12px"><table class="data-table" style="font-size:.85rem"><thead><tr><th>Descrição</th><th style="width:140px">Valor</th><th style="width:36px"></th></tr></thead><tbody>'+itensHtml+'</tbody></table>'
      +'<div style="display:flex;align-items:center;justify-content:space-between;margin-top:10px">'
      +'<button class="btn btn-sm btn-outline" onclick="NR.addSomaItem(\''+s.id+'\')" style="font-size:12px"><i class="fas fa-plus"></i> Linha</button>'
      +'<div style="font-size:1.2rem;font-weight:700;color:var(--green)"><i class="fas fa-equals"></i> <span class="soma-total-display">'+fmt(s.total)+'</span></div>'
      +'</div></div></div>';
  }).join('');
  container.querySelectorAll('.soma-titulo').forEach(function(el){
    el.addEventListener('change',function(){NR.updateSomaTitulo(this.dataset.id,this.value);});
  });
  container.querySelectorAll('.soma-desc').forEach(function(el){
    el.addEventListener('change',function(){NR.updateSomaItem(this.dataset.id,{descricao:this.value});});
    el.addEventListener('keydown',function(e){
      if(e.key==='Enter'){e.preventDefault();let valInput=this.closest('tr').querySelector('.soma-val');if(valInput)valInput.focus();}
    });
  });
  container.querySelectorAll('.soma-val').forEach(function(el){
    el.addEventListener('blur',function(){
      let v=calcExpr(this.value);
      this.value=v;
      NR.updateSomaItemQuiet(this.dataset.id,{valor:v});
      somaLocalTotal(this.closest('[data-soma-id]'));
    });
    el.addEventListener('keydown',function(e){
      if(e.key==='Enter'){
        e.preventDefault();
        let v=calcExpr(this.value);
        this.value=v;
        NR.updateSomaItemQuiet(this.dataset.id,{valor:v});
        somaLocalTotal(this.closest('[data-soma-id]'));
        NR.addSomaItemAndFocus(this.dataset.soma);
      }
    });
    el.addEventListener('input',function(){
      somaLocalTotal(this.closest('[data-soma-id]'));
    });
  });
  if(somaFocusTarget){
    let card=container.querySelector('[data-soma-id="'+somaFocusTarget+'"]');
    if(card){let vals=card.querySelectorAll('.soma-val');if(vals.length)vals[vals.length-1].focus();}
    somaFocusTarget=null;
  }
}
async function novaSoma(){
  let titulo=prompt('Título da soma:');
  if(!titulo||!titulo.trim())return;
  let res=await api('POST','/api/somas',{titulo:titulo.trim()});
  toast('Soma criada!');
  somaFocusTarget=res.id;
  await addSomaItem(res.id);
}
async function delSoma(id){
  if(!confirm('Excluir esta soma e todos os itens?'))return;
  await api('DELETE','/api/somas/'+id);
  toast('Soma excluída!');renderSomas();
}
async function updateSomaTitulo(id,titulo){
  await api('PUT','/api/somas/'+id,{titulo:titulo});
}
async function addSomaItem(somaId){
  somaFocusTarget=somaId;
  await api('POST','/api/somas/'+somaId+'/itens',{descricao:'',valor:0});
  renderSomas();
}
async function addSomaItemAndFocus(somaId){
  somaFocusTarget=somaId;
  await api('POST','/api/somas/'+somaId+'/itens',{descricao:'',valor:0});
  await renderSomas();
}
async function updateSomaItem(id,fields){
  await api('PUT','/api/soma-itens/'+id,fields);
  renderSomas();
}
async function updateSomaItemQuiet(id,fields){
  await api('PUT','/api/soma-itens/'+id,fields);
}
async function delSomaItem(id,somaId){
  await api('DELETE','/api/soma-itens/'+id);
  renderSomas();
}

// === MENU CONTEXTO AUDITORIA POR ITEM ===
const ctxMenu=document.getElementById('ctxMenuAudit');
const ctxBtn=document.getElementById('ctxMenuAuditBtn');
let ctxItemId='',ctxItemSecao='',ctxItemDesc='';
const TABLE_SECAO={'tabelaAcerto':'Acerto','tabelaFat':'Acerto','tabelaContasPagar':'Contas a Pagar','tabelaCheques':'Cheques','tabelaDono':'Conta Dono','tabelaDrogaria':'Drogaria','tabelaMov':'Movimentação','tabelaFiscal':'Controle Fiscal','tabelaAbastecimentos':'Acerto'};
document.addEventListener('contextmenu',function(e){
  let tr=e.target.closest('tr[data-id]');
  if(!tr){ctxMenu.style.display='none';return;}
  let table=tr.closest('.data-table');
  if(!table||!table.id)return;
  let secaoNome=TABLE_SECAO[table.id];
  if(!secaoNome)return;
  e.preventDefault();
  ctxItemId=tr.dataset.id;
  ctxItemSecao=secaoNome;
  try{let d=JSON.parse(decodeURIComponent(tr.dataset.row));ctxItemDesc=d.descricao||d.cliente||d.nome||'';}catch(ex){ctxItemDesc='';}
  ctxMenu.style.display='block';
  let mx=e.clientX,my=e.clientY;
  if(mx+200>window.innerWidth)mx=window.innerWidth-210;
  if(my+50>window.innerHeight)my=window.innerHeight-60;
  ctxMenu.style.left=mx+'px';ctxMenu.style.top=my+'px';
});
document.addEventListener('click',function(){ctxMenu.style.display='none';});
ctxBtn.addEventListener('click',async function(){
  ctxMenu.style.display='none';
  let logs=await api('GET','/api/auditoria/item?secao='+encodeURIComponent(ctxItemSecao)+'&id='+encodeURIComponent(ctxItemId));
  document.getElementById('auditItemDesc').innerHTML='<i class="fas fa-tag"></i> <b>'+ctxItemSecao+'</b>: '+(ctxItemDesc||'ID '+ctxItemId);
  let body=document.getElementById('auditItemBody');
  const acaoIcons={'criou':'<span style="color:var(--green)"><i class="fas fa-plus-circle"></i> Criou</span>','alterou':'<span style="color:var(--amber)"><i class="fas fa-edit"></i> Alterou</span>','excluiu':'<span style="color:var(--red)"><i class="fas fa-trash"></i> Excluiu</span>'};
  if(!logs.length){
    body.innerHTML='<div style="text-align:center;padding:30px;color:var(--text3)"><i class="fas fa-search" style="font-size:2rem;display:block;margin-bottom:8px"></i>Nenhum registro de auditoria encontrado para este item.<br><span style="font-size:12px">Itens criados antes da auditoria não terão histórico.</span></div>';
  }else{
    body.innerHTML='<table class="data-table" style="font-size:.85rem"><thead><tr><th>Data/Hora</th><th>Usuário</th><th>Ação</th><th>Detalhes</th></tr></thead><tbody>'+logs.map(function(l){
      let dt=new Date(l.data);
      let dataStr=dt.toLocaleDateString('pt-BR')+' '+dt.toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'});
      let acaoHtml=acaoIcons[l.acao]||('<span>'+l.acao+'</span>');
      let det=l.detalhes||'';if(det.length>120)det=det.substring(0,120)+'...';
      return'<tr><td style="white-space:nowrap">'+dataStr+'</td><td><b>'+l.usuario+'</b>'+seloUsuarioIA(l.usuario)+'</td><td>'+acaoHtml+'</td><td style="font-size:12px;color:var(--text3);max-width:250px;overflow:hidden;text-overflow:ellipsis">'+det+'</td></tr>';
    }).join('')+'</tbody></table>';
  }
  document.getElementById('modalAuditItem').style.display='flex';
});
function closeAuditItem(){document.getElementById('modalAuditItem').style.display='none';}

document.getElementById('delParc-all').addEventListener('change',function(){let ch=this.checked;document.querySelectorAll('.delparc-cb').forEach(cb=>cb.checked=ch);updateDelParcCount();});
document.getElementById('delParcList').addEventListener('change',function(e){if(e.target.classList.contains('delparc-cb'))updateDelParcCount();else checkParcEdited();});
document.getElementById('delParcList').addEventListener('input',function(e){if(!e.target.classList.contains('delparc-cb'))checkParcEdited();});

// === FOLHA DE PAGAMENTO ===
document.getElementById('hol-files').addEventListener('change',function(){
  let n=this.files.length;
  document.getElementById('hol-file-count').textContent=n?n+' arquivo(s) selecionado(s)':'Nenhum arquivo selecionado';
});

function switchFolhaTab(btn){
  document.querySelectorAll('.folha-tab').forEach(b=>b.classList.remove('active'));
  document.querySelectorAll('.folha-tab-content').forEach(d=>d.style.display='none');
  btn.classList.add('active');
  document.getElementById(btn.dataset.tab).style.display='';
}

let VERBAS=[],FOLHA_VALS={};
function verbasDoColab(c){let v=[];try{v=JSON.parse(c.verbas_json||'[]');}catch(e){}return v;}
function valorFolha(colabId,verbaId){return (FOLHA_VALS[colabId]&&FOLHA_VALS[colabId][verbaId])||0;}
function totalColabFolha(c){
  let t=0;
  for(const vb of VERBAS){
    let v=valorFolha(c.id,vb.id);
    if(!v)continue;
    t+=vb.tipo==='desconto'?-v:v;
  }
  return Math.round(t*100)/100;
}
let EMPRESTIMOS=[];
function iconeEmprestimo(colabId){
  let emps=EMPRESTIMOS.filter(e=>e.colaborador_id===colabId&&e.status==='ativo');
  if(!emps.length)return '';
  let tip=emps.map(e=>(e.descricao||'Empréstimo')+' — parcela '+parcelaProjetadaEmp(e)+'/'+(e.total_parcelas||0)+' — '+fmt(e.valor_parcela||0)).join('&#10;');
  return '<span title="'+tip.replace(/"/g,'&quot;')+'" style="cursor:help;font-size:1.35rem;vertical-align:middle;line-height:1">💳</span>'
    +(emps.length>1?'<span style="background:var(--amber);color:#000;border-radius:10px;font-size:12px;font-weight:700;padding:2px 7px;margin-left:3px;vertical-align:middle">×'+emps.length+'</span>':'')+' ';
}
async function renderFolha(){
  let mes=gM();
  let [verbas,valores,holerites,emprestimos,auxVals]=await Promise.all([api('GET','/api/verbas'),api('GET','/api/folha-valores?mes='+mes),api('GET','/api/holerites?mes='+mes),api('GET','/api/emprestimos'),api('GET','/api/folha-aux?mes='+mes)]);
  VERBAS=verbas||[];
  EMPRESTIMOS=emprestimos||[];
  HOLERITES_MES=holerites||[];
  FOLHA_AUX={};
  (auxVals||[]).forEach(v=>{(FOLHA_AUX[v.colaborador_id]=FOLHA_AUX[v.colaborador_id]||{})[v.coluna]=v.valor;});
  FOLHA_VALS={};
  (valores||[]).forEach(v=>{(FOLHA_VALS[v.colaborador_id]=FOLHA_VALS[v.colaborador_id]||{})[v.verba_id]=v.valor;});
  let colabs=COLABS||await api('GET','/api/colaboradores');
  let folhaColabs=colabs.filter(c=>c.ativo&&c.na_folha!==0);
  // Agrupar por grupo
  let ordemGrupos=['Montador','Vendedor','Supervisor','Administrativo'];
  let grupos={};
  folhaColabs.forEach(c=>{
    let g=c.grupo||'Sem grupo';
    (grupos[g]=grupos[g]||[]).push(c);
  });
  let nomesGrupos=[...ordemGrupos.filter(g=>grupos[g]),...Object.keys(grupos).filter(g=>!ordemGrupos.includes(g)).sort()];
  let iconeGrupo={'Montador':'fa-couch','Vendedor':'fa-shopping-bag','Supervisor':'fa-user-tie','Administrativo':'fa-briefcase','Sem grupo':'fa-users'};
  let totalGeral=0;
  let html='';
  for(const g of nomesGrupos){
    let lista=grupos[g];
    // Colunas do grupo: união das verbas dos colaboradores (na ordem do catálogo)
    let usadas=new Set();
    lista.forEach(c=>verbasDoColab(c).forEach(v=>usadas.add(v)));
    let cols=VERBAS.filter(vb=>usadas.has(vb.id));
    let totGrupo=0;
    let linhas=lista.map(c=>{
      let minhas=new Set(verbasDoColab(c));
      let cells=cols.map(vb=>{
        if(!minhas.has(vb.id))return '<td style="text-align:center;color:var(--text3)">—</td>';
        let v=valorFolha(c.id,vb.id);
        return '<td><input type="number" step="0.01" value="'+(v||0)+'" style="width:78px;background:var(--bg3);border:1px solid '+(vb.tipo==='desconto'?'var(--red)':'var(--border)')+';border-radius:4px;color:var(--text);padding:2px 4px;font-size:.8rem;text-align:right" onchange="NR.setFolhaVal('+c.id+',\''+vb.id+'\',this.value)"></td>';
      }).join('');
      let t=totalColabFolha(c);
      totGrupo+=t;
      let cfg=minhas.size?'':'<span title="Sem verbas configuradas - edite o colaborador" style="color:var(--amber)"><i class="fas fa-exclamation-triangle"></i></span> ';
      return '<tr><td style="white-space:nowrap">'+cfg+iconeEmprestimo(c.id)+'<b>'+c.nome+'</b></td>'+cells+'<td style="color:var(--green);font-weight:bold;text-align:right">'+fmt(t)+'</td>'
        +'<td style="white-space:nowrap"><button class="btn btn-sm btn-outline" title="Imprimir recibo" onclick="NR.printReciboFolha('+c.id+')"><i class="fas fa-print"></i></button> '
        +'<button class="btn btn-sm btn-outline" title="Editar cadastro/verbas" onclick="NR.editColab('+c.id+')"><i class="fas fa-user-cog"></i></button> '
        +'<button class="btn btn-sm btn-danger" title="Limpar valores do mês" onclick="NR.limparFolhaColab('+c.id+',\''+c.nome.replace(/'/g,"\\'")+'\')"><i class="fas fa-eraser"></i></button> '
        +'<button class="btn btn-sm btn-outline" title="Tirar da Folha de Pagamento (continua nas comissões; volta pela aba Colaboradores)" onclick="NR.tirarDaFolha('+c.id+',\''+c.nome.replace(/'/g,"\\'")+'\')"><i class="fas fa-user-slash"></i></button></td></tr>';
    }).join('');
    totalGeral+=totGrupo;
    html+='<div style="margin-bottom:22px"><h4 style="margin-bottom:8px;color:var(--text2)"><i class="fas '+(iconeGrupo[g]||'fa-users')+'"></i> '+g+' <span style="font-size:.8rem;color:var(--text3)">('+lista.length+')</span><span style="float:right;color:var(--green)">'+fmt(totGrupo)+'</span></h4>'
      +'<div style="overflow-x:auto"><table class="data-table" style="font-size:.82rem"><thead><tr><th>Colaborador</th>'
      +cols.map(vb=>'<th style="'+(vb.tipo==='desconto'?'color:var(--red)':'')+'">'+vb.nome+(vb.tipo==='desconto'?' (−)':'')+'</th>').join('')
      +'<th style="color:var(--green);text-align:right">TOTAL</th><th></th></tr></thead><tbody>'+linhas+'</tbody></table></div></div>';
  }
  if(!html)html='<div style="text-align:center;padding:30px;color:var(--text3)"><i class="fas fa-users" style="font-size:2rem;display:block;margin-bottom:8px"></i>Nenhum colaborador na folha. Cadastre ou importe holerites.</div>';
  document.getElementById('folhaGrupos').innerHTML=html;
  document.getElementById('folha-qtd-colabs').textContent=folhaColabs.length;
  document.getElementById('folha-total').textContent=fmt(totalGeral);
  document.getElementById('folha-qtd-holerites').textContent=holerites.length;
  renderVerbasCfg();
  renderEmprestimos();
  renderPagamentoAux();

  // Holerites
  if(!holerites.length){
    document.getElementById('holeritesList').innerHTML='<div style="text-align:center;padding:30px;color:var(--text3)"><i class="fas fa-file-pdf" style="font-size:2rem;display:block;margin-bottom:8px"></i>Nenhum holerite importado para este mês.<br>Clique em "Importar Holerites" para começar.</div>';
  }else{
    document.getElementById('holeritesList').innerHTML='<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:12px">'+holerites.map(h=>{
      let prov=[];try{prov=JSON.parse(h.proventos_json||'[]');}catch(e){}
      let desc=[];try{desc=JSON.parse(h.descontos_json||'[]');}catch(e){}
      return '<div style="background:var(--bg3);border-radius:10px;padding:16px;border:1px solid var(--border)">'+
        '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px"><b style="font-size:.95rem">'+h.nome+'</b><button class="btn btn-sm btn-danger" onclick="NR.delHolerite(\''+h.id+'\')"><i class="fas fa-trash"></i></button></div>'+
        '<div style="font-size:.8rem;color:var(--text3);margin-bottom:8px">'+h.cargo+' | CPF: '+h.cpf+' | Adm: '+h.data_admissao+'</div>'+
        '<div style="display:grid;grid-template-columns:1fr 1fr;gap:4px;font-size:.82rem">'+
        '<div>Sal.Base: <b>'+fmt(h.salario_base)+'</b></div>'+
        '<div>Proventos: <b style="color:var(--green)">'+fmt(h.total_proventos)+'</b></div>'+
        '<div>Descontos: <b style="color:var(--red)">'+fmt(h.total_descontos)+'</b></div>'+
        '<div>Líquido: <b style="color:var(--blue)">'+fmt(h.liquido)+'</b></div>'+
        '<div>FGTS: <b>'+fmt(h.fgts_mes)+'</b></div>'+
        '<div>INSS: <b>'+fmt(h.sal_cont_inss)+'</b></div>'+
        '</div>'+
        '<details style="margin-top:8px;font-size:.8rem"><summary style="cursor:pointer;color:var(--text2)">Detalhes ('+prov.length+' prov / '+desc.length+' desc)</summary>'+
        '<div style="margin-top:4px">'+prov.map(p=>'<div style="display:flex;justify-content:space-between"><span>'+p.descricao+'</span><span style="color:var(--green)">'+fmt(p.valor)+'</span></div>').join('')+
        desc.map(d=>'<div style="display:flex;justify-content:space-between"><span>'+d.descricao+'</span><span style="color:var(--red)">-'+fmt(d.valor)+'</span></div>').join('')+'</div></details>'+
        '<div style="font-size:.75rem;color:var(--text3);margin-top:6px"><i class="fas fa-file-pdf"></i> '+h.nome_pdf+'</div></div>';
    }).join('')+'</div>';
  }

  // Lista de Colaboradores
  document.getElementById('colabsFullList').innerHTML='<div style="overflow-x:auto"><table class="data-table" style="font-size:.82rem"><thead><tr><th>Cad.</th><th>Nome</th><th>Grupo</th><th>Verbas</th><th>CPF</th><th>Cargo</th><th>Sal.Base</th><th>Admissão</th><th>Com.%</th><th>CLT</th><th>Folha</th><th>Ativo</th><th></th></tr></thead><tbody>'+
    colabs.map(c=>{
      let nv=verbasDoColab(c).length;
      return '<tr style="'+(c.ativo?'':'opacity:.5')+'"><td>'+(c.cadastro||'-')+'</td><td>'+iconeEmprestimo(c.id)+'<b>'+c.nome+'</b></td><td>'+(c.grupo||'<span style="color:var(--amber)">—</span>')+'</td><td>'+(nv?nv+' verba(s)':'<span style="color:var(--amber)"><i class="fas fa-exclamation-triangle"></i> configurar</span>')+'</td><td>'+(c.cpf||'-')+'</td><td>'+(c.cargo||'-')+'</td><td>'+fmt(c.salario_base||0)+'</td><td>'+(c.data_admissao||'-')+'</td><td>'+(c.percentual||0)+'%</td><td>'+(c.registrado?'<i class="fas fa-check" style="color:var(--green)"></i>':'<i class="fas fa-times" style="color:var(--red)"></i>')+'</td><td><button class="btn btn-sm '+(c.na_folha!==0?'btn-primary':'btn-outline')+'" title="'+(c.na_folha!==0?'Aparece na folha - clique para remover':'Fora da folha - clique para incluir')+'" onclick="NR.toggleNaFolha('+c.id+','+(c.na_folha!==0?0:1)+')">'+(c.na_folha!==0?'<i class="fas fa-check"></i>':'<i class="fas fa-minus"></i>')+'</button></td><td>'+(c.ativo?'<i class="fas fa-check" style="color:var(--green)"></i>':'<span style="color:var(--red)"><i class="fas fa-times"></i></span>')+'</td><td style="white-space:nowrap"><button class="btn btn-sm btn-outline" onclick="NR.editColab('+c.id+')"><i class="fas fa-edit"></i></button> <button class="btn btn-sm btn-danger" onclick="NR.delC('+c.id+')"><i class="fas fa-trash"></i></button></td></tr>';
    }).join('')+
    '</tbody></table></div>';
}

async function setFolhaVal(colabId,verbaId,valor){
  await api('PUT','/api/folha-valores',{colaborador_id:colabId,mes:gM(),verba_id:verbaId,valor:parseFloat(valor)||0});
  (FOLHA_VALS[colabId]=FOLHA_VALS[colabId]||{})[verbaId]=parseFloat(valor)||0;
  renderFolha();
}
async function copiarFolhaMesAnterior(){
  if(!confirm('Copiar os valores da folha do mês anterior para '+gM()+'?\n\nSó preenche o que estiver vazio — valores já lançados neste mês não são alterados.'))return;
  let r=await api('POST','/api/folha-valores/copiar-mes',{mes:gM()});
  if(r&&r.error){toast('Erro: '+r.error,'error');return;}
  toast(r.copiados+' valor(es) copiado(s) de '+r.origem+'!');
  renderFolha();
}
async function limparFolhaColab(colabId,nome){
  if(!confirm('Limpar todos os valores de '+nome+' neste mês?'))return;
  await api('DELETE','/api/folha-valores/'+colabId+'/'+gM());
  toast('Valores limpos!');renderFolha();
}
// Catálogo de verbas (Configurações)
function renderVerbasCfg(){
  let box=document.getElementById('verbasCfgList');
  if(!box)return;
  box.innerHTML=VERBAS.map(vb=>'<span class="tag-item" style="display:inline-flex;align-items:center;gap:6px'+(vb.tipo==='desconto'?';border:1px solid var(--red)':'')+'">'
    +(vb.tipo==='desconto'?'<i class="fas fa-minus-circle" style="color:var(--red)"></i>':'<i class="fas fa-plus-circle" style="color:var(--green)"></i>')
    +'<span>'+vb.nome+'</span><button class="tag-remove" onclick="NR.delVerbaCfg(\''+vb.id+'\',\''+vb.nome.replace(/'/g,"\\'")+'\')"><i class="fas fa-times"></i></button></span>').join('');
}
async function addVerbaCfg(){
  let nome=document.getElementById('vb-nome').value.trim();
  if(!nome){toast('Digite o nome da verba','error');return;}
  await api('POST','/api/verbas',{nome:nome,tipo:document.getElementById('vb-tipo').value});
  document.getElementById('vb-nome').value='';
  toast('Verba adicionada!');renderFolha();
}
async function delVerbaCfg(id,nome){
  if(!confirm('Excluir a verba "'+nome+'"? Os valores já lançados nela deixam de aparecer.'))return;
  await api('DELETE','/api/verbas/'+id);
  toast('Verba excluída!');renderFolha();
}

// === PAGAMENTO AUXILIAR ===
let FOLHA_AUX={},HOLERITES_MES=[];
function auxColunas(){
  try{let c=JSON.parse(CFG.aux_colunas||'null');if(Array.isArray(c)&&c.length)return c;}catch(e){}
  return ['Prêmio','Valloo','Adicional'];
}
function valorAux(colabId,coluna){return (FOLHA_AUX[colabId]&&FOLHA_AUX[colabId][coluna])||0;}
function renderPagamentoAux(){
  let box=document.getElementById('pagamentoAuxGrid');
  if(!box)return;
  let cols=auxColunas();
  document.getElementById('auxColunasChips').innerHTML=cols.map(c=>'<span class="tag-item" style="display:inline-flex;align-items:center;gap:5px;margin-right:4px"><span>'+c+'</span><button class="tag-remove" onclick="NR.delAuxColuna(\''+c.replace(/'/g,"\\'")+'\')"><i class="fas fa-times"></i></button></span>').join('');
  let relSel=document.getElementById('aux-rel-coluna');
  if(relSel){
    let cur=relSel.value;
    let ops=['Salário',...cols];
    if(!cur)cur=ops.includes('Prêmio')?'Prêmio':ops[0];
    relSel.innerHTML=ops.map(o=>'<option'+(o===cur?' selected':'')+'>'+o+'</option>').join('');
  }
  let colabs=(COLABS||[]).filter(c=>c.ativo&&c.na_folha!==0&&totalColabFolha(c)>0);
  if(!colabs.length){box.innerHTML='<div style="text-align:center;padding:30px;color:var(--text3)"><i class="fas fa-random" style="font-size:2rem;display:block;margin-bottom:8px"></i>Nenhum colaborador com valores na Folha Mensal deste mês.</div>';return;}
  let totG={sal:0,dist:0,total:0,falta:0};let totCols={};cols.forEach(c=>totCols[c]=0);
  let linhas=colabs.map(c=>{
    let salario=valorAux(c.id,'Salário');
    let h=HOLERITES_MES.find(x=>x.colaborador_id===c.id);
    let liq=h?Math.round((h.liquido||0)*100)/100:null;
    let divergente=liq!==null&&Math.abs(salario-liq)>0.01;
    let totalFolha=totalColabFolha(c);
    let somaAux=cols.reduce((s,col)=>s+valorAux(c.id,col),0);
    let distribuido=Math.round((salario+somaAux)*100)/100;
    let falta=Math.round((totalFolha-distribuido)*100)/100;
    totG.sal+=salario;totG.dist+=distribuido;totG.total+=totalFolha;totG.falta+=falta;
    let salCell='<td><input type="number" step="0.01" value="'+(salario||0)+'" style="width:90px;background:var(--bg3);border:1px solid '+(divergente?'var(--red)':'var(--border)')+';border-radius:4px;color:var(--text);padding:2px 4px;font-size:.8rem;text-align:right" onchange="NR.setFolhaAuxVal('+c.id+',\'Salário\',this.value)"></td>';
    let liqCell;
    if(liq===null)liqCell='<td style="text-align:center;color:var(--text3)" title="Sem holerite importado neste mês">—</td>';
    else if(divergente)liqCell='<td style="text-align:right;white-space:nowrap;background:rgba(239,68,68,.10)"><span style="color:var(--red);font-weight:bold" title="Diferente do salário preenchido!">'+fmt(liq)+'</span> <button class="btn btn-sm" style="background:var(--amber);color:#000;padding:2px 7px" title="Autorizar: substituir o salário preenchido pelo líquido do holerite" onclick="NR.aplicarLiqHolerite('+c.id+','+liq+')"><i class="fas fa-check"></i> Usar</button></td>';
    else liqCell='<td style="text-align:right;color:var(--green)" title="Confere com o salário preenchido"><i class="fas fa-check-circle"></i> '+fmt(liq)+'</td>';
    let cells=cols.map(col=>{
      let v=valorAux(c.id,col);totCols[col]+=v;
      return '<td><input type="number" step="0.01" value="'+(v||0)+'" style="width:84px;background:var(--bg3);border:1px solid var(--border);border-radius:4px;color:var(--text);padding:2px 4px;font-size:.8rem;text-align:right" onchange="NR.setFolhaAuxVal('+c.id+',\''+col.replace(/'/g,"\\'")+'\',this.value)"></td>';
    }).join('');
    let faltaCell;
    if(Math.abs(falta)<0.01)faltaCell='<td style="color:var(--green);font-weight:bold;text-align:right"><i class="fas fa-check-circle"></i> 0,00</td>';
    else if(falta>0)faltaCell='<td style="color:var(--amber);font-weight:bold;text-align:right">'+fmt(falta)+'</td>';
    else faltaCell='<td style="color:var(--red);font-weight:bold;text-align:right" title="Passou do total!">'+fmt(falta)+'</td>';
    return '<tr><td style="white-space:nowrap"><b>'+c.nome+'</b></td>'
      +salCell+liqCell
      +cells
      +'<td style="text-align:right;color:var(--text2)">'+fmt(distribuido)+'</td>'
      +'<td style="text-align:right;color:var(--green);font-weight:bold" title="Total herdado da Folha Mensal">'+fmt(totalFolha)+'</td>'
      +faltaCell+'</tr>';
  }).join('');
  box.innerHTML='<div style="overflow-x:auto"><table class="data-table" style="font-size:.82rem"><thead><tr><th>Colaborador</th><th style="text-align:right" title="Preenchido pela importação do holerite (líquido) ou manualmente">Salário</th><th style="text-align:right" title="Líquido do holerite importado — se divergir do salário, aparece o botão para autorizar a troca">Líq. Holerite 🔍</th>'
    +cols.map(c=>'<th>'+c+'</th>').join('')
    +'<th style="text-align:right">Distribuído</th><th style="text-align:right;color:var(--green)">Total Folha 🔗</th><th style="text-align:right;color:var(--amber)">Falta</th></tr></thead><tbody>'+linhas+'</tbody>'
    +'<tfoot><tr style="font-weight:bold;background:var(--bg3)"><td>TOTAIS</td><td style="text-align:right">'+fmt(totG.sal)+'</td><td></td>'
    +cols.map(c=>'<td style="text-align:right">'+fmt(totCols[c])+'</td>').join('')
    +'<td style="text-align:right">'+fmt(totG.dist)+'</td><td style="text-align:right;color:var(--green)">'+fmt(totG.total)+'</td><td style="text-align:right;color:var(--'+(Math.abs(totG.falta)<0.01?'green':'amber')+')">'+fmt(totG.falta)+'</td></tr></tfoot></table></div>';
}
async function aplicarLiqHolerite(colabId,liq){
  await setFolhaAuxVal(colabId,'Salário',liq);
  toast('Salário atualizado pelo líquido do holerite: '+fmt(liq));
}
function gerarRelatorioAux(){
  let coluna=document.getElementById('aux-rel-coluna').value;
  if(!coluna){toast('Selecione a coluna','error');return;}
  let lista=(COLABS||[]).filter(c=>c.ativo&&c.na_folha!==0)
    .map(c=>({nome:c.nome,valor:valorAux(c.id,coluna)}))
    .filter(x=>x.valor>0)
    .sort((a,b)=>a.nome.localeCompare(b.nome));
  if(!lista.length){toast('Nenhum valor preenchido em "'+coluna+'" neste mês','error');return;}
  let total=lista.reduce((s,x)=>s+x.valor,0);
  let sel=document.getElementById('empresaSelector');
  let empNome=(CFG.recibo_empresa||'').trim()||(sel&&sel.options[sel.selectedIndex]?sel.options[sel.selectedIndex].text:'')||document.getElementById('empresaNome').textContent;
  let [ano,mesN]=gM().split('-').map(Number);
  let mesRef=MESES_NOME[mesN-1]+' de '+ano;
  let hoje=new Date();
  let linhas=lista.map((x,i)=>'<tr><td style="text-align:center">'+(i+1)+'</td><td>'+x.nome+'</td><td style="text-align:right">'+fmt(x.valor)+'</td></tr>').join('');
  let html='<h2 style="margin:0 0 2px">'+empNome+'</h2>'
    +'<h3 style="margin:0 0 4px">Relatório de '+coluna+' — '+mesRef+'</h3>'
    +'<p style="color:#555;margin:0 0 16px;font-size:12px">Gerado em '+hoje.toLocaleDateString('pt-BR')+' às '+hoje.toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'})+' — Pagamento Auxiliar</p>'
    +'<table><thead><tr><th style="width:36px;text-align:center">#</th><th>Colaborador</th><th style="text-align:right;width:130px">'+coluna+'</th></tr></thead><tbody>'+linhas+'</tbody>'
    +'<tfoot><tr><td></td><td><b>TOTAL — '+lista.length+' colaborador'+(lista.length>1?'es':'')+'</b></td><td style="text-align:right"><b>'+fmt(total)+'</b></td></tr></tfoot></table>';
  let w=window.open('','','width=800,height=900');
  w.document.write('<html><head><title>Relatório '+coluna+' '+gM()+'</title><style>'
    +'body{font-family:Arial,Helvetica,sans-serif;color:#000;background:#fff;padding:28px;font-size:13px}'
    +'table{width:100%;border-collapse:collapse}'
    +'th,td{border:1px solid #bbb;padding:6px 10px;text-align:left;font-size:12px}'
    +'th{background:#eee}'
    +'tfoot td{border-top:2px solid #000;background:#f7f7f7}'
    +'</style></head><body>'+html+'</body></html>');
  w.document.close();
  setTimeout(()=>w.print(),400);
}
async function setFolhaAuxVal(colabId,coluna,valor){
  await api('PUT','/api/folha-aux',{colaborador_id:colabId,mes:gM(),coluna:coluna,valor:parseFloat(valor)||0});
  (FOLHA_AUX[colabId]=FOLHA_AUX[colabId]||{})[coluna]=parseFloat(valor)||0;
  renderPagamentoAux();
}
async function addAuxColuna(){
  let nome=document.getElementById('aux-nova-coluna').value.trim();
  if(!nome){toast('Digite o nome da coluna','error');return;}
  if(/^sal[aá]rio$/i.test(nome)){toast('A coluna Salário já é fixa','error');return;}
  let cols=auxColunas();
  if(cols.includes(nome)){toast('Essa coluna já existe','error');return;}
  cols.push(nome);
  await api('PUT','/api/config',{aux_colunas:JSON.stringify(cols)});
  CFG.aux_colunas=JSON.stringify(cols);
  document.getElementById('aux-nova-coluna').value='';
  toast('Coluna adicionada!');renderPagamentoAux();
}
async function delAuxColuna(nome){
  if(!confirm('Remover a coluna "'+nome+'"? Os valores lançados nela deixam de aparecer.'))return;
  let cols=auxColunas().filter(c=>c!==nome);
  await api('PUT','/api/config',{aux_colunas:JSON.stringify(cols)});
  CFG.aux_colunas=JSON.stringify(cols);
  toast('Coluna removida!');renderPagamentoAux();
}

// === EMPRÉSTIMOS ===
// Projeta a parcela para o mês selecionado (consignado desconta todo mês).
// A última confirmação real vem da importação do holerite (mes_referencia).
function parcelaProjetadaEmp(e){
  if(!e.mes_referencia||!e.total_parcelas)return e.parcela_atual||0;
  let [ra,rm]=e.mes_referencia.split('-').map(Number);
  let [sa,sm]=gM().split('-').map(Number);
  let diff=(sa*12+sm)-(ra*12+rm);
  return Math.max(0,Math.min(e.total_parcelas,(e.parcela_atual||0)+diff));
}
function previsaoTerminoEmp(e){
  let base=(e.mes_referencia||gM());
  let [a,m]=base.split('-').map(Number);
  let restam=Math.max(0,(e.total_parcelas||0)-(e.parcela_atual||0));
  let d=new Date(a,(m-1)+restam,1);
  return MESES_NOME[d.getMonth()]+'/'+d.getFullYear();
}
function renderEmprestimos(){
  let box=document.getElementById('emprestimosList');
  if(!box)return;
  let ativos=EMPRESTIMOS.filter(e=>e.status==='ativo');
  let badge=document.getElementById('emp-badge');
  if(badge){if(ativos.length){badge.textContent=ativos.length;badge.style.display='inline';}else badge.style.display='none';}
  if(!EMPRESTIMOS.length){
    box.innerHTML='<div style="text-align:center;padding:30px;color:var(--text3)"><i class="fas fa-hand-holding-usd" style="font-size:2rem;display:block;margin-bottom:8px"></i>Nenhum empréstimo registrado. Eles entram sozinhos ao importar holerites com consignado, ou cadastre manual.</div>';
    return;
  }
  box.innerHTML='<div style="overflow-x:auto"><table class="data-table" style="font-size:.82rem"><thead><tr><th>Colaborador</th><th>Descrição</th><th>Contrato</th><th>Banco</th><th>Parcela</th><th>Progresso</th><th>Valor Parcela</th><th>Falta Pagar</th><th>Término Previsto</th><th>Status</th><th></th></tr></thead><tbody>'+
    EMPRESTIMOS.map(e=>{
      let quitado=e.status==='quitado';
      let proj=quitado?(e.total_parcelas||0):parcelaProjetadaEmp(e);
      let ehProjecao=!quitado&&proj!==(e.parcela_atual||0);
      let pct=e.total_parcelas?Math.min(100,Math.round((proj/e.total_parcelas)*100)):0;
      let restante=Math.max(0,((e.total_parcelas||0)-proj))*(e.valor_parcela||0);
      let refBR=e.mes_referencia?e.mes_referencia.split('-').reverse().join('/'):'-';
      let parcelaCell=ehProjecao
        ?'<span title="Projeção para o mês selecionado. Última confirmação real (holerite): '+(e.parcela_atual||0)+'/'+(e.total_parcelas||0)+' em '+refBR+'. Importe o holerite do mês para confirmar." style="cursor:help;color:var(--amber)"><b>~'+proj+'/'+(e.total_parcelas||0)+'</b></span>'
        :'<b>'+proj+'/'+(e.total_parcelas||0)+'</b>';
      let statusCell;
      if(quitado)statusCell='<span style="color:var(--green)"><i class="fas fa-check-circle"></i> Quitado</span>';
      else if(proj>=(e.total_parcelas||0)&&e.total_parcelas)statusCell='<span style="color:var(--amber)" title="Pela projeção, termina neste mês - confirme pelo holerite"><i class="fas fa-flag-checkered"></i> Terminando</span>';
      else statusCell='<span style="color:var(--blue)"><i class="fas fa-sync-alt"></i> Ativo</span>';
      return '<tr style="'+(quitado?'opacity:.55':'')+'"><td><b>'+(e.colab_nome||'')+'</b></td><td>'+(e.descricao||'-')+'</td><td style="font-size:11px">'+(e.contrato||'-')+'</td><td>'+(e.banco||'-')+'</td>'
        +'<td style="white-space:nowrap">'+parcelaCell+'</td>'
        +'<td><div style="background:var(--bg3);border-radius:6px;height:10px;width:110px;overflow:hidden"><div style="width:'+pct+'%;background:'+(quitado?'var(--green)':'var(--blue)')+';height:100%"></div></div></td>'
        +'<td>'+fmt(e.valor_parcela||0)+'</td><td style="color:var(--amber);font-weight:600">'+fmt(restante)+'</td>'
        +'<td>'+(quitado?'-':previsaoTerminoEmp(e))+'</td>'
        +'<td>'+statusCell+'</td>'
        +'<td style="white-space:nowrap"><button class="btn btn-sm btn-outline" title="Editar" onclick="NR.editEmp(\''+e.id+'\')"><i class="fas fa-edit"></i></button> '
        +(quitado?'':'<button class="btn btn-sm" style="background:var(--green);color:#fff" title="Marcar como quitado" onclick="NR.quitarEmp(\''+e.id+'\')"><i class="fas fa-check"></i></button> ')
        +'<button class="btn btn-sm btn-danger" title="Excluir" onclick="NR.delEmp(\''+e.id+'\')"><i class="fas fa-trash"></i></button></td></tr>';
    }).join('')+'</tbody></table></div>';
}
function preencherSelectColabEmp(sel){
  document.getElementById('em-colab').innerHTML=(COLABS||[]).filter(c=>c.ativo).map(c=>'<option value="'+c.id+'"'+(sel===c.id?' selected':'')+'>'+c.nome+'</option>').join('');
}
function openCadEmp(){
  preencherSelectColabEmp(null);
  document.getElementById('em-desc').value='Empréstimo Crédito do Trabalhador';
  ['em-contrato','em-banco','em-valor','em-atual','em-total','em-obs'].forEach(id=>document.getElementById(id).value='');
  delete document.getElementById('modalCadEmp').dataset.editId;
  document.getElementById('cadEmpTitulo').innerHTML='<i class="fas fa-hand-holding-usd" style="color:var(--amber)"></i> Cadastrar Empréstimo';
  document.getElementById('modalCadEmp').style.display='flex';
}
function closeCadEmp(){document.getElementById('modalCadEmp').style.display='none';}
function editEmp(id){
  let e=EMPRESTIMOS.find(x=>x.id===id);if(!e)return;
  preencherSelectColabEmp(e.colaborador_id);
  document.getElementById('em-desc').value=e.descricao||'';
  document.getElementById('em-contrato').value=e.contrato||'';
  document.getElementById('em-banco').value=e.banco||'';
  document.getElementById('em-valor').value=e.valor_parcela||'';
  document.getElementById('em-atual').value=e.parcela_atual||'';
  document.getElementById('em-total').value=e.total_parcelas||'';
  document.getElementById('em-obs').value=e.observacao||'';
  document.getElementById('modalCadEmp').dataset.editId=id;
  document.getElementById('cadEmpTitulo').innerHTML='<i class="fas fa-edit"></i> Editar Empréstimo';
  document.getElementById('modalCadEmp').style.display='flex';
}
async function salvarCadEmp(){
  let dados={
    colaborador_id:parseInt(document.getElementById('em-colab').value),
    descricao:document.getElementById('em-desc').value.trim()||'Empréstimo',
    contrato:document.getElementById('em-contrato').value.trim(),
    banco:document.getElementById('em-banco').value.trim(),
    valor_parcela:parseFloat(document.getElementById('em-valor').value)||0,
    parcela_atual:parseInt(document.getElementById('em-atual').value)||0,
    total_parcelas:parseInt(document.getElementById('em-total').value)||0,
    observacao:document.getElementById('em-obs').value.trim()
  };
  if(!dados.colaborador_id){toast('Selecione o colaborador','error');return;}
  if(dados.total_parcelas&&dados.parcela_atual>=dados.total_parcelas)dados.status='quitado';
  let editId=document.getElementById('modalCadEmp').dataset.editId;
  if(editId)await api('PUT','/api/emprestimos/'+editId,dados);
  else await api('POST','/api/emprestimos',dados);
  toast(editId?'Empréstimo atualizado!':'Empréstimo cadastrado!');
  closeCadEmp();renderFolha();
}
async function quitarEmp(id){
  if(!confirm('Marcar este empréstimo como quitado?'))return;
  await api('PUT','/api/emprestimos/'+id,{status:'quitado'});
  toast('Empréstimo quitado!');renderFolha();
}
async function delEmp(id){
  if(!confirm('Excluir este empréstimo do controle?'))return;
  await api('DELETE','/api/emprestimos/'+id);
  toast('Excluído!');renderFolha();
}

function renderVerbasChecklist(selecionadas){
  let sel=new Set(selecionadas||[]);
  document.getElementById('cc-verbas').innerHTML=VERBAS.map(vb=>
    '<label style="display:flex;align-items:center;gap:6px;cursor:pointer;font-size:.83rem">'
    +'<input type="checkbox" class="cc-verba-cb" value="'+vb.id+'" '+(sel.has(vb.id)?'checked':'')+' style="width:15px;height:15px">'
    +(vb.tipo==='desconto'?'<span style="color:var(--red)">'+vb.nome+' (−)</span>':'<span>'+vb.nome+'</span>')+'</label>'
  ).join('')||'<span style="color:var(--text3);font-size:.8rem">Nenhuma verba cadastrada (Configurações → Verbas da Folha)</span>';
}
function openCadColab(){
  document.getElementById('formCadColab').reset();
  document.getElementById('cc-registrado').checked=true;
  document.getElementById('cc-ativo').checked=true;
  document.getElementById('cc-grupo').value='';
  renderVerbasChecklist([]);
  delete document.getElementById('modalCadColab').dataset.editId;
  document.getElementById('modalCadColab').querySelector('h3').innerHTML='<i class="fas fa-user-plus"></i> Cadastrar Colaborador';
  document.getElementById('modalCadColab').style.display='flex';
}
function closeCadColab(){document.getElementById('modalCadColab').style.display='none';delete document.getElementById('modalCadColab').dataset.editId;}
function getColabFormData(){
  return {
    nome:document.getElementById('cc-nome').value.trim(),
    cadastro:document.getElementById('cc-cadastro').value.trim(),
    cpf:document.getElementById('cc-cpf').value.trim(),
    rg:document.getElementById('cc-rg').value.trim(),
    cbo:document.getElementById('cc-cbo').value.trim(),
    cargo:document.getElementById('cc-cargo').value.trim(),
    departamento:document.getElementById('cc-depto').value.trim(),
    salario_base:parseFloat(document.getElementById('cc-salario').value)||0,
    data_admissao:document.getElementById('cc-admissao').value,
    dependentes:parseInt(document.getElementById('cc-dependentes').value)||0,
    faixa:parseFloat(document.getElementById('cc-faixa').value)||0,
    percentual:parseFloat(document.getElementById('cc-pct').value)||0,
    registrado:document.getElementById('cc-registrado').checked?1:0,
    ativo:document.getElementById('cc-ativo').checked?1:0,
    grupo:document.getElementById('cc-grupo').value,
    verbas_json:JSON.stringify([...document.querySelectorAll('.cc-verba-cb:checked')].map(cb=>cb.value))
  };
}
async function salvarCadColab(){
  let data=getColabFormData();
  if(!data.nome){toast('Nome obrigatório','error');return;}
  let editId=document.getElementById('modalCadColab').dataset.editId;
  if(editId){
    await api('PUT','/api/colaboradores/'+editId,data);
    toast('Colaborador atualizado!');
  }else{
    await api('POST','/api/colaboradores',data);
    toast('Colaborador cadastrado!');
  }
  closeCadColab();refreshAll();
}

function editColab(id){
  let c=COLABS.find(x=>x.id===id);if(!c)return;
  document.getElementById('cc-nome').value=c.nome||'';
  document.getElementById('cc-cadastro').value=c.cadastro||'';
  document.getElementById('cc-cpf').value=c.cpf||'';
  document.getElementById('cc-rg').value=c.rg||'';
  document.getElementById('cc-cbo').value=c.cbo||'';
  document.getElementById('cc-cargo').value=c.cargo||'';
  document.getElementById('cc-depto').value=c.departamento||'';
  document.getElementById('cc-salario').value=c.salario_base||0;
  document.getElementById('cc-admissao').value=c.data_admissao||'';
  document.getElementById('cc-dependentes').value=c.dependentes||0;
  document.getElementById('cc-faixa').value=c.faixa||0;
  document.getElementById('cc-pct').value=c.percentual||0;
  document.getElementById('cc-registrado').checked=!!c.registrado;
  document.getElementById('cc-ativo').checked=c.ativo!==0;
  document.getElementById('cc-grupo').value=c.grupo||'';
  renderVerbasChecklist(verbasDoColab(c));
  document.getElementById('modalCadColab').dataset.editId=id;
  document.getElementById('modalCadColab').querySelector('h3').innerHTML='<i class="fas fa-user-edit"></i> Editar Colaborador';
  document.getElementById('modalCadColab').style.display='flex';
}

function openImportHolerite(){
  document.getElementById('hol-mes').value=gM();
  document.getElementById('hol-files').value='';
  document.getElementById('hol-file-count').textContent='Nenhum arquivo selecionado';
  document.getElementById('hol-progress').style.display='none';
  document.getElementById('modalImportHolerite').style.display='flex';
}
function closeImportHolerite(){document.getElementById('modalImportHolerite').style.display='none';}
async function uploadHolerites(){
  let files=document.getElementById('hol-files').files;
  let mes=document.getElementById('hol-mes').value;
  if(!files.length){toast('Selecione pelo menos um PDF','error');return;}
  if(!mes){toast('Selecione o mês','error');return;}
  let fd=new FormData();
  fd.append('mes',mes);
  for(let i=0;i<files.length;i++)fd.append('pdfs',files[i]);
  document.getElementById('hol-progress').style.display='';
  document.getElementById('hol-bar').style.width='30%';
  document.getElementById('hol-status').textContent='Enviando '+files.length+' arquivo(s)...';
  document.getElementById('btnImportHol').disabled=true;
  try{
    let hdrs={};if(authToken)hdrs['Authorization']='Bearer '+authToken;hdrs['X-Empresa']=currentEmpresa;
    let r=await fetch('/api/holerites/upload',{method:'POST',headers:hdrs,body:fd});
    let text=await r.text();
    console.log('Upload response:', r.status, text);
    let data;
    try{data=JSON.parse(text);}catch(pe){document.getElementById('hol-status').textContent='Erro servidor: '+text.substring(0,200);toast('Erro ao importar','error');document.getElementById('btnImportHol').disabled=false;return;}
    if(data.error){document.getElementById('hol-status').textContent='Erro: '+data.error;toast('Erro: '+data.error,'error');document.getElementById('btnImportHol').disabled=false;return;}
    document.getElementById('hol-bar').style.width='100%';
    let ok=Array.isArray(data)?data.filter(d=>d.ok).length:0;
    let errs=Array.isArray(data)?data.filter(d=>!d.ok).length:0;
    document.getElementById('hol-status').textContent=ok+' importado(s)'+(errs?' | '+errs+' erro(s)':'');
    toast(ok+' holerite(s) importado(s)!'+(errs?' ('+errs+' erros)':''));
    if(errs&&Array.isArray(data)){let errMsgs=data.filter(d=>!d.ok).map(d=>d.file+': '+d.error);console.error('Erros importação:',errMsgs);}
    setTimeout(()=>{closeImportHolerite();refreshAll();},1500);
  }catch(e){
    console.error('Upload error:', e);
    document.getElementById('hol-status').textContent='Erro: '+e.message;
    toast('Erro ao importar: '+e.message,'error');
  }
  document.getElementById('btnImportHol').disabled=false;
}
async function delHolerite(id){
  if(!confirm('Excluir este holerite?'))return;
  await api('DELETE','/api/holerites/'+id);toast('Excluído!');renderFolha();
}
async function toggleNaFolha(id,v){
  await api('PUT','/api/colaboradores/'+id,{na_folha:v});
  toast(v?'Incluído na folha':'Removido da folha');
  COLABS=await api('GET','/api/colaboradores');
  renderFolha();
}
async function tirarDaFolha(id,nome){
  if(!confirm('Tirar '+nome+' da Folha de Pagamento?\n\nEle continua no sistema (comissões, pagamentos etc.) — só sai da folha. Para voltar, use o botão da coluna "Folha" na aba Colaboradores.'))return;
  await toggleNaFolha(id,0);
}

// === NOTAS CNPJ (NF-e SEFAZ) ===
let notasNfe=[];
function fmtCnpj(c){c=(c||'').replace(/\D/g,'');if(c.length!==14)return c;return c.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/,'$1.$2.$3/$4-$5');}
function filtrarNotas(){renderNotasNfe(true);}
async function renderNotasNfe(semFetch){
  if(!document.getElementById('notasNfeGrid'))return;
  if(!semFetch){try{notasNfe=await api('GET','/api/notas-recebidas');}catch(e){notasNfe=[];}}
  let mostrarTodas=document.getElementById('nfe-mostrar-todas').checked;
  let novas=notasNfe.filter(n=>n.status==='nova').length;
  let lancadas=notasNfe.filter(n=>n.status==='lancada').length;
  document.getElementById('nfe-qtd-novas').textContent=novas;
  document.getElementById('nfe-qtd-lancadas').textContent=lancadas;
  let navBadge=document.getElementById('badge-nfe');
  if(navBadge){if(novas){navBadge.textContent=novas;navBadge.style.display='inline';}else{navBadge.style.display='none';}}
  let lista=mostrarTodas?notasNfe:notasNfe.filter(n=>n.status==='nova');
  let busca=(document.getElementById('nfe-busca')?.value||'').trim().toLowerCase();
  if(busca){
    lista=lista.filter(n=>{
      let dups=[];try{dups=JSON.parse(n.duplicatas_json||'[]');}catch(e){}
      let campos=[
        (n.numero||''),
        (n.emitente||''),
        (n.emitente_cnpj||''),
        (n.valor||0).toFixed(2),                       // 3345.49
        (n.valor||0).toFixed(2).replace('.',','),      // 3345,49
        fD(n.data_emissao||''),                        // dd/mm/aaaa
        (n.data_emissao||''),                          // aaaa-mm-dd
        dups.map(d=>fD(d.vencimento)+' '+(d.vencimento||'')+' '+(d.valor||0).toFixed(2).replace('.',',')).join(' ')
      ].join(' ').toLowerCase();
      return campos.includes(busca);
    });
  }
  let statusLbl={'nova':'<span style="color:var(--amber)"><i class="fas fa-hourglass-half"></i> Aguardando aprovação</span>','lancada':'<span style="color:var(--green)"><i class="fas fa-check-circle"></i> Aprovada</span>','ignorada':'<span style="color:var(--text3)"><i class="fas fa-eye-slash"></i> Ignorada</span>'};
  document.getElementById('notasNfeGrid').innerHTML=lista.length?lista.map(n=>{
    let dups=[];try{dups=JSON.parse(n.duplicatas_json||'[]');}catch(e){}
    let pagInfo;
    if(n.tipo==='resumo')pagInfo='<span style="color:var(--amber)" title="Aguardando XML completo da SEFAZ (chega na próxima consulta)"><i class="fas fa-hourglass-half"></i> aguardando XML</span>';
    else pagInfo='<span title="'+dups.map(d=>fD(d.vencimento)+': '+fmt(d.valor)).join('&#10;')+'">'+(n.forma_pagamento||(dups.length>1?dups.length+'x':'à vista'))+'</span>';
    let acoes='';
    if(n.status==='nova'){
      acoes='<button class="btn btn-sm" style="background:var(--green);color:#fff" onclick="NR.openLancarNota(\''+n.id+'\')" title="Conferir e Aprovar"><i class="fas fa-check-double"></i> Aprovar</button> '
        +'<button class="btn btn-sm btn-outline" onclick="NR.ignorarNota(\''+n.id+'\',\'ignorada\')" title="Ignorar"><i class="fas fa-eye-slash"></i></button>';
    }else if(n.status==='ignorada'){
      acoes='<button class="btn btn-sm btn-outline" onclick="NR.ignorarNota(\''+n.id+'\',\'nova\')" title="Restaurar"><i class="fas fa-undo"></i></button>';
    }
    if(n.tipo==='completa')acoes+=' <button class="btn btn-sm btn-outline" onclick="NR.baixarXmlNota(\''+n.id+'\')" title="Baixar XML da nota"><i class="fas fa-file-code"></i></button>';
    return '<tr'+(n.status!=='nova'?' style="opacity:.55"':'')+'><td><input type="checkbox" class="nfe-sel-cb" value="'+n.id+'" style="width:16px;height:16px" onchange="NR.updateNotasSel()"></td><td style="white-space:nowrap">'+fD(n.data_emissao)+'</td><td>'+(n.numero||'-')+'</td><td><b>'+n.emitente+'</b></td><td style="white-space:nowrap;font-size:11px">'+fmtCnpj(n.emitente_cnpj)+'</td><td style="font-weight:bold">'+fmt(n.valor)+'</td><td>'+pagInfo+'</td><td>'+(statusLbl[n.status]||n.status)+'</td><td style="white-space:nowrap">'+acoes+'</td></tr>';
  }).join(''):'<tr><td colspan="9" style="text-align:center;padding:24px;color:var(--text3)"><i class="fas fa-inbox" style="font-size:1.6rem;display:block;margin-bottom:8px"></i>'+(busca?'Nenhuma nota encontrada para "'+busca+'".':'Nenhuma nota aguardando aprovação. Configure o certificado e clique em "Consultar Agora".')+'</td></tr>';
  document.getElementById('nfe-sel-all').checked=false;
  updateNotasSel();
  // Info da config (só admin consegue; ignora erro para os demais)
  try{
    let cfg=await api('GET','/api/nfe/config');
    let info=[];
    if(!cfg.temCert)info.push('⚠️ Certificado não enviado');
    if(cfg.certValidoAte){let dias=Math.floor((new Date(cfg.certValidoAte).getTime()-Date.now())/86400000);if(dias<0)info.push('⛔ Certificado vencido em '+new Date(cfg.certValidoAte).toLocaleDateString('pt-BR'));else if(dias<=30)info.push('⚠️ Certificado vence em '+dias+' dia(s)');}
    if(cfg.ultimaConsulta)info.push('Última consulta: '+new Date(cfg.ultimaConsulta).toLocaleString('pt-BR'));
    if(cfg.proxConsulta&&new Date(cfg.proxConsulta).getTime()>Date.now())info.push('⏳ Em dia — próxima consulta liberada às '+new Date(cfg.proxConsulta).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'}));
    if(cfg.auto)info.push('Consulta automática ativa (a cada hora)');
    document.getElementById('nfe-info').textContent=info.join(' | ');
    let badge=document.getElementById('nfe-status-badge');
    if(cfg.ultimoErro){badge.style.display='';badge.innerHTML='<i class="fas fa-exclamation-triangle"></i> '+cfg.ultimoErro;}
    else badge.style.display='none';
  }catch(e){}
}
async function nfeConsultar(){
  let btn=document.getElementById('btnNfeConsultar');
  btn.disabled=true;btn.innerHTML='<i class="fas fa-spinner fa-spin"></i> Consultando SEFAZ...';
  try{
    let r=await api('POST','/api/nfe/consultar',{});
    if(r.error)toast('Erro: '+r.error,'error');
    else toast(r.novas+' nota(s) nova(s), '+r.atualizadas+' completada(s)');
  }catch(e){toast('Erro ao consultar','error');}
  btn.disabled=false;btn.innerHTML='<i class="fas fa-sync-alt"></i> Consultar Agora';
  renderNotasNfe();
}
function certStatusHtml(cfg){
  if(!cfg.temCert)return '';
  if(cfg.certErro)return '<span style="color:var(--red)"><i class="fas fa-times-circle"></i> '+cfg.certErro+'</span>';
  if(!cfg.certValidoAte)return '';
  let dias=Math.floor((new Date(cfg.certValidoAte).getTime()-Date.now())/86400000),dt=new Date(cfg.certValidoAte).toLocaleDateString('pt-BR');
  let quem=(cfg.certNome||'')+(cfg.certCnpj?' ('+fmtCnpj(cfg.certCnpj)+')':'');
  if(dias<0)return '<span style="color:var(--red)"><i class="fas fa-times-circle"></i> Certificado de '+quem+' VENCIDO em '+dt+' — envie o certificado renovado</span>';
  if(dias<=30)return '<span style="color:var(--amber)"><i class="fas fa-exclamation-triangle"></i> Certificado de '+quem+' vence em '+dt+' ('+dias+' dias)</span>';
  return '<span style="color:var(--green)"><i class="fas fa-check-circle"></i> Certificado de '+quem+', válido até '+dt+'</span>';
}
async function openNfeConfig(){
  try{
    let cfg=await api('GET','/api/nfe/config');
    document.getElementById('nfe-cnpj').value=cfg.cnpj||'';
    document.getElementById('nfe-uf').value=cfg.uf||'31';
    document.getElementById('nfe-auto').checked=!!cfg.auto;
    document.getElementById('nfe-senha').value='';
    document.getElementById('nfe-pfx').value='';
    let st=[];
    st.push(cfg.temCert?'<span style="color:var(--green)"><i class="fas fa-check-circle"></i> Certificado enviado</span>':'<span style="color:var(--red)"><i class="fas fa-times-circle"></i> Certificado ainda não enviado</span>');
    st.push(cfg.temSenha?'<span style="color:var(--green)"><i class="fas fa-check-circle"></i> Senha salva</span>':'<span style="color:var(--red)"><i class="fas fa-times-circle"></i> Senha não salva</span>');
    let cs=certStatusHtml(cfg);if(cs)st.push(cs);
    if(cfg.certCnpj&&cfg.cnpj&&cfg.certCnpj!==cfg.cnpj)st.push('<span style="color:var(--amber)"><i class="fas fa-exclamation-triangle"></i> CNPJ configurado ('+cfg.cnpj+') diferente do certificado ('+cfg.certCnpj+')</span>');
    if(cfg.ultimaConsulta)st.push('Última consulta: '+new Date(cfg.ultimaConsulta).toLocaleString('pt-BR'));
    if(cfg.ultimoErro)st.push('<span style="color:var(--red)">Último erro: '+cfg.ultimoErro+'</span>');
    document.getElementById('nfe-cfg-status').innerHTML=st.join('<br>');
  }catch(e){toast('Apenas administradores podem configurar','error');return;}
  document.getElementById('modalNfeConfig').style.display='flex';
}
function closeNfeConfig(){document.getElementById('modalNfeConfig').style.display='none';}
async function salvarNfeConfig(){
  let fd=new FormData();
  let pfx=document.getElementById('nfe-pfx').files[0];
  if(pfx)fd.append('pfx',pfx);
  let senha=document.getElementById('nfe-senha').value;
  if(senha)fd.append('senha',senha);
  fd.append('cnpj',document.getElementById('nfe-cnpj').value);
  fd.append('uf',document.getElementById('nfe-uf').value);
  fd.append('auto',document.getElementById('nfe-auto').checked?'1':'0');
  try{
    let hdrs={};if(authToken)hdrs['Authorization']='Bearer '+authToken;hdrs['X-Empresa']=currentEmpresa;
    let r=await fetch('/api/nfe/config',{method:'POST',headers:hdrs,body:fd});
    let data=await r.json();
    if(data.error){toast('Erro: '+data.error,'error');return;}
    toast('Configuração salva!');closeNfeConfig();renderNotasNfe();
  }catch(e){toast('Erro ao salvar','error');}
}
let lancarNotaId=null,lancarNotaParcelas=[];
function openLancarNota(id){
  let n=notasNfe.find(x=>x.id===id);if(!n)return;
  if(n.tipo==='resumo'){toast('XML completo ainda não chegou. Clique em "Consultar Agora" para buscar (a SEFAZ libera após a ciência).','error');return;}
  lancarNotaId=id;
  let dups=[];try{dups=JSON.parse(n.duplicatas_json||'[]');}catch(e){}
  let descBase=(n.emitente||'Nota')+(n.numero?' NF '+n.numero:'');
  if(dups.length){
    lancarNotaParcelas=dups.map((d,i)=>({vencimento:d.vencimento||'',valor:d.valor||0,descricao:descBase+' '+(i+1)+'/'+dups.length}));
  }else{
    lancarNotaParcelas=[{vencimento:n.data_emissao||'',valor:n.valor||0,descricao:descBase}];
  }
  document.getElementById('lancarNotaInfo').innerHTML='<b>'+n.emitente+'</b> — NF '+(n.numero||'-')+' — Total: <b style="color:var(--green)">'+fmt(n.valor)+'</b>'
    +(n.forma_pagamento?'<br><i class="fas fa-credit-card" style="color:var(--blue)"></i> Pagamento: <b>'+n.forma_pagamento+'</b>':'')
    +(dups.length?' — '+dups.length+' parcela(s) vindas do XML da nota':'');
  document.getElementById('ln-cat').value='Fornecedor';
  document.getElementById('ln-forn').value=n.emitente||'';
  document.getElementById('ln-nota').value='D';
  document.getElementById('ln-recorrente').checked=false;
  document.getElementById('ln-boleto').checked=dups.length>0;
  document.getElementById('ln-achegar').checked=false;
  document.getElementById('ln-fiscal').checked=true;
  document.getElementById('ln-fiscal-valor').textContent=fmt(n.valor||0);
  renderLancarNotaParcelas();
  // Verificar possível duplicidade com contas já lançadas
  let simBox=document.getElementById('lancarNotaSimilares');
  simBox.style.display='none';
  api('GET','/api/notas-recebidas/'+id+'/similares').then(sims=>{
    if(sims&&sims.length){
      simBox.innerHTML='<b style="color:var(--amber)"><i class="fas fa-exclamation-triangle"></i> Atenção: já existe(m) '+sims.length+' conta(s) parecida(s) lançada(s):</b><br>'
        +sims.slice(0,5).map(s=>'• '+fD(s.vencimento)+' — '+s.descricao+' — '+fmt(s.valor)+(s.pago_por&&s.pago_por!=='A Pagar'?' <span style="color:var(--green)">(paga)</span>':'')).join('<br>')
        +(sims.length>5?'<br>... e mais '+(sims.length-5):'')
        +'<br><span style="color:var(--text3)">Confira antes de aprovar para não duplicar.</span>';
      simBox.style.display='';
    }
  }).catch(()=>{});
  document.getElementById('modalLancarNota').style.display='flex';
}
function renderLancarNotaParcelas(){
  document.getElementById('lancarNotaParcelas').innerHTML=lancarNotaParcelas.map((p,i)=>
    '<tr><td><b>'+(i+1)+'</b></td>'
    +'<td><input type="date" class="inline-input" value="'+p.vencimento+'" style="width:140px" onchange="NR.setParcelaNota('+i+',\'vencimento\',this.value)"></td>'
    +'<td><input type="text" class="inline-input" value="'+p.descricao.replace(/"/g,'&quot;')+'" style="width:100%" onchange="NR.setParcelaNota('+i+',\'descricao\',this.value)"></td>'
    +'<td><input type="number" class="inline-input" value="'+p.valor+'" step="0.01" style="width:90px" onchange="NR.setParcelaNota('+i+',\'valor\',this.value)"></td>'
    +'<td><button class="btn btn-sm btn-danger" onclick="NR.removeParcelaNota('+i+')"><i class="fas fa-times"></i></button></td></tr>'
  ).join('');
}
function setParcelaNota(i,campo,valor){if(campo==='valor')lancarNotaParcelas[i][campo]=parseFloat(valor)||0;else lancarNotaParcelas[i][campo]=valor;}
function addParcelaNota(){
  let ult=lancarNotaParcelas[lancarNotaParcelas.length-1]||{vencimento:'',valor:0,descricao:''};
  lancarNotaParcelas.push({vencimento:ult.vencimento,valor:ult.valor,descricao:ult.descricao});
  renderLancarNotaParcelas();
}
function removeParcelaNota(i){lancarNotaParcelas.splice(i,1);renderLancarNotaParcelas();}
function closeLancarNota(){document.getElementById('modalLancarNota').style.display='none';lancarNotaId=null;}
async function confirmarLancarNota(){
  if(!lancarNotaId||!lancarNotaParcelas.length){toast('Nenhuma parcela','error');return;}
  for(let p of lancarNotaParcelas){if(!p.vencimento){toast('Preencha o vencimento de todas as parcelas','error');return;}}
  let r=await api('POST','/api/notas-recebidas/'+lancarNotaId+'/lancar',{
    parcelas:lancarNotaParcelas,
    categoria:document.getElementById('ln-cat').value,
    fornecedor:document.getElementById('ln-forn').value,
    tipo_nota:document.getElementById('ln-nota').value,
    recorrente:document.getElementById('ln-recorrente').checked,
    boleto_chegou:document.getElementById('ln-boleto').checked,
    a_chegar:document.getElementById('ln-achegar').checked,
    fiscal_entrada:document.getElementById('ln-fiscal').checked
  });
  if(r&&r.error){toast('Erro: '+r.error,'error');return;}
  toast((r.criadas||0)+' conta(s) lançada(s)!'+(r.fiscal?' + nota de entrada fiscal':''));
  closeLancarNota();refreshAll();
}
async function ignorarNota(id,status){
  await api('PUT','/api/notas-recebidas/'+id,{status:status});
  toast(status==='ignorada'?'Nota ignorada':'Nota restaurada');
  renderNotasNfe();
}
// Seleção em massa de notas
function toggleAllNotas(checked){document.querySelectorAll('.nfe-sel-cb').forEach(cb=>cb.checked=checked);updateNotasSel();}
function updateNotasSel(){
  let sel=document.querySelectorAll('.nfe-sel-cb:checked').length;
  let el=document.getElementById('nfe-sel-count');
  let bar=document.getElementById('nfe-sel-actions');
  if(el)el.textContent=sel?sel+' selecionada(s)':'';
  if(bar)bar.style.display=sel?'flex':'none';
}
function getNotasSel(){return [...document.querySelectorAll('.nfe-sel-cb:checked')].map(cb=>cb.value);}
async function aprovarNotasSel(){
  let ids=getNotasSel();
  if(!ids.length){toast('Selecione ao menos uma nota','error');return;}
  if(!confirm('Aprovar '+ids.length+' nota(s) e lançar em Contas a Pagar?\n\n• Parcelas com vencimentos e valores do XML de cada nota\n• Todas como D (Dentro) e NÃO recorrentes\n• Nota de entrada lançada automaticamente no Controle Fiscal'))return;
  let r=await api('POST','/api/notas-recebidas/aprovar-multi',{ids});
  if(r&&r.error){toast('Erro: '+r.error,'error');return;}
  let msg=r.aprovadas+' aprovada(s)';
  if(r.duplicadas)msg+=' | '+r.duplicadas+' pulada(s) por possível duplicidade (aprove manualmente)';
  if(r.semXml)msg+=' | '+r.semXml+' aguardando XML';
  toast(msg,r.duplicadas||r.semXml?'info':undefined);
  refreshAll();
}
async function ignorarNotasSel(){
  let ids=getNotasSel();
  if(!ids.length){toast('Selecione ao menos uma nota','error');return;}
  if(!confirm('Ocultar '+ids.length+' nota(s)? Elas saem da lista mas podem ser restauradas.'))return;
  await api('PUT','/api/notas-recebidas-multi',{ids,status:'ignorada'});
  toast(ids.length+' nota(s) ocultada(s)');
  renderNotasNfe();
}
async function baixarXmlNota(id){
  try{
    let hdrs={};if(authToken)hdrs['Authorization']='Bearer '+authToken;hdrs['X-Empresa']=currentEmpresa;
    let r=await fetch('/api/notas-recebidas/'+id+'/xml',{headers:hdrs});
    if(!r.ok){toast('XML não disponível','error');return;}
    let blob=await r.blob();
    let n=notasNfe.find(x=>x.id===id);
    let a=document.createElement('a');
    a.href=URL.createObjectURL(blob);
    a.download='NFe_'+(n&&n.numero?n.numero+'_':'')+(n?n.chave:id)+'.xml';
    a.click();
    URL.revokeObjectURL(a.href);
  }catch(e){toast('Erro ao baixar XML','error');}
}

// === LICITAÇÕES (PNCP) ===
let LICITACOES=[],LICIT_CIDADES=[];
async function renderLicitacoes(semFetch){
  if(!document.getElementById('licitacoesGrid'))return;
  if(!semFetch){
    try{[LICITACOES,LICIT_CIDADES]=await Promise.all([api('GET','/api/licitacoes'),api('GET','/api/licitacoes/cidades')]);}catch(e){LICITACOES=[];LICIT_CIDADES=[];}
  }
  let filtroAtual=document.getElementById('licit-filtro-cidade')?document.getElementById('licit-filtro-cidade').value:'';
  document.getElementById('licitCidadesChips').innerHTML=(LICIT_CIDADES||[]).map(c=>{
    let key=c.nome+'/'+c.uf;
    let ativo=filtroAtual===key;
    return '<span class="tag-item" style="display:inline-flex;align-items:center;gap:5px;margin-right:4px'+(ativo?';border:1px solid var(--blue);background:rgba(59,130,246,.18)':'')+'">'
      +'<i class="fas fa-map-marker-alt" style="color:var(--blue)"></i>'
      +'<span onclick="NR.filtrarPorCidade(\''+c.nome.replace(/'/g,"\\'")+'\',\''+c.uf+'\')" style="cursor:pointer" title="'+(ativo?'Clique para limpar o filtro':'Clique para filtrar a lista por '+c.nome)+'">'+c.nome+'/'+c.uf+'</span>'
      +'<button class="tag-remove" onclick="NR.delLicitCidade(\''+c.ibge+'\',\''+c.nome.replace(/'/g,"\\'")+'\')"><i class="fas fa-times"></i></button></span>';
  }).join('')||'<span style="color:var(--text3);font-size:.8rem">Nenhuma cidade — adicione ao lado</span>';
  document.getElementById('licit-qtd-cidades').textContent=(LICIT_CIDADES||[]).length;
  carregarCidadesUF();
  let novas=(LICITACOES||[]).filter(l=>l.status==='nova').length;
  document.getElementById('licit-qtd-novas').textContent=novas;
  let badge=document.getElementById('badge-licit');
  if(badge){if(novas){badge.textContent=novas;badge.style.display='inline';}else badge.style.display='none';}
  let mostrarTodas=document.getElementById('licit-mostrar-todas').checked;
  let lista=mostrarTodas?(LICITACOES||[]):(LICITACOES||[]).filter(l=>l.status==='nova');
  // Filtro de cidade (mantém a seleção entre renderizações)
  let filtroSel=document.getElementById('licit-filtro-cidade');
  let filtroCidade=filtroSel.value;
  let cidadesExistentes=[...new Set([...(LICITACOES||[]).map(l=>l.municipio+'/'+l.uf),...(LICIT_CIDADES||[]).map(c=>c.nome+'/'+c.uf)])].sort();
  filtroSel.innerHTML='<option value="">Todas as cidades</option>'+cidadesExistentes.map(c=>'<option'+(c===filtroCidade?' selected':'')+'>'+c+'</option>').join('');
  if(filtroCidade)lista=lista.filter(l=>(l.municipio+'/'+l.uf)===filtroCidade);
  // Busca por palavras-chave (ignora acentos; todas as palavras precisam aparecer)
  let busca=(document.getElementById('licit-busca').value||'').trim();
  if(busca){
    let nb=s=>(s||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase();
    let palavras=nb(busca).split(/\s+/).filter(Boolean);
    lista=lista.filter(l=>{
      let alvo=nb((l.objeto||'')+' '+(l.orgao||'')+' '+(l.modalidade||'')+' '+(l.municipio||''));
      return palavras.every(p=>alvo.includes(p));
    });
  }
  let statusLbl={'nova':'<span style="color:var(--green)"><i class="fas fa-star"></i> Nova</span>','vista':'<span style="color:var(--blue)"><i class="fas fa-eye"></i> Vista</span>','ignorada':'<span style="color:var(--text3)"><i class="fas fa-eye-slash"></i> Ignorada</span>'};
  document.getElementById('licitacoesGrid').innerHTML=(lista&&lista.length)?lista.map(l=>{
    let temAnalise=!!(l.analise_json&&l.analise_json.length>10);
    let acoes='<button class="btn btn-sm" style="background:#7c5cd6;color:#fff" title="'+(temAnalise?'Ver análise do edital (checklist de documentos)':'Analisar edital: baixa o PDF, extrai proposta e monta o checklist de documentos')+'" onclick="NR.analisarLicit(\''+l.id+'\')"><i class="fas '+(temAnalise?'fa-clipboard-check':'fa-magic')+'"></i></button> ';
    acoes+='<a class="btn btn-sm btn-primary" href="'+l.link+'" target="_blank" title="Abrir no portal de origem"><i class="fas fa-external-link-alt"></i></a> ';
    if(l.status==='nova')acoes+='<button class="btn btn-sm btn-outline" title="Marcar como vista" onclick="NR.marcarLicit(\''+l.id+'\',\'vista\')"><i class="fas fa-eye"></i></button> <button class="btn btn-sm btn-outline" title="Ignorar" onclick="NR.marcarLicit(\''+l.id+'\',\'ignorada\')"><i class="fas fa-eye-slash"></i></button>';
    else acoes+='<button class="btn btn-sm btn-outline" title="Voltar para novas" onclick="NR.marcarLicit(\''+l.id+'\',\'nova\')"><i class="fas fa-undo"></i></button>';
    let objeto=(l.objeto||'').length>140?(l.objeto.substring(0,140)+'…'):(l.objeto||'-');
    return '<tr'+(l.status!=='nova'?' style="opacity:.55"':'')+'><td><input type="checkbox" class="licit-cb" value="'+l.id+'" style="width:16px;height:16px" onchange="NR.updateLicitSel()"></td><td style="white-space:nowrap">'+fD(l.data_publicacao)+'</td><td><b>'+l.municipio+'</b>/'+l.uf+'</td><td style="font-size:11px">'+(l.orgao||'-')+'</td><td title="'+(l.objeto||'').replace(/"/g,'&quot;')+'">'+objeto+'</td><td>'+(l.modalidade||'-')+'</td><td style="white-space:nowrap">'+(l.valor_estimado?fmt(l.valor_estimado):'-')+'</td><td style="white-space:nowrap">'+(l.data_abertura?fD(l.data_abertura):'-')+'</td><td style="white-space:nowrap;font-weight:600">'+(l.data_encerramento?fD(l.data_encerramento):'-')+'</td><td>'+(statusLbl[l.status]||l.status)+'</td><td style="white-space:nowrap">'+acoes+'</td></tr>';
  }).join(''):'<tr><td colspan="11" style="text-align:center;padding:24px;color:var(--text3)"><i class="fas fa-gavel" style="font-size:1.6rem;display:block;margin-bottom:8px"></i>'+(busca||filtroCidade?'Nenhuma licitação encontrada com esse filtro.':(mostrarTodas?'Nenhuma licitação capturada ainda.':'Nenhuma licitação nova.')+' Configure as cidades e clique em "Consultar Agora".')+'</td></tr>';
  document.getElementById('licit-sel-all').checked=false;
  updateLicitSel();
}
function toggleAllLicit(checked){document.querySelectorAll('.licit-cb').forEach(cb=>cb.checked=checked);updateLicitSel();}
function updateLicitSel(){
  let sel=document.querySelectorAll('.licit-cb:checked').length;
  let el=document.getElementById('licit-sel-count');
  let bar=document.getElementById('licit-sel-actions');
  if(el)el.textContent=sel?sel+' selecionada(s)':'';
  if(bar)bar.style.display=sel?'flex':'none';
}
// Análise de edital (varinha mágica)
let analiseLicitId=null;
async function analisarLicit(id){
  analiseLicitId=id;
  try{
    let r=await api('GET','/api/licitacoes/'+id+'/analise');
    if(r&&r.analise){abrirModalAnalise(r);return;}
  }catch(e){}
  toast('Baixando e lendo o edital no PNCP... aguarde uns segundos','info');
  let a=await api('POST','/api/licitacoes/'+id+'/analisar',{});
  if(a&&a.error){
    toast('Erro: '+a.error,'error');
    if(a.edital_url)window.open(a.edital_url,'_blank');
    return;
  }
  let l=LICITACOES.find(x=>x.id===id);if(l)l.analise_json='{"ok":1}';
  abrirModalAnalise(a);
  renderLicitacoes(true);
}
function abrirModalAnalise(r){
  let l=LICITACOES.find(x=>x.id===analiseLicitId)||{};
  document.getElementById('analiseInfo').innerHTML='<b>'+(l.municipio||'')+'/'+(l.uf||'')+'</b> — '+(l.modalidade||'')+'<br>'+(l.objeto||'');
  document.getElementById('analiseEditalBtn').href=(r.analise&&r.analise.edital_url)||l.link||'#';
  document.getElementById('analiseDatas').innerHTML=(l.data_abertura?'Abertura: <b>'+fD(l.data_abertura)+'</b>':'')+(l.data_encerramento?' | Prazo propostas: <b style="color:var(--amber)">'+fD(l.data_encerramento)+'</b>':'');
  document.getElementById('analiseProposta').textContent=(r.analise&&r.analise.proposta_trecho)||'Trecho da proposta não localizado no edital — abra o PDF pelo botão acima.';
  document.getElementById('analiseHabilitacao').textContent=(r.analise&&r.analise.habilitacao_trecho)||'Seção de habilitação não localizada — confira no PDF.';
  renderDocsAnalise(r.docs||[]);
  document.getElementById('modalAnalise').style.display='flex';
}
function renderDocsAnalise(docs){
  let prontos=docs.filter(d=>d.pronto).length;
  document.getElementById('analiseDocsProg').innerHTML=docs.length?('<b style="color:var(--'+(prontos===docs.length?'green':'amber')+')">'+prontos+'/'+docs.length+'</b> prontos'):'';
  document.getElementById('analiseDocsList').innerHTML=docs.length?docs.map(d=>
    '<div style="display:flex;align-items:center;gap:8px;padding:6px 0;border-bottom:1px solid var(--border)">'
    +'<input type="checkbox" '+(d.pronto?'checked':'')+' style="width:17px;height:17px;flex-shrink:0" onchange="NR.toggleDocPronto(\''+d.id+'\',this.checked)">'
    +'<span style="flex:1;font-size:.85rem;'+(d.pronto?'text-decoration:line-through;color:var(--text3)':'')+'">'+d.documento
    +(d.origem==='manual'?' <span style="font-size:10px;color:var(--text3)">(manual)</span>':'')+'</span>'
    +(d.link?'<a href="'+d.link+'" target="_blank" class="btn btn-sm btn-outline" title="Emitir em: '+(d.fonte_nome||'site oficial')+'" style="white-space:nowrap"><i class="fas fa-external-link-alt"></i> Emitir</a>':(d.fonte_nome?'<span style="font-size:11px;color:var(--text3)">'+d.fonte_nome+'</span>':''))
    +'<button class="btn btn-sm btn-danger" onclick="NR.delDocAnalise(\''+d.id+'\')"><i class="fas fa-times"></i></button>'
    +'</div>'
  ).join(''):'<p style="color:var(--text3);font-size:.85rem">Nenhum documento identificado automaticamente — adicione manualmente abaixo ou confira o edital.</p>';
}
async function atualizarDocsAnalise(){
  let r=await api('GET','/api/licitacoes/'+analiseLicitId+'/analise');
  renderDocsAnalise((r&&r.docs)||[]);
}
async function toggleDocPronto(docId,pronto){
  await api('PUT','/api/licitacoes/docs/'+docId,{pronto:pronto?1:0});
  atualizarDocsAnalise();
}
async function addDocAnalise(){
  let doc=document.getElementById('analise-novo-doc').value.trim();
  if(!doc){toast('Digite o nome do documento','error');return;}
  await api('POST','/api/licitacoes/'+analiseLicitId+'/docs',{documento:doc});
  document.getElementById('analise-novo-doc').value='';
  atualizarDocsAnalise();
}
async function delDocAnalise(docId){
  await api('DELETE','/api/licitacoes/docs/'+docId);
  atualizarDocsAnalise();
}
async function reanalisarLicit(){
  toast('Baixando e lendo o edital de novo...','info');
  let a=await api('POST','/api/licitacoes/'+analiseLicitId+'/analisar',{force:true});
  if(a&&a.error){toast('Erro: '+a.error,'error');return;}
  abrirModalAnalise(a);
  toast('Análise refeita!');
}
function closeAnalise(){document.getElementById('modalAnalise').style.display='none';}
function filtrarPorCidade(nome,uf){
  let sel=document.getElementById('licit-filtro-cidade');
  let key=nome+'/'+uf;
  sel.value=(sel.value===key)?'':key;
  renderLicitacoes(true);
}
async function marcarLicitSel(status){
  let ids=[...document.querySelectorAll('.licit-cb:checked')].map(cb=>cb.value);
  if(!ids.length){toast('Selecione ao menos uma licitação','error');return;}
  let lbl={'vista':'marcar como vistas','ignorada':'ignorar','nova':'voltar para novas'};
  if(!confirm(ids.length+' licitação(ões): '+(lbl[status]||status)+'?'))return;
  await api('PUT','/api/licitacoes-multi',{ids,status});
  ids.forEach(id=>{let l=LICITACOES.find(x=>x.id===id);if(l)l.status=status;});
  toast(ids.length+' licitação(ões) atualizada(s)');
  renderLicitacoes(true);
  renderAlertas();
}
async function licitConsultar(){
  let btn=document.getElementById('btnLicitConsultar');
  btn.disabled=true;btn.innerHTML='<i class="fas fa-spinner fa-spin"></i> Consultando PNCP...';
  try{
    let r=await api('POST','/api/licitacoes/consultar',{});
    if(r&&r.error)toast('Erro: '+r.error,'error');
    else toast(r.novas+' licitação(ões) nova(s) encontrada(s)'+(r.erros?' ('+r.erros+' consultas falharam)':''));
  }catch(e){toast('Erro ao consultar','error');}
  btn.disabled=false;btn.innerHTML='<i class="fas fa-sync-alt"></i> Consultar Agora';
  renderLicitacoes();
}
let LICIT_MUNS={};
async function carregarCidadesUF(limpar){
  let uf=document.getElementById('licit-cidade-uf').value.trim().toUpperCase();
  if(limpar)document.getElementById('licit-cidade-nome').value='';
  if(uf.length!==2)return;
  if(!LICIT_MUNS[uf]){
    try{
      let r=await fetch('https://servicodados.ibge.gov.br/api/v1/localidades/estados/'+uf+'/municipios');
      if(!r.ok)return;
      LICIT_MUNS[uf]=await r.json();
    }catch(e){return;}
  }
  document.getElementById('licit-cidade-list').innerHTML=(LICIT_MUNS[uf]||[]).map(m=>'<option value="'+m.nome.replace(/"/g,'&quot;')+'">').join('');
}
async function addLicitCidade(){
  let nome=document.getElementById('licit-cidade-nome').value.trim();
  let uf=document.getElementById('licit-cidade-uf').value.trim().toUpperCase();
  if(!nome||!uf){toast('Informe a cidade e a UF','error');return;}
  // Validar contra a lista oficial do IBGE (ignora acentos, hífens e apóstrofos)
  let payload={nome,uf};
  if(LICIT_MUNS[uf]){
    let norm=s=>(s||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
    let m=LICIT_MUNS[uf].find(x=>norm(x.nome)===norm(nome))||LICIT_MUNS[uf].find(x=>norm(x.nome).includes(norm(nome))&&norm(nome).length>=5);
    if(!m){toast('Escolha a cidade na lista de sugestões (grafia oficial do IBGE)','error');return;}
    // Envia o código IBGE já resolvido — o servidor não precisa consultar o IBGE de novo
    payload={nome:m.nome,uf,ibge:String(m.id)};
  }
  let r=await api('POST','/api/licitacoes/cidades',payload);
  if(r&&r.error){toast('Erro: '+r.error,'error');return;}
  toast(r.cidade.nome+'/'+r.cidade.uf+' adicionada ao monitoramento!');
  document.getElementById('licit-cidade-nome').value='';
  renderLicitacoes();
}
async function delLicitCidade(ibge,nome){
  if(!confirm('Parar de monitorar '+nome+'?'))return;
  await api('DELETE','/api/licitacoes/cidades/'+ibge);
  toast('Cidade removida do monitoramento');
  renderLicitacoes();
}
async function marcarLicit(id,status){
  await api('PUT','/api/licitacoes/'+id,{status});
  let l=LICITACOES.find(x=>x.id===id);if(l)l.status=status;
  renderLicitacoes(true);
  renderAlertas();
}

// === FORNECEDORES (CADASTRO) ===
let fornecedoresCad=[];
async function renderFornecedoresCad(){
  if(!document.getElementById('fornCadGrid'))return;
  try{fornecedoresCad=await api('GET','/api/fornecedores-cad');}catch(e){fornecedoresCad=[];}
  let buscaRaw=(document.getElementById('forn-busca').value||'').trim();
  let nbf=s=>(s||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase();
  let lista=fornecedoresCad;
  if(buscaRaw){
    let termos=nbf(buscaRaw).split(/\s+/).filter(Boolean);
    let soNum=buscaRaw.replace(/\D/g,'');
    lista=lista.filter(f=>{
      if(soNum.length>=3&&((f.cnpj||'').replace(/\D/g,'').includes(soNum)||(f.telefone||'').replace(/\D/g,'').includes(soNum)))return true;
      let alvo=nbf([f.razao,f.fantasia,f.cnpj,f.municipio,f.uf,f.telefone,f.responsavel,f.email,f.endereco,f.ie,f.observacao].join(' '));
      return termos.every(t=>alvo.includes(t));
    });
  }
  document.getElementById('fornCadGrid').innerHTML=lista.length?lista.map(f=>{
    let tel=f.telefone?'<a href="tel:'+f.telefone.replace(/\D/g,'')+'" style="color:var(--blue)"><i class="fas fa-phone"></i> '+f.telefone+'</a>':'-';
    let mail=f.email?'<a href="mailto:'+f.email+'" style="color:var(--blue)">'+f.email+'</a>':'-';
    let origem=f.origem==='nfe'?'<span title="Cadastrado automaticamente pela nota fiscal" style="color:var(--blue)"><i class="fas fa-magic"></i> NF-e</span>':'<span style="color:var(--text3)">Manual</span>';
    return '<tr><td><b>'+(f.razao||'-')+'</b>'+(f.fantasia?'<br><span style="font-size:11px;color:var(--text3)">'+f.fantasia+'</span>':'')+'</td>'
      +'<td style="white-space:nowrap;font-size:11px">'+fmtCnpj(f.cnpj)+'</td>'
      +'<td style="white-space:nowrap">'+tel+'</td><td>'+mail+'</td><td>'+(f.responsavel||'-')+'</td>'
      +'<td>'+(f.municipio?f.municipio+(f.uf?'/'+f.uf:''):'-')+'</td><td>'+origem+'</td>'
      +'<td style="white-space:nowrap">'+(f.cnpj?'<button class="btn btn-sm" style="background:var(--blue);color:#fff" onclick="NR.consultarCnpj(\''+f.cnpj+'\')" title="Ver dados e sócios na Receita"><i class="fas fa-building"></i></button> ':'')+'<button class="btn btn-sm btn-outline" onclick="NR.editFornCad(\''+f.id+'\')" title="Editar / completar dados"><i class="fas fa-edit"></i></button> <button class="btn btn-sm btn-danger" onclick="NR.delFornCad(\''+f.id+'\')"><i class="fas fa-trash"></i></button></td></tr>';
  }).join(''):'<tr><td colspan="8" style="text-align:center;padding:24px;color:var(--text3)"><i class="fas fa-address-book" style="font-size:1.6rem;display:block;margin-bottom:8px"></i>'+(buscaRaw?'Nenhum fornecedor encontrado na busca.':'Nenhum fornecedor ainda. Eles são cadastrados automaticamente quando as notas chegam.')+'</td></tr>';
}
// === TRANSPARÊNCIA MUNICIPAL ===
let TRANSP={},TRANSP_SERV=[],TRANSP_CARGOS=[];
function switchTranspTab(btn){
  document.querySelectorAll('.transp-tab').forEach(b=>b.classList.remove('active'));
  document.querySelectorAll('.transp-tab-content').forEach(d=>d.style.display='none');
  btn.classList.add('active');
  document.getElementById(btn.dataset.tab).style.display='';
}
async function openTranspCfg(){
  let c={};try{c=await api('GET','/api/transparencia/config');}catch(e){}
  document.getElementById('tc-municipio').value=c.municipio||'';
  document.getElementById('tc-ibge').value=c.ibge||'';
  document.getElementById('tc-cnpj').value=c.cnpj_orgao||'';
  document.getElementById('tc-codigo').value=c.codigo||'';
  document.getElementById('tc-entidade').value=c.entidade||'1';
  document.getElementById('tc-exercicio').value=c.exercicio||new Date().getFullYear();
  document.getElementById('modalTranspCfg').style.display='flex';
}
function closeTranspCfg(){document.getElementById('modalTranspCfg').style.display='none';}
async function salvarTranspCfg(){
  let r=await api('PUT','/api/transparencia/config',{
    municipio:document.getElementById('tc-municipio').value.trim(),
    ibge:document.getElementById('tc-ibge').value.trim(),
    cnpj_orgao:document.getElementById('tc-cnpj').value.trim(),
    codigo:document.getElementById('tc-codigo').value.trim(),
    entidade:document.getElementById('tc-entidade').value.trim(),
    exercicio:document.getElementById('tc-exercicio').value.trim()
  });
  if(r&&r.error){toast('Erro: '+r.error,'error');return;}
  toast('Configuração salva!');closeTranspCfg();carregarTransparencia();
}
// Cache local da última busca (por empresa) — os dados ficam salvos no navegador
// e só mudam quando o usuário clica em Carregar/Analisar de novo.
function transpCacheSave(chave,dados){
  try{localStorage.setItem('transp_'+currentEmpresa+'_'+chave,JSON.stringify({t:Date.now(),d:dados}));}catch(e){}
}
function transpCacheLoad(chave){
  try{const x=JSON.parse(localStorage.getItem('transp_'+currentEmpresa+'_'+chave)||'null');return x&&x.d;}catch(e){return null;}
}
function transpCacheQuando(chave){
  try{const x=JSON.parse(localStorage.getItem('transp_'+currentEmpresa+'_'+chave)||'null');return x&&x.t;}catch(e){return 0;}
}
let transpRestaurada='';
function restaurarTransparencia(){
  if(transpRestaurada===currentEmpresa)return;
  transpRestaurada=currentEmpresa;
  let d=transpCacheLoad('analise');if(d){TRANSP=d;renderTransparencia();}
  let s=transpCacheLoad('semctr');if(s)aplicarSemContrato(s);
  let di=transpCacheLoad('dispensas');if(di)aplicarDispensas(di);
  let sv=transpCacheLoad('servidores');if(sv)aplicarServidores(sv);
  let cg=transpCacheLoad('cargos');if(cg)aplicarCargos(cg);
  let t=transpCacheQuando('analise');
  if(t){
    let el=document.getElementById('transp-cache-info');
    if(el)el.innerHTML='<i class="fas fa-clock-rotate-left"></i> Última busca: '+new Date(t).toLocaleString('pt-BR',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'})+' — clique em Carregar para atualizar';
  }
}
async function carregarTransparencia(){
  let btn=document.getElementById('btnTranspCarregar');
  btn.disabled=true;btn.innerHTML='<i class="fas fa-spinner fa-spin"></i> Carregando...';
  try{
    let meses=document.getElementById('transp-meses').value;
    let d=await api('GET','/api/transparencia/analise?meses='+meses);
    if(d&&d.error){toast('Erro: '+d.error,'error');document.getElementById('transpAlertas').innerHTML='<p style="color:var(--amber);padding:16px"><i class="fas fa-cog"></i> '+d.error+' — clique em "Configurar".</p>';}
    else{TRANSP=d;transpCacheSave('analise',d);renderTransparencia();}
  }catch(e){toast('Erro ao carregar','error');}
  btn.disabled=false;btn.innerHTML='<i class="fas fa-sync-alt"></i> Carregar';
  let el=document.getElementById('transp-cache-info');
  if(el)el.innerHTML='<i class="fas fa-clock-rotate-left"></i> Última busca: agora';
  // Um clique atualiza todos os submenus em paralelo (cada um salva seu cache)
  Promise.allSettled([carregarSemContrato(),carregarDispensas(),carregarServidores(),carregarCargos()]);
}
function renderTransparencia(){
  document.getElementById('transp-municipio').textContent=TRANSP.municipio||'—';
  document.getElementById('transp-qtd').textContent=TRANSP.qtd_contratos||0;
  document.getElementById('transp-total').textContent=fmt(TRANSP.valor_total||0);
  // Alertas
  let cor={'alto':'var(--red)','medio':'var(--amber)','baixo':'var(--blue)'};
  let al=TRANSP.alertas||[];
  document.getElementById('transpAlertas').innerHTML=al.length?
    '<p style="margin-bottom:10px;font-size:.8rem;color:var(--text3)"><i class="fas fa-info-circle"></i> Pontos que fogem do padrão e <b>merecem conferência</b>. Podem ter explicação legítima (ex: honorário de êxito, contrato de longo prazo).</p>'
    +al.map(a=>'<div style="background:rgba(0,0,0,.15);border-left:4px solid '+(cor[a.nivel]||'var(--blue)')+';border-radius:8px;padding:12px 14px;margin-bottom:8px;display:flex;justify-content:space-between;align-items:center;gap:10px">'
      +'<div><b style="color:'+(cor[a.nivel]||'var(--blue)')+'">'+a.tipo+'</b><br><span style="font-size:.88rem">'+a.texto+'</span></div>'
      +(a.documento?'<button class="btn btn-sm" style="background:var(--blue);color:#fff;white-space:nowrap" onclick="NR.consultarCnpj(\''+a.documento+'\')"><i class="fas fa-building"></i> Ver empresa</button>':'')+'</div>').join('')
    :'<div style="text-align:center;padding:30px;color:var(--text3)"><i class="fas fa-circle-check" style="font-size:2rem;display:block;margin-bottom:8px;color:var(--green)"></i>Nenhum alerta de concentração no período. Clique em "Carregar" se ainda não buscou os dados.</div>';
  if(TRANSP.qtd_sem_valor)document.getElementById('transp-total').title=TRANSP.qtd_sem_valor+' contrato(s) foram publicados pelo PNCP sem valor global (credenciamento/registro de preços) e não entram no total';
  renderTranspFornecedores();
  renderTranspContratos();
}
function renderTranspFornecedores(){
  let fs=TRANSP.fornecedores||[];
  let busca=(document.getElementById('transp-busca-forn').value||'').trim();
  let soSemValor=document.getElementById('transp-forn-sem-valor').checked;
  let nb=s=>(s||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase();
  let lista=fs;
  if(soSemValor)lista=lista.filter(f=>f.valor===0||f.qtd_sem_valor>0);
  if(busca){
    let termos=nb(busca).split(/\s+/).filter(Boolean);
    let soNum=busca.replace(/\D/g,'');
    lista=lista.filter(f=>{
      let alvo=nb(f.nome+' '+(f.objetos||[]).join(' '));
      let docOk=soNum.length>=3&&(f.documento||'').includes(soNum);
      return docOk||termos.every(t=>alvo.includes(t));
    });
  }
  document.getElementById('transp-forn-count').textContent=lista.length?lista.length+' de '+fs.length:'';
  document.getElementById('transpFornGrid').innerHTML=lista.length?lista.map((f,i)=>{
    let c=f.participacao>=20?'var(--red)':(f.participacao>=10?'var(--amber)':'var(--text2)');
    let valorCell=f.valor>0?('<span style="font-weight:600">'+fmt(f.valor)+'</span>'+(f.qtd_sem_valor?' <span title="'+f.qtd_sem_valor+' contrato(s) sem valor publicado" style="color:var(--amber);font-size:10px">+'+f.qtd_sem_valor+'ⓘ</span>':''))
      :'<span style="color:var(--amber)" title="O PNCP publicou este(s) contrato(s) sem valor global — típico de credenciamento e registro de preços, onde o município paga conforme a demanda">sem valor publicado ⓘ</span>';
    return '<tr><td>'+(i+1)+'</td><td><b>'+f.nome+'</b></td><td style="font-size:11px">'+(f.documento?fmtCnpj(f.documento):'-')+'</td><td>'+f.qtd+'</td><td>'+valorCell+'</td>'
      +'<td style="color:'+c+';font-weight:bold">'+(f.valor>0?f.participacao.toFixed(1)+'%':'-')+'</td>'
      +'<td style="font-size:11px;color:var(--text3)" title="'+(f.objetos||[]).join(' | ').replace(/"/g,'&quot;')+'">'+((f.objetos||[])[0]||'-').substring(0,50)+'…</td>'
      +'<td style="white-space:nowrap">'+(f.documento?'<button class="btn btn-sm" style="background:var(--green);color:#fff" onclick="NR.verItensFornecedor(\''+f.documento+'\',\''+(f.nome||'').replace(/'/g,"\\'")+'\')" title="Ver produtos/itens comprados"><i class="fas fa-boxes-stacked"></i></button> ':'')
      +(f.documento&&f.documento.length===14?'<button class="btn btn-sm" style="background:var(--blue);color:#fff" onclick="NR.consultarCnpj(\''+f.documento+'\')" title="Ver dados e sócios"><i class="fas fa-building"></i></button>':'')+'</td></tr>';
  }).join(''):'<tr><td colspan="8" style="text-align:center;padding:20px;color:var(--text3)">'+(busca||soSemValor?'Nada encontrado com esse filtro':'Clique em "Carregar"')+'</td></tr>';
}
function renderTranspContratos(){
  let busca=(document.getElementById('transp-busca-contrato').value||'').trim().toLowerCase();
  let nb=s=>(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  let lista=(TRANSP.contratos||[]);
  if(busca)lista=lista.filter(c=>nb(c.fornecedor+' '+c.objeto).includes(nb(busca)));
  document.getElementById('transpContratosGrid').innerHTML=lista.length?lista.map(c=>
    '<tr><td style="white-space:nowrap">'+(c.assinatura?fD(c.assinatura):'-')+'</td><td>'+c.fornecedor+'</td>'
    +'<td title="'+(c.objeto||'').replace(/"/g,'&quot;')+'">'+(c.objeto||'').substring(0,90)+((c.objeto||'').length>90?'…':'')+'</td>'
    +'<td style="white-space:nowrap;font-weight:600">'+fmt(c.valor)+'</td><td style="white-space:nowrap">'+(c.vigencia_fim?fD(c.vigencia_fim):'-')+'</td></tr>'
  ).join(''):'<tr><td colspan="5" style="text-align:center;padding:20px;color:var(--text3)">'+(busca?'Nada encontrado':'Clique em "Carregar"')+'</td></tr>';
}
// --- Resumo do fornecedor: com contrato x compra direta ---
let resumoFornDoc='',resumoFornNome='';
async function verResumoForn(doc,nome,exercicio){
  resumoFornDoc=doc;resumoFornNome=nome||'';
  let ex=exercicio||document.getElementById('transp-semctr-exercicio').value||'2026';
  let body=document.getElementById('resumoFornBody');
  document.getElementById('modalResumoForn').style.display='flex';
  body.innerHTML='<div style="text-align:center;padding:30px;color:var(--text3)"><i class="fas fa-spinner fa-spin" style="font-size:1.6rem"></i><br>Somando empenhos e verificando modalidade de cada um...<br><span style="font-size:.8rem">'+(ex==='todos'?'Todos os anos — pode levar 1-2 minutos':'Exercício '+ex)+'</span></div>';
  let d=await api('GET','/api/transparencia/resumo-fornecedor?doc='+doc+'&exercicio='+ex).catch(()=>({error:'Falha na consulta'}));
  if(d&&d.error){body.innerHTML='<p style="color:var(--red)">'+d.error+'</p>';return;}
  let pc=d.pago?Math.round(d.pago_com_contrato/d.pago*100):0;
  let pd=d.pago?100-pc:0;
  body.innerHTML='<h4 style="margin:0 0 2px">'+(resumoFornNome||d.fornecedor||'')+'</h4>'
    +'<p style="color:var(--text3);font-size:.8rem;margin-bottom:10px">'+fmtCnpj(d.documento||'')+' · período: <b>'+(ex==='todos'?d.exercicios.join(', '):ex)+'</b> '
    +'<select onchange="NR.verResumoForn(\''+doc+'\',\''+(resumoFornNome||'').replace(/'/g,"\\'")+'\',this.value)" style="margin-left:8px;padding:4px 8px;background:var(--bg3);border:1px solid var(--border);border-radius:6px;color:var(--text);font-size:.8rem">'
    +'<option value="'+(ex==='todos'?new Date().getFullYear():ex)+'">'+(ex==='todos'?'Ver 1 ano...':'Exercício '+ex)+'</option><option value="todos"'+(ex==='todos'?' selected':'')+'>Todos (6 anos)</option></select></p>'
    // Cartões de totais
    +'<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px;margin-bottom:14px">'
    +'<div style="background:var(--bg3);border-radius:10px;padding:12px"><div style="font-size:.75rem;color:var(--text3)">TOTAL PAGO</div><div style="font-size:1.15rem;font-weight:700">'+fmt(d.pago)+'</div><div style="font-size:.72rem;color:var(--text3)">empenhado '+fmt(d.total)+'</div></div>'
    +'<div style="background:rgba(16,185,129,.10);border:1px solid var(--green);border-radius:10px;padding:12px"><div style="font-size:.75rem;color:var(--green)">COM LICITAÇÃO/CONTRATO</div><div style="font-size:1.15rem;font-weight:700;color:var(--green)">'+fmt(d.pago_com_contrato)+'</div><div style="font-size:.72rem;color:var(--text3)">'+pc+'% do pago</div></div>'
    +'<div style="background:rgba(245,158,11,.10);border:1px solid var(--amber);border-radius:10px;padding:12px"><div style="font-size:.75rem;color:var(--amber)">COMPRA DIRETA</div><div style="font-size:1.15rem;font-weight:700;color:var(--amber)">'+fmt(d.pago_compra_direta)+'</div><div style="font-size:.72rem;color:var(--text3)">'+pd+'% do pago</div></div>'
    +'</div>'
    // Barra visual
    +(d.pago?'<div style="height:10px;border-radius:5px;overflow:hidden;display:flex;margin-bottom:16px"><div style="width:'+pc+'%;background:var(--green)"></div><div style="width:'+pd+'%;background:var(--amber)"></div></div>':'')
    // Detalhe por ano
    +d.anos.map(a=>{
      if(a.erro)return '<div style="margin-bottom:10px;color:var(--red);font-size:.82rem">'+a.exercicio+': '+a.erro+'</div>';
      if(!a.qtd_empenhos)return d.anos.length>1?'<div style="margin-bottom:6px;color:var(--text3);font-size:.8rem">'+a.exercicio+': sem movimentação</div>':'';
      return '<div style="background:var(--bg3);border-radius:10px;padding:12px;margin-bottom:10px">'
        +'<div style="margin-bottom:8px"><b>'+a.exercicio+'</b> · '+a.qtd_empenhos+' empenho(s) · pago <b>'+fmt(a.pago)+'</b> <span style="color:var(--green)">('+fmt(a.pago_com_contrato)+' c/ contrato</span> · <span style="color:var(--amber)">'+fmt(a.pago_compra_direta)+' direta)</span></div>'
        +'<table class="data-table" style="font-size:.8rem"><thead><tr><th>Modalidade / Contrato</th><th style="text-align:right">Empenhos</th><th style="text-align:right">Empenhado</th><th style="text-align:right">Pago</th></tr></thead><tbody>'
        +a.grupos.map(g=>'<tr><td>'+(g.direta?'<i class="fas fa-hand-holding-dollar" style="color:var(--amber)" title="Compra direta / dispensa"></i> ':'<i class="fas fa-file-contract" style="color:var(--green)" title="Com licitação/contrato"></i> ')+g.titulo+'</td>'
          +'<td style="text-align:right">'+g.qtd+'</td><td style="text-align:right;white-space:nowrap">'+fmt(g.empenhado)+'</td><td style="text-align:right;white-space:nowrap;font-weight:600">'+fmt(g.pago)+'</td></tr>').join('')
        +'</tbody></table></div>';
    }).join('')
    +'<p style="margin-top:6px;font-size:.75rem;color:var(--text3)"><i class="fas fa-database"></i> Fonte: empenhos do portal de transparência da cidade. "Compra direta" = empenhos cuja modalidade é "Não se Aplica"/dispensa, sem licitação nem contrato informados.</p>';
}
function closeResumoForn(){document.getElementById('modalResumoForn').style.display='none';}

// --- Itens/produtos comprados de um fornecedor ---
async function verItensFornecedor(doc,nome){
  let body=document.getElementById('itensBody');
  body.innerHTML='<div style="text-align:center;padding:30px;color:var(--text3)"><i class="fas fa-spinner fa-spin" style="font-size:1.6rem"></i><br>Buscando produtos e comparando preços...<br><span style="font-size:.8rem">Pode levar até 1 minuto na primeira vez</span></div>';
  document.getElementById('modalItens').style.display='flex';
  // 1) Tenta os produtos com comparação de preço (fornecedor com contrato no PNCP)
  let p=await api('GET','/api/transparencia/produtos-fornecedor?doc='+doc+'&meses=24').catch(()=>null);
  if(p&&!p.error&&p.produtos&&p.produtos.length){renderProdutosFornecedor(p,nome);return;}
  // 2) Sem itens: cai para empenhos/descrição
  let d=await api('GET','/api/transparencia/itens-fornecedor?doc='+doc+'&meses=36');
  if(d&&d.error){body.innerHTML='<p style="color:var(--red)">'+d.error+'</p>';return;}
  if(d.aviso||!d.contratacoes||!d.contratacoes.length){
    let emps=d.empenhos||[];
    let totalEmp=emps.reduce((s,e)=>s+(e.valor||0),0);
    let totalPago=emps.reduce((s,e)=>s+(e.pago||0),0);
    // Contratos citados nos empenhos (contratos antigos, fora do PNCP)
    let ctrs=[...new Set(emps.map(e=>e.contrato).filter(Boolean))];
    let mods=[...new Set(emps.map(e=>e.modalidade).filter(Boolean))];
    body.innerHTML='<h4 style="margin:0 0 2px">'+(nome||d.fornecedor||'')+'</h4>'
      +'<p style="color:var(--text3);font-size:.8rem;margin-bottom:10px">'+fmtCnpj(d.documento||'')+(d.exercicio?' · exercício '+d.exercicio:'')+' · <b>'+emps.length+'</b> empenho(s) · empenhado <b>'+fmt(totalEmp)+'</b> · pago <b style="color:var(--green)">'+fmt(totalPago)+'</b></p>'
      +'<div style="background:rgba(245,158,11,.10);border:1px solid var(--amber);border-radius:8px;padding:12px;font-size:.84rem;margin-bottom:12px">'
      +'<i class="fas fa-circle-info" style="color:var(--amber)"></i> '+(d.aviso||'')
      +(ctrs.length?'<br><br><b>Contrato(s) citado(s) nos empenhos:</b> '+ctrs.join(', ')+(mods.length?' · <b>Modalidade:</b> '+mods.join(', '):'')+'<br><span style="color:var(--text3)">Contrato anterior ao PNCP (obrigatório desde 2023) — por isso não aparece na busca de contratos.</span>':'')
      +'</div>'
      +(emps.length?'<div style="overflow-x:auto"><table class="data-table" style="font-size:.8rem"><thead><tr><th>Empenho</th><th>Data</th><th>Secretaria</th><th>O que foi contratado</th><th style="text-align:right">Qtd</th><th style="text-align:right" title="Valor empenhado dividido pela quantidade encontrada no texto">Unitário</th><th style="text-align:right">Empenhado</th><th style="text-align:right">Pago</th></tr></thead><tbody>'
        +emps.map(e=>'<tr><td>'+e.numero+'</td><td style="white-space:nowrap">'+(e.data?fD(String(e.data).substring(0,10)):'-')+'</td>'
          +'<td style="font-size:11px;min-width:130px">'+(e.secretaria||'-').substring(0,32)+'</td>'
          +'<td style="min-width:260px" title="'+(e.descricao||'').replace(/"/g,'&quot;')+'">'+((e.descricao||e.despesa||'-').substring(0,110))+'…</td>'
          +'<td style="text-align:right;white-space:nowrap">'+(e.quantidade?e.quantidade.toLocaleString('pt-BR')+' '+(e.unidade||''):'<span style="color:var(--text3)">—</span>')+'</td>'
          +'<td style="text-align:right;white-space:nowrap;font-weight:600">'+(e.valor_unitario?fmt(e.valor_unitario):'<span style="color:var(--text3)">—</span>')+'</td>'
          +'<td style="text-align:right;white-space:nowrap">'+fmt(e.valor)+'</td><td style="text-align:right;white-space:nowrap;color:var(--green)">'+fmt(e.pago)+'</td></tr>').join('')
        +'</tbody></table></div>'
        +'<p style="margin-top:6px;font-size:.75rem;color:var(--text3)"><i class="fas fa-calculator"></i> <b>Unitário</b> = valor empenhado ÷ quantidade citada no texto do empenho. Aproximação — confira a descrição, o empenho pode cobrir mais de um item.</p>'
        :'<p style="color:var(--text3)">Nenhum empenho encontrado no exercício. Use o botão 🧾 de pagamentos.</p>')
      +'<p style="margin-top:8px;font-size:.75rem;color:var(--text3)"><i class="fas fa-database"></i> Empenhos do portal de transparência da cidade (LAI). A descrição é o texto oficial do empenho.</p>';
    return;
  }
  let totalGeral=0;
  d.contratacoes.forEach(c=>c.itens.forEach(i=>totalGeral+=i.valor_total||0));
  body.innerHTML='<h4 style="margin:0 0 2px">'+(nome||d.fornecedor)+'</h4>'
    +'<p style="color:var(--text3);font-size:.8rem;margin-bottom:12px">'+fmtCnpj(d.documento)+' · <b>'+d.qtd_contratos+'</b> contrato(s) · <b>'+d.total_itens+'</b> item(ns)'+(totalGeral?' · Total em itens: <b style="color:var(--green)">'+fmt(totalGeral)+'</b>':'')+'</p>'
    +d.contratacoes.map(c=>{
      let somaC=c.itens.reduce((s,i)=>s+(i.valor_total||0),0);
      return '<div style="background:var(--bg3);border-radius:10px;padding:12px;margin-bottom:10px">'
      +'<div style="margin-bottom:8px"><b>Contrato '+(c.contrato||'-')+'</b> · '+(c.assinatura?fD(c.assinatura):'-')+' · valor '+fmt(c.valor_contrato)
      +'<br><span style="font-size:.8rem;color:var(--text3)">'+(c.objeto||'').substring(0,140)+'</span></div>'
      +(c.sigiloso?'<p style="font-size:.8rem;color:var(--amber)"><i class="fas fa-lock"></i> Orçamento sigiloso — preços unitários não divulgados nesta contratação.</p>':'')
      +'<div style="overflow-x:auto"><table class="data-table" style="font-size:.8rem"><thead><tr><th>#</th><th>Descrição</th><th>Qtd</th><th>Unid.</th><th style="text-align:right">Preço Unit.</th><th style="text-align:right">Total</th></tr></thead><tbody>'
      +c.itens.map(i=>'<tr><td>'+i.numero+'</td><td title="'+(i.descricao||'').replace(/"/g,'&quot;')+'">'+(i.descricao||'').substring(0,70)+'</td>'
        +'<td>'+i.quantidade+'</td><td>'+i.unidade+'</td>'
        +'<td style="text-align:right'+(i.valor_unitario?';font-weight:600':';color:var(--text3)')+'">'+(i.valor_unitario?fmt(i.valor_unitario):'—')+'</td>'
        +'<td style="text-align:right">'+(i.valor_total?fmt(i.valor_total):'—')+'</td></tr>').join('')
      +'</tbody>'+(somaC?'<tfoot><tr style="font-weight:bold;background:var(--bg2)"><td colspan="5">TOTAL</td><td style="text-align:right">'+fmt(somaC)+'</td></tr></tfoot>':'')+'</table></div></div>';
    }).join('')
    +'<p style="margin-top:8px;font-size:.75rem;color:var(--text3)"><i class="fas fa-database"></i> Itens publicados no PNCP. Contratações antigas ou pagas por empenho direto podem não ter itens detalhados.</p>';
}
function renderProdutosFornecedor(p,nome){
  let body=document.getElementById('itensBody');
  let comRef=p.produtos.filter(x=>x.referencia);
  body.innerHTML='<h4 style="margin:0 0 2px">'+(nome||p.fornecedor||'')+'</h4>'
    +'<p style="color:var(--text3);font-size:.8rem;margin-bottom:10px">'+fmtCnpj(p.documento||'')+' · <b>'+p.qtd_contratos+'</b> contrato(s) · <b>'+p.total_produtos+'</b> produto(s) · total em itens <b style="color:var(--green)">'+fmt(p.valor_total_itens||0)+'</b></p>'
    +(p.qtd_sobrepreco?'<div style="background:rgba(239,68,68,.12);border:1px solid var(--red);border-radius:8px;padding:10px 14px;margin-bottom:12px;font-size:.85rem"><b style="color:var(--red)"><i class="fas fa-triangle-exclamation"></i> '+p.qtd_sobrepreco+' produto(s) com preço mais de 30% acima do praticado</b> em outras compras do município — vale conferir a especificação antes de concluir.</div>'
      :(comRef.length?'<div style="background:rgba(16,185,129,.10);border:1px solid var(--green);border-radius:8px;padding:10px 14px;margin-bottom:12px;font-size:.85rem"><i class="fas fa-circle-check" style="color:var(--green)"></i> Nenhum produto muito acima da média nas comparações possíveis.</div>':''))
    +((p.qtd_sem_preco||0)>0?'<div style="background:rgba(245,158,11,.10);border:1px solid var(--amber);border-radius:8px;padding:10px 14px;margin-bottom:12px;font-size:.85rem"><i class="fas fa-eye-slash" style="color:var(--amber)"></i> <b>'+p.qtd_sem_preco+' produto(s) sem preço</b>: o município não publicou no PNCP nem o valor estimado nem o resultado homologado desta licitação — é uma falha de transparência da prefeitura, não do sistema. O valor total pago ao fornecedor aparece nos <b>🧾 pagamentos</b> e no <b>📊 resumo</b>.</div>':'')
    +'<div style="overflow-x:auto"><table class="data-table" style="font-size:.8rem"><thead><tr><th>Produto</th><th>Qtd</th><th>Un.</th><th style="text-align:right">Preço pago</th><th style="text-align:right" title="Preço mediano do mesmo produto em outras compras do município">Média município</th><th style="text-align:right">Diferença</th><th style="text-align:right">Total</th></tr></thead><tbody>'
    +p.produtos.map(x=>{
      let r=x.referencia;
      let difCell='<td style="text-align:right;color:var(--text3)">—</td>';
      let refCell='<td style="text-align:right;color:var(--text3)">sem comparação</td>';
      if(r){
        let cor=r.variacao>30?'var(--red)':(r.variacao>10?'var(--amber)':(r.variacao<-10?'var(--green)':'var(--text2)'));
        refCell='<td style="text-align:right;white-space:nowrap" title="'+r.amostras+' outra(s) compra(s): de '+fmt(r.min)+' a '+fmt(r.max)+'">'+fmt(r.mediana)+' <span style="color:var(--text3);font-size:10px">('+r.amostras+')</span></td>';
        difCell='<td style="text-align:right;white-space:nowrap;color:'+cor+';font-weight:bold">'+(r.variacao>0?'+':'')+r.variacao.toFixed(0)+'%</td>';
      }
      return '<tr'+(x.sobrepreco?' style="background:rgba(239,68,68,.07)"':'')+'>'
        +'<td style="min-width:250px" title="'+(x.descricao||'').replace(/"/g,'&quot;')+'">'+(x.sobrepreco?'<i class="fas fa-triangle-exclamation" style="color:var(--red)"></i> ':'')+(x.descricao||'').substring(0,70)+'</td>'
        +'<td style="white-space:nowrap">'+x.quantidade+'</td><td style="white-space:nowrap">'+x.unidade+'</td>'
        +'<td style="text-align:right;font-weight:600;white-space:nowrap">'+(x.valor_unitario?fmt(x.valor_unitario):'—')+'</td>'
        +refCell+difCell
        +'<td style="text-align:right;white-space:nowrap">'+(x.valor_total?fmt(x.valor_total):'—')+'</td></tr>';
    }).join('')
    +'</tbody></table></div>'
    +'<p style="margin-top:10px;font-size:.75rem;color:var(--text3)"><i class="fas fa-circle-info"></i> A "média município" é a <b>mediana do mesmo produto em outras contratações</b> da cidade. Produtos com nome parecido podem ter especificação diferente (litragem, potência, marca) — <b>confira antes de concluir que houve sobrepreço</b>.</p>';
}
function closeItens(){document.getElementById('modalItens').style.display='none';}

// --- Comparador de preços por produto ---
async function compararPrecos(){
  let termo=(document.getElementById('preco-termo').value||'').trim();
  if(termo.length<3){toast('Digite ao menos 3 letras do produto','error');return;}
  let meses=document.getElementById('preco-meses').value;
  document.getElementById('preco-resumo').innerHTML='<i class="fas fa-spinner fa-spin"></i> varrendo contratações...';
  document.getElementById('precosGrid').innerHTML='<tr><td colspan="8" style="text-align:center;padding:20px;color:var(--text3)"><i class="fas fa-spinner fa-spin"></i> Buscando... pode levar até 1 minuto</td></tr>';
  try{
    let d=await api('GET','/api/transparencia/comparar-precos?termo='+encodeURIComponent(termo)+'&meses='+meses);
    if(d&&d.error){toast('Erro: '+d.error,'error');document.getElementById('preco-resumo').textContent='';return;}
    if(!d.total){
      document.getElementById('preco-resumo').textContent='';
      document.getElementById('precosGrid').innerHTML='<tr><td colspan="8" style="text-align:center;padding:20px;color:var(--text3)">Nenhum item encontrado com "'+termo+'". Tente uma palavra mais genérica (ex: "refeição" em vez de "marmitex").</td></tr>';
      return;
    }
    document.getElementById('preco-resumo').innerHTML='<b>'+d.total+'</b> item(ns) · menor <b style="color:var(--green)">'+fmt(d.preco_min)+'</b> · mediana <b>'+fmt(d.preco_mediana)+'</b> · maior <b style="color:var(--red)">'+fmt(d.preco_max)+'</b>';
    document.getElementById('precosGrid').innerHTML=d.itens.map(i=>{
      let cor=i.variacao>30?'var(--red)':(i.variacao>10?'var(--amber)':(i.variacao<-10?'var(--green)':'var(--text2)'));
      let sinal=i.variacao>0?'+':'';
      return '<tr'+(i.acima_media?' style="background:rgba(239,68,68,.06)"':'')+'>'
        +'<td title="'+(i.descricao||'').replace(/"/g,'&quot;')+'">'+(i.acima_media?'<i class="fas fa-triangle-exclamation" style="color:var(--red)" title="Bem acima da média"></i> ':'')+(i.descricao||'').substring(0,60)+'</td>'
        +'<td>'+(i.fornecedor||'').substring(0,32)+'</td><td>'+i.quantidade+'</td><td>'+i.unidade+'</td>'
        +'<td style="font-weight:600">'+fmt(i.valor_unitario)+'</td>'
        +'<td style="color:'+cor+';font-weight:bold">'+sinal+i.variacao.toFixed(0)+'%</td>'
        +'<td>'+(i.valor_total?fmt(i.valor_total):'—')+'</td><td style="white-space:nowrap">'+(i.data?fD(i.data):'-')+'</td></tr>';
    }).join('');
  }catch(e){toast('Erro ao comparar','error');document.getElementById('preco-resumo').textContent='';}
}

// --- Limite legal de dispensa (Lei 14.133/2021 art. 75) ---
let DISPENSAS={};
function aplicarDispensas(d){
  DISPENSAS=d;
  document.getElementById('disp-limites').innerHTML='<i class="fas fa-circle-info"></i> Limites de <b>'+d.exercicio+'</b> ('+d.decreto+'): Compras/Serviços <b>'+fmt(d.limite_compras)+'</b> · Obras/Engenharia <b>'+fmt(d.limite_engenharia)+'</b>';
  document.getElementById('disp-resumo').innerHTML='<b style="color:var(--red)">'+d.qtd_criticos+'</b> crítico(s) · pago '+fmt(d.valor_critico)+' · <b style="color:var(--red)">'+fmt(d.excedente_total||0)+' acima do teto</b> · de '+d.qtd_grupos+' grupos';
  let b=document.getElementById('disp-badge');
  if(b){if(d.qtd_criticos){b.textContent=d.qtd_criticos;b.style.display='inline';}else b.style.display='none';}
  renderDispensas();
}
async function carregarDispensas(){
  let ex=document.getElementById('disp-exercicio').value;
  document.getElementById('disp-resumo').innerHTML='<i class="fas fa-spinner fa-spin"></i> analisando...';
  try{
    let d=await api('GET','/api/transparencia/dispensas?exercicio='+ex+'&meses=36');
    if(d&&d.error){toast('Erro: '+d.error,'error');document.getElementById('disp-resumo').textContent='';return;}
    transpCacheSave('dispensas',d);
    aplicarDispensas(d);
  }catch(e){toast('Erro ao analisar','error');document.getElementById('disp-resumo').textContent='';}
}
function renderDispensas(){
  let gs=DISPENSAS.grupos||[];
  let filtro=document.getElementById('disp-filtro').value;
  let busca=(document.getElementById('disp-busca').value||'').trim();
  let nb=s=>(s||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase();
  let lista=gs;
  if(filtro==='criticos')lista=lista.filter(g=>g.alerta==='alto');
  else if(filtro==='acima')lista=lista.filter(g=>g.excedeu);
  else if(filtro==='perto')lista=lista.filter(g=>g.percentual>=80);
  if(busca){
    let soNum=busca.replace(/\D/g,'');
    let termos=nb(busca).split(/\s+/).filter(Boolean);
    lista=lista.filter(g=>(soNum.length>=3&&g.documento.includes(soNum))||termos.every(t=>nb(g.fornecedor+' '+g.ramo).includes(t)));
  }
  document.getElementById('dispensasGrid').innerHTML=lista.length?lista.map((g,i)=>{
    let cor=g.alerta==='alto'?'var(--red)':(g.alerta==='medio'?'var(--amber)':(g.alerta==='baixo'?'var(--blue)':'var(--text2)'));
    let icone=g.alerta==='alto'?'<i class="fas fa-triangle-exclamation" style="color:var(--red)" title="Passou do teto legal e não tem contrato publicado — verificar"></i> ':'';
    return '<tr'+(g.alerta==='alto'?' style="background:rgba(239,68,68,.07)"':'')+'><td>'+(i+1)+'</td>'
      +'<td>'+icone+'<b>'+g.fornecedor+'</b></td><td style="font-size:11px">'+(g.documento?fmtCnpj(g.documento):'-')+'</td>'
      +'<td>'+g.ramo+'</td><td style="font-weight:600">'+fmt(g.total)+'</td>'
      +'<td style="color:var(--text3)" title="'+g.tipo_limite+'">'+fmt(g.limite)+'</td>'
      +'<td style="font-weight:bold;color:'+(g.excedente>0?'var(--red)':'var(--text3)')+'">'+(g.excedente>0?'+'+fmt(g.excedente):'—')+'</td>'
      +'<td style="color:'+(g.margem>0?'var(--green)':'var(--text3)')+'">'+(g.margem>0?fmt(g.margem):'—')+'</td>'
      +'<td style="color:'+cor+';font-weight:bold">'+g.percentual.toFixed(0)+'%</td>'
      +'<td>'+g.qtd_pagamentos+(g.qtd_empenhos>1?' <span style="color:var(--text3);font-size:10px">('+g.qtd_empenhos+' emp)</span>':'')+'</td>'
      +'<td>'+(g.tem_contrato?'<span style="color:var(--green)" title="Tem contrato publicado no PNCP"><i class="fas fa-check-circle"></i> Sim</span>':'<span style="color:var(--red)"><i class="fas fa-xmark"></i> Não</span>')+'</td>'
      +'<td style="white-space:nowrap"><button class="btn btn-sm" style="background:var(--amber);color:#000" onclick="NR.verPagamentosDisp(\''+g.documento+'\',\''+(g.fornecedor||'').replace(/'/g,"\\'")+'\')" title="Ver pagamentos"><i class="fas fa-receipt"></i></button> '
      +'<button class="btn btn-sm" style="background:var(--green);color:#fff" onclick="NR.verItensFornecedor(\''+g.documento+'\',\''+(g.fornecedor||'').replace(/'/g,"\\'")+'\')" title="Ver produtos/itens comprados"><i class="fas fa-boxes-stacked"></i></button> '
      +(g.documento&&g.documento.length===14?'<button class="btn btn-sm" style="background:var(--blue);color:#fff" onclick="NR.consultarCnpj(\''+g.documento+'\')" title="Dados e sócios"><i class="fas fa-building"></i></button>':'')+'</td></tr>';
  }).join(''):'<tr><td colspan="12" style="text-align:center;padding:20px;color:var(--text3)">'+(gs.length?'Nada encontrado com esse filtro':'Clique em "Analisar"')+'</td></tr>';
}
function verPagamentosDisp(doc,nome){
  let sel=document.getElementById('transp-semctr-exercicio');
  if(sel)sel.value=document.getElementById('disp-exercicio').value;
  verPagamentos(doc,nome);
}

// --- Sem contrato publicado (cruzamento pagamentos x PNCP) ---
let SEM_CONTRATO=[];
function aplicarSemContrato(d){
  SEM_CONTRATO=d.fornecedores||[];
  document.getElementById('semctr-resumo').innerHTML='<b style="color:var(--amber)">'+fmt(d.valor_descoberto||0)+'</b> descoberto em <b>'+d.qtd_descoberto+'</b> fornecedores ('+d.qtd_sem_contrato+' sem contrato algum) · de '+d.qtd_fornecedores_pagos+' pagos'
    +(d.qtd_acima_limite?' · <b style="color:var(--red)">'+d.qtd_acima_limite+' acima do limite de dispensa</b>':'')
    +'<br><span style="font-size:.78rem">Limite dispensa '+(d.exercicio||'')+': <b>'+fmt(d.limite_compras||0)+'</b> ('+(d.decreto||'')+')</span>';
  let b=document.getElementById('semctr-badge');
  if(b){if(d.qtd_descoberto){b.textContent=d.qtd_descoberto;b.style.display='inline';}else b.style.display='none';}
  renderSemContrato();
}
async function carregarSemContrato(){
  let ex=document.getElementById('transp-semctr-exercicio').value;
  document.getElementById('semctr-resumo').innerHTML='<i class="fas fa-spinner fa-spin"></i> cruzando dados...';
  try{
    let d=await api('GET','/api/transparencia/sem-contrato?exercicio='+ex+'&meses=36');
    if(d&&d.error){toast('Erro: '+d.error,'error');document.getElementById('semctr-resumo').textContent='';return;}
    transpCacheSave('semctr',d);
    aplicarSemContrato(d);
  }catch(e){toast('Erro ao analisar','error');document.getElementById('semctr-resumo').textContent='';}
}
function renderSemContrato(){
  let busca=(document.getElementById('transp-busca-semctr').value||'').trim();
  let filtro=(document.getElementById('transp-semctr-filtro')||{}).value||'todos';
  let nb=s=>(s||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase();
  let lista=SEM_CONTRATO;
  if(filtro==='sem')lista=lista.filter(f=>!f.tem_contrato);
  else if(filtro==='acima-ctr')lista=lista.filter(f=>f.tem_contrato&&(f.descoberto||0)>0);
  else if(filtro==='acima-lim')lista=lista.filter(f=>(f.excedente||0)>0);
  if(busca){
    let soNum=busca.replace(/\D/g,'');
    let termos=nb(busca).split(/\s+/).filter(Boolean);
    lista=lista.filter(f=>(soNum.length>=3&&f.documento.includes(soNum))||termos.every(t=>nb(f.nome).includes(t)));
  }
  document.getElementById('semContratoGrid').innerHTML=lista.length?lista.map((f,i)=>{
    let acima=(f.excedente||0)>0;
    let ctrCell;
    if(!f.tem_contrato)ctrCell='<span style="color:var(--red)"><i class="fas fa-xmark"></i> nenhum</span>';
    else{
      ctrCell=(f.valor_contratado?fmt(f.valor_contratado):'')+
        (f.contratos_sem_valor?' <span style="color:var(--amber);font-size:10px" title="'+f.contratos_sem_valor+' contrato(s) sem valor publicado (registro de preços/credenciamento) — cobertura real desconhecida">+'+f.contratos_sem_valor+' s/ valor ⓘ</span>':'');
      ctrCell='<span title="'+f.qtd_contratos+' contrato(s) no PNCP">'+(ctrCell||'—')+'</span>';
    }
    return '<tr'+(acima?' style="background:rgba(239,68,68,.06)"':'')+'><td>'+(i+1)+'</td>'
    +'<td>'+(acima?'<i class="fas fa-triangle-exclamation" style="color:var(--red)" title="Dinheiro descoberto acima do limite de dispensa"></i> ':'')+'<b>'+f.nome+'</b></td>'
    +'<td style="font-size:11px">'+(f.documento?fmtCnpj(f.documento):'-')+'</td>'
    +'<td style="font-weight:600;color:var(--green);white-space:nowrap">'+fmt(f.pago)+'</td><td style="color:var(--amber);white-space:nowrap">'+fmt(f.a_pagar)+'</td>'
    +'<td style="white-space:nowrap">'+ctrCell+'</td>'
    +'<td style="font-weight:bold;color:var(--amber);white-space:nowrap">'+((f.descoberto||0)>0?fmt(f.descoberto):'—')+'</td>'
    +'<td style="color:var(--text3);white-space:nowrap">'+fmt(f.limite||0)+'</td>'
    +'<td style="font-weight:bold;white-space:nowrap;color:'+(acima?'var(--red)':'var(--text3)')+'">'+(acima?'+'+fmt(f.excedente):'—')+'</td>'
    +'<td style="white-space:nowrap;color:'+((f.margem||0)>0?'var(--green)':'var(--text3)')+'">'+((f.margem||0)>0?fmt(f.margem):'—')+'</td>'
    +'<td>'+f.empenhos+'</td>'
    +'<td style="white-space:nowrap"><button class="btn btn-sm" style="background:#a78bfa;color:#000" onclick="NR.verResumoForn(\''+f.documento+'\',\''+(f.nome||'').replace(/'/g,"\\'")+'\')" title="Resumo: com contrato x compra direta"><i class="fas fa-chart-pie"></i></button> '
    +'<button class="btn btn-sm" style="background:var(--amber);color:#000" onclick="NR.verPagamentos(\''+f.documento+'\',\''+(f.nome||'').replace(/'/g,"\\'")+'\')" title="Ver pagamentos detalhados"><i class="fas fa-receipt"></i></button> '
    +'<button class="btn btn-sm" style="background:var(--green);color:#fff" onclick="NR.verItensFornecedor(\''+f.documento+'\',\''+(f.nome||'').replace(/'/g,"\\'")+'\')" title="Ver produtos/itens comprados"><i class="fas fa-boxes-stacked"></i></button> '
    +(f.documento&&f.documento.length===14?'<button class="btn btn-sm" style="background:var(--blue);color:#fff" onclick="NR.consultarCnpj(\''+f.documento+'\')" title="Ver dados e sócios"><i class="fas fa-building"></i></button>':'')+'</td></tr>';
  }).join(''):'<tr><td colspan="12" style="text-align:center;padding:20px;color:var(--text3)">'+(busca||filtro!=='todos'?'Nada encontrado com esse filtro':'Clique em "Analisar"')+'</td></tr>';
}
async function verPagamentos(doc,nome){
  let body=document.getElementById('pagamentosBody');
  body.innerHTML='<div style="text-align:center;padding:30px;color:var(--text3)"><i class="fas fa-spinner fa-spin" style="font-size:1.6rem"></i><br>Buscando pagamentos...</div>';
  document.getElementById('modalPagamentos').style.display='flex';
  let ex=document.getElementById('transp-semctr-exercicio').value;
  let d=await api('GET','/api/transparencia/pagamentos?exercicio='+ex+'&doc='+doc);
  if(d&&d.error){body.innerHTML='<p style="color:var(--red)">'+d.error+'</p>';return;}
  let ps=d.pagamentos||[];
  let tot=ps.reduce((s,p)=>s+p.valor,0);
  body.innerHTML='<h4 style="margin:0 0 2px">'+nome+'</h4><p style="color:var(--text3);font-size:.8rem;margin-bottom:12px">'+fmtCnpj(doc)+' · exercício '+(d.exercicio||'')+' · <b>'+ps.length+'</b> pagamento(s) · Total <b style="color:var(--green)">'+fmt(tot)+'</b></p>'
    +(ps.length?'<div style="overflow-x:auto"><table class="data-table" style="font-size:.8rem"><thead><tr><th>Pagamento</th><th>Empenho</th><th>NF</th><th>Despesa</th><th>Fonte</th><th style="text-align:right">Valor</th></tr></thead><tbody>'
      +ps.map(p=>'<tr><td style="white-space:nowrap">'+(p.data_pagamento||'-')+'</td><td>'+(p.empenho||'-')+'/'+(p.ano_empenho||'')+'</td><td>'+(p.nota_fiscal||'-')+'</td>'
        +'<td style="font-size:11px" title="'+(p.despesa||'').replace(/"/g,'&quot;')+'">'+(p.despesa||'-').substring(0,45)+'</td><td style="font-size:11px">'+(p.fonte||'-').substring(0,28)+'</td>'
        +'<td style="text-align:right;font-weight:600">'+fmt(p.valor)+'</td></tr>').join('')+'</tbody></table></div>'
      :'<p style="color:var(--text3)">Nenhum pagamento detalhado neste exercício.</p>')
    +'<p style="margin-top:10px;font-size:.75rem;color:var(--text3)"><i class="fas fa-database"></i> Dados públicos do portal de transparência (LAI).</p>';
}
function closePagamentos(){document.getElementById('modalPagamentos').style.display='none';}

function aplicarServidores(d){
  TRANSP_SERV=d.servidores||[];
  document.getElementById('transp-servidores').textContent=d.total||TRANSP_SERV.length;
  renderTranspServidores();
}
async function carregarServidores(){
  toast('Buscando servidores no portal da cidade...','info');
  try{
    let d=await api('GET','/api/transparencia/servidores?top=1000');
    if(d&&d.error){toast('Erro: '+d.error,'error');return;}
    transpCacheSave('servidores',d);
    aplicarServidores(d);
    toast(TRANSP_SERV.length+' servidor(es) carregado(s)');
  }catch(e){toast('Erro ao carregar servidores','error');}
}
function renderTranspServidores(){
  let busca=(document.getElementById('transp-busca-servidor').value||'').trim();
  let nb=s=>(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  let lista=TRANSP_SERV;
  if(busca){
    let p=nb(busca).split(/\s+/).filter(Boolean);
    let soNum=busca.replace(/\D/g,'');
    lista=lista.filter(s=>{
      if(soNum.length>=2&&String(s.matricula||'').includes(soNum))return true;
      let alvo=nb(s.nome+' '+s.funcao+' '+s.lotacao+' '+s.regime+' '+s.situacao+' '+s.matricula);
      return p.every(x=>alvo.includes(x));
    });
  }
  let cnt=document.getElementById('transp-serv-count');
  if(cnt)cnt.textContent=TRANSP_SERV.length?(lista.length+' de '+TRANSP_SERV.length):'';
  document.getElementById('transpServidoresGrid').innerHTML=lista.length?lista.slice(0,400).map(s=>
    '<tr><td><b>'+s.nome+'</b></td><td>'+s.matricula+'</td><td>'+(s.funcao||'-')+'</td><td style="font-size:11px">'+(s.lotacao||'-')+'</td><td>'+(s.regime||'-')+'</td><td style="white-space:nowrap">'+(s.admissao||'-')+'</td>'
    +'<td>'+(/ativo/i.test(s.situacao)?'<span style="color:var(--green)">'+s.situacao+'</span>':'<span style="color:var(--text3)">'+(s.situacao||'-')+'</span>')+'</td>'
    +'<td><button class="btn btn-sm" style="background:var(--green);color:#fff" onclick="NR.verFichaServidor('+s.matricula+',\''+(s.nome||'').replace(/'/g,"\\'")+'\')" title="Ver ficha financeira (salários)"><i class="fas fa-file-invoice-dollar"></i></button></td></tr>'
  ).join(''):'<tr><td colspan="8" style="text-align:center;padding:20px;color:var(--text3)">'+(busca?'Nada encontrado':'Clique em "Carregar Servidores"')+'</td></tr>';
}
async function verFichaServidor(matricula,nome){
  let body=document.getElementById('fichaServidorBody');
  body.innerHTML='<div style="text-align:center;padding:30px;color:var(--text3)"><i class="fas fa-spinner fa-spin" style="font-size:1.6rem"></i><br>Buscando ficha no portal...</div>';
  document.getElementById('modalFichaServidor').style.display='flex';
  let d=await api('GET','/api/transparencia/servidor/'+matricula);
  if(d&&d.error){body.innerHTML='<p style="color:var(--red)">'+d.error+'</p>';return;}
  let comps=d.competencias||[];
  let totLiq=comps.reduce((s,c)=>s+c.liquido,0);
  body.innerHTML='<h4 style="margin:0 0 2px">'+nome+'</h4><p style="color:var(--text3);font-size:.8rem;margin-bottom:14px">Matrícula '+matricula+' · exercício '+(d.exercicio||'')+' · <b>'+comps.length+'</b> competência(s) · Total líquido no ano: <b style="color:var(--green)">'+fmt(totLiq)+'</b></p>'
    +(comps.length?comps.map(c=>{
      let vp=(c.verbas_proventos||[]),vd=(c.verbas_descontos||[]);
      return '<div style="background:var(--bg3);border-radius:8px;padding:12px;margin-bottom:8px">'
        +'<div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:6px"><b>'+c.competencia+' — '+c.tipo_folha+'</b><span>Base: '+fmt(c.salario_base)+' · Líquido: <b style="color:var(--green)">'+fmt(c.liquido)+'</b></span></div>'
        +'<div style="font-size:.8rem;color:var(--text3);margin-top:4px">Proventos '+fmt(c.proventos)+' − Descontos '+fmt(c.descontos)+'</div>'
        +((vp.length||vd.length)?'<details style="margin-top:6px;font-size:.8rem"><summary style="cursor:pointer;color:var(--text2)">Verbas ('+vp.length+' prov / '+vd.length+' desc)</summary><div style="margin-top:4px">'
          +vp.map(v=>'<div style="display:flex;justify-content:space-between"><span>'+(v.descricao_verba||v.descricao||'')+'</span><span style="color:var(--green)">'+fmt(v.valor)+'</span></div>').join('')
          +vd.map(v=>'<div style="display:flex;justify-content:space-between"><span>'+(v.descricao_verba||v.descricao||'')+'</span><span style="color:var(--red)">−'+fmt(v.valor)+'</span></div>').join('')
          +'</div></details>':'')
        +'</div>';
    }).join(''):'<p style="color:var(--text3)">Sem competências no exercício.</p>')
    +'<p style="margin-top:10px;font-size:.75rem;color:var(--text3)"><i class="fas fa-database"></i> Dados públicos do portal de transparência do município (LAI).</p>';
}
function closeFichaServidor(){document.getElementById('modalFichaServidor').style.display='none';}
function aplicarCargos(d){
  TRANSP_CARGOS=d.cargos||[];
  document.getElementById('transpCargosGrid').innerHTML=TRANSP_CARGOS.length?TRANSP_CARGOS.map(c=>
    '<tr><td><b>'+(c.funcao||'-')+'</b></td><td>'+(c.nivel||'-')+'</td><td style="font-size:11px">'+(c.grupo||'-')+'</td><td>'+(c.vagas_criadas!=null?c.vagas_criadas:'-')+'</td><td>'+(c.vagas_ocupadas!=null?c.vagas_ocupadas:'-')+'</td></tr>'
  ).join(''):'<tr><td colspan="5" style="text-align:center;padding:20px;color:var(--text3)">Nenhum cargo retornado</td></tr>';
}
async function carregarCargos(){
  toast('Buscando cargos...','info');
  let d=await api('GET','/api/transparencia/cargos');
  if(d&&d.error){toast('Erro: '+d.error,'error');return;}
  transpCacheSave('cargos',d);
  aplicarCargos(d);
  toast(TRANSP_CARGOS.length+' cargo(s) carregado(s)');
}

// Consulta pública de CNPJ (dados + sócios)
async function consultarCnpj(cnpjRaw){
  let cnpj=(cnpjRaw||'').replace(/\D/g,'');
  if(cnpj.length!==14){toast('Digite um CNPJ com 14 dígitos','error');return;}
  let body=document.getElementById('cnpjBody');
  body.innerHTML='<div style="text-align:center;padding:30px;color:var(--text3)"><i class="fas fa-spinner fa-spin" style="font-size:1.6rem"></i><br>Consultando a Receita Federal...</div>';
  document.getElementById('modalCnpj').style.display='flex';
  let d=await api('GET','/api/cnpj/'+cnpj);
  if(d&&d.error){body.innerHTML='<p style="color:var(--red);padding:12px 0"><i class="fas fa-exclamation-triangle"></i> '+d.error+'</p>';return;}
  let capital=d.capital_social?('R$ '+d.capital_social.toLocaleString('pt-BR',{minimumFractionDigits:2})):'-';
  let sitCor=/ativa/i.test(d.situacao||'')?'var(--green)':'var(--red)';
  let campos=[
    ['CNPJ',fmtCnpj(d.cnpj)],
    ['Nome Fantasia',d.nome_fantasia||'-'],
    ['Situação','<span style="color:'+sitCor+'">'+(d.situacao||'-')+'</span>'],
    ['Abertura',d.data_abertura?fD(d.data_abertura):'-'],
    ['Capital Social','<b>'+capital+'</b>'],
    ['Natureza Jurídica',d.natureza_juridica||'-'],
    ['Porte',d.porte||'-'],
    ['Simples Nacional',d.simples||'-'],
    ['Atividade (CNAE)',d.cnae||'-'],
    ['Endereço',d.endereco||'-'],
    ['Telefone',d.telefone||'-'],
    ['E-mail',d.email||'-']
  ];
  let socios=(d.socios||[]);
  body.innerHTML='<h4 style="margin:0 0 4px">'+(d.razao_social||'-')+'</h4>'
    +'<p style="color:var(--text3);font-size:.78rem;margin-bottom:14px"><i class="fas fa-database"></i> Fonte: '+(d.fonte||'dados públicos')+'</p>'
    +'<div style="display:grid;grid-template-columns:auto 1fr;gap:6px 14px;font-size:.85rem;margin-bottom:16px">'
    +campos.map(c=>'<div style="color:var(--text3)">'+c[0]+'</div><div>'+c[1]+'</div>').join('')+'</div>'
    +'<div style="background:var(--bg3);border-radius:10px;padding:14px">'
    +'<b><i class="fas fa-users" style="color:var(--amber)"></i> Quadro de Sócios ('+socios.length+')</b>'
    +(socios.length?'<div style="margin-top:8px">'+socios.map(s=>'<div style="display:flex;justify-content:space-between;gap:10px;padding:4px 0;border-bottom:1px solid var(--border);font-size:.85rem"><span><b>'+s.nome+'</b></span><span style="color:var(--text3);text-align:right">'+s.qualificacao+(s.entrada?' · desde '+fD(s.entrada):'')+'</span></div>').join('')+'</div>'
      :'<p style="margin-top:6px;color:var(--text3);font-size:.82rem">Sem sócios listados na base pública (comum em MEI, empresa individual ou sociedade de advogados — que registra os sócios na OAB).</p>')
    +'</div>'
    +'<p style="margin-top:12px;font-size:.75rem;color:var(--text3)"><i class="fas fa-info-circle"></i> Dados públicos da Receita Federal. Use para conferência — a conclusão é sempre sua.</p>';
}
function closeCnpj(){document.getElementById('modalCnpj').style.display='none';}
function openCadForn(){
  ['razao','fantasia','cnpj','telefone','email','responsavel','ie','endereco','municipio','uf','cep','obs'].forEach(k=>document.getElementById('cf-'+k).value='');
  delete document.getElementById('modalCadForn').dataset.editId;
  document.getElementById('cadFornTitulo').innerHTML='<i class="fas fa-address-book"></i> Cadastrar Fornecedor';
  document.getElementById('modalCadForn').style.display='flex';
}
function closeCadForn(){document.getElementById('modalCadForn').style.display='none';}
function editFornCad(id){
  let f=fornecedoresCad.find(x=>x.id===id);if(!f)return;
  document.getElementById('cf-razao').value=f.razao||'';
  document.getElementById('cf-fantasia').value=f.fantasia||'';
  document.getElementById('cf-cnpj').value=f.cnpj||'';
  document.getElementById('cf-telefone').value=f.telefone||'';
  document.getElementById('cf-email').value=f.email||'';
  document.getElementById('cf-responsavel').value=f.responsavel||'';
  document.getElementById('cf-ie').value=f.ie||'';
  document.getElementById('cf-endereco').value=f.endereco||'';
  document.getElementById('cf-municipio').value=f.municipio||'';
  document.getElementById('cf-uf').value=f.uf||'';
  document.getElementById('cf-cep').value=f.cep||'';
  document.getElementById('cf-obs').value=f.observacao||'';
  document.getElementById('modalCadForn').dataset.editId=id;
  document.getElementById('cadFornTitulo').innerHTML='<i class="fas fa-edit"></i> Editar Fornecedor';
  document.getElementById('modalCadForn').style.display='flex';
}
async function salvarCadForn(){
  let dados={
    razao:document.getElementById('cf-razao').value.trim(),
    fantasia:document.getElementById('cf-fantasia').value.trim(),
    cnpj:document.getElementById('cf-cnpj').value.trim(),
    telefone:document.getElementById('cf-telefone').value.trim(),
    email:document.getElementById('cf-email').value.trim(),
    responsavel:document.getElementById('cf-responsavel').value.trim(),
    ie:document.getElementById('cf-ie').value.trim(),
    endereco:document.getElementById('cf-endereco').value.trim(),
    municipio:document.getElementById('cf-municipio').value.trim(),
    uf:document.getElementById('cf-uf').value.trim().toUpperCase(),
    cep:document.getElementById('cf-cep').value.trim(),
    observacao:document.getElementById('cf-obs').value.trim()
  };
  if(!dados.razao){toast('Razão social obrigatória','error');return;}
  let editId=document.getElementById('modalCadForn').dataset.editId;
  if(editId)await api('PUT','/api/fornecedores-cad/'+editId,dados);
  else await api('POST','/api/fornecedores-cad',dados);
  toast(editId?'Fornecedor atualizado!':'Fornecedor cadastrado!');
  closeCadForn();renderFornecedoresCad();
}
async function delFornCad(id){
  if(!confirm('Excluir este fornecedor do cadastro?'))return;
  await api('DELETE','/api/fornecedores-cad/'+id);toast('Excluído!');renderFornecedoresCad();
}

// === ALERTAS DASHBOARD ===
async function renderAlertas(){
  let boxes=[document.getElementById('dashAlertas'),document.getElementById('dashAlertasGeral')].filter(Boolean);
  if(!boxes.length)return;
  try{
    let a=await api('GET','/api/alertas');
    let cards=[];
    if(a.notasNovas)cards.push('<div onclick="document.getElementById(\'nav-notas-nfe\').click()" style="cursor:pointer;flex:1;min-width:220px;background:rgba(59,130,246,.12);border:1px solid var(--blue);border-radius:10px;padding:12px 16px;display:flex;align-items:center;gap:12px"><i class="fas fa-file-download" style="font-size:1.4rem;color:var(--blue)"></i><div><b style="font-size:1.1rem">'+a.notasNovas+'</b> nota(s) fiscal(is) aguardando aprovação</div></div>');
    if(a.licitacoesNovas)cards.push('<div onclick="document.getElementById(\'nav-licitacoes\').click()" style="cursor:pointer;flex:1;min-width:220px;background:rgba(16,185,129,.12);border:1px solid var(--green);border-radius:10px;padding:12px 16px;display:flex;align-items:center;gap:12px"><i class="fas fa-gavel" style="font-size:1.4rem;color:var(--green)"></i><div><b style="font-size:1.1rem">'+a.licitacoesNovas+'</b> licitação(ões) nova(s) nas cidades monitoradas</div></div>');
    if(a.boletosHoje.length){
      let tot=a.boletosHoje.reduce((s,c)=>s+(c.valor||0),0);
      cards.push('<div onclick="document.getElementById(\'nav-contas-pagar\').click()" style="cursor:pointer;flex:1;min-width:220px;background:rgba(239,68,68,.12);border:1px solid var(--red);border-radius:10px;padding:12px 16px;display:flex;align-items:center;gap:12px"><i class="fas fa-exclamation-circle" style="font-size:1.4rem;color:var(--red)"></i><div><b style="font-size:1.1rem">'+a.boletosHoje.length+'</b> boleto(s) vencendo <b>HOJE</b> — '+fmt(tot)+'</div></div>');
    }
    if(a.boletosAmanha.length){
      let tot=a.boletosAmanha.reduce((s,c)=>s+(c.valor||0),0);
      cards.push('<div onclick="document.getElementById(\'nav-contas-pagar\').click()" style="cursor:pointer;flex:1;min-width:220px;background:rgba(245,158,11,.12);border:1px solid var(--amber);border-radius:10px;padding:12px 16px;display:flex;align-items:center;gap:12px"><i class="fas fa-clock" style="font-size:1.4rem;color:var(--amber)"></i><div><b style="font-size:1.1rem">'+a.boletosAmanha.length+'</b> boleto(s) vencendo amanhã — '+fmt(tot)+'</div></div>');
    }
    let html=cards.length?'<div style="display:flex;gap:12px;flex-wrap:wrap">'+cards.join('')+'</div>':'';
    boxes.forEach(box=>{if(cards.length){box.innerHTML=html;box.style.display='';}else box.style.display='none';});
  }catch(e){boxes.forEach(box=>box.style.display='none');}
}

// === COMPROVANTES (Contas a Pagar) ===
let cpComprovanteId=null;
function anexarComprovante(id){cpComprovanteId=id;let f=document.getElementById('cp-comprovante-file');f.value='';f.click();}
async function enviarComprovante(input){
  let file=input.files[0];if(!file||!cpComprovanteId)return;
  let fd=new FormData();fd.append('arquivo',file);
  try{
    let r=await fetch('/api/contas-pagar/'+cpComprovanteId+'/comprovante',{method:'POST',headers:{'Authorization':'Bearer '+authToken,'X-Empresa':currentEmpresa},body:fd});
    let d=await r.json();if(d.error){toast('Erro: '+d.error,'error');return;}
    toast('Comprovante anexado!');renderContasPagar();
  }catch(e){toast('Erro ao enviar comprovante','error');}
}
async function verComprovanteAcerto(contaId){
  try{
    const resp=await fetch('/api/acerto/'+contaId+'/comprovante',{headers:{'Authorization':'Bearer '+authToken,'X-Empresa':currentEmpresa}});
    if(!resp.ok){toast('Comprovante não disponível','error');return;}
    const blob=await resp.blob();const url=URL.createObjectURL(blob);
    let w=window.open(url,'_blank');
    if(!w){const a=document.createElement('a');a.href=url;a.download='comprovante_'+contaId;document.body.appendChild(a);a.click();a.remove();}
  }catch(e){toast('Erro ao abrir comprovante','error');}
}
async function verPedidoWa(id){
  try{
    const resp=await fetch('/api/contas-pagar/'+id+'/pedido',{headers:{'Authorization':'Bearer '+authToken,'X-Empresa':currentEmpresa}});
    if(!resp.ok){toast('Pedido não disponível','error');return;}
    const blob=await resp.blob();const url=URL.createObjectURL(blob);
    let w=window.open(url,'_blank');
    if(!w){const a=document.createElement('a');a.href=url;a.download='pedido_'+id;document.body.appendChild(a);a.click();a.remove();}
  }catch(e){toast('Erro ao abrir pedido','error');}
}
async function verPedidoWa(id){
  try{
    const resp=await fetch('/api/contas-pagar/'+id+'/pedido',{headers:{'Authorization':'Bearer '+authToken,'X-Empresa':currentEmpresa}});
    if(!resp.ok){toast('Pedido não disponível','error');return;}
    const blob=await resp.blob();const url=URL.createObjectURL(blob);
    let w=window.open(url,'_blank');
    if(!w){const a=document.createElement('a');a.href=url;a.download='pedido_'+id;document.body.appendChild(a);a.click();a.remove();}
  }catch(e){toast('Erro ao abrir pedido','error');}
}
async function verBoletoWa(id){
  try{
    const resp=await fetch('/api/contas-pagar/'+id+'/boleto',{headers:{'Authorization':'Bearer '+authToken,'X-Empresa':currentEmpresa}});
    if(!resp.ok){toast('Documento não disponível','error');return;}
    const blob=await resp.blob();const url=URL.createObjectURL(blob);
    let w=window.open(url,'_blank');
    if(!w){const a=document.createElement('a');a.href=url;a.download='boleto_'+id;document.body.appendChild(a);a.click();a.remove();}
  }catch(e){toast('Erro ao abrir boleto','error');}
}
async function verComprovante(id){
  try{
    const resp=await fetch('/api/contas-pagar/'+id+'/comprovante',{headers:{'Authorization':'Bearer '+authToken,'X-Empresa':currentEmpresa}});
    if(!resp.ok){toast('Comprovante não disponível','error');return;}
    const blob=await resp.blob();const url=URL.createObjectURL(blob);
    let w=window.open(url,'_blank');
    if(!w){const a=document.createElement('a');a.href=url;a.download='comprovante_'+id;document.body.appendChild(a);a.click();a.remove();}
    if(confirm('Comprovante aberto em nova aba.\n\nDeseja REMOVER este comprovante da conta?')){await api('DELETE','/api/contas-pagar/'+id+'/comprovante');toast('Comprovante removido');renderContasPagar();}
  }catch(e){toast('Erro ao abrir comprovante','error');}
}
// === WHATSAPP + GROK ===
let waTimer=null,waUltimo=null;
function waVisivel(){let p=document.getElementById('painelWhatsapp');return p&&p.offsetParent!==null;}
async function carregarWhatsapp(){
  if(!currentUser||currentUser.role!=='admin')return;
  let p=document.getElementById('painelWhatsapp');if(!p)return;
  try{
    let st=await api('GET','/api/whatsapp/status');waUltimo=st;
    let lbl={desligado:'<span style="color:var(--text3)"><i class="fas fa-circle"></i> Desligado</span>',conectando:'<span style="color:var(--amber)"><i class="fas fa-spinner fa-spin"></i> Conectando...</span>',qr:'<span style="color:var(--amber)"><i class="fas fa-qrcode"></i> Aguardando leitura do QR Code</span>',conectado:'<span style="color:var(--green)"><i class="fas fa-check-circle"></i> Conectado'+(st.numero?' — +'+st.numero:'')+'</span>'};
    document.getElementById('wa-status').innerHTML=(lbl[st.status]||st.status)+(st.temGrokKey?'':' <span style="color:var(--red);font-size:12px;margin-left:8px"><i class="fas fa-exclamation-triangle"></i> chave do Grok não configurada</span>');
    document.getElementById('wa-erro').textContent=st.erro||'';
    let qb=document.getElementById('wa-qr-box');if(st.status==='qr'&&st.qr){qb.style.display='';document.getElementById('wa-qr').src=st.qr;}else qb.style.display='none';
    document.getElementById('wa-btn-conectar').style.display=st.status==='conectado'?'none':'';
    let km=document.getElementById('wa-grok-model');if(document.activeElement!==km&&!km.value)km.value=st.grok_model||'';
    let kk=document.getElementById('wa-grok-key');if(document.activeElement!==kk)kk.placeholder=st.temGrokKey?'•••••• (chave salva — cole outra para trocar)':'xai-...';
    let nm=document.getElementById('wa-nv-model');if(nm&&document.activeElement!==nm&&!nm.value)nm.value=st.nvidia_model||'';
    let nk=document.getElementById('wa-nv-key');if(nk&&document.activeElement!==nk)nk.placeholder=st.temNvidiaKey?'•••••• (chave salva — cole outra para trocar)':'nvapi-...';
    let ep=document.getElementById('wa-empresa-padrao');
    if(document.activeElement!==ep){ep.innerHTML='<option value="">— perguntar qual empresa —</option>'+(st.empresas||[]).map(e=>'<option value="'+e.slug+'"'+(e.slug===st.empresa_padrao?' selected':'')+'>'+e.nome+'</option>').join('');}
    let ta=document.getElementById('wa-autorizados');if(document.activeElement!==ta)ta.value=(st.autorizados||[]).map(a=>a.numero+' '+(a.nome||'')).join('\n');
    let tb=document.querySelector('#wa-grupos tbody');
    if(!document.activeElement||!tb.contains(document.activeElement)){
      tb.innerHTML=(st.grupos||[]).length?st.grupos.map(g=>{let pd=g.padrao||{};return'<tr data-jid="'+g.jid+'"><td>'+g.nome+'</td><td><select class="inline-select wa-grupo-emp" style="width:100%"><option value="">— ignorar —</option><option value="*"'+(g.empresa==='*'?' selected':'')+'>★ Várias empresas (identifica pelo nome)</option>'+(st.empresas||[]).map(e=>'<option value="'+e.slug+'"'+(e.slug===g.empresa?' selected':'')+'>'+e.nome+'</option>').join('')+'</select></td><td><select class="inline-select wa-grupo-df" style="width:100%"><option value="">histórico</option><option value="D"'+(pd.tipo_nota==='D'?' selected':'')+'>Dentro (D)</option><option value="F"'+(pd.tipo_nota==='F'?' selected':'')+'>Fora (F)</option></select></td><td><input class="wa-grupo-pago" style="width:100%;background:var(--bg3);border:1px solid var(--border);border-radius:6px;color:var(--text);padding:4px 6px;font-size:12px" placeholder="quem enviou" value="'+(pd.pago_por||'').replace(/"/g,'&quot;')+'"></td></tr>';}).join(''):'<tr><td colspan="4" style="color:var(--text3)">'+(st.status==='conectado'?'Nenhum grupo encontrado. Clique em "Atualizar grupos".':'Conecte o WhatsApp para listar os grupos.')+'</td></tr>';
    }
    let rd=document.getElementById('wa-resumo-diario');if(rd&&document.activeElement!==rd)rd.checked=st.resumo_diario!==false;
    let ai=document.getElementById('wa-alertas-ia');if(ai&&document.activeElement!==ai)ai.checked=st.alertas_ia!==false;
    let rm=document.getElementById('wa-resumo-mensal-ia');if(rm&&document.activeElement!==rm)rm.checked=st.resumo_mensal_ia!==false;
    let ap=document.getElementById('wa-apelidos');if(ap&&document.activeElement!==ap)ap.value=Object.entries(st.apelidos||{}).map(([k,v])=>k+': '+(v||[]).join(', ')).join('\n');
    let ic={conexao:'fa-plug',analise:'fa-robot',quitar:'fa-check-circle',criar:'fa-plus-circle',erro:'fa-exclamation-triangle',boleto:'fa-barcode',consulta:'fa-search',corrigir:'fa-pen',desfazer:'fa-undo',ignorado:'fa-ban',resumo:'fa-sun'};
    document.getElementById('wa-log').innerHTML=(st.log||[]).length?st.log.map(l=>'<div style="padding:3px 0;border-bottom:1px solid var(--border)"><span style="color:var(--text3)">'+new Date(l.quando).toLocaleString('pt-BR')+'</span> <i class="fas '+(ic[l.tipo]||'fa-circle')+'" style="color:'+(l.tipo==='erro'?'var(--red)':(l.tipo==='quitar'||l.tipo==='criar')?'var(--green)':'var(--text3)')+'"></i> '+(l.quem?'<b>'+l.quem+'</b>: ':'')+l.texto+'</div>').join(''):'—';
    clearTimeout(waTimer);
    if(waVisivel())waTimer=setTimeout(carregarWhatsapp,st.status==='conectado'?15000:3000);
  }catch(e){}
}
async function waConectar(){
  if(!waUltimo||!waUltimo.temGrokKey){let k=document.getElementById('wa-grok-key').value.trim();if(!k){toast('Cole a chave da API do Grok e salve antes de conectar','error');return;}await waSalvarConfig();}
  toast('Iniciando conexão... o QR Code aparece em alguns segundos');
  await api('POST','/api/whatsapp/conectar',{});carregarWhatsapp();
}
async function waDesconectar(apagar){
  if(apagar&&!confirm('Sair do WhatsApp? Será preciso ler o QR Code novamente para reconectar.'))return;
  await api('POST','/api/whatsapp/desconectar',{apagarSessao:!!apagar});toast(apagar?'Sessão removida':'WhatsApp desligado');carregarWhatsapp();
}
async function waSalvarConfig(){
  let grupos={},grupos_padrao={};document.querySelectorAll('#wa-grupos tbody tr[data-jid]').forEach(tr=>{let v=tr.querySelector('.wa-grupo-emp').value;if(v)grupos[tr.dataset.jid]=v;let df=(tr.querySelector('.wa-grupo-df')||{}).value||'',pp=((tr.querySelector('.wa-grupo-pago')||{}).value||'').trim();if(v&&(df||pp))grupos_padrao[tr.dataset.jid]={tipo_nota:df,pago_por:pp};});
  let autorizados=document.getElementById('wa-autorizados').value.split('\n').map(l=>l.trim()).filter(Boolean).map(l=>{let m=l.match(/^\+?([\d\s().-]{8,})\s*(.*)$/);return m?{numero:m[1].replace(/\D/g,''),nome:m[2].trim()}:null;}).filter(Boolean);
  let rdEl=document.getElementById('wa-resumo-diario');
  let body={grupos,grupos_padrao,autorizados,empresa_padrao:document.getElementById('wa-empresa-padrao').value,grok_model:document.getElementById('wa-grok-model').value.trim()};
  if(rdEl)body.resumo_diario=rdEl.checked;
  let aiEl=document.getElementById('wa-alertas-ia');if(aiEl)body.alertas_ia=aiEl.checked;
  let rmEl=document.getElementById('wa-resumo-mensal-ia');if(rmEl)body.resumo_mensal_ia=rmEl.checked;
  let apEl=document.getElementById('wa-apelidos');
  if(apEl){let ap={};apEl.value.split('\n').forEach(l=>{let m=l.match(/^\s*([a-z0-9]+)\s*:\s*(.*)$/i);if(m)ap[m[1].toLowerCase()]=m[2].split(',').map(x=>x.trim()).filter(Boolean);});body.apelidos=ap;}
  let k=document.getElementById('wa-grok-key').value.trim();if(k)body.grok_api_key=k;
  let nvk=document.getElementById('wa-nv-key'),nvm=document.getElementById('wa-nv-model');
  if(nvm)body.nvidia_model=nvm.value.trim();if(nvk&&nvk.value.trim())body.nvidia_api_key=nvk.value.trim();
  let r=await api('POST','/api/whatsapp/config',body);
  if(r&&r.error){toast('Erro: '+r.error,'error');return;}
  document.getElementById('wa-grok-key').value='';if(nvk)nvk.value='';toast('Configuração do WhatsApp salva!');carregarWhatsapp();
}
async function waTestarGrok(reserva){
  reserva=reserva===true;
  let body={grok_api_key:document.getElementById('wa-grok-key').value.trim(),grok_model:document.getElementById('wa-grok-model').value.trim()};
  let nvk=document.getElementById('wa-nv-key'),nvm=document.getElementById('wa-nv-model');
  if(reserva){body={reserva:true,nvidia_api_key:nvk?nvk.value.trim():'',nvidia_model:nvm?nvm.value.trim():''};}
  let nome=reserva?'Reserva NVIDIA':'Grok',rot=reserva?'<i class="fas fa-life-ring"></i> Testar reserva':'<i class="fas fa-robot"></i> Testar Grok';
  let btn=document.getElementById(reserva?'wa-btn-testar-nv':'wa-btn-testar'),res=document.getElementById('wa-teste-res');
  btn.disabled=true;btn.innerHTML='<i class="fas fa-spinner fa-spin"></i> Testando... (pode levar ~10 s)';res.textContent='';
  let t0=Date.now(),r;
  try{r=await api('POST','/api/whatsapp/testar-grok',body);}catch(e){r={error:'falha de conexão com o servidor'};}
  btn.disabled=false;btn.innerHTML=rot;
  let seg=((Date.now()-t0)/1000).toFixed(1),mod=reserva?body.nvidia_model:body.grok_model;
  if(r&&r.error){res.innerHTML='<span style="color:var(--red)"><i class="fas fa-times-circle"></i> '+nome+' falhou: '+r.error+'</span>';toast(nome+' falhou: '+r.error,'error');}
  else{res.innerHTML='<span style="color:var(--green)"><i class="fas fa-check-circle"></i> '+nome+' respondeu OK em '+seg+' s'+(mod?' ('+mod+')':'')+'</span>';toast(nome+' respondeu OK em '+seg+' s');}
}
async function waResumoAgora(){
  let r=await api('POST','/api/whatsapp/resumo-agora',{});
  if(r&&r.ok)toast('Resumo enviado no seu WhatsApp');else toast('Não enviado: '+((r&&(r.motivo||r.error))||'erro'),'error');
  carregarWhatsapp();
}
async function waAtualizarGrupos(){await api('POST','/api/whatsapp/grupos',{});carregarWhatsapp();toast('Lista de grupos atualizada');}
// === TELEGRAM ===
function fillTelegramCfg(){
  carregarWhatsapp();
  let el=document.getElementById('tg-token');
  if(!el||document.activeElement===el)return;
  el.value=CFG.tg_token||'';
  let ch=document.getElementById('tg-chatid');
  if(ch&&document.activeElement!==ch)ch.value=CFG.tg_chat_id||'';
  document.getElementById('tg-notif-notas').checked=CFG.tg_notif_notas==='1';
  document.getElementById('tg-notif-boletos').checked=CFG.tg_notif_boletos==='1';
  document.getElementById('tg-notif-licit').checked=CFG.tg_notif_licit==='1';
  let re=document.getElementById('rc-empresa');
  if(re&&document.activeElement!==re)re.value=CFG.recibo_empresa||'';
  let rc=document.getElementById('rc-cidade');
  if(rc&&document.activeElement!==rc)rc.value=CFG.recibo_cidade||'';
}
async function salvarTelegram(){
  await api('PUT','/api/config',{
    tg_token:document.getElementById('tg-token').value.trim(),
    tg_chat_id:document.getElementById('tg-chatid').value.trim(),
    tg_notif_notas:document.getElementById('tg-notif-notas').checked?'1':'0',
    tg_notif_boletos:document.getElementById('tg-notif-boletos').checked?'1':'0',
    tg_notif_licit:document.getElementById('tg-notif-licit').checked?'1':'0'
  });
  toast('Configuração do Telegram salva!');
}
async function testarTelegram(){
  await salvarTelegram();
  let r=await api('POST','/api/telegram/testar',{});
  if(r&&r.error)toast('Erro: '+r.error,'error');
  else toast('Mensagem de teste enviada! Confira o Telegram.');
}
async function detectarChatId(){
  let token=document.getElementById('tg-token').value.trim();
  if(!token){toast('Cole o token do bot primeiro','error');return;}
  try{
    let r=await fetch('https://api.telegram.org/bot'+token+'/getUpdates');
    let data=await r.json();
    if(!data.ok){toast('Token inválido','error');return;}
    let msgs=(data.result||[]).filter(u=>u.message&&u.message.chat);
    if(!msgs.length){toast('Mande uma mensagem qualquer para o bot no Telegram e clique de novo','error');return;}
    let chat=msgs[msgs.length-1].message.chat;
    document.getElementById('tg-chatid').value=chat.id;
    toast('Chat ID detectado: '+chat.id+' ('+(chat.first_name||chat.title||'')+')');
  }catch(e){toast('Erro ao consultar Telegram','error');}
}

// === RECIBOS DE PAGAMENTO (FOLHA) ===
function extenso(v){
  v=Math.round((v||0)*100)/100;
  const u=['','um','dois','três','quatro','cinco','seis','sete','oito','nove','dez','onze','doze','treze','quatorze','quinze','dezesseis','dezessete','dezoito','dezenove'];
  const dz=['','','vinte','trinta','quarenta','cinquenta','sessenta','setenta','oitenta','noventa'];
  const ct=['','cento','duzentos','trezentos','quatrocentos','quinhentos','seiscentos','setecentos','oitocentos','novecentos'];
  function ate999(n){
    if(n===0)return'';
    if(n===100)return'cem';
    let s='';const ch=Math.floor(n/100),r=n%100;
    if(ch)s+=ct[ch];
    if(r){if(s)s+=' e ';if(r<20)s+=u[r];else{s+=dz[Math.floor(r/10)];if(r%10)s+=' e '+u[r%10];}}
    return s;
  }
  const intg=Math.floor(v),cent=Math.round((v-intg)*100);
  let partes=[];
  const mi=Math.floor(intg/1000000),ml=Math.floor((intg%1000000)/1000),rs=intg%1000;
  if(mi)partes.push(ate999(mi)+(mi===1?' milhão':' milhões'));
  if(ml)partes.push(ml===1?'mil':ate999(ml)+' mil');
  if(rs)partes.push(ate999(rs));
  let s;
  if(!partes.length)s='zero';
  else if(partes.length===1)s=partes[0];
  else{
    let ult=partes.pop();
    s=partes.join(', ')+((rs&&(rs<100||rs%100===0))?' e ':', ')+ult;
  }
  if(mi&&!ml&&!rs)s+=' de';
  s+=(intg===1?' real':' reais');
  if(cent)s+=' e '+ate999(cent)+(cent===1?' centavo':' centavos');
  return s;
}
const MESES_NOME=['janeiro','fevereiro','março','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'];
// Monta as linhas do recibo a partir das verbas do colaborador com valor no mês
function linhasDoRecibo(c){
  let out=[];
  for(const vb of VERBAS){
    let v=valorFolha(c.id,vb.id);
    if(!v)continue;
    out.push({campo:vb.id,label:vb.nome,valor:Math.round((vb.tipo==='desconto'?-v:v)*100)/100});
  }
  return out;
}
function montarReciboHtml(linhas,c){
  let total=Math.round(linhas.reduce((s,l)=>s+(l.valor||0),0)*100)/100;
  let det='';
  linhas.forEach(l=>{
    let neg=l.valor<0;
    det+='<tr><td>'+l.label+(neg?' (−)':'')+'</td><td style="text-align:right">'+(neg?'−':'')+fmt(Math.abs(l.valor))+'</td></tr>';
  });
  det+='<tr class="tot"><td><b>TOTAL</b></td><td style="text-align:right"><b>'+fmt(total)+'</b></td></tr>';
  let sel=document.getElementById('empresaSelector');
  let empNome=(CFG.recibo_empresa||'').trim()||(sel&&sel.options[sel.selectedIndex]?sel.options[sel.selectedIndex].text:'')||document.getElementById('empresaNome').textContent;
  let cidade=((CFG.recibo_cidade||'').trim()||'CARBONITA').toUpperCase();
  let [ano,mesN]=gM().split('-').map(Number);
  let mesRef=MESES_NOME[mesN-1]+' de '+ano;
  let hoje=new Date();
  let dataStr=cidade+', '+hoje.getDate()+' DE '+MESES_NOME[hoje.getMonth()].toUpperCase()+' DE '+hoje.getFullYear();
  return '<div class="recibo">'
    +'<div class="rec-head"><b>RECIBO</b><span class="rec-val">'+fmt(total)+'</span></div>'
    +'<p class="rec-texto">Recebi da <b>'+empNome+'</b>, a importância de <b>'+fmt(total)+'</b> ('+extenso(total)+'), referente ao pagamento salarial do mês de <b>'+mesRef+'</b>.</p>'
    +'<p class="rec-data">'+dataStr+'</p>'
    +'<div class="rec-ass">_____________________________________________<br><b>'+(c?c.nome:'')+'</b>'
    +(c&&c.cpf?'<br>CPF '+c.cpf:'')+(c&&c.rg?'<br>RG '+c.rg:'')+'</div>'
    +'<table class="rec-det">'+det+'</table>'
    +'</div>';
}
function abrirJanelaRecibos(html){
  let w=window.open('','','width=820,height=900');
  w.document.write('<html><head><title>Recibos de Pagamento</title><style>'
    +'body{font-family:Arial,Helvetica,sans-serif;color:#000;background:#fff;padding:24px;font-size:13px}'
    +'.recibo{max-width:700px;margin:0 auto 18px;padding:14px 6px 18px;page-break-inside:avoid;border-bottom:2px dashed #999}'
    +'.rec-head{display:flex;justify-content:space-between;font-size:15px;margin-bottom:10px}'
    +'.rec-val{font-weight:bold}'
    +'.rec-texto{line-height:1.5;margin-bottom:14px;text-align:justify}'
    +'.rec-data{margin:14px 0 26px;font-weight:600}'
    +'.rec-ass{text-align:center;margin-bottom:14px;line-height:1.5}'
    +'.rec-det{width:60%;margin:0 auto;border-collapse:collapse;font-size:12px}'
    +'.rec-det td{padding:2px 8px;border-bottom:1px solid #ddd}'
    +'.rec-det .tot td{border-top:2px solid #000;border-bottom:none;padding-top:5px}'
    +'@media print{.recibo{margin-bottom:10px}}'
    +'</style></head><body>'+html+'</body></html>');
  w.document.close();
  setTimeout(()=>w.print(),400);
}
let reciboLinhasArr=[],reciboColabId=null;
function printReciboFolha(colabId){
  let c=COLABS.find(x=>x.id===colabId);
  if(!c){toast('Colaborador não encontrado','error');return;}
  reciboColabId=c.id;
  reciboLinhasArr=linhasDoRecibo(c);
  if(!reciboLinhasArr.length)reciboLinhasArr=[{campo:'',label:'Salário',valor:0}];
  document.getElementById('reciboColabNome').textContent=c.nome;
  renderReciboLinhas();
  document.getElementById('modalRecibo').style.display='flex';
}
function renderReciboLinhas(){
  document.getElementById('reciboLinhas').innerHTML=reciboLinhasArr.map((l,i)=>
    '<tr><td><input type="text" class="inline-input" value="'+l.label.replace(/"/g,'&quot;')+'" style="width:100%" onchange="NR.setLinhaRecibo('+i+',\'label\',this.value)"></td>'
    +'<td><input type="number" class="inline-input" value="'+l.valor+'" step="0.01" style="width:100px;text-align:right" onchange="NR.setLinhaRecibo('+i+',\'valor\',this.value)"></td>'
    +'<td><button class="btn btn-sm btn-danger" onclick="NR.delLinhaRecibo('+i+')"><i class="fas fa-times"></i></button></td></tr>'
  ).join('');
  atualizarTotalRecibo();
}
function atualizarTotalRecibo(){
  let t=Math.round(reciboLinhasArr.reduce((s,l)=>s+(l.valor||0),0)*100)/100;
  document.getElementById('reciboTotal').textContent=fmt(t);
}
function setLinhaRecibo(i,campo,valor){
  if(campo==='valor')reciboLinhasArr[i].valor=parseFloat(valor)||0;
  else reciboLinhasArr[i].label=valor;
  atualizarTotalRecibo();
}
function addLinhaRecibo(){reciboLinhasArr.push({campo:'',label:'',valor:0});renderReciboLinhas();}
function delLinhaRecibo(i){reciboLinhasArr.splice(i,1);renderReciboLinhas();}
function closeRecibo(){document.getElementById('modalRecibo').style.display='none';}
function imprimirReciboModal(){
  let c=COLABS.find(x=>x.id===reciboColabId);
  abrirJanelaRecibos(montarReciboHtml(reciboLinhasArr.filter(l=>l.valor!==0||l.label),c));
  closeRecibo();
}
function printRecibosMes(){
  let itens=(COLABS||[]).filter(c=>c.ativo&&c.na_folha!==0).map(c=>({linhas:linhasDoRecibo(c),c}))
    .filter(x=>x.linhas.length&&x.linhas.reduce((s,l)=>s+l.valor,0)>0);
  if(!itens.length){toast('Nenhum colaborador com valores na folha deste mês','error');return;}
  let html=itens.map(x=>montarReciboHtml(x.linhas,x.c)).join('');
  abrirJanelaRecibos(html);
}
async function salvarReciboCfg(){
  await api('PUT','/api/config',{
    recibo_empresa:document.getElementById('rc-empresa').value.trim(),
    recibo_cidade:document.getElementById('rc-cidade').value.trim()
  });
  toast('Configuração dos recibos salva!');
  CFG.recibo_empresa=document.getElementById('rc-empresa').value.trim();
  CFG.recibo_cidade=document.getElementById('rc-cidade').value.trim();
}

// === BACKUP COMPLETO ===
let restCompFile=null;
async function baixarBackupCompleto(){
  toast('Gerando backup completo... aguarde','info');
  try{
    let hdrs={};if(authToken)hdrs['Authorization']='Bearer '+authToken;hdrs['X-Empresa']=currentEmpresa;
    let r=await fetch('/api/backup-completo',{headers:hdrs});
    if(!r.ok){let e=await r.json().catch(()=>({}));toast('Erro: '+(e.error||r.status),'error');return;}
    let blob=await r.blob();
    let a=document.createElement('a');
    a.href=URL.createObjectURL(blob);
    a.download='backup_completo_'+new Date().toISOString().split('T')[0]+'.zip';
    a.click();
    URL.revokeObjectURL(a.href);
    toast('Backup completo baixado! Guarde em local seguro (contém todos os dados e certificados).');
  }catch(e){toast('Erro ao gerar backup','error');}
}
function abrirRestauraCompleto(input){
  if(!input.files[0])return;
  restCompFile=input.files[0];
  input.value='';
  document.getElementById('restCompArquivo').innerHTML='<i class="fas fa-file-archive"></i> Arquivo: <b>'+restCompFile.name+'</b> ('+(restCompFile.size/1024/1024).toFixed(1)+' MB)';
  let sel=document.getElementById('empresaSelector');
  document.getElementById('rest-empresa').innerHTML=sel?[...sel.options].map(o=>'<option value="'+o.value+'">'+o.text+'</option>').join(''):'';
  document.querySelector('input[name="rest-modo"][value="tudo"]').checked=true;
  document.getElementById('modalRestauraCompleto').style.display='flex';
}
function closeRestauraCompleto(){document.getElementById('modalRestauraCompleto').style.display='none';restCompFile=null;}
async function confirmarRestauraCompleto(){
  if(!restCompFile){toast('Nenhum arquivo selecionado','error');return;}
  let modo=document.querySelector('input[name="rest-modo"]:checked').value;
  let alvo=modo==='tudo'?'tudo':document.getElementById('rest-empresa').value;
  let msg=modo==='tudo'
    ?'Restaurar TODAS as empresas, usuários e certificados do backup?\n\nOs dados atuais serão substituídos pelos do backup.'
    :'Restaurar somente a empresa "'+alvo+'" do backup?\n\nOs dados atuais dela serão substituídos.';
  if(!confirm(msg))return;
  if(!confirm('Confirma mesmo? Esta ação não tem desfazer.'))return;
  let fd=new FormData();
  fd.append('zip',restCompFile);
  fd.append('modo',alvo);
  try{
    let hdrs={};if(authToken)hdrs['Authorization']='Bearer '+authToken;hdrs['X-Empresa']=currentEmpresa;
    let r=await fetch('/api/backup-completo/restaurar',{method:'POST',headers:hdrs,body:fd});
    let data=await r.json();
    if(data.error){toast('Erro: '+data.error,'error');return;}
    toast('Restaurado: '+data.empresas.join(', ')+(data.extras&&data.extras.length?' + '+data.extras.join(', '):'')+'. Recarregando...');
    setTimeout(()=>location.reload(),2000);
  }catch(e){toast('Erro na restauração','error');}
}

// === BOLETO (BIPE / IMPORTAR PDF) ===
let boletoDest='contas-pagar', boletoDados=null, boletoTimer=null;
function openBoleto(modo,destino){
  boletoDados=null;
  boletosMulti=[];boletoMultiIdx=-1;
  document.getElementById('boleto-multi').style.display='none';
  document.getElementById('boletoMultiList').innerHTML='';
  document.getElementById('boleto-linha').value='';
  document.getElementById('boleto-bipe-status').textContent='';
  document.getElementById('boleto-pdf-file').value='';
  document.getElementById('boleto-pdf-nome').textContent='Nenhum arquivo';
  document.getElementById('boleto-pdf-status').textContent='';
  document.getElementById('boleto-dados').style.display='none';
  document.getElementById('boleto-match').style.display='none';
  setBoletoDest(destino==='acerto'?'acerto':'contas-pagar');
  let bipe=modo==='bipe';
  document.getElementById('boleto-entrada-bipe').style.display=bipe?'':'none';
  document.getElementById('boleto-entrada-pdf').style.display=bipe?'none':'';
  document.getElementById('boletoTitulo').innerHTML=bipe?'<i class="fas fa-barcode"></i> Bipar Boleto':'<i class="fas fa-file-pdf"></i> Importar Boleto (PDF)';
  document.getElementById('modalBoleto').style.display='flex';
  if(bipe)setTimeout(()=>document.getElementById('boleto-linha').focus(),100);
}
function closeBoleto(){document.getElementById('modalBoleto').style.display='none';}
function setBoletoDest(d){
  boletoDest=d;
  document.querySelectorAll('.boleto-dest').forEach(el=>{
    let on=el.dataset.dest===d;
    el.style.borderColor=on?'var(--blue)':'var(--border)';
    el.style.background=on?'rgba(59,130,246,.1)':'transparent';
    el.querySelector('input').checked=on;
  });
}
async function analisarBipe(){
  let linha=document.getElementById('boleto-linha').value.replace(/\D/g,'');
  let st=document.getElementById('boleto-bipe-status');
  if(linha.length<44){st.textContent=linha.length?'Aguardando código completo... ('+linha.length+' dígitos)':'';return;}
  st.innerHTML='<i class="fas fa-spinner fa-spin"></i> Lendo código...';
  try{
    let r=await api('POST','/api/boleto/analisar',{linha});
    if(r&&r.error){st.innerHTML='<span style="color:var(--red)">'+r.error+'</span>';return;}
    st.innerHTML='<span style="color:var(--green)"><i class="fas fa-check"></i> Código lido!</span>';
    preencherBoleto(r);
  }catch(e){st.innerHTML='<span style="color:var(--red)">Erro ao ler o código</span>';}
}
async function importarBoletoPdf(file){
  let st=document.getElementById('boleto-pdf-status');
  st.innerHTML='<i class="fas fa-spinner fa-spin"></i> Lendo arquivo... (boletos escaneados usam IA e podem levar alguns segundos)';
  let fd=new FormData();fd.append('pdf',file);
  try{
    let hdrs={};if(authToken)hdrs['Authorization']='Bearer '+authToken;hdrs['X-Empresa']=currentEmpresa;
    let r=await fetch('/api/boleto/importar-pdf',{method:'POST',headers:hdrs,body:fd});
    let data=await r.json();
    if(data.error){st.innerHTML='<span style="color:var(--red)">'+data.error+'</span>';return;}
    let selo=data.via_ia?' <span style="color:var(--purple)"><i class="fas fa-robot"></i> lido com IA — confira os dados</span>':'';
    if(data.boletos&&data.boletos.length>1){
      boletosMulti=data.boletos.map(b=>({...b,lancado:false}));
      st.innerHTML='<span style="color:var(--green)"><i class="fas fa-check"></i> '+boletosMulti.length+' boletos encontrados!</span>'+selo;
      document.getElementById('boleto-multi').style.display='';
      document.getElementById('boleto-multi-qtd').textContent=boletosMulti.length;
      preencherBoletoMulti(0);
    }else{
      st.innerHTML='<span style="color:var(--green)"><i class="fas fa-check"></i> Boleto lido!</span>'+selo;
      preencherBoleto(data);
    }
  }catch(e){st.innerHTML='<span style="color:var(--red)">Erro ao ler arquivo</span>';}
}
// --- Vários boletos no mesmo PDF ---
let boletosMulti=[],boletoMultiIdx=-1;
function renderBoletoMulti(){
  document.getElementById('boletoMultiList').innerHTML=boletosMulti.map((b,i)=>{
    let icone=b.lancado?'<i class="fas fa-check-circle" style="color:var(--green)"></i>':(i===boletoMultiIdx?'<i class="fas fa-pen" style="color:var(--blue)"></i>':'<i class="far fa-circle" style="color:var(--text3)"></i>');
    return '<tr onclick="NR.preencherBoletoMulti('+i+')" style="cursor:pointer'+(i===boletoMultiIdx?';background:rgba(59,130,246,.10)':'')+(b.lancado?';opacity:.55':'')+'">'
      +'<td>'+icone+'</td><td>'+(i+1)+'</td>'
      +'<td>'+((b.fornecedor||b.beneficiario||'não identificado')+'').substring(0,30)+'</td>'
      +'<td style="white-space:nowrap">'+(b.vencimento?fD(b.vencimento):'-')+'</td>'
      +'<td style="text-align:right;font-weight:600;white-space:nowrap">'+fmt(b.valor||0)+'</td></tr>';
  }).join('');
  let pend=boletosMulti.filter(b=>!b.lancado).length;
  document.getElementById('boleto-multi-status').textContent=pend?pend+' pendente(s)':'todos lançados!';
}
function preencherBoletoMulti(i){
  boletoMultiIdx=i;
  preencherBoleto(boletosMulti[i]);
  renderBoletoMulti();
}
async function lancarTodosBoletos(){
  let cat=document.getElementById('bl-cat').value.trim()||'Outros';
  let rec=document.getElementById('bl-rec').value==='1';
  let df=document.getElementById('bl-nota').value;
  let n=0;
  for(let b of boletosMulti){
    if(b.lancado)continue;
    if(!b.valor||!b.vencimento){toast('Boleto sem valor/vencimento — confira manualmente','error');preencherBoletoMulti(boletosMulti.indexOf(b));return;}
    let forn=b.fornecedor||b.beneficiario||'';
    let desc=(forn||'Boleto')+(b.nota_numero?' NF '+b.nota_numero:'');
    if(boletoDest==='contas-pagar'){
      await api('POST','/api/contas-pagar',{vencimento:b.vencimento,descricao:desc,valor:b.valor,categoria:cat,fornecedor:forn,boleto_chegou:true,recorrente:rec,tipo_nota:df,linha_digitavel:b.linha||''});
    }else{
      await api('POST','/api/acerto',{data:b.vencimento,descricao:desc,entrada:0,saida:b.valor,categoria:cat,fornecedor:forn,recorrente:rec,tipo_nota:df});
    }
    b.lancado=true;n++;
  }
  toast(n+' boleto(s) lançado(s)!');
  renderBoletoMulti();
  if(boletosMulti.every(b=>b.lancado)){closeBoleto();refreshAll();}
}
function preencherBoleto(d){
  boletoDados=d;
  document.getElementById('bl-forn').value=d.fornecedor||'';
  document.getElementById('bl-valor').value=d.valor||'';
  document.getElementById('bl-venc').value=d.vencimento||'';
  document.getElementById('bl-cat').value='';
  document.getElementById('bl-rec').value='0';
  document.getElementById('bl-nota').value='';
  let desc=(d.fornecedor||'Boleto');
  if(d.nota_numero)desc+=' NF '+d.nota_numero;
  document.getElementById('bl-desc').value=desc;
  let mBox=document.getElementById('boleto-match');
  if(d.match&&d.match.indexOf('nota')>=0){
    mBox.innerHTML='<i class="fas fa-link" style="color:var(--green)"></i> Casou com a nota fiscal <b>'+(d.nota_numero||'')+'</b> de <b>'+(d.fornecedor||'')+'</b>.';
    mBox.style.display='';
  }else if(d.match==='cnpj'){
    mBox.innerHTML='<i class="fas fa-check" style="color:var(--green)"></i> Fornecedor identificado pelo cadastro (CNPJ).';
    mBox.style.display='';
  }else{mBox.style.display='none';}
  document.getElementById('boleto-dados').style.display='';
}
async function salvarBoleto(){
  let forn=document.getElementById('bl-forn').value.trim();
  let valor=parseFloat(document.getElementById('bl-valor').value)||0;
  let venc=document.getElementById('bl-venc').value;
  let cat=document.getElementById('bl-cat').value.trim();
  let desc=document.getElementById('bl-desc').value.trim()||forn||'Boleto';
  let rec=document.getElementById('bl-rec').value==='1';
  let df=document.getElementById('bl-nota').value;
  if(!valor){toast('Informe o valor','error');return;}
  if(!venc){toast('Informe o vencimento','error');return;}
  let linha=(boletoDados&&boletoDados.linha)||'';
  if(boletoDest==='contas-pagar'){
    await api('POST','/api/contas-pagar',{vencimento:venc,descricao:desc,valor:valor,categoria:cat||'Outros',fornecedor:forn,boleto_chegou:true,recorrente:rec,tipo_nota:df,linha_digitavel:linha});
    toast('Boleto lançado em Contas a Pagar!');
  }else{
    await api('POST','/api/acerto',{data:venc,descricao:desc,entrada:0,saida:valor,categoria:cat||'Outros',fornecedor:forn,recorrente:rec,tipo_nota:df});
    toast('Boleto lançado no Acerto (saída)!');
  }
  // Fluxo de vários boletos: marca o atual e avança para o próximo pendente
  if(boletosMulti.length&&boletoMultiIdx>=0){
    boletosMulti[boletoMultiIdx].lancado=true;
    let prox=boletosMulti.findIndex(b=>!b.lancado);
    if(prox>=0){preencherBoletoMulti(prox);return;}
  }
  closeBoleto();refreshAll();
}
document.getElementById('boleto-linha').addEventListener('input',function(){clearTimeout(boletoTimer);boletoTimer=setTimeout(analisarBipe,350);});
document.getElementById('boleto-linha').addEventListener('keydown',function(e){if(e.key==='Enter'){e.preventDefault();clearTimeout(boletoTimer);analisarBipe();}});
document.getElementById('boleto-pdf-file').addEventListener('change',function(){if(this.files[0]){document.getElementById('boleto-pdf-nome').textContent=this.files[0].name;importarBoletoPdf(this.files[0]);}});

window.NR={del,delAc,delC,delCP,comp,toggleBoleto,setPago,delCL,delCD,delForn,addCatInline,addFornInline,setAcField,chqBusca,setDest,novaEmpresa,delEmpresa,openChequePag,calcChequePag,closeChequePag,logout,togglePerm,delUser,openSenha,closeSenha,printRecibo,confirmClear,closeConfirmDel,openEditPerms,closeEditPerms,toggleEditPerm,saveEditPerms,updateCxSaldo,delCaixa,setCaixaPago,toggleAllChq,updateChqSelCount,printSelecionados,saveMovConfig,updateMovDif,delMov,exportarPlanilhaGeral,backupDB,restoreDB,baixarModelo,importarPlanilha,openParcelas,closeParcelas,gerarParcelas,addFreteParcela,removeParcela,setParcField,salvarParcelas,marcarChegou,toggleAChegar,renderDashGeral,setCor,setFundo,delFisc,editRow,saveRow,cancelEdit,toggleLembretes,toggleStatusLembrete,delLembrete,backupManual,loadBackupStatus,updateCpBatch,toggleAllCp,limparSelecaoCp,pagarSelecionadas,buscarAuditoria,editVeiculo,delVeiculo,toggleOcultarPagas,toggleSoIA,verIA,closeAuditItem,closeDelParcelas,confirmarDelParcelas,salvarEditParcelas,novaSoma,delSoma,updateSomaTitulo,addSomaItem,addSomaItemAndFocus,updateSomaItem,updateSomaItemQuiet,delSomaItem,switchFolhaTab,setFolhaVal,limparFolhaColab,copiarFolhaMesAnterior,addVerbaCfg,delVerbaCfg,setFolhaAuxVal,addAuxColuna,delAuxColuna,aplicarLiqHolerite,gerarRelatorioAux,openCadEmp,closeCadEmp,salvarCadEmp,editEmp,quitarEmp,delEmp,openCadColab,closeCadColab,salvarCadColab,editColab,openImportHolerite,closeImportHolerite,uploadHolerites,delHolerite,toggleNaFolha,tirarDaFolha,renderNotasNfe,nfeConsultar,openNfeConfig,closeNfeConfig,salvarNfeConfig,openLancarNota,closeLancarNota,confirmarLancarNota,setParcelaNota,addParcelaNota,removeParcelaNota,ignorarNota,toggleAllNotas,updateNotasSel,aprovarNotasSel,ignorarNotasSel,baixarXmlNota,filtrarNotas,renderFornecedoresCad,openCadForn,closeCadForn,editFornCad,salvarCadForn,delFornCad,consultarCnpj,closeCnpj,switchTranspTab,openTranspCfg,closeTranspCfg,salvarTranspCfg,carregarTransparencia,renderTranspContratos,renderTranspFornecedores,carregarServidores,renderTranspServidores,verFichaServidor,closeFichaServidor,carregarCargos,carregarSemContrato,renderSemContrato,verPagamentos,closePagamentos,carregarDispensas,renderDispensas,verPagamentosDisp,verItensFornecedor,closeItens,compararPrecos,verResumoForn,closeResumoForn,salvarTelegram,testarTelegram,detectarChatId,openBoleto,closeBoleto,setBoletoDest,salvarBoleto,preencherBoletoMulti,lancarTodosBoletos,baixarBackupCompleto,abrirRestauraCompleto,closeRestauraCompleto,confirmarRestauraCompleto,renderLicitacoes,licitConsultar,addLicitCidade,delLicitCidade,marcarLicit,carregarCidadesUF,toggleAllLicit,updateLicitSel,marcarLicitSel,filtrarPorCidade,analisarLicit,closeAnalise,reanalisarLicit,toggleDocPronto,addDocAnalise,delDocAnalise,printReciboFolha,printRecibosMes,salvarReciboCfg,closeRecibo,addLinhaRecibo,delLinhaRecibo,setLinhaRecibo,imprimirReciboModal,openReciboColab,closeReciboColab,printReciboColab,delContaAlerta,verFechamento,receberFechamento,fecharReceberFech,confirmarReceberFech,delFechamento,fecharPreviewFech,salvarFechamento,baixarDocumento,editarDocumento,delDocumento,verPedido,fecharVerPed,faturarPed,fecharFaturarPed,confirmarFaturarPed,desfaturarPed,baixarPedArquivo,delPed,fecharPreviewPed,salvarPedidoPreview,editPed,fecharEditPed,salvarEditPed,analisePed,fecharAnalisePed,reprocessarFiscal,calcSimNota,delFatDir,toggleMovDono,anexarComprovante,enviarComprovante,verComprovante,carregarWhatsapp,waConectar,waDesconectar,waSalvarConfig,waTestarGrok,waAtualizarGrupos,waResumoAgora,verBoletoWa,verComprovanteAcerto,verPedidoWa};
// === ASSISTENTE IA (perguntar, alertas, resumo do mês, conferir extrato) ===
function iaEsc(t){return String(t==null?'':t).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));}
function iaMd(t){return iaEsc(t).replace(/\*([^*\n]+)\*/g,'<b>$1</b>').replace(/\n/g,'<br>');}
function iaAba(a){document.querySelectorAll('.ia-aba').forEach(b=>{b.classList.toggle('btn-primary',b.dataset.aba===a);b.classList.toggle('btn-secondary',b.dataset.aba!==a);});document.querySelectorAll('.ia-painel').forEach(p=>p.style.display=p.id==='ia-'+a?'':'none');}
document.querySelectorAll('.ia-aba').forEach(b=>b.addEventListener('click',()=>iaAba(b.dataset.aba)));
(function(){const ex=['Quanto gastei com combustível no mês passado?','Quais os 10 fornecedores que mais paguei este ano?','Quanto vence nos próximos 7 dias em todas as empresas?','Quanto paguei de energia (Cemig) por mês este ano?','Qual o total de saídas com nota (D) e sem nota (F) em novembro?'];
  const el=document.getElementById('ia-exemplos');if(el)el.innerHTML=ex.map(e=>'<button type="button" class="btn btn-secondary btn-sm" style="font-size:12px">'+iaEsc(e)+'</button>').join('');
  if(el)el.querySelectorAll('button').forEach(b=>b.addEventListener('click',()=>{document.getElementById('ia-pergunta').value=b.textContent;iaPerguntar();}));
  const m=document.getElementById('ia-resumo-mes');if(m)m.value=new Date().toISOString().substring(0,7);
  const p=document.getElementById('ia-pergunta');if(p)p.addEventListener('keydown',e=>{if(e.key==='Enter'&&(e.ctrlKey||e.metaKey))iaPerguntar();});})();
function iaTabela(linhas){if(!linhas||!linhas.length)return'<div style="opacity:.7">(nenhuma linha)</div>';const cols=Object.keys(linhas[0]);return'<div style="overflow:auto;max-height:260px"><table class="data-table" style="font-size:12px"><thead><tr>'+cols.map(c=>'<th>'+iaEsc(c)+'</th>').join('')+'</tr></thead><tbody>'+linhas.slice(0,60).map(l=>'<tr>'+cols.map(c=>'<td>'+iaEsc(typeof l[c]==='number'&&!Number.isInteger(l[c])?l[c].toFixed(2):l[c])+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';}
async function iaPerguntar(){
  const q=document.getElementById('ia-pergunta').value.trim();if(!q){toast('Escreva a pergunta','error');return;}
  const out=document.getElementById('ia-resposta'),btn=document.getElementById('ia-btn-perguntar');
  btn.disabled=true;out.innerHTML='<i class="fas fa-spinner fa-spin"></i> Pensando... (pode levar uns 20 segundos)';
  try{
    const r=await api('POST','/api/ia/perguntar',{pergunta:q});
    if(r.error){out.innerHTML='<div style="color:var(--red)">'+iaEsc(r.error)+'</div>';return;}
    out.innerHTML='<div class="panel" style="padding:14px;line-height:1.55">'+iaMd(r.resposta)+'</div>'
      +(r.observacao?'<div style="font-size:12px;opacity:.75;margin-top:6px">Premissas: '+iaEsc(r.observacao)+'</div>':'')
      +((r.consultas||[]).length?'<details style="margin-top:10px"><summary style="cursor:pointer;font-size:13px">Ver como a IA consultou ('+r.consultas.length+')</summary>'+r.consultas.map(c=>'<div style="margin:10px 0"><div style="font-size:12px"><b>'+iaEsc(c.para_que)+'</b></div><code style="display:block;white-space:pre-wrap;font-size:11px;opacity:.8;margin:4px 0">'+iaEsc(c.sql)+'</code>'+(c.erro?'<div style="color:var(--red)">'+iaEsc(c.erro)+'</div>':'')+(c.resultados||[]).map(x=>'<div style="font-size:12px;margin-top:4px">'+iaEsc(x.nome)+' — '+x.total_linhas+' linha(s)</div>'+iaTabela(x.linhas)).join('')+'</div>').join('')+'</details>':'');
  }catch(e){if(!e.trava)out.innerHTML='<div style="color:var(--red)">Erro: '+iaEsc(e.message)+'</div>';}
  finally{btn.disabled=false;}
}
let iaUltimosAlertas=null;
function iaBtnX(ei,tipo,i){return '<button type="button" class="btn btn-sm btn-secondary" style="padding:2px 8px;margin-left:6px;line-height:1.2" title="Alerta errado ou sem importância — dispensar (some e não volta)" data-ia-disp="'+ei+':'+tipo+':'+i+'"><i class="fas fa-times"></i></button>';}
async function iaAlertas(){
  const out=document.getElementById('ia-alertas-res');out.innerHTML='<i class="fas fa-spinner fa-spin"></i> Verificando...';
  const r=await api('GET','/api/ia/alertas'+(document.getElementById('ia-alertas-todas').checked?'?todas=1':''));
  if(r.error){out.innerHTML='<div style="color:var(--red)">'+iaEsc(r.error)+'</div>';return;}
  iaUltimosAlertas=r;iaAlertasRender();
}
function iaAlertasRender(){
  const r=iaUltimosAlertas,out=document.getElementById('ia-alertas-res');if(!r)return;
  const blocos=r.empresas.map((e,ei)=>{
    let h='';
    if(e.suspeitos.length)h+='<h4 style="margin:10px 0 6px">🚫 Lançamentos suspeitos ('+e.suspeitos.length+')</h4><table class="data-table" style="font-size:12px"><thead><tr><th>Data/Venc.</th><th>Onde</th><th>Descrição</th><th>Valor</th><th>Situação</th><th>Motivo</th><th></th></tr></thead><tbody>'+e.suspeitos.map((s,i)=>'<tr><td>'+fD(s.data)+'</td><td>'+(s.tabela==='acerto'?'Acerto':'Contas a Pagar')+'</td><td>'+iaEsc(s.descricao)+'</td><td>'+fmt(s.valor)+'</td><td>'+(s.pago?'paga':'<b style="color:var(--orange)">pendente</b>')+'</td><td>'+iaEsc(s.msg)+'</td><td style="white-space:nowrap">'+iaBtnX(ei,'s',i)+'</td></tr>').join('')+'</tbody></table>';
    if(e.vencidas.qtd)h+='<h4 style="margin:12px 0 6px">⏰ Vencidas sem pagar: '+e.vencidas.qtd+' ('+fmt(e.vencidas.total)+')</h4>'+e.vencidas.itens.map((v,i)=>'<div style="font-size:12px;margin:2px 0">• '+fD(v.vencimento)+' '+iaEsc(v.descricao)+' — '+fmt(v.valor)+iaBtnX(ei,'v',i)+'</div>').join('');
    if(e.categorias.length)h+='<h4 style="margin:12px 0 6px">📈 Gasto acima do normal (últimos 30 dias x média)</h4>'+e.categorias.map((c,i)=>'<div style="font-size:12px;margin:2px 0">• '+iaEsc(c.categoria)+': '+fmt(c.ultimos30)+' (média '+fmt(c.media)+')'+iaBtnX(ei,'c',i)+'</div>').join('');
    if(e.aumentos.length)h+='<h4 style="margin:12px 0 6px">⬆️ Conta fixa que subiu</h4>'+e.aumentos.map((x,i)=>'<div style="font-size:12px;margin:2px 0">• '+iaEsc(x.descricao)+': '+fmt(x.de)+' → '+fmt(x.para)+' (venc. '+fD(x.vencimento)+')'+iaBtnX(ei,'a',i)+'</div>').join('');
    if(e.semComprovante.qtd)h+='<div style="font-size:12px;opacity:.75;margin-top:10px">📎 '+e.semComprovante.qtd+' conta(s) paga(s) há mais de 15 dias sem comprovante anexado ('+fmt(e.semComprovante.total)+')</div>';
    return h?'<div class="panel" style="padding:12px;margin-bottom:12px"><h3 style="margin:0 0 4px">'+iaEsc(e.nome)+'</h3>'+h+'</div>':'';
  }).join('');
  const disp=r.dispensados||[];
  const hDisp=disp.length?'<details style="margin-top:16px"><summary style="cursor:pointer;font-size:13px">Alertas dispensados ('+disp.length+') — ver ou restaurar</summary>'+disp.map((d,i)=>'<div style="font-size:12px;margin:6px 0;display:flex;gap:8px;align-items:center"><span style="flex:1">• <b>'+iaEsc(d.empresaNome||d.empresa)+'</b> — '+iaEsc(d.titulo)+(d.detalhe?' <span style="opacity:.75">('+iaEsc(d.detalhe)+')</span>':'')+' <span style="opacity:.6">· dispensado por '+iaEsc(d.por||'?')+' em '+fD(d.em)+'</span></span><button type="button" class="btn btn-sm btn-secondary" data-ia-rest="'+i+'">Restaurar</button></div>').join('')+'</details>':'';
  out.innerHTML=(blocos||'<div class="panel" style="padding:14px">✅ Nada estranho encontrado.</div>')+hDisp;
  out.querySelectorAll('[data-ia-disp]').forEach(b=>b.addEventListener('click',()=>iaDispensar(b)));
  out.querySelectorAll('[data-ia-rest]').forEach(b=>b.addEventListener('click',()=>iaRestaurar(+b.dataset.iaRest)));
}
// ✕ ao lado do alerta: "está errado / não precisa" — some do quadro e do WhatsApp (dá para restaurar no fim da página)
async function iaDispensar(btn){
  const [ei,tipo,i]=btn.dataset.iaDisp.split(':');const e=iaUltimosAlertas.empresas[+ei];if(!e)return;
  const lista=tipo==='s'?e.suspeitos:tipo==='v'?e.vencidas.itens:tipo==='c'?e.categorias:e.aumentos;
  const x=lista[+i];if(!x||!x.chave)return;
  const item=tipo==='s'?{chave:x.chave,empresa:e.slug,regra:x.regra,titulo:x.descricao,detalhe:x.msg,valor:x.valor}
    :tipo==='v'?{chave:x.chave,empresa:e.slug,titulo:x.descricao,detalhe:'conta vencida em '+fD(x.vencimento),valor:x.valor}
    :tipo==='c'?{chave:x.chave,empresa:e.slug,titulo:x.categoria,detalhe:'gasto acima do normal: '+fmt(x.ultimos30)+' (média '+fmt(x.media)+')',valor:x.ultimos30}
    :{chave:x.chave,empresa:e.slug,titulo:x.descricao,detalhe:'conta fixa subiu: '+fmt(x.de)+' → '+fmt(x.para),valor:x.para};
  btn.disabled=true;
  let resp;try{resp=await api('POST','/api/ia/alertas/dispensar',{itens:[item]});}catch(err){btn.disabled=false;return;}
  if(!resp||!resp.ok||!resp.dispensados){btn.disabled=false;toast('Não consegui dispensar: '+((resp&&resp.error)||'erro'),'error');return;}
  lista.splice(+i,1);
  if(tipo==='v'){e.vencidas.qtd=Math.max(0,e.vencidas.qtd-1);e.vencidas.total=Math.max(0,e.vencidas.total-(Number(x.valor)||0));}
  (iaUltimosAlertas.dispensados=iaUltimosAlertas.dispensados||[]).unshift(Object.assign({},item,{empresaNome:e.nome,por:currentUser&&currentUser.nome,em:new Date().toISOString()}));
  iaAlertasRender();toast('Alerta dispensado — não volta a aparecer','info');
}
async function iaRestaurar(i){
  const d=(iaUltimosAlertas&&iaUltimosAlertas.dispensados||[])[i];if(!d)return;
  const r=await api('POST','/api/ia/alertas/restaurar',{chave:d.chave});
  if(r&&r.ok){toast('Alerta restaurado','info');iaAlertas();}else toast('Não consegui restaurar: '+((r&&r.error)||'erro'),'error');
}
async function iaAlertasWhats(){const r=await api('POST','/api/ia/alertas-whatsapp',{});toast(r&&r.ok?(r.nada?'Nada para alertar':'Enviado no WhatsApp'):'Não enviou: '+((r&&(r.motivo||r.error))||'erro'),r&&r.ok?'success':'error');}
let iaUltimoResumo='';
async function iaResumo(){
  const out=document.getElementById('ia-resumo-res'),btn=document.getElementById('ia-btn-resumo');btn.disabled=true;out.innerHTML='<i class="fas fa-spinner fa-spin"></i> Gerando resumo...';
  try{const r=await api('POST','/api/ia/resumo-mes',{mes:document.getElementById('ia-resumo-mes').value,todas:document.getElementById('ia-resumo-todas').checked});
    if(r.error){out.innerHTML='<div style="color:var(--red)">'+iaEsc(r.error)+'</div>';return;}
    iaUltimoResumo=r.texto||'';out.innerHTML='<div class="panel" style="padding:14px">'+iaMd(r.texto)+'</div>'+(r.semIA?'<div style="font-size:12px;opacity:.7">(sem IA: chave do Grok não configurada)</div>':'')+(r.erroIA?'<div style="font-size:12px;color:var(--orange)">IA indisponível ('+iaEsc(r.erroIA)+') — mostrando só os números.</div>':'');
  }finally{btn.disabled=false;}
}
async function iaResumoWhats(){if(!iaUltimoResumo){toast('Gere o resumo primeiro','error');return;}const r=await api('POST','/api/ia/enviar-whatsapp',{texto:'📊 *Resumo de '+document.getElementById('ia-resumo-mes').value.split('-').reverse().join('/')+'*\n\n'+iaUltimoResumo});toast(r&&r.ok?'Enviado no WhatsApp':'Não enviou: '+((r&&(r.motivo||r.error))||'erro'),r&&r.ok?'success':'error');}
let iaExt=null;
async function iaExtrato(){
  const f=document.getElementById('ia-extrato-arq').files[0];if(!f){toast('Escolha o arquivo do extrato','error');return;}
  const out=document.getElementById('ia-extrato-res'),btn=document.getElementById('ia-btn-extrato');btn.disabled=true;out.innerHTML='<i class="fas fa-spinner fa-spin"></i> Lendo o extrato... (PDF pode levar até 1 minuto)';
  try{
    const fd=new FormData();fd.append('arquivo',f);fd.append('dias',document.getElementById('ia-extrato-dias').value||'3');
    const resp=await fetch('/api/ia/extrato',{method:'POST',headers:{'Authorization':'Bearer '+authToken,'X-Empresa':currentEmpresa},body:fd});
    const r=await resp.json();
    if(r.error||r.erro){out.innerHTML='<div style="color:var(--red)">'+iaEsc(r.error||r.erro)+'</div>';return;}
    iaExt=r;iaExtratoRender();
  }catch(e){out.innerHTML='<div style="color:var(--red)">Erro: '+iaEsc(e.message)+'</div>';}
  finally{btn.disabled=false;}
}
function iaExtratoRender(){
  const r=iaExt,t=r.totais,out=document.getElementById('ia-extrato-res');
  let h='<div class="panel" style="padding:12px"><b>'+iaEsc((r.conta&&(r.conta.banco||'')+' '+(r.conta.conta||''))||'Extrato')+'</b> — '+fD(r.periodo.de)+' a '+fD(r.periodo.ate)+' · lido por '+(r.via==='ofx'?'OFX':'IA')
    +'<br>'+t.lancamentos+' lançamentos · saídas '+fmt(t.saidas)+' · entradas '+fmt(t.entradas)+'<br>✅ '+t.conciliados+' conferem com o Acerto · <b style="color:'+(t.saidas_sem_acerto?'var(--red)':'inherit')+'">'+t.saidas_sem_acerto+' saída(s) sem lançamento ('+fmt(t.valor_saidas_sem_acerto)+')</b></div>';
  if(r.saidas_sem_acerto.length)h+='<h4 style="margin:12px 0 6px">Saíram do banco e NÃO estão no Acerto</h4><table class="data-table" style="font-size:12px"><thead><tr><th>Data</th><th>Histórico do banco</th><th>Valor</th><th>Conta pendente com esse valor</th><th></th></tr></thead><tbody>'+r.saidas_sem_acerto.map((s,i)=>'<tr><td>'+fD(s.data)+'</td><td>'+iaEsc(s.descricao)+'</td><td>'+fmt(-s.valor)+'</td><td>'+(s.conta_pendente?'⚠️ '+iaEsc(s.conta_pendente.descricao)+' (venc. '+fD(s.conta_pendente.vencimento)+') — <b>ainda pendente</b>':'—')+'</td><td style="white-space:nowrap">'+(s.lancado?'<span style="color:var(--teal)">lançado</span>':(s.conta_pendente?'<button class="btn btn-sm btn-primary" data-ext-pagar="'+i+'">Marcar paga</button> ':'')+'<button class="btn btn-sm btn-secondary" data-ext-lancar="'+i+'">Lançar no Acerto</button>')+'</td></tr>').join('')+'</tbody></table>';
  if(r.duplicados_no_banco.length)h+='<h4 style="margin:12px 0 6px">Saíram 2 vezes no banco (mesmo dia, valor e histórico)</h4>'+r.duplicados_no_banco.map(s=>'<div style="font-size:12px">• '+fD(s.data)+' '+iaEsc(s.descricao)+' — '+fmt(-s.valor)+'</div>').join('');
  if(r.entradas_sem_acerto.length)h+='<details style="margin-top:12px"><summary style="cursor:pointer">Entradas no banco sem lançamento no Acerto ('+r.entradas_sem_acerto.length+')</summary>'+r.entradas_sem_acerto.map(s=>'<div style="font-size:12px">• '+fD(s.data)+' '+iaEsc(s.descricao)+' — '+fmt(s.valor)+'</div>').join('')+'</details>';
  if(r.acerto_sem_banco.length)h+='<details style="margin-top:8px"><summary style="cursor:pointer">No Acerto, mas não achei neste extrato ('+r.acerto_sem_banco.length+') — pode ter sido pago por outra conta ou em dinheiro</summary>'+r.acerto_sem_banco.map(a=>'<div style="font-size:12px">• '+fD(a.data)+' '+iaEsc(a.descricao)+' — '+fmt(a.saida)+'</div>').join('')+'</details>';
  out.innerHTML=h;
  out.querySelectorAll('[data-ext-lancar]').forEach(b=>b.addEventListener('click',async()=>{const s=r.saidas_sem_acerto[+b.dataset.extLancar];const desc=prompt('Descrição para o Acerto:',s.descricao);if(!desc)return;try{const x=await api('POST','/api/acerto',{data:s.data,descricao:desc,entrada:0,saida:-s.valor,categoria:'Outros',fornecedor:'',recorrente:false,tipo_nota:''});if(x&&x.ok){s.lancado=true;toast('Lançado no Acerto');iaExtratoRender();}}catch(e){}}));
  out.querySelectorAll('[data-ext-pagar]').forEach(b=>b.addEventListener('click',async()=>{const s=r.saidas_sem_acerto[+b.dataset.extPagar];const quem=prompt('Pago por (nome):',currentUser&&currentUser.nome||'');if(!quem)return;try{const x=await api('PUT','/api/contas-pagar/'+s.conta_pendente.id,{pago_por:quem});if(x&&x.ok){s.lancado=true;toast('Conta marcada como paga (foi para o Acerto)');iaExtratoRender();}}catch(e){}}));
}
Object.assign(window.NR,{iaPerguntar,iaAlertas,iaAlertasWhats,iaResumo,iaResumoWhats,iaExtrato});

// === ATENDIMENTO DE CLIENTES (IA) — configuração ===
async function cliCarregar(){
  const r=await api('GET','/api/clientes-ia/status');if(!r||r.error)return;
  document.getElementById('cli-modo').value=r.modo||'desligado';document.getElementById('cli-aviso').value=r.aviso||'';
  document.getElementById('cli-teste').value=(r.teste||[]).join('\n');document.getElementById('cli-loja').value=r.loja||'';
  const s=r.snapshot||{};
  document.getElementById('cli-snap').innerHTML=s.carregado?('Dados do InterNews: <b>'+s.clientes+'</b> clientes com carnê, <b>'+s.produtos+'</b> produtos · posição de '+fD(s.base_em)+' · recebidos '+new Date(s.recebido_em).toLocaleString('pt-BR')):'<span style="color:var(--orange)">Ainda não chegaram dados do InterNews (programa da ponte no PC da loja).</span>';
}
async function cliSalvar(){
  const body={modo:document.getElementById('cli-modo').value,aviso:document.getElementById('cli-aviso').value,loja:document.getElementById('cli-loja').value,
    teste:document.getElementById('cli-teste').value.split('\n').map(x=>x.replace(/\D/g,'')).filter(x=>x.length>=10)};
  if(body.modo==='todos'&&!confirm('A IA vai responder TODOS os clientes que mandarem mensagem para este número. Confirma?'))return;
  const r=await api('POST','/api/clientes-ia/config',body);toast(r&&r.ok?'Atendimento de clientes salvo':'Erro ao salvar',r&&r.ok?'success':'error');cliCarregar();
}
async function cliSimular(){
  const num=document.getElementById('cli-sim-num').value.replace(/\D/g,''),txt=document.getElementById('cli-sim-txt').value.trim();
  if(num.length<10||!txt){toast('Informe telefone com DDD e a mensagem','error');return;}
  const out=document.getElementById('cli-sim-out');out.textContent='...';
  const r=await api('POST','/api/clientes-ia/simular',{numero:num,texto:txt});
  out.innerHTML=r.error?'<span style="color:var(--red)">'+iaEsc(r.error)+'</span>':(r.respostas||[]).map(x=>{const f=/^\[foto enviada: (.*) \| (https?:\/\/\S+)\]$/.exec(x);return '<div style="padding:8px;margin:6px 0;border-radius:8px;background:var(--surface2)">🤖 '+(f?'<img src="'+iaEsc(f[2])+'" referrerpolicy="no-referrer" style="max-width:240px;max-height:240px;border-radius:6px;display:block"><small>'+iaEsc(f[1])+'</small>':iaMd(x))+'</div>';}).join('')+(r.autor?'<div style="font-size:12px;color:var(--text2)">Escrito por: '+iaEsc(r.autor)+'</div>':'')||'(sem resposta — conversa pausada para atendimento humano)';
  document.getElementById('cli-sim-txt').value='';
}
(function(){const n=document.getElementById('nav-configuracoes');if(n)n.addEventListener('click',()=>setTimeout(()=>{const p=document.getElementById('painelClientesIA');if(p&&p.offsetParent!==null)cliCarregar();},300));
  const t=document.getElementById('cli-sim-txt');if(t)t.addEventListener('keydown',e=>{if(e.key==='Enter')cliSimular();});})();
Object.assign(window.NR,{toggleEmpUser,cliCarregar,cliSalvar,cliSimular});

checkAuth();
})();
