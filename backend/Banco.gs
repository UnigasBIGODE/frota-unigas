/**
 * Frota Unigás: backend (Planilha Google = banco de dados, Drive = documentos, login e perfis).
 * Projeto Apps Script PRÓPRIO da frota (não misture com o Portal NC). Passo a passo: LEIAME-backend.md
 *
 * Propriedades do script (Configurações do projeto > Propriedades do script):
 *   ADMIN_EMAIL, ADMIN_SENHA  -> usadas só pelo instalar() para criar o primeiro administrador (apague ADMIN_SENHA depois)
 *   GEMINI_API_KEY                -> opcional: liga a Luma com IA (chave de https://aistudio.google.com/apikey). Fica SÓ aqui.
 *   GEMINI_MODEL                  -> opcional (padrão gemini-3.8-flash)
 *   DRIVE_FOLDER_ID           -> opcional; se vazio, cria a pasta "Frota Unigás - Documentos"
 */
var TABELAS = ['VEH', 'COND', 'DOCS', 'MULTAS', 'CHECK', 'MANUT', 'OCORR', 'USO', 'LOG', 'ARQ', 'CFG', 'CARR', 'ABAST', 'KMDIA', 'BID'];
var ABAS = { VEH: 'DB_Veiculos', CARR: 'DB_Carretinhas', COND: 'DB_Condutores', DOCS: 'DB_Documentos', MULTAS: 'DB_Multas', CHECK: 'DB_Checklists', MANUT: 'DB_Manutencoes', OCORR: 'DB_Ocorrencias', USO: 'DB_Uso_Frota', LOG: 'DB_Alertas', ARQ: 'DB_Arquivos', CFG: 'DB_Config', ABAST: 'DB_Abastecimentos', KMDIA: 'DB_Km_Diario', BID: 'DB_Cotacoes_BID' };
var ABA_USU = 'DB_Usuarios', ABA_SES = 'DB_Sessoes', ABA_AUD = 'DB_Auditoria';
var COLS_USU = ['id', 'nome', 'email', 'perfil', 'filiais', 'ativo', 'salt', 'hash', 'trocarSenha', 'tentativas', 'bloqueadoAte', 'criadoEm', 'ultimoLogin', 'condutorId', 'cpf'];
var PERFIS = {
  admin:    { nome: 'Administrador', escrita: TABELAS.slice(), usuarios: true },
  gestor:   { nome: 'Gestor',        escrita: ['VEH', 'CARR', 'COND', 'DOCS', 'MULTAS', 'CHECK', 'MANUT', 'OCORR', 'USO', 'LOG', 'ARQ', 'ABAST', 'KMDIA', 'BID'] },
  operador: { nome: 'Operador',      escrita: ['CHECK', 'OCORR', 'USO', 'ARQ', 'ABAST'] },
  consulta: { nome: 'Consulta',      escrita: [] },
  /* só enxerga o próprio cadastro e os veículos em seu nome; grava apenas por registrar_() */
  condutor: { nome: 'Condutor',      escrita: [], proprio: true }
};
var ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;
var SESSAO_H = 12, MAX_TENT = 5, BLOQ_MIN = 15, HASH_VOLTAS = 400;

/* ---------- instalação ---------- */
function instalar() {
  var ss = SpreadsheetApp.getActive();
  TABELAS.forEach(function (t) { aba_(ss, ABAS[t], ['chave', 'json (não editar)']); });
  aba_(ss, ABA_USU, COLS_USU); aba_(ss, ABA_SES, ['token_hash', 'usuario_id', 'criada', 'expira']); aba_(ss, ABA_AUD, ['quando', 'usuario', 'acao', 'detalhe']);
  var p = PropertiesService.getScriptProperties(), lock = LockService.getScriptLock(); lock.waitLock(25000);
  try {
    if (!usuarios_().length) {
      var em = String(p.getProperty('ADMIN_EMAIL') || '').trim().toLowerCase(), sn = String(p.getProperty('ADMIN_SENHA') || '');
      if (!em || !sn) throw new Error('Crie as propriedades ADMIN_EMAIL e ADMIN_SENHA (senha provisória) e rode instalar() de novo.');
      var erro = validaSenha_(sn); if (erro) throw new Error(erro);
      gravaUsuario_({ nome: 'Administrador', email: em, perfil: 'admin', filiais: ['*'], ativo: true, trocarSenha: true }, sn);
      Logger.log('Administrador criado: ' + em + '. No primeiro acesso o sistema pede a troca da senha. APAGUE a propriedade ADMIN_SENHA.');
    }
  } finally { lock.releaseLock(); }
  pastaRaiz_();
  Logger.log('Pronto. Agora implante como App da Web.');
}
function abaTab_(t) { return aba_(SpreadsheetApp.getActive(), ABAS[t], ['chave', 'json (não editar)']); }
function aba_(ss, nome, cab) {
  var sh = ss.getSheetByName(nome);
  if (!sh) { sh = ss.insertSheet(nome); sh.getRange(1, 1, 1, cab.length).setValues([cab]).setFontWeight('bold'); sh.setFrozenRows(1); }
  return sh;
}
function doGet() { return saida_({ ok: true, servico: 'Frota Unigás' }); }

/* ---------- utilidades ---------- */
function saida_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function falha_(msg, codigo) { return { erro: msg, codigo: codigo || '' }; }
function hex_(bytes) { return bytes.map(function (b) { return ('0' + ((b < 0 ? b + 256 : b) & 255).toString(16)).slice(-2); }).join(''); }
function sha_(txt) { return hex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, txt, Utilities.Charset.UTF_8)); }
function hashSenha_(senha, salt) { var h = sha_(salt + senha); for (var i = 0; i < HASH_VOLTAS; i++) h = sha_(h + salt + senha); return h; }
function aleat_(n) { var s = ''; while (s.length < n) s += Utilities.getUuid().replace(/-/g, ''); return s.slice(0, n); }
function senhaTemp_() { var al = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789', u = Utilities.getUuid().replace(/-/g, ''), s = ''; for (var i = 0; i < 10; i++) s += al.charAt(parseInt(u.substr(i * 2, 2), 16) % al.length); return s + '7a'; }
function validaSenha_(s) { s = String(s || ''); if (s.length < 8) return 'A senha precisa ter ao menos 8 caracteres.'; if (!/[A-Za-z]/.test(s) || !/\d/.test(s)) return 'A senha precisa ter letras e números.'; return ''; }
function agora_() { return new Date().getTime(); }
function auditar_(quem, acao, det) { try { var sh = SpreadsheetApp.getActive().getSheetByName(ABA_AUD); sh.appendRow([new Date(), quem || '-', acao, String(det || '').slice(0, 400)]); } catch (e) {} }

/* ---------- usuários e sessões ---------- */
function linhasAba_(nome) { var sh = SpreadsheetApp.getActive().getSheetByName(nome), n = sh.getLastRow() - 1, w = sh.getLastColumn(); return n > 0 ? sh.getRange(2, 1, n, w).getValues() : []; }
/* a planilha guarda CPF como número e perde os zeros da frente */
function cpf_(v) { var d = String(v === undefined || v === null ? '' : v).replace(/\D/g, ''); return d ? ('00000000000' + d).slice(-Math.max(11, d.length)) : ''; }
function cpfValido_(c) { if (!/^\d{11}$/.test(c) || /^(\d)\1{10}$/.test(c)) return false; for (var t = 9; t < 11; t++) { var s = 0; for (var i = 0; i < t; i++) s += Number(c.charAt(i)) * (t + 1 - i); if (((s * 10) % 11) % 10 !== Number(c.charAt(t))) return false; } return true; }
function quem_(u) { return u.email || u.nome || u.id; }
function paraUsuario_(r) { var o = {}; COLS_USU.forEach(function (c, i) { o[c] = r[i]; }); o.ativo = o.ativo === true || o.ativo === 'sim' || o.ativo === 'TRUE'; o.trocarSenha = o.trocarSenha === true || o.trocarSenha === 'sim' || o.trocarSenha === 'TRUE'; try { o.filiais = JSON.parse(o.filiais); } catch (e) { o.filiais = []; } o.cpf = cpf_(o.cpf); o.tentativas = Number(o.tentativas || 0); o.bloqueadoAte = Number(o.bloqueadoAte || 0); return o; }
function usuarios_() { return linhasAba_(ABA_USU).filter(function (r) { return r[0] !== ''; }).map(paraUsuario_); }
function linhaUsuario_(u) { return COLS_USU.map(function (c) { var v = u[c]; if (c === 'filiais') return JSON.stringify(v || []); if (c === 'ativo' || c === 'trocarSenha') return v ? 'sim' : 'nao'; return v === undefined || v === null ? '' : v; }); }
function salvaUsuario_(u) { var sh = SpreadsheetApp.getActive().getSheetByName(ABA_USU), n = sh.getLastRow() - 1, ids = n > 0 ? sh.getRange(2, 1, n, 1).getValues() : [], i = -1; ids.forEach(function (r, k) { if (String(r[0]) === String(u.id)) i = k; }); var lin = linhaUsuario_(u); sh.getRange(1, 1, 1, COLS_USU.length).setValues([COLS_USU]); if (i < 0) sh.appendRow(lin); else sh.getRange(i + 2, 1, 1, COLS_USU.length).setValues([lin]); }
function gravaUsuario_(d, senha) { var u = { id: 'U' + aleat_(8), nome: d.nome, email: d.email, perfil: d.perfil, filiais: d.filiais, ativo: d.ativo !== false, salt: aleat_(16), hash: '', trocarSenha: !!d.trocarSenha, tentativas: 0, bloqueadoAte: 0, criadoEm: new Date().toISOString(), ultimoLogin: '', condutorId: d.condutorId || '', cpf: d.cpf || '' }; u.hash = hashSenha_(senha, u.salt); salvaUsuario_(u); return u; }
function publico_(u) { return { id: u.id, nome: u.nome, email: u.email, perfil: u.perfil, perfilNome: (PERFIS[u.perfil] || {}).nome || u.perfil, filiais: u.filiais, ativo: u.ativo, trocarSenha: u.trocarSenha, ultimoLogin: u.ultimoLogin, criadoEm: u.criadoEm, condutorId: String(u.condutorId || ''), cpf: u.cpf || '' }; }
function sessoes_() { return linhasAba_(ABA_SES); }
function criaSessao_(u) {
  var tk = aleat_(40), sh = SpreadsheetApp.getActive().getSheetByName(ABA_SES), agora = agora_(), vivas = sessoes_().filter(function (r) { return Number(r[3]) > agora; });
  sh.clearContents(); sh.getRange(1, 1, 1, 4).setValues([['token_hash', 'usuario_id', 'criada', 'expira']]);
  if (vivas.length) sh.getRange(2, 1, vivas.length, 4).setValues(vivas);
  var exp = agora + SESSAO_H * 3600000; sh.appendRow([sha_(tk), u.id, agora, exp]); return { token: tk, expira: exp };
}
function encerraSessoes_(uid, exceto) {
  var sh = SpreadsheetApp.getActive().getSheetByName(ABA_SES), vivas = sessoes_().filter(function (r) { return String(r[1]) !== String(uid) || (exceto && r[0] === exceto); });
  sh.clearContents(); sh.getRange(1, 1, 1, 4).setValues([['token_hash', 'usuario_id', 'criada', 'expira']]);
  if (vivas.length) sh.getRange(2, 1, vivas.length, 4).setValues(vivas);
}
function autentica_(token) {
  if (!token) return null; var h = sha_(String(token)), agora = agora_(), achada = null;
  sessoes_().forEach(function (r) { if (r[0] === h && Number(r[3]) > agora) achada = r; });
  if (!achada) return null;
  var u = usuarios_().filter(function (x) { return x.id === achada[1]; })[0];
  if (!u || !u.ativo) return null; u.tokenHash = h; return u;
}

/* ---------- roteador ---------- */
function doPost(e) {
  try {
    var req = JSON.parse((e && e.postData && e.postData.contents) || '{}'), a = req.acao;
    if (a === 'login') return saida_(login_(req));
    var u = autentica_(req.token);
    if (!u) return saida_(falha_('Sessão expirada. Entre novamente.', 'sessao'));
    if (a === 'eu') return saida_({ ok: true, usuario: publico_(u) });
    if (a === 'logout') { var l = LockService.getScriptLock(); l.waitLock(25000); try { encerraSessoes_(u.id, null); auditar_(quem_(u), 'logout', ''); } finally { l.releaseLock(); } return saida_({ ok: true }); }
    if (a === 'trocarSenha') return saida_(trocarSenha_(u, req));
    if (u.trocarSenha) return saida_(falha_('Troque a senha provisória antes de continuar.', 'senha'));
    if (!PERFIS[u.perfil]) return saida_(falha_('Perfil inválido. Procure o administrador.', 'perm'));
    if (PERFIS[u.perfil].proprio) return saida_(rotaCondutor_(u, a, req));
    if (a === 'ler') return saida_(ler_(u));
    if (a === 'versoes') return saida_({ versoes: versoes_() });
    if (a === 'salvar') return saida_(salvar_(u, req));
    if (a === 'arquivo') return saida_(arquivo_(u, req));
    if (a === 'baixar') return saida_(baixar_(u, req));
    if (a === 'usuarios') return saida_(admUsuarios_(u, req));
    if (a === 'auditoria') return saida_(admAuditoria_(u, req));
    if (a === 'luma') return saida_(luma_(u, req));
    return saida_(falha_('Ação desconhecida.'));
  } catch (err) { return saida_(falha_('Erro no servidor: ' + String(err).slice(0, 200))); }
}

function login_(req) {
  var email = String(req.email || '').trim().toLowerCase(), senha = String(req.senha || ''), msg = 'Login ou senha incorretos.', cpfL = email.indexOf('@') < 0 ? email.replace(/\D/g, '') : '';
  if (!email || !senha) return falha_(msg);
  var lock = LockService.getScriptLock(); lock.waitLock(25000);
  try {
    var u = usuarios_().filter(function (x) { return email.indexOf('@') >= 0 ? String(x.email).trim().toLowerCase() === email : cpfL.length === 11 && x.perfil === 'condutor' && x.cpf === cpfL; })[0];
    if (!u) { auditar_(email, 'login_falhou', 'login não cadastrado'); return falha_(msg); }
    if (u.bloqueadoAte > agora_()) return falha_('Acesso bloqueado por tentativas. Tente de novo em ' + Math.ceil((u.bloqueadoAte - agora_()) / 60000) + ' min.');
    if (hashSenha_(senha, u.salt) !== u.hash) {
      u.tentativas++; if (u.tentativas >= MAX_TENT) { u.bloqueadoAte = agora_() + BLOQ_MIN * 60000; u.tentativas = 0; auditar_(email, 'bloqueio', 'excesso de tentativas'); }
      salvaUsuario_(u); auditar_(email, 'login_falhou', 'senha incorreta (tentativa ' + (u.tentativas || MAX_TENT) + ' de ' + MAX_TENT + ')'); return falha_(msg);
    }
    if (!u.ativo) { auditar_(email, 'login_falhou', 'usuário inativo'); return falha_('Usuário desativado. Procure o administrador.'); }
    u.tentativas = 0; u.bloqueadoAte = 0; u.ultimoLogin = new Date().toISOString(); salvaUsuario_(u);
    var s = criaSessao_(u); auditar_(email, 'login', ''); return { ok: true, token: s.token, expira: s.expira, usuario: publico_(u) };
  } finally { lock.releaseLock(); }
}
function trocarSenha_(u, req) {
  var erro = validaSenha_(req.nova); if (erro) return falha_(erro);
  var lock = LockService.getScriptLock(); lock.waitLock(25000);
  try {
    var atual = usuarios_().filter(function (x) { return x.id === u.id; })[0];
    if (hashSenha_(String(req.atual || ''), atual.salt) !== atual.hash) return falha_('A senha atual não confere.');
    if (String(req.atual) === String(req.nova)) return falha_('A nova senha precisa ser diferente da atual.');
    atual.salt = aleat_(16); atual.hash = hashSenha_(req.nova, atual.salt); atual.trocarSenha = false; salvaUsuario_(atual);
    encerraSessoes_(u.id, u.tokenHash); auditar_(quem_(u), 'senha_trocada', ''); return { ok: true, usuario: publico_(atual) };
  } finally { lock.releaseLock(); }
}

/* ---------- escopo por filial ---------- */
function todasLinhas_(t) { var sh = abaTab_(t), n = sh.getLastRow() - 1; return n > 0 ? sh.getRange(2, 2, n, 1).getValues().map(function (r) { return r[0]; }).filter(String) : []; }
function escopo_(u) { var f = u.filiais || []; return f.indexOf('*') >= 0 ? null : f; }
function mapas_(extraVeh, extraCond) {
  var vf = {}, cf = {};
  todasLinhas_('VEH').concat(extraVeh || []).forEach(function (s) { try { var o = JSON.parse(s); vf[o.placa] = o.filial; } catch (e) {} });
  todasLinhas_('COND').concat(extraCond || []).forEach(function (s) { try { var o = JSON.parse(s); cf[o.id] = o.filial; } catch (e) {} });
  return { vf: vf, cf: cf };
}
function filialDe_(t, o, m) {
  if (t === 'VEH' || t === 'COND' || t === 'LOG') return o.filial;
  if (t === 'DOCS') return o.dono === 'carretinha' ? null : o.dono === 'veiculo' ? m.vf[o.ref] : m.cf[o.ref];
  if (t === 'MULTAS' || t === 'CHECK' || t === 'MANUT' || t === 'OCORR' || t === 'USO' || t === 'ABAST' || t === 'KMDIA' || t === 'BID') return m.vf[o.placa];
  return null;
}
function dentro_(esc, f) { return esc === null || f === null || (f !== undefined && esc.indexOf(f) >= 0); }
function chaveDe_(t, o) { return t === 'VEH' || t === 'CARR' ? o.placa : t === 'CFG' ? 'cfg' : o.id; }

function versoes_() { var p = PropertiesService.getScriptProperties(), o = {}; TABELAS.forEach(function (t) { o[t] = Number(p.getProperty('v_' + t) || 0); }); return o; }
function ler_(u) {
  var esc = escopo_(u), m = esc === null ? null : mapas_(), tab = {};
  TABELAS.forEach(function (t) {
    var rows = todasLinhas_(t);
    if (esc !== null) rows = rows.filter(function (s) { try { return dentro_(esc, filialDe_(t, JSON.parse(s), m)); } catch (e) { return false; } });
    tab[t] = rows;
  });
  return { tabelas: tab, versoes: versoes_(), usuario: publico_(u) };
}

function salvar_(u, req) {
  var t = req.tabela; if (TABELAS.indexOf(t) < 0) return falha_('Tabela inválida.');
  if (PERFIS[u.perfil].escrita.indexOf(t) < 0) return falha_('Seu perfil não pode alterar estes dados.', 'perm');
  var lock = LockService.getScriptLock(); lock.waitLock(25000);
  try {
    var p = PropertiesService.getScriptProperties(), atual = Number(p.getProperty('v_' + t) || 0);
    if (req.base !== undefined && req.base !== null && Number(req.base) !== atual) return { conflito: true, versao: atual };
    var linhas = (req.linhas || []).slice(), esc = escopo_(u), antes = todasLinhas_(t).length;
    if (t === 'CFG' && linhas.length > 1) return falha_('Configuração inválida.');
    if (esc !== null) {
      var velhas = todasLinhas_(t), obj = linhas.map(function (s) { return JSON.parse(s); }), extraV = [], extraC = [];
      if (t === 'VEH') extraV = linhas; if (t === 'COND') extraC = linhas;
      var m = mapas_(extraV, extraC), mapaVelho = {}, retidas = [], finais = [];
      velhas.forEach(function (s) { var o = JSON.parse(s); mapaVelho[chaveDe_(t, o)] = s; if (!dentro_(esc, filialDe_(t, o, m))) retidas.push(s); });
      linhas.forEach(function (s, i) {
        var o = obj[i], k = chaveDe_(t, o), f = filialDe_(t, o, m);
        if (dentro_(esc, f)) { if (mapaVelho[k] !== undefined) { var vo = JSON.parse(mapaVelho[k]); if (!dentro_(esc, filialDe_(t, vo, m))) return; } finais.push(s); }
        else if (mapaVelho[k] !== undefined && dentro_(esc, filialDe_(t, JSON.parse(mapaVelho[k]), m))) finais.push(mapaVelho[k]);
      });
      linhas = finais.concat(retidas);
    }
    var objs = linhas.map(function (s) { return JSON.parse(s); });
    if (t === 'ARQ') objs.forEach(function (o) { if (o.url && !/^https:\/\/(drive|docs)\.google\.com\//.test(o.url)) o.url = ''; });
    var cols = [], vis = {};
    objs.slice(0, 300).forEach(function (o) { Object.keys(o).forEach(function (k) { var v = o[k]; if (k.charAt(0) === '_' || vis[k]) return; if (v === null || typeof v === 'object') return; vis[k] = true; cols.push(k); }); });
    var tz = Session.getScriptTimeZone();
    var dados = objs.map(function (o, i) {
      var row = [String(chaveDe_(t, o) === undefined ? i + 1 : chaveDe_(t, o)), t === 'ARQ' ? JSON.stringify(o) : linhas[i]];
      cols.forEach(function (k) { var v = o[k]; if (typeof v === 'string' && ISO.test(v)) v = Utilities.formatDate(new Date(v), tz, 'dd/MM/yyyy HH:mm'); row.push(v === undefined || v === null || typeof v === 'object' ? '' : v); });
      return row;
    });
    var sh = abaTab_(t), larg = 2 + cols.length;
    sh.clearContents(); sh.getRange(1, 1, 1, larg).setValues([['chave', 'json (não editar)'].concat(cols)]).setFontWeight('bold');
    if (dados.length) sh.getRange(2, 1, dados.length, larg).setValues(dados);
    sh.setFrozenRows(1);
    var nova = atual + 1; p.setProperty('v_' + t, String(nova));
    auditar_(quem_(u), 'salvar ' + t, antes + ' -> ' + dados.length + ' registros');
    return { ok: true, versao: nova, linhas: dados.length };
  } finally { lock.releaseLock(); }
}

/* ---------- acesso do condutor ----------
 * Lista fechada de ações. Ele nunca recebe dados de outros condutores ou veículos e nunca regrava tabelas: só acrescenta checklist e aviso. */
var CHAVE_ID = /^[a-z0-9_]{2,40}$/i;
function rotaCondutor_(u, a, req) {
  if (a === 'ler') return lerCondutor_(u);
  if (a === 'versoes') return { versoes: versoes_() };
  if (a === 'registrar') return registrar_(u, req);
  if (a === 'arquivo') return arquivo_(u, req);
  if (a === 'baixar') return baixar_(u, req);
  return falha_('Seu perfil não pode fazer esta ação.', 'perm');
}
function objs_(t) { return todasLinhas_(t).map(function (s) { try { return JSON.parse(s); } catch (e) { return null; } }).filter(Boolean); }
function meus_(u) {
  var cid = String(u.condutorId || ''), r = { cid: cid, cond: null, veic: [], placas: {} }; if (!cid) return r;
  r.cond = objs_('COND').filter(function (c) { return String(c.id) === cid; })[0] || null;
  if (!r.cond || r.cond.status === 'Desligado') { r.cond = null; return r; }
  var emUso = {}; objs_('USO').forEach(function (x) { if (String(x.condutorId) === cid && !x.retorno) emUso[x.placa] = true; });
  r.veic = objs_('VEH').filter(function (v) { return String(v.condutorId || '') === cid || emUso[v.placa]; });
  r.veic.forEach(function (v) { r.placas[v.placa] = true; }); return r;
}
function lerCondutor_(u) {
  var m = meus_(u), tab = {}, arq = {}; TABELAS.forEach(function (t) { tab[t] = []; });
  if (m.cond) {
    var meu = function (o) { return String(o.condutorId || '') === m.cid; }, sem = function (o, ks) { ks.forEach(function (k) { delete o[k]; }); return o; };
    tab.COND = [sem(m.cond, ['obsLog'])];
    tab.VEH = m.veic.map(function (v) { return sem(v, ['obsLog', 'locacao', 'locIni', 'locFim', 'locadora', 'kmContrato']); });
    tab.DOCS = objs_('DOCS').filter(function (d) { return (d.dono === 'veiculo' && m.placas[d.ref]) || (d.dono === 'condutor' && String(d.ref) === m.cid); });
    tab.MULTAS = objs_('MULTAS').filter(meu); tab.CHECK = objs_('CHECK').filter(meu); tab.OCORR = objs_('OCORR').filter(meu);
    tab.DOCS.forEach(function (d) { arq[d.arqId] = true; }); tab.MULTAS.forEach(function (x) { arq[x.arqId] = true; arq[x.compId] = true; });
    tab.CHECK.concat(tab.OCORR).forEach(function (x) { (x.anexos || []).forEach(function (i) { arq[i] = true; }); });
    tab.ARQ = objs_('ARQ').filter(function (a) { return a.id && arq[a.id]; });
  }
  Object.keys(tab).forEach(function (t) { tab[t] = tab[t].map(function (o) { return JSON.stringify(o); }); });
  return { tabelas: tab, versoes: versoes_(), usuario: publico_(u) };
}
function celula_(v, tz) { if (v === undefined || v === null || typeof v === 'object') return ''; if (typeof v !== 'string') return v; if (ISO.test(v)) return Utilities.formatDate(new Date(v), tz, 'dd/MM/yyyy HH:mm'); return /^[=+\-@]/.test(v) ? "'" + v : v; }
function linhaVisivel_(sh, chave, o) { var n = Math.max(2, sh.getLastColumn()), cab = sh.getRange(1, 1, 1, n).getValues()[0], tz = Session.getScriptTimeZone(); return cab.map(function (k, i) { return i === 0 ? String(chave) : i === 1 ? JSON.stringify(o) : celula_(o[k], tz); }); }
function acrescenta_(t, o) { var sh = abaTab_(t), l = linhaVisivel_(sh, chaveDe_(t, o), o); sh.getRange(sh.getLastRow() + 1, 1, 1, l.length).setValues([l]); return sobeVersao_(t); }
function sobeVersao_(t) { var p = PropertiesService.getScriptProperties(), n = Number(p.getProperty('v_' + t) || 0) + 1; p.setProperty('v_' + t, String(n)); return n; }
function registrar_(u, req) {
  var t = req.tabela; if (t !== 'CHECK' && t !== 'OCORR') return falha_('Registro inválido.', 'perm');
  var bruto = String(req.registro || ''); if (bruto.length > 30000) return falha_('Registro grande demais.', 'dados');
  var e; try { e = JSON.parse(bruto); } catch (x) { return falha_('Registro inválido.', 'dados'); }
  if (!e || !CHAVE_ID.test(String(e.id || '')) || !ISO.test(String(e.data || '')) || new Date(e.data).getTime() > agora_() + 86400000) return falha_('Data ou registro inválido.', 'dados');
  var txt = function (v, n) { return String(v === undefined || v === null ? '' : v).slice(0, n); }, lista = function (v) { return (Array.isArray(v) ? v : []).slice(0, 40).map(function (x) { return txt(x, 300); }); };
  var lock = LockService.getScriptLock(); lock.waitLock(25000);
  try {
    var m = meus_(u); if (!m.cond || !m.placas[e.placa]) return falha_('Este veículo não está no seu nome. Fale com a frota.', 'dados');
    var igual = objs_(t).filter(function (x) { return String(x.id) === String(e.id); })[0];
    if (igual) return String(igual.condutorId) === m.cid && igual.origem === 'condutor' ? { ok: true, repetido: true, versoes: versoes_() } : falha_('Registro já existe.', 'dados');
    var anexos = lista(e.anexos), novos = [], arqs = objs_('ARQ'), ex = {}; arqs.forEach(function (a) { ex[a.id] = true; });
    (Array.isArray(req.arquivos) ? req.arquivos : []).slice(0, 20).forEach(function (a) {
      if (!a || anexos.indexOf(a.id) < 0 || ex[a.id] || !CHAVE_ID.test(String(a.id))) return; var f; try { f = DriveApp.getFileById(String(a.driveId)); if (String(f.getDescription() || '').split('enviado por ').pop() !== (u.email || u.id)) return; } catch (x) { return; }
      novos.push({ id: a.id, name: txt(a.name, 120), type: txt(a.type, 80), size: Number(a.size) || 0, url: f.getUrl(), driveId: f.getId() });
    });
    anexos = anexos.filter(function (i) { return novos.some(function (a) { return a.id === i; }); });
    var o = { id: e.id, placa: e.placa, condutorId: m.cid, data: e.data, tipo: txt(e.tipo, 60), anexos: anexos, origem: 'condutor', visto: false, enviadoEm: new Date().toISOString() };
    if (t === 'CHECK') {
      var km = Number(e.km); if (!(km >= 0 && km < 3000000)) return falha_('Quilometragem inválida.', 'dados');
      var notas = {}; Object.keys(e.notas || {}).slice(0, 40).forEach(function (k) { notas[txt(k, 300)] = txt(e.notas[k], 500); });
      o.mod = 2; o.tipo = e.tipo === 'Retorno' ? 'Retorno' : 'Saída'; o.itens = lista(e.itens); o.na = lista(e.na); o.notas = notas; o.hora = /^\d{2}:\d{2}$/.test(e.hora) ? e.hora : ''; o.comb = txt(e.comb, 20); o.km = km; o.obs = txt(e.obs, 2000);
      o.resultado = !o.itens.length ? 'Conforme' : e.resultado === 'Reprovado' ? 'Reprovado' : 'Com pendências'; o.fotoEtq = anexos.indexOf(e.fotoEtq) >= 0 ? e.fotoEtq : null;
    } else { o.desc = txt(e.desc, 3000); if (!o.tipo || !o.desc.trim()) return falha_('Informe o tipo e a descrição.', 'dados'); }
    novos.forEach(function (a) { acrescenta_('ARQ', a); });
    acrescenta_(t, o);
    if (t === 'CHECK') kmVeiculo_(o.placa, o.km);
    auditar_(quem_(u), 'condutor registrou ' + t, o.placa + ' · ' + o.tipo + (o.resultado ? ' · ' + o.resultado : ''));
    return { ok: true, versoes: versoes_() };
  } finally { lock.releaseLock(); }
}
/* km do checklist só sobe, e no máximo 5.000 km por vez, para um erro de digitação não estragar o cadastro */
function kmVeiculo_(placa, km) {
  var sh = abaTab_('VEH'), n = sh.getLastRow() - 1; if (n < 1) return; var v = sh.getRange(2, 2, n, 1).getValues();
  for (var i = 0; i < n; i++) { var o; try { o = JSON.parse(v[i][0]); } catch (e) { continue; } if (o.placa !== placa) continue; var a = Number(o.km) || 0; if (km <= a || (a > 0 && km - a > 5000)) return; o.km = km; var l = linhaVisivel_(sh, placa, o); sh.getRange(i + 2, 1, 1, l.length).setValues([l]); sobeVersao_('VEH'); return; }
}

/* ---------- Drive ---------- */
function pastaRaiz_() {
  var p = PropertiesService.getScriptProperties(), id = p.getProperty('DRIVE_FOLDER_ID');
  if (id) return DriveApp.getFolderById(id);
  var f = DriveApp.createFolder('Frota Unigás - Documentos'); p.setProperty('DRIVE_FOLDER_ID', f.getId()); return f;
}
function sub_(raiz, nome) { var it = raiz.getFoldersByName(nome); return it.hasNext() ? it.next() : raiz.createFolder(nome); }
function arquivo_(u, req) {
  var prop = PERFIS[u.perfil].proprio;
  if (!prop && PERFIS[u.perfil].escrita.indexOf('ARQ') < 0) return falha_('Seu perfil não pode enviar arquivos.', 'perm');
  if (prop) {
    if (!meus_(u).placas[String(req.placa || '')]) return falha_('Este veículo não está no seu nome.', 'perm');
    if (req.categoria !== 'Checklists' && req.categoria !== 'Ocorrências') return falha_('Categoria inválida.', 'perm');
    if (!/^(image\/(jpeg|png|webp|gif|heic|heif)|application\/pdf)$/.test(String(req.tipo || ''))) return falha_('Envie foto ou PDF.', 'perm');
  }
  var bytes = Utilities.base64Decode(req.base64 || '');
  if (!bytes.length) return falha_('Arquivo vazio.');
  if (bytes.length > 20 * 1024 * 1024) return falha_('Arquivo acima de 20 MB.');
  var nome = String(req.nome || 'arquivo').replace(/[\\/:*?"<>|]/g, '_').slice(0, 120);
  var limpa = function (t, n) { return String(t || '').replace(/[\\/:*?"<>|]/g, '_').replace(/\s+/g, ' ').trim().slice(0, n); };
  var lockA = LockService.getScriptLock(); lockA.waitLock(25000); var f;
  try {
  var raiz = pastaRaiz_(), placa = String(req.placa || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8), colab = limpa(req.colaborador, 60), cat = limpa(req.categoria, 40) || 'Documentos', pasta, ctx = '';
  /* Veículos/PLACA/Categoria  ou  Colaboradores/Nome/Categoria; sem vínculo, cai em uma pasta geral */
  if (placa) { pasta = sub_(sub_(sub_(raiz, 'Veículos'), placa), cat); ctx = 'Veículo ' + placa; }
  else if (colab) { pasta = sub_(sub_(sub_(raiz, 'Colaboradores'), colab), cat); ctx = 'Colaborador ' + colab; }
  else pasta = sub_(raiz, limpa(req.pasta, 60) || 'Geral');
  f = pasta.createFile(Utilities.newBlob(bytes, req.tipo || 'application/octet-stream', nome));
  try { f.setDescription((ctx ? ctx + ' · ' : '') + cat + ' · enviado por ' + (u.email || u.id)); } catch (e) {}
  } finally { lockA.releaseLock(); }
  auditar_(quem_(u), 'arquivo', nome + ' (' + bytes.length + ' bytes)');
  return { ok: true, id: f.getId(), url: f.getUrl(), nome: f.getName() };
}
/* entrega o arquivo ao usuário logado, sem exigir acesso ao Drive; só serve arquivos registrados em DB_Arquivos (o condutor, só os dele) */
function baixar_(u, req) {
  var id = String(req.id || ''), ok = (PERFIS[u.perfil].proprio ? lerCondutor_(u).tabelas.ARQ : todasLinhas_('ARQ')).some(function (s) { try { return JSON.parse(s).driveId === id; } catch (e) { return false; } });
  if (!id || !ok) return falha_('Arquivo não encontrado.');
  var f = DriveApp.getFileById(id), b = f.getBlob();
  if (b.getBytes().length > 15 * 1024 * 1024) return falha_('Arquivo grande demais para abrir aqui. Abra pelo Drive.');
  return { ok: true, nome: f.getName(), tipo: b.getContentType(), base64: Utilities.base64Encode(b.getBytes()) };
}

/* ---------- administração ---------- */
function admUsuarios_(u, req) {
  if (!PERFIS[u.perfil].usuarios) return falha_('Apenas administradores gerenciam usuários.', 'perm');
  var op = req.op, lock = LockService.getScriptLock(); lock.waitLock(25000);
  try {
    var todos = usuarios_();
    if (op === 'listar') return { ok: true, usuarios: todos.map(publico_), perfis: Object.keys(PERFIS).map(function (k) { return { id: k, nome: PERFIS[k].nome }; }) };
    var d = req.dados || {};
    if (op === 'criar') {
      var email = String(d.email || '').trim().toLowerCase(), nome = String(d.nome || '').trim();
      if (!PERFIS[d.perfil]) return falha_('Perfil inválido.');
      if (!nome || (d.perfil !== 'condutor' && !loginValido_(email))) return falha_('Informe nome e um e-mail válido.');
      var cpfN = d.perfil === 'condutor' ? cpf_(d.cpf) : '', el = loginCond_(d.perfil, email, cpfN, todos, ''); if (el) return falha_(el);
      var ehC = d.perfil === 'condutor', ev = ehC ? vinculo_(d.condutorId, todos, '') : ''; if (ev) return falha_(ev);
      if (email && todos.some(function (x) { return String(x.email).toLowerCase() === email; })) return falha_('Já existe um usuário com este e-mail.');
      var fil = ehC ? [] : filiaisValidas_(d); if (!ehC && !fil.length) return falha_('Escolha ao menos uma filial.');
      var def = String(d.senha || ''), es = def ? validaSenha_(def) : ''; if (es) return falha_(es);
      /* senha escolhida pelo administrador, ou gerada (nesse caso a troca no 1º acesso é obrigatória) */
      var tmp = def || senhaTemp_(), n = gravaUsuario_({ nome: nome, email: email, perfil: d.perfil, filiais: fil, ativo: true, trocarSenha: !def || d.trocarSenha !== false, condutorId: ehC ? String(d.condutorId) : '', cpf: cpfN }, tmp);
      auditar_(quem_(u), 'usuario_criado', (email || nome) + ' (' + d.perfil + ')'); return { ok: true, usuario: publico_(n), senhaProvisoria: tmp };
    }
    var alvo = todos.filter(function (x) { return x.id === req.id; })[0]; if (!alvo) return falha_('Usuário não encontrado.');
    var admins = todos.filter(function (x) { return x.perfil === 'admin' && x.ativo; });
    if (op === 'editar') {
      var perfil = d.perfil !== undefined ? d.perfil : alvo.perfil, ativo = d.ativo !== undefined ? !!d.ativo : alvo.ativo;
      if (!PERFIS[perfil]) return falha_('Perfil inválido.');
      var ehC2 = perfil === 'condutor', cid2 = ehC2 ? String(d.condutorId !== undefined ? d.condutorId : alvo.condutorId || '') : '', ev2 = ehC2 ? vinculo_(cid2, todos, alvo.id) : ''; if (ev2) return falha_(ev2);
      var fil2 = ehC2 ? [] : d.filiais !== undefined ? filiaisValidas_(d) : alvo.filiais; if (!ehC2 && !fil2.length) return falha_('Escolha ao menos uma filial.');
      if (alvo.perfil === 'admin' && alvo.ativo && (perfil !== 'admin' || !ativo) && admins.length < 2) return falha_('Precisa existir ao menos um administrador ativo.');
      if (alvo.id === u.id && (perfil !== 'admin' || !ativo)) return falha_('Você não pode remover o seu próprio acesso de administrador.');
      var nomeNovo = d.nome !== undefined ? String(d.nome).trim() : alvo.nome; if (!nomeNovo) return falha_('Informe o nome.');
      var emailNovo = d.email !== undefined ? String(d.email).trim().toLowerCase() : String(alvo.email).toLowerCase(), mudouEmail = emailNovo !== String(alvo.email).toLowerCase();
      var cpf2 = perfil === 'condutor' ? cpf_(d.cpf !== undefined ? d.cpf : alvo.cpf) : '', el2 = loginCond_(perfil, emailNovo, cpf2, todos, alvo.id); if (el2) return falha_(el2);
      if (perfil !== 'condutor' && !loginValido_(emailNovo)) return falha_('Este perfil precisa de um e-mail como login.');
      if (mudouEmail) {
        if (emailNovo && !loginValido_(emailNovo)) return falha_('Informe um e-mail válido.');
        if (emailNovo && todos.some(function (x) { return x.id !== alvo.id && String(x.email).toLowerCase() === emailNovo; })) return falha_('Já existe um usuário com este e-mail.');
        alvo.email = emailNovo;
      }
      var perfilAntes = alvo.perfil;
      alvo.nome = nomeNovo; alvo.perfil = perfil; alvo.ativo = ativo; alvo.filiais = fil2; var trocouC = String(alvo.condutorId || '') !== cid2 || alvo.cpf !== cpf2; alvo.condutorId = cid2; alvo.cpf = cpf2; if (req.desbloquear || mudouEmail) { alvo.tentativas = 0; alvo.bloqueadoAte = 0; } salvaUsuario_(alvo);
      if (!ativo || perfil !== perfilAntes || mudouEmail || trocouC) encerraSessoes_(alvo.id, alvo.id === u.id ? sha_(String(req.token)) : null);
      auditar_(quem_(u), 'usuario_editado', quem_(alvo) + ' -> ' + perfil + (ativo ? '' : ' (desativado)')); return { ok: true, usuario: publico_(alvo) };
    }
    if (op === 'remover') {
      if (alvo.id === u.id) return falha_('Você não pode remover o seu próprio usuário.');
      if (alvo.perfil === 'admin' && alvo.ativo && admins.length < 2) return falha_('Precisa existir ao menos um administrador ativo.');
      var shU = SpreadsheetApp.getActive().getSheetByName(ABA_USU), nU = shU.getLastRow() - 1, idsU = nU > 0 ? shU.getRange(2, 1, nU, 1).getValues() : [];
      for (var k = 0; k < idsU.length; k++) { if (String(idsU[k][0]) === String(alvo.id)) { shU.deleteRow(k + 2); break; } }
      encerraSessoes_(alvo.id, null);
      auditar_(quem_(u), 'usuario_removido', quem_(alvo)); return { ok: true };
    }
    if (op === 'redefinir') {
      var def2 = String(d.senha || ''), es2 = def2 ? validaSenha_(def2) : ''; if (es2) return falha_(es2); var t2 = def2 || senhaTemp_(); alvo.salt = aleat_(16); alvo.hash = hashSenha_(t2, alvo.salt); alvo.trocarSenha = !def2 || d.trocarSenha !== false; alvo.tentativas = 0; alvo.bloqueadoAte = 0; salvaUsuario_(alvo); encerraSessoes_(alvo.id, null);
      auditar_(quem_(u), 'senha_redefinida', quem_(alvo)); return { ok: true, senhaProvisoria: t2 };
    }
    return falha_('Operação desconhecida.');
  } finally { lock.releaseLock(); }
}
function loginValido_(l) { return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(l); }
/* o condutor entra com CPF ou e-mail: precisa de ao menos um */
function loginCond_(perfil, email, cpf, todos, ignorar) { if (perfil !== 'condutor') return ''; if (!email && !cpf) return 'Informe o CPF ou o e-mail do condutor.'; if (email && !loginValido_(email)) return 'E-mail inválido.'; if (cpf && !cpfValido_(cpf)) return 'CPF inválido.'; if (cpf && todos.some(function (x) { return x.id !== ignorar && x.cpf === cpf; })) return 'Já existe um acesso com este CPF.'; return ''; }
function vinculo_(cid, todos, ignorar) { cid = String(cid || ''); if (!cid || !objs_('COND').some(function (c) { return String(c.id) === cid; })) return 'Escolha o condutor deste acesso.'; if (todos.some(function (x) { return x.id !== ignorar && x.perfil === 'condutor' && String(x.condutorId) === cid; })) return 'Este condutor já tem um acesso.'; return ''; }
function filiaisValidas_(d) { var f = (d.filiais || []).map(String).filter(String); return f.indexOf('*') >= 0 ? ['*'] : f; }
function admAuditoria_(u, req) {
  if (!PERFIS[u.perfil].usuarios) return falha_('Apenas administradores veem a auditoria.', 'perm');
  var sh = SpreadsheetApp.getActive().getSheetByName(ABA_AUD), n = sh.getLastRow() - 1, lim = Math.min(Number(req.limite) || 100, 300), ini = Math.max(0, n - lim);
  var rows = n > 0 ? sh.getRange(ini + 2, 1, n - ini, 4).getValues() : [];
  return { ok: true, registros: rows.reverse().map(function (r) { return { quando: r[0] instanceof Date ? r[0].toISOString() : String(r[0]), usuario: r[1], acao: r[2], detalhe: r[3] }; }) };
}


/* ---------- Luma (assistente com IA) ----------
 * Só para quem está logado. A chave do Gemini fica nas propriedades do script e nunca vai ao navegador.
 * Sem GEMINI_API_KEY a ação responde "ativa: false" e o site usa a Luma local (por regras). */
function luma_(u, req) {
  var p = PropertiesService.getScriptProperties(), key = p.getProperty('GEMINI_API_KEY');
  if (req.op === 'status') return { ok: true, ativa: !!key };
  if (!key) return falha_('A IA da Luma não está ligada no servidor (falta a propriedade GEMINI_API_KEY).', 'luma');
  var pergunta = String(req.pergunta || '').slice(0, 400);
  if (!pergunta) return falha_('Pergunta vazia.');
  var cache = CacheService.getScriptCache(), ck = 'luma_' + u.id, n = Number(cache.get(ck) || 0);
  if (n >= 12) return falha_('Muitas perguntas seguidas. Tente em instantes.', 'luma');
  cache.put(ck, String(n + 1), 60);
  var contexto = JSON.stringify(req.contexto || {}).slice(0, 24000);
  var sistema = 'Você é a Luma, assistente de gestão de frota da Unigás (aquecimento a gás). ' +
    'Responda em português do Brasil, de forma curta, objetiva e profissional, sem emojis. ' +
    'Use SOMENTE os dados do contexto JSON; se a resposta não estiver nele, diga que não encontrou. ' +
    'Datas no formato dd/mm/aaaa e valores em reais. Use listas curtas quando ajudar. Não invente placas, nomes ou valores.';
  var modelo = p.getProperty('GEMINI_MODEL') || 'gemini-3.8-flash';
  var url = 'https://generativelanguage.googleapis.com/v1beta/models/' + modelo + ':generateContent';
  var opts = {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true, headers: { 'x-goog-api-key': key },
    payload: JSON.stringify({ systemInstruction: { parts: [{ text: sistema }] },
      contents: [{ role: 'user', parts: [{ text: 'Contexto (JSON):\n' + contexto + '\n\nPergunta: ' + pergunta }] }],
      generationConfig: { temperature: 0.3, maxOutputTokens: 2048 } })
  };
  var resp, j, tent = 0;
  while (true) {
    try { resp = UrlFetchApp.fetch(url, opts); } catch (e) { return falha_('Falha de rede ao chamar o Gemini: ' + String(e.message || e).slice(0, 120), 'luma'); }
    if ((resp.getResponseCode() === 429 || resp.getResponseCode() >= 500) && tent < 1) { tent++; Utilities.sleep(1500); continue; }
    break;
  }
  try { j = JSON.parse(resp.getContentText()); } catch (e) { return falha_('Resposta inválida do Gemini (' + resp.getResponseCode() + ').', 'luma'); }
  if (resp.getResponseCode() !== 200) return falha_('Gemini: ' + String((j.error && j.error.message) || resp.getResponseCode()).slice(0, 160), 'luma');
  var t = j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts;
  auditar_(quem_(u), 'luma', 'pergunta de ' + pergunta.length + ' caracteres');
  return { ok: true, resposta: t ? t.map(function (x) { return x.text || ''; }).join('').trim() : '' };
}
