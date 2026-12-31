'use strict';
/* Leandro Consultoria Digital 360 — Leandro Informática & Consultoria
   Página + chamado + OS + SLA automático + deslocamento no mapa + PDF.
   Tempo real gratuito: brokers MQTT públicos (EMQX/HiveMQ/Mosquitto).
   Sem servidor próprio: dados do painel ficam no aparelho do técnico. */
const APP = {
  nomeSistema: 'Leandro Consultoria Digital 360',
  marca: 'Leandro Informática & Consultoria',
  whatsapp: '5521970542015',
  whatsappTexto: '(21) 97054-2015',
  siteCanonico: 'https://leandroinfo.netlify.app/',
  linkPainel: 'https://leandroinfo.netlify.app/#painel',
  formAvisoEmail: 'aviso-chamado',
  versao: '1.7'
};
const SLA_TABELA = {
  normal:  { resposta: 120, deslocamento: 240, chegada: 480, conclusao: 1440, pdf: 60 },
  urgente: { resposta: 30,  deslocamento: 60,  chegada: 120, conclusao: 480,  pdf: 30 },
  parou:   { resposta: 15,  deslocamento: 30,  chegada: 60,  conclusao: 240,  pdf: 15 }
};
const ETAPAS = [
  { id: 'abertura',     nome: 'Chamado aberto',        icone: '📩' },
  { id: 'resposta',     nome: 'Primeira resposta',     icone: '💬', sla: 'resposta' },
  { id: 'deslocamento', nome: 'Técnico em deslocamento', icone: '🚗', sla: 'deslocamento' },
  { id: 'chegada',      nome: 'Chegada ao local',      icone: '📍', sla: 'chegada' },
  { id: 'servico',      nome: 'Serviço executado',     icone: '🛠️' },
  { id: 'conclusao',    nome: 'Chamado finalizado',    icone: '✅', sla: 'conclusao' },
  { id: 'pdf',          nome: 'PDF da OS enviado',     icone: '📄', sla: 'pdf' }
];
const STATUS = {
  novo: 'Novo', aceito: 'Aceito', deslocamento: 'Em deslocamento',
  chegou: 'Chegou ao local', servico: 'Em atendimento', finalizado: 'Finalizado', cancelado: 'Cancelado'
};
const URGENCIAS = { normal: 'Normal', urgente: 'Urgente', parou: 'Parou tudo' };
const TIPOS_ATENDIMENTO = { presencial: 'Presencial', remoto: 'Remoto', empresa: 'Empresa' };
/* Tema da tela: 'auto' segue o claro/escuro do aparelho; 'claro'/'escuro' é escolha manual salva. */
const TEMAS = ['auto', 'claro', 'escuro'];
function resolverTema(preferencia, sistemaEscuro) {
  if (preferencia === 'escuro') return 'escuro';
  if (preferencia === 'claro') return 'claro';
  return sistemaEscuro ? 'escuro' : 'claro'; /* auto ou valor inválido */
}
function proximaPreferenciaTema(preferencia) {
  return TEMAS[(TEMAS.indexOf(preferencia) + 1) % TEMAS.length];
}

function agora() { return Date.now(); }
function fmtDataHora(ts) {
  if (!ts) return '—';
  return new Date(ts).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}
function fmtHora(ts) { return ts ? new Date(ts).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '—'; }
function fmtDuracao(min) {
  if (min == null || isNaN(min)) return '—';
  const m = Math.round(Math.abs(min));
  if (m < 60) return m + ' min';
  const h = Math.floor(m / 60), r = m % 60;
  if (h < 24) return h + 'h' + (r ? String(r).padStart(2, '0') : '');
  return Math.floor(h / 24) + 'd ' + (h % 24) + 'h';
}
function fmtRestante(ms) {
  const min = ms / 60000;
  if (min >= 0) return 'faltam ' + fmtDuracao(min);
  return 'estourado há ' + fmtDuracao(min);
}
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function soDigitos(s) { return String(s || '').replace(/\D/g, ''); }
function fmtFone(s) {
  const d = soDigitos(s).replace(/^55/, '');
  if (d.length === 11) return '(' + d.slice(0, 2) + ') ' + d.slice(2, 7) + '-' + d.slice(7);
  if (d.length === 10) return '(' + d.slice(0, 2) + ') ' + d.slice(2, 6) + '-' + d.slice(6);
  return s || '—';
}
function fmtMoeda(v) {
  const n = Number(v);
  if (!v && v !== 0 || isNaN(n)) return 'A combinar';
  return n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}
const ALFABETO_CODIGO = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
function gerarCodigo(tam) {
  const a = new Uint8Array(tam || 8);
  (globalThis.crypto || require('crypto').webcrypto).getRandomValues(a);
  return Array.from(a, b => ALFABETO_CODIGO[b % ALFABETO_CODIGO.length]).join('');
}
function codigoChamado() { const c = gerarCodigo(8); return c.slice(0, 4) + '-' + c.slice(4); }
function normalizarCodigo(s) {
  return String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '')
    .replace(/O/g, 'Q').replace(/0/g, 'Q').replace(/[IL1]/g, 'J');
}
function haversineKm(a, b) {
  if (!a || !b) return null;
  const R = 6371, rad = x => x * Math.PI / 180;
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
function etaMinutos(km, velocidadeKmh) {
  if (km == null) return null;
  const v = velocidadeKmh && velocidadeKmh > 8 ? Math.min(velocidadeKmh, 80) : 30;
  return Math.max(1, Math.round(km * 1.3 / v * 60)); // 1.3 = ruas, não linha reta
}

/* ---------- SLA automático ---------- */
function criarSLA(urgencia, abertura) {
  const t = SLA_TABELA[urgencia] || SLA_TABELA.normal;
  const sla = {};
  for (const k of Object.keys(t)) sla[k] = { prazoMin: t[k], limite: abertura + t[k] * 60000, concluidoEm: null };
  return sla;
}
function pausadoMs(chamado, em) {
  let total = chamado.pausadoTotalMs || 0;
  if (chamado.pausaInicio) total += (em || agora()) - chamado.pausaInicio;
  return total;
}
function limiteSLA(chamado, chave, em) {
  const s = chamado.sla && chamado.sla[chave];
  if (!s) return null;
  return s.limite + pausadoMs(chamado, em);
}
function estadoSLA(chamado, chave, em) {
  const s = chamado.sla && chamado.sla[chave];
  if (!s) return null;
  const t = em || agora();
  const limite = limiteSLA(chamado, chave, t);
  if (s.concluidoEm) {
    const ok = s.concluidoEm <= limite;
    return { chave, prazoMin: s.prazoMin, limite, concluidoEm: s.concluidoEm, feito: true, ok,
      realizadoMin: (s.concluidoEm - chamado.abertura - pausadoMs(chamado, s.concluidoEm)) / 60000,
      excedidoMin: ok ? 0 : (s.concluidoEm - limite) / 60000, restanteMs: limite - s.concluidoEm, pct: 100 };
  }
  const total = s.prazoMin * 60000;
  const decorrido = t - chamado.abertura - pausadoMs(chamado, t);
  const restanteMs = limite - t;
  return { chave, prazoMin: s.prazoMin, limite, feito: false, ok: restanteMs >= 0,
    restanteMs, pct: Math.max(0, Math.min(100, decorrido / total * 100)),
    alerta: restanteMs >= 0 && decorrido / total >= 0.75, estourado: restanteMs < 0 };
}
function riscoSLA(chamado, em) {
  if (['finalizado', 'cancelado'].includes(chamado.status)) return 0;
  let risco = 0;
  for (const k of Object.keys(SLA_TABELA.normal)) {
    const e = estadoSLA(chamado, k, em);
    if (!e || e.feito) continue;
    if (e.estourado) risco = Math.max(risco, 3);
    else if (e.alerta) risco = Math.max(risco, 2);
    else risco = Math.max(risco, 1);
    break; // só a próxima etapa pendente manda no risco
  }
  return risco;
}
function proximaEtapaSLA(chamado, em) {
  for (const etapa of ETAPAS) {
    if (!etapa.sla) continue;
    const e = estadoSLA(chamado, etapa.sla, em);
    if (e && !e.feito) return { etapa, sla: e };
  }
  return null;
}
function marcarEtapa(chamado, etapaId, em) {
  const t = em || agora();
  chamado.etapas = chamado.etapas || {};
  if (!chamado.etapas[etapaId]) chamado.etapas[etapaId] = t;
  const etapa = ETAPAS.find(e => e.id === etapaId);
  if (etapa && etapa.sla && chamado.sla && chamado.sla[etapa.sla] && !chamado.sla[etapa.sla].concluidoEm)
    chamado.sla[etapa.sla].concluidoEm = t;
  chamado.atualizadoEm = t;
  return chamado;
}
function novoChamado(dados, em) {
  const t = em || agora();
  const chamado = {
    id: 'ch-' + t.toString(36) + '-' + gerarCodigo(4),
    codigo: dados.codigo || codigoChamado(),
    token: dados.token || gerarCodigo(16),
    osNumero: dados.osNumero || null,
    nome: dados.nome || '', whatsapp: soDigitos(dados.whatsapp), email: dados.email || '',
    endereco: dados.endereco || '', cidade: dados.cidade || '', tipo: dados.tipo || 'presencial',
    equipamento: dados.equipamento || '', problema: dados.problema || '',
    urgencia: dados.urgencia || 'normal', observacoes: dados.observacoes || '',
    destino: dados.destino || null,
    origem: dados.origem || 'site',
    tecnicoNome: dados.tecnicoNome || '',
    direcionamento: dados.direcionamento || null,
    status: 'novo', abertura: t, atualizadoEm: t,
    etapas: { abertura: t }, fotos: {}, servicoFeito: '', valor: '', garantia: '',
    avaliacao: null, pausadoTotalMs: 0, pausaInicio: null, pausaMotivo: '',
    localizacao: null, historico: [{ em: t, texto: 'Chamado aberto pelo cliente.' }]
  };
  chamado.sla = criarSLA(chamado.urgencia, t);
  return chamado;
}
function registrar(chamado, texto, em) {
  chamado.historico = chamado.historico || [];
  chamado.historico.push({ em: em || agora(), texto });
  chamado.atualizadoEm = em || agora();
}
/* Visão do cliente: nunca leva localização fora do deslocamento. */
function visaoCliente(chamado) {
  const v = JSON.parse(JSON.stringify(chamado));
  delete v.token;
  if (v.direcionamento) v.direcionamento = { estado: v.direcionamento.estado || '',
    tecnicoNome: v.direcionamento.tecnicoNome || v.tecnicoNome || '',
    motivo: v.direcionamento.motivo || '' };
  if (v.status !== 'deslocamento') v.localizacao = null;
  if (v.status === 'finalizado' || v.status === 'cancelado') { v.localizacao = null; }
  return v;
}

/* ---------- localização automática do técnico ----------
   O navegador exige a permissão uma vez. Depois de concedida (granted), o
   painel liga o GPS sozinho e não pede de novo; em prompt, só pede num toque
   do técnico (aceitar, iniciar deslocamento ou botão Ativar). */
function decidirLocalizacao(permissao, opcoes) {
  const o = opcoes || {};
  if (o.semGeolocalizacao) return 'indisponivel';
  if (permissao === 'granted') return 'iniciar-automatico';
  if (permissao === 'denied') return o.toqueDoTecnico ? 'tentar-uma-vez' : 'mostrar-instrucao';
  if (permissao === 'prompt') return o.toqueDoTecnico ? 'pedir-uma-vez' : 'mostrar-ativar';
  return o.toqueDoTecnico ? 'pedir-uma-vez' : 'consultar';
}
function chamadoEmDeslocamento(lista) {
  return (lista || []).filter(c => c && c.status === 'deslocamento')
    .sort((a, b) => (b.atualizadoEm || b.abertura || 0) - (a.atualizadoEm || a.abertura || 0))[0] || null;
}
function deveEnviarLocalizacao(chamado) {
  return !!(chamado && chamado.status === 'deslocamento' && chamado.localizacao);
}


/* ---------- direcionamento inteligente (robô Lia) ----------
   A Lia escolhe o técnico online/livre há mais tempo. Empate: menos
   chamados hoje e depois menor distância (quando há localização dos dois
   lados). O código da empresa é combinado entre os técnicos; no código
   público vai só o hash dele, para o aplicativo do cliente e o painel
   reconhecerem a equipe sem expor o código. Não é senha forte: quem tiver
   o código entra como técnico, então ele fica só com a equipe. */
const EMPRESA_CODIGO_HASH = '3680ef79f874f35ad8222a9b36afe12065f1afb86401eb4970cc533dfad2b2d2';
const PRESENCA_VALIDADE_MS = 45000;
const PRAZO_ACEITE_MS = 2 * 60 * 1000;
function tecnicoOnline(t, em) {
  return !!(t && t.online && t.atualizadoEm && (em || agora()) - t.atualizadoEm <= PRESENCA_VALIDADE_MS);
}
function tempoLivreMs(t, em) {
  if (!t) return 0;
  const desde = t.livreDesde || t.onlineDesde || t.atualizadoEm || (em || agora());
  return Math.max(0, (em || agora()) - desde);
}
function distanciaTecnicoKm(t, chamado) {
  if (!t || !t.localizacao || !chamado || !chamado.destino) return null;
  return haversineKm(t.localizacao, chamado.destino);
}
function ordenarTecnicos(tecnicos, chamado, em) {
  const t = em || agora();
  return (tecnicos || []).filter(x => tecnicoOnline(x, t) && x.empresaHash === EMPRESA_CODIGO_HASH)
    .slice().sort((a, b) => {
      const livre = tempoLivreMs(b, t) - tempoLivreMs(a, t);
      if (livre) return livre;
      const hoje = (a.chamadosHoje || 0) - (b.chamadosHoje || 0);
      if (hoje) return hoje;
      const da = distanciaTecnicoKm(a, chamado), db = distanciaTecnicoKm(b, chamado);
      if (da != null && db != null && da !== db) return da - db;
      if (da != null && db == null) return -1;
      if (da == null && db != null) return 1;
      return String(a.nome || '').localeCompare(String(b.nome || ''));
    });
}
function escolherTecnico(tecnicos, chamado, em, excluirIds) {
  const excluir = new Set(excluirIds || []);
  return ordenarTecnicos(tecnicos, chamado, em).find(t => !excluir.has(t.id)) || null;
}
function motivoDirecionamento(tecnico, chamado, em) {
  if (!tecnico) return 'Nenhum técnico online no momento; chamado na fila.';
  const livreMin = Math.round(tempoLivreMs(tecnico, em) / 60000);
  const km = distanciaTecnicoKm(tecnico, chamado);
  return 'Técnico online/livre há mais tempo (' + fmtDuracao(livreMin) + ')' +
    ', ' + (tecnico.chamadosHoje || 0) + ' chamado(s) hoje' +
    (km != null ? ', a ' + km.toFixed(1).replace('.', ',') + ' km do cliente' : '') + '.';
}
function classificarChamado(dados) {
  const texto = ((dados && dados.problema) || '') + ' ' + ((dados && dados.equipamento) || '');
  const categorias = [
    ['rede', /wi-?fi|rede|internet|roteador|fibra|cabeamento/i],
    ['impressora', /impressora|imprimir|toner|cartucho/i],
    ['nao-liga', /n[aã]o liga|sem energia|queimou|fonte/i],
    ['virus-seguranca', /v[ií]rus|hack|invad|senha|antiv[ií]rus/i],
    ['sistema', /windows|linux|formatar|sistema|tela azul|atualiza/i],
    ['hardware', /notebook|computador|pc|ssd|mem[oó]ria|tela|teclado|bateria/i]
  ];
  for (const [nome, re] of categorias) if (re.test(texto)) return nome;
  return 'geral';
}


/* ---- voz da Lia: texto limpo para falar e entender respostas faladas ---- */
function textoParaFala(texto) {
  return String(texto || '')
    .replace(/https?:\/\/\S+/g, 'o link na tela')
    .replace(/[#*_`>]/g, ' ')
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0F]/gu, ' ')
    .replace(/\bOS\b/g, 'ordem de serviço')
    .replace(/\bSLA\b/g, 'prazo de atendimento')
    .replace(/\s+/g, ' ').trim().slice(0, 700);
}
function normalizarFala(texto) {
  return String(texto || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
}
function interpretarFalaOpcao(texto, opcoes) {
  const fala = normalizarFala(texto);
  if (!fala || !opcoes) return null;
  const sinonimos = {
    casa: ['casa', 'minha casa', 'residencia', 'apartamento'],
    empresa: ['empresa', 'escritorio', 'loja', 'comercio', 'corporativo'],
    normal: ['normal', 'pode esperar', 'sem pressa', 'tranquilo'],
    urgente: ['urgente', 'urgencia', 'rapido'],
    parou: ['parou tudo', 'parou', 'tudo parado', 'emergencia', 'nao funciona nada']
  };
  for (const [valor, rotulo] of opcoes) {
    const candidatos = [valor, rotulo].concat(sinonimos[valor] || []);
    if (candidatos.some(c => { const n = normalizarFala(c); return n && (fala === n || fala.includes(n)); })) return valor;
  }
  return null;
}
function escolherVozFeminina(vozes) {
  const lista = (vozes || []).filter(v => /^pt([-_]|$)/i.test(v.lang || ''));
  if (!lista.length) return null;
  const femininas = /female|feminina|maria|francisca|luciana|camila|vitoria|vitória|fernanda|julia|júlia|leticia|letícia|raquel|ana/i;
  const masculinas = /male|masculina|daniel|felipe|ricardo|antonio|antônio|joao|joão|carlos/i;
  return lista.find(v => /^pt[-_]BR/i.test(v.lang || '') && femininas.test(v.name || '')) ||
    lista.find(v => femininas.test(v.name || '')) ||
    lista.find(v => /^pt[-_]BR/i.test(v.lang || '') && !masculinas.test(v.name || '')) ||
    lista.find(v => !masculinas.test(v.name || '')) || lista[0];
}

/* ---- triagem da Lia no site: mesma conversa do APK ---- */
const TRIAGEM_LIA = [
  { id: 'local', pergunta: 'É para sua casa ou para uma empresa?', opcoes: [['casa', '🏠 Minha casa'], ['empresa', '🏢 Empresa']] },
  { id: 'equipamento', pergunta: 'O que está com problema? Pode falar do seu jeito, por exemplo: notebook, computador da recepção ou Wi-Fi.', livre: true },
  { id: 'problema', pergunta: 'Me conta o que aconteceu. Quanto mais detalhe, mais rápido o técnico já chega sabendo o que fazer.', livre: true },
  { id: 'urgencia', pergunta: 'E a urgência, como está aí?', opcoes: [['normal', '🟢 Normal, pode esperar'], ['urgente', '🟡 Urgente'], ['parou', '🔴 Parou tudo!']] },
  { id: 'nome', pergunta: 'Como posso te chamar?', livre: true },
  { id: 'whatsapp', pergunta: 'Qual o seu WhatsApp com DDD? É para ele que vai o link para acompanhar o técnico.', livre: true, teclado: 'tel' },
  { id: 'endereco', pergunta: 'Qual o endereço do atendimento? Rua, número e bairro.', livre: true },
  { id: 'cidade', pergunta: 'E a cidade?', livre: true, padrao: 'Rio de Janeiro / RJ' }
];
function validarRespostaTriagemLia(id, valor) {
  const v = String(valor || '').trim();
  if (id === 'local') return ['casa', 'empresa'].includes(v) ? null : 'Toque ou fale casa ou empresa para eu continuar.';
  if (id === 'urgencia') return ['normal', 'urgente', 'parou'].includes(v) ? null : 'Escolha a urgência para eu calcular os prazos.';
  if (id === 'whatsapp') return soDigitos(v).length >= 10 ? null : 'Confere o WhatsApp com DDD? Por exemplo: (21) 99999-9999.';
  if (id === 'problema') return v.length >= 8 ? null : 'Me conta um pouquinho mais do problema, por favor.';
  if (id === 'nome') return v.length >= 2 ? null : 'Como posso te chamar?';
  if (id === 'endereco') return v.length >= 6 ? null : 'Preciso da rua, número e bairro para o técnico chegar.';
  return v ? null : 'Pode responder para eu continuar.';
}
function dadosChamadoDaTriagemLia(r) {
  return { nome: r.nome || '', whatsapp: r.whatsapp || '', endereco: r.endereco || '',
    cidade: r.cidade || '', equipamento: r.equipamento || '', problema: r.problema || '',
    urgencia: r.urgencia || 'normal', tipo: r.local === 'empresa' ? 'empresa' : 'presencial',
    origem: 'site-lia' };
}

/* ---------- avisos de abertura (e-mail, WhatsApp e Telegram) ---------- */
function rotuloOS(chamado) {
  return chamado && chamado.osNumero ? String(chamado.osNumero) : 'A confirmar no painel';
}
function resumirTexto(texto, max) {
  const limpo = String(texto || '').replace(/\s+/g, ' ').trim();
  const limite = max || 240;
  return limpo.length > limite ? limpo.slice(0, limite - 1).trimEnd() + '…' : limpo;
}
function textoPrazoSLA(chamado, chave) {
  const s = chamado && chamado.sla && chamado.sla[chave];
  return s ? fmtDataHora(s.limite) + ' (prazo de ' + fmtDuracao(s.prazoMin) + ')' : '—';
}
function linkAcompanhamentoCanonico(chamado) {
  return APP.siteCanonico + '#acompanhar?c=' + encodeURIComponent(chamado.codigo || '') +
    '&k=' + encodeURIComponent(chamado.token || '');
}
/* Dados enviados ao Netlify Forms para gerar o e-mail ao Leandro.
   Nunca inclui foto/base64, token solto ou senha; o token só vai dentro do
   link de acompanhamento do cliente, que é o link que ele já recebe. */
function dadosAvisoChamado(chamado, linkAcompanhamento) {
  const urgencia = URGENCIAS[chamado.urgencia] || chamado.urgencia || 'Normal';
  const tipo = TIPOS_ATENDIMENTO[chamado.tipo] || chamado.tipo || 'Presencial';
  const abertura = fmtDataHora(chamado.abertura);
  const linkClienteAviso = linkAcompanhamento || linkAcompanhamentoCanonico(chamado);
  const mensagem = [
    'Novo chamado aberto no site ' + APP.nomeSistema + '.',
    '',
    'Código: ' + chamado.codigo,
    'OS: ' + rotuloOS(chamado),
    'Cliente: ' + chamado.nome,
    'WhatsApp do cliente: ' + fmtFone(chamado.whatsapp),
    chamado.email ? 'E-mail do cliente: ' + chamado.email : null,
    'Endereço: ' + chamado.endereco + (chamado.cidade ? ' - ' + chamado.cidade : ''),
    'Tipo: ' + tipo + ' · Urgência: ' + urgencia,
    chamado.equipamento ? 'Equipamento: ' + chamado.equipamento : null,
    'Problema: ' + chamado.problema,
    chamado.observacoes ? 'Observações: ' + chamado.observacoes : null,
    'Abertura: ' + abertura,
    '',
    'SLA de primeira resposta: ' + textoPrazoSLA(chamado, 'resposta'),
    'SLA de iniciar deslocamento: ' + textoPrazoSLA(chamado, 'deslocamento'),
    'SLA de chegada: ' + textoPrazoSLA(chamado, 'chegada'),
    'SLA de conclusão: ' + textoPrazoSLA(chamado, 'conclusao'),
    'SLA de envio do PDF: ' + textoPrazoSLA(chamado, 'pdf'),
    '',
    'Painel do técnico: ' + APP.linkPainel,
    'Acompanhamento do cliente: ' + linkClienteAviso
  ].filter(Boolean).join('\n');
  return {
    'form-name': APP.formAvisoEmail,
    subject: resumirTexto('Novo chamado ' + chamado.codigo + ' · ' + urgencia + ' · ' + chamado.nome, 140),
    codigo: chamado.codigo || '',
    os: rotuloOS(chamado),
    cliente: chamado.nome || '',
    whatsapp: fmtFone(chamado.whatsapp),
    email: chamado.email || '',
    endereco: chamado.endereco || '',
    cidade: chamado.cidade || '',
    tipo,
    urgencia,
    equipamento: chamado.equipamento || '',
    problema: chamado.problema || '',
    observacoes: chamado.observacoes || '',
    abertura,
    abertura_iso: chamado.abertura ? new Date(chamado.abertura).toISOString() : '',
    sla_resposta: textoPrazoSLA(chamado, 'resposta'),
    sla_deslocamento: textoPrazoSLA(chamado, 'deslocamento'),
    sla_chegada: textoPrazoSLA(chamado, 'chegada'),
    sla_conclusao: textoPrazoSLA(chamado, 'conclusao'),
    sla_pdf: textoPrazoSLA(chamado, 'pdf'),
    link_painel: APP.linkPainel,
    link_acompanhamento: linkClienteAviso,
    mensagem,
    'bot-field': ''
  };
}
function mensagemAvisoWhatsApp(chamado) {
  return [
    'Olá, Leandro! Acabei de abrir um chamado no site.',
    '',
    'Código: ' + chamado.codigo,
    'OS: ' + rotuloOS(chamado),
    'Cliente: ' + chamado.nome,
    'Urgência: ' + (URGENCIAS[chamado.urgencia] || chamado.urgencia || 'Normal'),
    'Problema: ' + resumirTexto(chamado.problema, 280),
    '',
    'Painel para acessar: ' + APP.linkPainel
  ].join('\n');
}
function linkAvisoWhatsApp(chamado) {
  return 'https://wa.me/' + APP.whatsapp + '?text=' + encodeURIComponent(mensagemAvisoWhatsApp(chamado));
}
/* Payload enxuto para a Netlify Function dos avisos automáticos (Telegram e
   WhatsApp via pingwa): sem foto, sem senha e sem o link/token de
   acompanhamento do cliente. Nenhuma chave vai no navegador. */
function payloadAvisoAutomatico(chamado) {
  return {
    codigo: chamado.codigo || '',
    os: rotuloOS(chamado),
    cliente: chamado.nome || '',
    whatsapp: fmtFone(chamado.whatsapp),
    endereco: chamado.endereco || '',
    cidade: chamado.cidade || '',
    tipo: TIPOS_ATENDIMENTO[chamado.tipo] || chamado.tipo || 'Presencial',
    urgencia: URGENCIAS[chamado.urgencia] || chamado.urgencia || 'Normal',
    equipamento: chamado.equipamento || '',
    problema: resumirTexto(chamado.problema, 700),
    abertura: fmtDataHora(chamado.abertura),
    slaResposta: textoPrazoSLA(chamado, 'resposta'),
    slaChegada: textoPrazoSLA(chamado, 'chegada'),
    slaConclusao: textoPrazoSLA(chamado, 'conclusao'),
    linkPainel: APP.linkPainel
  };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { APP, SLA_TABELA, ETAPAS, STATUS, criarSLA, estadoSLA, limiteSLA, riscoSLA,
    proximaEtapaSLA, marcarEtapa, novoChamado, visaoCliente, haversineKm, etaMinutos,
    normalizarCodigo, codigoChamado, fmtDuracao, fmtRestante, TEMAS, resolverTema, proximaPreferenciaTema,
    dadosAvisoChamado, mensagemAvisoWhatsApp, linkAvisoWhatsApp, payloadAvisoAutomatico,
    decidirLocalizacao, chamadoEmDeslocamento, deveEnviarLocalizacao,
    EMPRESA_CODIGO_HASH, PRESENCA_VALIDADE_MS, PRAZO_ACEITE_MS, tecnicoOnline, tempoLivreMs,
    ordenarTecnicos, escolherTecnico, motivoDirecionamento, classificarChamado,
    TRIAGEM_LIA, validarRespostaTriagemLia, dadosChamadoDaTriagemLia,
    textoParaFala, normalizarFala, interpretarFalaOpcao, escolherVozFeminina,
    payloadAvisoTelegram: payloadAvisoAutomatico, resumirTexto };
}

/* ================= navegador ================= */
if (typeof window !== 'undefined' && typeof document !== 'undefined') {
const $ = s => document.querySelector(s);
const appEl = () => $('#app');
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('mostrar');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('mostrar'), 4200);
}
const LS = {
  get(k, padrao) { try { const v = localStorage.getItem('lic360:' + k); return v ? JSON.parse(v) : padrao; } catch { return padrao; } },
  set(k, v) { try { localStorage.setItem('lic360:' + k, JSON.stringify(v)); } catch (e) { console.warn(e); } }
};

/* ---- tema claro/escuro: automático pelo aparelho, botão troca e salva ---- */
const ROTULO_TEMA = { auto: '🌗 Automático', claro: '☀️ Claro', escuro: '🌙 Escuro' };
function aplicarTema(preferencia) {
  const pref = TEMAS.includes(preferencia) ? preferencia : 'auto';
  const sistemaEscuro = !!(window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
  const tema = resolverTema(pref, sistemaEscuro);
  document.documentElement.dataset.tema = tema;
  document.documentElement.dataset.temaPreferencia = pref;
  document.documentElement.style.colorScheme = tema === 'escuro' ? 'dark' : 'light';
  const meta = document.getElementById('meta-tema');
  if (meta) meta.content = tema === 'escuro' ? '#0a1a20' : '#ffffff';
  const btn = $('#btn-tema');
  if (btn) {
    btn.textContent = ROTULO_TEMA[pref];
    btn.setAttribute('aria-label', 'Tema da tela: ' + ROTULO_TEMA[pref].replace(/^\S+ /, '').toLowerCase() +
      (pref === 'auto' ? ', seguindo o aparelho' : ', salvo neste aparelho') + '. Toque para trocar');
  }
  return tema;
}
function iniciarTema() {
  aplicarTema(LS.get('tema', 'auto'));
  if (window.matchMedia) {
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const aoMudarSistema = () => { if (LS.get('tema', 'auto') === 'auto') aplicarTema('auto'); };
    if (mq.addEventListener) mq.addEventListener('change', aoMudarSistema);
    else if (mq.addListener) mq.addListener(aoMudarSistema);
  }
  const btn = $('#btn-tema');
  if (btn) btn.onclick = () => {
    const nova = proximaPreferenciaTema(LS.get('tema', 'auto'));
    LS.set('tema', nova);
    aplicarTema(nova);
    toast(nova === 'auto' ? '🌗 Tema automático: o site segue o claro/escuro do aparelho.'
      : nova === 'claro' ? '☀️ Tema claro ativado e salvo neste aparelho.'
      : '🌙 Tema escuro ativado e salvo neste aparelho.');
  };
}
iniciarTema();

/* ---- criptografia simples (obfuscação do canal gratuito; não é cofre) ---- */
async function sha256hex(texto) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texto));
  return Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, '0')).join('');
}
async function chaveAES(senha) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(senha), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: new TextEncoder().encode('lic360-salt'), iterations: 20000, hash: 'SHA-256' },
    base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function cifrar(obj, senha) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const dados = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await chaveAES(senha), new TextEncoder().encode(JSON.stringify(obj)));
  return b64(iv) + '.' + b64(dados);
}
async function decifrar(texto, senha) {
  const [iv, dados] = String(texto).split('.');
  const claro = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, await chaveAES(senha), unb64(dados));
  return JSON.parse(new TextDecoder().decode(claro));
}
const SENHA_CANAL = 'leandro-informatica-consultoria-canal-v1';
async function topicoCaixa() { return 'lic360/inbox/' + (await sha256hex(SENHA_CANAL)).slice(0, 32); }
async function topicoChamado(codigo, token) { return 'lic360/ch/' + (await sha256hex(normalizarCodigo(codigo) + ':' + token)).slice(0, 40); }
async function topicoPresenca() { return 'lic360/presenca/' + (await sha256hex(SENHA_CANAL + ':presenca')).slice(0, 32); }
async function topicoRoteamento() { return 'lic360/roteamento/' + (await sha256hex(SENHA_CANAL + ':roteamento')).slice(0, 32); }
async function topicoTecnico(tecnicoId) { return 'lic360/tec/' + (await sha256hex(SENHA_CANAL + ':tec:' + tecnicoId)).slice(0, 32); }

/* ---- MQTT mínimo sobre WebSocket (brokers públicos gratuitos) ---- */
const BROKERS = [
  'wss://broker.emqx.io:8084/mqtt',
  'wss://broker.hivemq.com:8884/mqtt',
  'wss://test.mosquitto.org:8081/mqtt'
];
function encVarint(n) { const out = []; do { let b = n % 128; n = Math.floor(n / 128); if (n > 0) b |= 128; out.push(b); } while (n > 0); return out; }
function encStr(s) { const b = new TextEncoder().encode(s); return [b.length >> 8, b.length & 255, ...b]; }
function pacote(tipo, flags, corpo) { return new Uint8Array([(tipo << 4) | flags, ...encVarint(corpo.length), ...corpo]); }
class MQTT {
  constructor() { this.ws = null; this.pronto = false; this.assinaturas = new Map(); this.fila = []; this.seq = 1; this.ouvintes = []; }
  conectar() {
    if (this.ws && this.ws.readyState <= 1) return;
    const url = BROKERS[Math.floor(Math.random() * BROKERS.length)];
    try { this.ws = new WebSocket(url, 'mqtt'); } catch { return; }
    this.ws.binaryType = 'arraybuffer';
    this.ws.onopen = () => {
      const cid = 'lic360-' + Math.random().toString(36).slice(2, 12);
      const corpo = [...encStr('MQTT'), 4, 0x02, 0, 60, ...encStr(cid)];
      this.ws.send(pacote(1, 0, corpo));
    };
    this.ws.onmessage = ev => this._receber(new Uint8Array(ev.data));
    this.ws.onclose = () => { this.pronto = false; setTimeout(() => this.conectar(), 4000); };
    this.ws.onerror = () => { try { this.ws.close(); } catch {} };
    clearInterval(this._ping);
    this._ping = setInterval(() => { if (this.pronto) this.ws.send(pacote(12, 0, [])); }, 45000);
  }
  _receber(buf) {
    let i = 0;
    while (i < buf.length) {
      const tipo = buf[i] >> 4, flags = buf[i] & 15; i++;
      let mult = 1, resto = 0, b;
      do { b = buf[i++]; resto += (b & 127) * mult; mult *= 128; } while (b & 128);
      const corpo = buf.slice(i, i + resto); i += resto;
      if (tipo === 2) { // CONNACK
        this.pronto = true;
        for (const topico of this.assinaturas.keys()) this._assinar(topico);
        const fila = this.fila; this.fila = [];
        fila.forEach(m => this.publicar(m.topico, m.payload, m.opcoes));
        this.ouvintes.forEach(f => f({ tipo: 'conectado' }));
      } else if (tipo === 3) { // PUBLISH
        const qos = (flags >> 1) & 3;
        const tlen = (corpo[0] << 8) | corpo[1];
        const topico = new TextDecoder().decode(corpo.slice(2, 2 + tlen));
        let pos = 2 + tlen;
        if (qos > 0) { const pid = (corpo[pos] << 8) | corpo[pos + 1]; pos += 2;
          if (qos === 1) this.ws.send(pacote(4, 0, [pid >> 8, pid & 255])); }
        const payload = new TextDecoder().decode(corpo.slice(pos));
        const cbs = this.assinaturas.get(topico) || [];
        cbs.forEach(cb => { try { cb(payload, topico); } catch (e) { console.warn(e); } });
      }
    }
  }
  _assinar(topico) {
    if (!this.pronto) return;
    const pid = this.seq = (this.seq % 60000) + 1;
    this.ws.send(pacote(8, 2, [pid >> 8, pid & 255, ...encStr(topico), 1]));
  }
  assinar(topico, cb) {
    if (!this.assinaturas.has(topico)) this.assinaturas.set(topico, []);
    if (!this.assinaturas.get(topico).includes(cb)) this.assinaturas.get(topico).push(cb);
    this.conectar(); this._assinar(topico);
  }
  publicar(topico, payload, opcoes) {
    opcoes = opcoes || {};
    this.conectar();
    if (!this.pronto) { this.fila.push({ topico, payload, opcoes }); return; }
    const qos = opcoes.qos == null ? 1 : opcoes.qos;
    let corpo = [...encStr(topico)];
    if (qos > 0) { const pid = this.seq = (this.seq % 60000) + 1; corpo.push(pid >> 8, pid & 255); }
    corpo = corpo.concat(Array.from(new TextEncoder().encode(payload)));
    this.ws.send(pacote(3, (qos << 1) | (opcoes.retain ? 1 : 0), corpo));
  }
}
const mqtt = new MQTT();

/* ---- estado local do técnico ---- */
function lerChamados() { return LS.get('chamados', []); }
function salvarChamados(lista) { LS.set('chamados', lista); }
function upsertChamado(chamado) {
  const lista = lerChamados();
  const i = lista.findIndex(c => c.id === chamado.id || normalizarCodigo(c.codigo) === normalizarCodigo(chamado.codigo));
  if (i >= 0) lista[i] = chamado; else lista.unshift(chamado);
  salvarChamados(lista);
  return chamado;
}
function proximoOS() {
  const n = (LS.get('osSeq', 1041) || 1041) + 1;
  LS.set('osSeq', n);
  return n;
}
async function publicarEstado(chamado) {
  const topico = await topicoChamado(chamado.codigo, chamado.token);
  const pacoteMsg = { tipo: 'estado', em: agora(), chamado: visaoCliente(chamado) };
  mqtt.publicar(topico, await cifrar(pacoteMsg, chamado.token), { qos: 1, retain: true });
}
async function publicarLocalizacao(chamado) {
  if (chamado.status !== 'deslocamento' || !chamado.localizacao) return;
  const topico = await topicoChamado(chamado.codigo, chamado.token);
  mqtt.publicar(topico, await cifrar({ tipo: 'localizacao', em: agora(), localizacao: chamado.localizacao }, chamado.token), { qos: 0 });
}
function linkCliente(chamado) {
  const base = location.origin + location.pathname;
  return base + '#acompanhar?c=' + encodeURIComponent(chamado.codigo) + '&k=' + encodeURIComponent(chamado.token);
}
function linkWhatsCliente(chamado, texto) {
  const fone = soDigitos(chamado.whatsapp);
  const numero = fone.startsWith('55') ? fone : '55' + fone;
  return 'https://wa.me/' + numero + '?text=' + encodeURIComponent(texto);
}
/* Avisos externos são "melhor esforço": nunca travam nem desfazem a abertura
   do chamado. No GitHub Pages (sem Netlify Forms/Functions) eles só falham em
   silêncio no console; o painel e o botão de WhatsApp continuam valendo. */
async function fetchComTimeout(url, opcoes, ms) {
  const controlador = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controlador ? setTimeout(() => controlador.abort(), ms || 8000) : null;
  try {
    return await fetch(url, { ...opcoes, signal: controlador ? controlador.signal : undefined });
  } finally {
    if (timer) clearTimeout(timer);
  }
}
async function avisarChamadoPorEmail(chamado, linkAcompanhamento) {
  try {
    const resposta = await fetchComTimeout('/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(dadosAvisoChamado(chamado, linkAcompanhamento)).toString(),
      keepalive: true
    }, 8000);
    if (!resposta.ok) console.warn('Aviso por e-mail não confirmado pelo Netlify Forms:', resposta.status);
    return resposta.ok;
  } catch (e) {
    console.warn('Aviso por e-mail indisponível neste endereço; chamado mantido no painel.');
    return false;
  }
}
async function avisarChamadoAutomatico(chamado) {
  try {
    const resposta = await fetchComTimeout('/.netlify/functions/aviso-chamado', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payloadAvisoAutomatico(chamado)),
      keepalive: true
    }, 8000);
    if (!resposta.ok) console.warn('Avisos automáticos não enviados (não configurados ou indisponíveis):', resposta.status);
    return resposta.ok;
  } catch (e) {
    console.warn('Avisos automáticos indisponíveis neste endereço; chamado mantido no painel.');
    return false;
  }
}

/* ---- mapa de ruas (OpenStreetMap, sem chave) ---- */
function lngParaX(lng, z) { return (lng + 180) / 360 * Math.pow(2, z); }
function latParaY(lat, z) {
  const r = lat * Math.PI / 180;
  return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * Math.pow(2, z);
}
class Mapa {
  constructor(canvas, opcoes) {
    this.cv = canvas; this.ctx = canvas.getContext('2d');
    this.z = (opcoes && opcoes.zoom) || 15;
    this.centro = (opcoes && opcoes.centro) || { lat: -22.9068, lng: -43.1729 };
    this.tecnico = null; this.destino = null; this.tiles = new Map(); this.seguir = true;
    this._arrastar();
    this.desenhar();
  }
  definir(tecnico, destino) {
    if (tecnico) this.tecnico = tecnico;
    if (destino) this.destino = destino;
    if (this.seguir && this.tecnico && this.destino) {
      this.centro = { lat: (this.tecnico.lat + this.destino.lat) / 2, lng: (this.tecnico.lng + this.destino.lng) / 2 };
      const km = haversineKm(this.tecnico, this.destino) || 1;
      this.z = km > 18 ? 11 : km > 9 ? 12 : km > 4.5 ? 13 : km > 2.2 ? 14 : km > 1 ? 15 : 16;
    } else if (this.seguir && (this.tecnico || this.destino)) this.centro = this.tecnico || this.destino;
    this.desenhar();
  }
  zoom(delta) { this.z = Math.max(11, Math.min(18, this.z + delta)); this.seguir = false; this.desenhar(); }
  _arrastar() {
    let ini = null;
    const pos = e => { const r = this.cv.getBoundingClientRect(); const t = e.touches ? e.touches[0] : e; return { x: t.clientX - r.left, y: t.clientY - r.top }; };
    this.cv.addEventListener('pointerdown', e => { ini = { ...pos(e), centro: { ...this.centro } }; this.cv.setPointerCapture(e.pointerId); });
    this.cv.addEventListener('pointermove', e => {
      if (!ini) return;
      const p = pos(e), escala = 256 * Math.pow(2, this.z);
      const dx = (p.x - ini.x) / escala * 360;
      const dy = (p.y - ini.y) / escala * 360;
      this.centro = { lat: ini.centro.lat + dy * Math.cos(ini.centro.lat * Math.PI / 180), lng: ini.centro.lng - dx };
      this.seguir = false; this.desenhar();
    });
    this.cv.addEventListener('pointerup', () => ini = null);
    this.cv.addEventListener('wheel', e => { e.preventDefault(); this.zoom(e.deltaY < 0 ? 1 : -1); }, { passive: false });
  }
  _tile(x, y, z) {
    const chave = z + '/' + x + '/' + y;
    if (this.tiles.has(chave)) return this.tiles.get(chave);
    const img = new Image(); img.crossOrigin = 'anonymous';
    img.onload = () => this.desenhar();
    img.src = 'https://tile.openstreetmap.org/' + chave + '.png';
    this.tiles.set(chave, img);
    return img;
  }
  _px(p, w, h) {
    const cx = lngParaX(this.centro.lng, this.z) * 256, cy = latParaY(this.centro.lat, this.z) * 256;
    return { x: lngParaX(p.lng, this.z) * 256 - cx + w / 2, y: latParaY(p.lat, this.z) * 256 - cy + h / 2 };
  }
  desenhar() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = this.cv.clientWidth || 800, h = this.cv.clientHeight || 520;
    if (this.cv.width !== w * dpr) { this.cv.width = w * dpr; this.cv.height = h * dpr; }
    const ctx = this.ctx; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#dce9e2'; ctx.fillRect(0, 0, w, h);
    const cx = lngParaX(this.centro.lng, this.z), cy = latParaY(this.centro.lat, this.z);
    const x0 = Math.floor(cx - w / 512), x1 = Math.floor(cx + w / 512);
    const y0 = Math.floor(cy - h / 512), y1 = Math.floor(cy + h / 512);
    const max = Math.pow(2, this.z);
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
      if (y < 0 || y >= max) continue;
      const tx = ((x % max) + max) % max;
      const img = this._tile(tx, y, this.z);
      const px = x * 256 - cx * 256 + w / 2, py = y * 256 - cy * 256 + h / 2;
      if (img.complete && img.naturalWidth) ctx.drawImage(img, px, py, 256, 256);
    }
    if (this.tecnico && this.destino) {
      const a = this._px(this.tecnico, w, h), b = this._px(this.destino, w, h);
      ctx.strokeStyle = '#087f6d'; ctx.lineWidth = 5; ctx.setLineDash([12, 8]);
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); ctx.setLineDash([]);
    }
    if (this.destino) this._marcador(this._px(this.destino, w, h), '#d92d20', '🏠', 'Você');
    if (this.tecnico) this._marcador(this._px(this.tecnico, w, h), '#087f6d', '🚗', 'Técnico Leandro');
  }
  _marcador(p, cor, icone, rotulo) {
    const ctx = this.ctx;
    ctx.beginPath(); ctx.arc(p.x, p.y, 24, 0, Math.PI * 2);
    ctx.fillStyle = cor; ctx.fill(); ctx.lineWidth = 4; ctx.strokeStyle = '#fff'; ctx.stroke();
    ctx.font = '22px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(icone, p.x, p.y + 1);
    ctx.font = 'bold 13px system-ui';
    const tw = ctx.measureText(rotulo).width + 16;
    ctx.fillStyle = 'rgba(255,255,255,.95)';
    ctx.beginPath(); ctx.roundRect(p.x - tw / 2, p.y + 30, tw, 24, 8); ctx.fill();
    ctx.fillStyle = '#062a33'; ctx.fillText(rotulo, p.x, p.y + 43);
  }
  snapshot() {
    try { this.desenhar(); return this.cv.toDataURL('image/jpeg', 0.82); } catch { return null; }
  }
}
function htmlMapa(id) {
  return '<div class="mapa-caixa"><canvas id="' + id + '" aria-label="Mapa de ruas"></canvas>' +
    '<div class="mapa-controles"><button type="button" data-mapa-zoom="1" aria-label="Aproximar">+</button>' +
    '<button type="button" data-mapa-zoom="-1" aria-label="Afastar">−</button>' +
    '<button type="button" data-mapa-seguir aria-label="Acompanhar técnico">◎</button></div>' +
    '<div class="mapa-legenda">🚗 Técnico Leandro &nbsp;·&nbsp; 🏠 Seu endereço &nbsp;·&nbsp; linha tracejada = caminho</div>' +
    '<div class="mapa-atribuicao">© OpenStreetMap</div></div>';
}
function ligarMapa(mapa) {
  document.querySelectorAll('[data-mapa-zoom]').forEach(b => b.onclick = () => mapa.zoom(Number(b.dataset.mapaZoom)));
  const seguir = document.querySelector('[data-mapa-seguir]');
  if (seguir) seguir.onclick = () => { mapa.seguir = true; mapa.definir(mapa.tecnico, mapa.destino); };
}
async function geocodificar(endereco) {
  const url = 'https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=br&q=' + encodeURIComponent(endereco);
  const r = await fetch(url, { headers: { 'Accept': 'application/json' } });
  const dados = await r.json();
  if (!dados.length) return null;
  return { lat: Number(dados[0].lat), lng: Number(dados[0].lon), rotulo: dados[0].display_name };
}

/* ---- PDF da OS (gerador próprio, sem biblioteca) ---- */
function textoPDF(s) {
  return String(s == null ? '' : s)
    .replace(/[áàâãä]/g, 'a').replace(/[ÁÀÂÃÄ]/g, 'A').replace(/[éèêë]/g, 'e').replace(/[ÉÈÊË]/g, 'E')
    .replace(/[íìîï]/g, 'i').replace(/[ÍÌÎÏ]/g, 'I').replace(/[óòôõö]/g, 'o').replace(/[ÓÒÔÕÖ]/g, 'O')
    .replace(/[úùûü]/g, 'u').replace(/[ÚÙÛÜ]/g, 'U').replace(/ç/g, 'c').replace(/Ç/g, 'C')
    .replace(/[^\x20-\x7E]/g, ' ').replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}
function quebrarTexto(s, max) {
  const palavras = String(s || '').split(/\s+/).filter(Boolean);
  const linhas = []; let atual = '';
  for (const p of palavras) {
    if ((atual + ' ' + p).trim().length > max) { if (atual) linhas.push(atual); atual = p; }
    else atual = (atual + ' ' + p).trim();
  }
  if (atual) linhas.push(atual);
  return linhas.length ? linhas : [''];
}
async function imagemParaJpeg(dataUrl, larguraMax) {
  return new Promise(resolve => {
    const img = new Image();
    img.onload = () => {
      const escala = Math.min(1, (larguraMax || 900) / img.naturalWidth);
      const cv = document.createElement('canvas');
      cv.width = Math.round(img.naturalWidth * escala); cv.height = Math.round(img.naturalHeight * escala);
      cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
      resolve({ dataUrl: cv.toDataURL('image/jpeg', 0.82), w: cv.width, h: cv.height });
    };
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}
async function cartaoEtapa(chamado, etapa) {
  const cv = document.createElement('canvas'); cv.width = 900; cv.height = 560;
  const ctx = cv.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 900, 560);
  grad.addColorStop(0, '#062a33'); grad.addColorStop(1, '#087f6d');
  ctx.fillStyle = grad; ctx.fillRect(0, 0, 900, 560);
  ctx.fillStyle = 'rgba(255,255,255,.12)'; ctx.beginPath(); ctx.arc(780, 70, 190, 0, Math.PI * 2); ctx.fill();
  ctx.font = '120px system-ui'; ctx.textAlign = 'center'; ctx.fillText(etapa.icone, 450, 230);
  ctx.fillStyle = '#fff'; ctx.font = 'bold 52px system-ui';
  ctx.fillText(etapa.nome, 450, 360);
  ctx.font = '34px system-ui'; ctx.fillStyle = '#c9f7cf';
  const quando = chamado.etapas && chamado.etapas[etapa.id];
  ctx.fillText(quando ? fmtDataHora(quando) : 'Etapa registrada no atendimento', 450, 425);
  ctx.font = '28px system-ui'; ctx.fillStyle = '#d9ece7';
  ctx.fillText('OS ' + (chamado.osNumero || '') + ' · Chamado ' + chamado.codigo, 450, 495);
  return { dataUrl: cv.toDataURL('image/jpeg', 0.85), w: 900, h: 560 };
}
async function gerarPDFOS(chamado) {
  const paginas = []; // {linhas:[{texto,tam,negrito,cor,x}], imagens:[{img,x,y,w,h}]}
  let pagina = { itens: [] }; paginas.push(pagina);
  let y = 800;
  const novaPagina = () => { pagina = { itens: [] }; paginas.push(pagina); y = 800; };
  const linha = (texto, tam, negrito, cor, x) => {
    if (y < 60) novaPagina();
    pagina.itens.push({ tipo: 'texto', texto, tam: tam || 11, negrito: !!negrito, cor: cor || '0.06 0.13 0.16', x: x || 48, y });
    y -= (tam || 11) * 1.45;
  };
  const paragrafo = (texto, tam, negrito) => quebrarTexto(texto, 92).forEach(l => linha(l, tam || 11, negrito));
  const espaco = h => { y -= h || 10; if (y < 60) novaPagina(); };
  const regua = () => { if (y < 60) novaPagina(); pagina.itens.push({ tipo: 'regua', y }); y -= 14; };

  linha('LEANDRO', 22, true, '0.02 0.16 0.20');
  linha('Consultoria Digital 360', 15, true, '0.03 0.57 0.40');
  linha('Informatica & Consultoria  ·  Suporte ' + APP.whatsappTexto, 11, false, '0.03 0.50 0.43');
  espaco(4); regua();
  linha('ORDEM DE SERVICO (OS) ' + (chamado.osNumero || '—') + '   ·   Chamado ' + chamado.codigo, 16, true);
  linha('Status: ' + (STATUS[chamado.status] || chamado.status) + '   ·   Abertura: ' + fmtDataHora(chamado.abertura) +
    (chamado.etapas && chamado.etapas.conclusao ? '   ·   Finalizacao: ' + fmtDataHora(chamado.etapas.conclusao) : ''), 11);
  espaco(8);
  linha('DADOS DO CLIENTE', 13, true, '0.03 0.50 0.43');
  paragrafo('Nome: ' + chamado.nome + '   ·   WhatsApp: ' + fmtFone(chamado.whatsapp) + (chamado.email ? '   ·   E-mail: ' + chamado.email : ''));
  paragrafo('Endereco: ' + chamado.endereco + (chamado.cidade ? ' - ' + chamado.cidade : ''));
  paragrafo('Tipo: ' + chamado.tipo + '   ·   Urgencia: ' + (URGENCIAS[chamado.urgencia] || chamado.urgencia) +
    (chamado.equipamento ? '   ·   Equipamento: ' + chamado.equipamento : ''));
  espaco(6);
  linha('PROBLEMA RELATADO', 13, true, '0.03 0.50 0.43');
  paragrafo(chamado.problema || '—');
  if (chamado.observacoes) paragrafo('Observacoes: ' + chamado.observacoes);
  espaco(6);
  linha('SERVICO EXECUTADO', 13, true, '0.03 0.50 0.43');
  paragrafo(chamado.servicoFeito || 'Servico registrado no atendimento.');
  paragrafo('Valor: ' + fmtMoeda(chamado.valor) + (chamado.garantia ? '   ·   Garantia: ' + chamado.garantia : ''));
  espaco(6);
  linha('ETAPAS DO ATENDIMENTO', 13, true, '0.03 0.50 0.43');
  for (const etapa of ETAPAS) {
    const quando = chamado.etapas && chamado.etapas[etapa.id];
    linha((quando ? '[x] ' : '[ ] ') + etapa.nome + (quando ? ' — ' + fmtDataHora(quando) : ''), 11, !!quando);
  }
  espaco(6);
  linha('SLA AUTOMATICO (prazo x realizado)', 13, true, '0.03 0.50 0.43');
  const nomesSLA = { resposta: 'Primeira resposta', deslocamento: 'Iniciar deslocamento', chegada: 'Chegada', conclusao: 'Conclusao', pdf: 'Envio do PDF' };
  for (const k of Object.keys(nomesSLA)) {
    const e = estadoSLA(chamado, k);
    if (!e) continue;
    const sit = e.feito ? (e.ok ? 'cumprido em ' + fmtDuracao(e.realizadoMin) : 'ESTOURADO em ' + fmtDuracao(e.excedidoMin))
      : (e.estourado ? 'ESTOURADO (' + fmtRestante(e.restanteMs) + ')' : 'em andamento (' + fmtRestante(e.restanteMs) + ')');
    linha(nomesSLA[k] + ': prazo ' + fmtDuracao(e.prazoMin) + ' · limite ' + fmtDataHora(e.limite) + ' · ' + sit,
      11, !e.ok, e.ok ? undefined : '0.85 0.18 0.13');
  }
  if (chamado.pausadoTotalMs || chamado.pausaInicio)
    paragrafo('Tempo pausado aguardando cliente/peca: ' + fmtDuracao(pausadoMs(chamado) / 60000) + ' (prazos ajustados automaticamente).');
  espaco(10);
  linha('Assinatura do cliente: ________________________________   Assinatura do tecnico: ________________________________', 10);
  espaco(4);
  linha('A localizacao do tecnico foi exibida somente durante o deslocamento e encerrada na finalizacao.', 9, false, '0.36 0.42 0.45');

  // imagens de cada etapa
  novaPagina();
  linha('IMAGENS DE CADA ETAPA', 16, true, '0.02 0.16 0.20');
  linha('Foto enviada no atendimento ou cartao automatico da etapa, com data e hora.', 10, false, '0.36 0.42 0.45');
  espaco(8);
  for (const etapa of ETAPAS) {
    const foto = chamado.fotos && chamado.fotos[etapa.id];
    const img = foto ? await imagemParaJpeg(foto, 900) : await cartaoEtapa(chamado, etapa);
    if (!img) continue;
    const w = 499, h = Math.min(300, w * img.h / img.w);
    if (y - h - 34 < 48) novaPagina();
    linha(etapa.nome + (chamado.etapas && chamado.etapas[etapa.id] ? ' — ' + fmtDataHora(chamado.etapas[etapa.id]) : '') +
      (foto ? ' (foto do atendimento)' : ' (registro automatico)'), 12, true);
    pagina.itens.push({ tipo: 'imagem', img, x: 48, y: y - h, w, h });
    y -= h + 18;
  }

  // monta o PDF
  const objetos = [];
  const addObj = conteudo => { objetos.push(conteudo); return objetos.length; };
  const idCatalogo = 1, idPaginas = 2, idFonte = 3, idFonteNegrito = 4;
  objetos[idCatalogo - 1] = ''; objetos[idPaginas - 1] = '';
  objetos[idFonte - 1] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
  objetos[idFonteNegrito - 1] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';
  const idsPaginas = [];
  for (const pag of paginas) {
    const recursosImagens = [];
    let conteudo = '';
    for (const item of pag.itens) {
      if (item.tipo === 'texto') {
        conteudo += 'BT /' + (item.negrito ? 'F2' : 'F1') + ' ' + item.tam + ' Tf ' + item.cor + ' rg ' +
          item.x + ' ' + Math.round(item.y) + ' Td (' + textoPDF(item.texto) + ') Tj ET\n';
      } else if (item.tipo === 'regua') {
        conteudo += '0.10 0.70 0.42 RG 3 w 48 ' + Math.round(item.y) + ' m 547 ' + Math.round(item.y) + ' l S\n';
      } else if (item.tipo === 'imagem') {
        const bytes = unb64(item.img.dataUrl.split(',')[1]);
        const idImg = addObj({ stream: bytes, dict: '<< /Type /XObject /Subtype /Image /Width ' + item.img.w +
          ' /Height ' + item.img.h + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + bytes.length + ' >>' });
        const nome = 'Im' + idImg;
        recursosImagens.push('/' + nome + ' ' + idImg + ' 0 R');
        conteudo += 'q ' + Math.round(item.w) + ' 0 0 ' + Math.round(item.h) + ' ' + item.x + ' ' + Math.round(item.y) + ' cm /' + nome + ' Do Q\n';
      }
    }
    conteudo += 'BT /F1 8 Tf 0.36 0.42 0.45 rg 48 30 Td (' + textoPDF(APP.marca + ' · ' + APP.nomeSistema + ' · OS ' + (chamado.osNumero || '') + ' · Chamado ' + chamado.codigo) + ') Tj ET\n';
    const bytesConteudo = new TextEncoder().encode(conteudo);
    const idConteudo = addObj({ stream: bytesConteudo, dict: '<< /Length ' + bytesConteudo.length + ' >>' });
    const idPagina = addObj('<< /Type /Page /Parent ' + idPaginas + ' 0 R /MediaBox [0 0 595 842] ' +
      '/Resources << /Font << /F1 ' + idFonte + ' 0 R /F2 ' + idFonteNegrito + ' 0 R >> ' +
      (recursosImagens.length ? '/XObject << ' + recursosImagens.join(' ') + ' >>' : '') + ' >> /Contents ' + idConteudo + ' 0 R >>');
    idsPaginas.push(idPagina);
  }
  objetos[idPaginas - 1] = '<< /Type /Pages /Kids [' + idsPaginas.map(i => i + ' 0 R').join(' ') + '] /Count ' + idsPaginas.length + ' >>';
  objetos[idCatalogo - 1] = '<< /Type /Catalog /Pages ' + idPaginas + ' 0 R >>';

  const partes = []; let tamanho = 0;
  const empurrar = dados => { const b = typeof dados === 'string' ? new TextEncoder().encode(dados) : dados; partes.push(b); tamanho += b.length; };
  empurrar('%PDF-1.4\n');
  const offsets = [0];
  objetos.forEach((obj, i) => {
    offsets[i + 1] = tamanho;
    if (typeof obj === 'string') empurrar((i + 1) + ' 0 obj\n' + obj + '\nendobj\n');
    else { empurrar((i + 1) + ' 0 obj\n' + obj.dict + '\nstream\n'); empurrar(obj.stream); empurrar('\nendstream\nendobj\n'); }
  });
  const inicioXref = tamanho;
  let xref = 'xref\n0 ' + (objetos.length + 1) + '\n0000000000 65535 f \n';
  for (let i = 1; i <= objetos.length; i++) xref += String(offsets[i]).padStart(10, '0') + ' 00000 n \n';
  empurrar(xref + 'trailer\n<< /Size ' + (objetos.length + 1) + ' /Root ' + idCatalogo + ' 0 R >>\nstartxref\n' + inicioXref + '\n%%EOF');
  return new Blob(partes, { type: 'application/pdf' });
}
async function baixarPDFOS(chamado) {
  toast('Gerando o PDF da OS…');
  const blob = await gerarPDFOS(chamado);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'OS-' + (chamado.osNumero || chamado.codigo) + '-chamado-' + chamado.codigo + '.pdf';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 8000);
  return blob;
}

/* ---- telas ---- */
let temporizadores = [];
function limparTemporizadores() { temporizadores.forEach(clearInterval); temporizadores = []; }
function aCada(ms, fn) { temporizadores.push(setInterval(fn, ms)); }
function marcarMenu(rota) {
  document.querySelectorAll('.menu a').forEach(a => a.classList.toggle('ativo', a.getAttribute('href') === '#' + rota));
}
function vistaInicio() {
  marcarMenu('inicio');
  appEl().innerHTML =
  '<section class="hero"><div class="hero-in"><div>' +
    '<span class="selo">✦ ' + APP.nomeSistema + '</span>' +
    '<h1>Suporte de informática <em>acompanhado</em>, do chamado ao PDF.</h1>' +
    '<p>Abra seu chamado, receba o número da OS e acompanhe cada etapa com SLA automático. ' +
    'Quando o técnico sair para o seu atendimento, você recebe um link e vê o deslocamento no mapa até ele chegar. ' +
    'Ao finalizar, a localização some e você recebe o PDF completo do atendimento.</p>' +
    '<div class="hero-acoes"><a class="btn btn-primario btn-grande" href="#lia">🎙️ Falar com a Lia</a>' +
    '<a class="btn btn-linha btn-grande" href="#chamado">📩 Abrir chamado agora</a>' +
    '<a class="btn btn-zap btn-grande" target="_blank" rel="noopener" href="https://wa.me/' + APP.whatsapp + '">💬 WhatsApp ' + APP.whatsappTexto + '</a></div>' +
  '</div><div class="hero-logo"><img src="logo-escura.png" alt="Leandro Consultoria Digital 360 — Informática e Consultoria">' +
    '<p>Notebook e microcomputador · Windows e Linux · produtos e serviços</p></div></div></section>' +
  '<div class="wrap">' +
    '<div class="faixa">' +
      '<div class="indicador"><b>OS na hora</b><span>número do chamado e ordem de serviço gerados ao abrir</span></div>' +
      '<div class="indicador"><b>SLA automático</b><span>prazo de cada atividade calculado pela urgência</span></div>' +
      '<div class="indicador"><b>Mapa ao vivo</b><span>você vê o técnico a caminho, com distância e tempo</span></div>' +
      '<div class="indicador"><b>PDF final</b><span>OS completa com imagem de cada etapa do atendimento</span></div>' +
    '</div>' +
    '<h2 class="titulo" id="servicos">Serviços</h2><p class="subtitulo">Atendimento para casa e empresa, presencial ou remoto, com registro profissional de cada etapa.</p>' +
    '<div class="grade">' +
      cartaoServico('💻', 'Notebooks e computadores', 'Manutenção, formatação, troca de peças, SSD, memória, limpeza e desempenho em Windows e Linux.') +
      cartaoServico('🌐', 'Redes e Wi-Fi', 'Instalação e configuração de rede, roteadores, cabeamento, fibra óptica e Wi-Fi que cobre a casa ou a empresa.') +
      cartaoServico('🏢', 'Suporte para empresas', 'Consultoria, estações de trabalho, backup, segurança e atendimento programado com OS e SLA.') +
      cartaoServico('🛡️', 'Segurança e backup', 'Antivírus, remoção de vírus, cópia de segurança dos seus arquivos e orientação para não perder nada.') +
      cartaoServico('🖨️', 'Impressoras e periféricos', 'Instalação, compartilhamento em rede, drivers e manutenção de impressoras e acessórios.') +
      cartaoServico('📺', 'TV, câmeras e automação', 'Configuração de Smart TV, câmeras IP, aplicativos e equipamentos conectados da sua casa ou empresa.') +
    '</div>' +
    '<h2 class="titulo">Como funciona o atendimento</h2><p class="subtitulo">Transparência total: você sabe em que etapa o seu chamado está, sem precisar ficar perguntando.</p>' +
    '<div class="passos">' +
      passo(1, 'Você abre o chamado', 'Preenche nome, endereço e problema. A OS nasce na hora, com número e código de acompanhamento.') +
      passo(2, 'SLA começa a contar', 'Cada atividade ganha prazo automático conforme a urgência: resposta, saída, chegada e conclusão.') +
      passo(3, 'Técnico em deslocamento', 'Ao sair, o técnico ativa o deslocamento e você recebe o link para acompanhar no mapa.') +
      passo(4, 'Chegada e serviço', 'Você vê a distância e o tempo estimado até a chegada. O serviço é registrado com fotos das etapas.') +
      passo(5, 'PDF do atendimento', 'Ao finalizar, a localização sai do ar e você recebe o PDF da OS com imagens de cada etapa.') +
    '</div>' +
    '<div class="destaque"><div><h3>Precisa de suporte agora?</h3>' +
    '<p>Abra o chamado em menos de um minuto ou chame no WhatsApp. Se for urgente, escolha “Parou tudo” e o SLA aperta automaticamente.</p></div>' +
    '<a class="btn btn-primario btn-grande" href="#chamado">Abrir chamado</a></div>' +
  '</div>';
}
function cartaoServico(icone, titulo, texto) {
  return '<article class="cartao"><div class="icone">' + icone + '</div><h3>' + titulo + '</h3><p>' + texto + '</p></article>';
}
function passo(n, titulo, texto) {
  return '<article class="passo"><b class="num">' + n + '</b><h3>' + titulo + '</h3><p>' + texto + '</p></article>';
}

function vistaChamado() {
  marcarMenu('chamado');
  aberturaChamadoConcluida = false;
  const salvo = LS.get('cliente', {});
  appEl().innerHTML =
  '<div class="pagina-titulo"><span class="selo" style="background:#e7f7ee;color:#14532d;border-color:#bfe6cf">📩 Novo atendimento</span>' +
  '<h1>Abrir chamado de suporte</h1><p>Preencha os dados. Ao enviar, sua <strong>OS é gerada na hora</strong>, o <strong>SLA de cada etapa começa a contar automaticamente</strong> e você recebe o código para acompanhar.</p></div>' +
  '<div class="wrap"><form class="formulario" id="form-chamado"><div class="campos">' +
    campo('nome', 'Seu nome *', '<input name="nome" required autocomplete="name" value="' + esc(salvo.nome || '') + '" placeholder="Ex.: Maria Silva">') +
    campo('whatsapp', 'WhatsApp *', '<input name="whatsapp" required inputmode="tel" autocomplete="tel" value="' + esc(salvo.whatsapp || '') + '" placeholder="(21) 99999-9999">', 'É para este número que vai o link do mapa quando o técnico sair.') +
    campo('email', 'E-mail (opcional)', '<input name="email" type="email" autocomplete="email" value="' + esc(salvo.email || '') + '" placeholder="voce@email.com">') +
    campo('equipamento', 'Equipamento', '<input name="equipamento" placeholder="Ex.: Notebook Dell, PC da recepção, rede Wi-Fi">') +
    '<div class="campo largo"><label>Tipo de atendimento</label><div class="opcoes">' +
      opcao('tipo', 'presencial', '🏠 Presencial', 'O técnico vai até você', true) +
      opcao('tipo', 'remoto', '🖥️ Remoto', 'Atendimento pela internet') +
      opcao('tipo', 'empresa', '🏢 Empresa', 'Atendimento corporativo') +
    '</div></div>' +
    campo('endereco', 'Endereço do atendimento *', '<input name="endereco" required autocomplete="street-address" value="' + esc(salvo.endereco || '') + '" placeholder="Rua, número, bairro">', 'Usado para o técnico chegar e para você acompanhar no mapa.') +
    campo('cidade', 'Cidade / UF', '<input name="cidade" value="' + esc(salvo.cidade || 'Rio de Janeiro / RJ') + '">') +
    '<div class="campo largo"><label>Urgência — define o SLA automático</label><div class="opcoes">' +
      opcao('urgencia', 'normal', '🟢 Normal', 'Resposta em até 2h · conclusão em 24h', true) +
      opcao('urgencia', 'urgente', '🟡 Urgente', 'Resposta em até 30 min · conclusão em 8h') +
      opcao('urgencia', 'parou', '🔴 Parou tudo', 'Resposta em até 15 min · conclusão em 4h') +
    '</div></div>' +
    '<div class="campo largo"><label for="problema">Descreva o problema *</label>' +
      '<textarea id="problema" name="problema" required placeholder="Ex.: O notebook não liga depois da queda de energia. Preciso dos arquivos de trabalho."></textarea></div>' +
    campo('observacoes', 'Observações (opcional)', '<input name="observacoes" placeholder="Ex.: portaria, horário melhor, ponto de referência">', '', true) +
    '<div class="campo largo"><label>Foto do problema (opcional)</label>' +
      '<input type="file" id="foto-abertura" accept="image/*"><small>A foto entra na OS e no PDF final do atendimento.</small></div>' +
  '</div>' +
  '<div class="aviso aviso-info">🔒 Não envie senha de computador, banco ou e-mail neste formulário. A localização do técnico só aparece para você durante o deslocamento e some ao finalizar o chamado.</div>' +
  '<div class="acoes"><button class="btn btn-primario btn-grande" type="submit" id="btn-enviar">Enviar chamado e gerar OS</button>' +
  '<a class="btn btn-zap btn-grande" target="_blank" rel="noopener" href="https://wa.me/' + APP.whatsapp + '">Prefiro chamar no WhatsApp</a></div>' +
  '<div id="resultado-chamado"></div></form></div>';
  $('#form-chamado').addEventListener('submit', enviarChamado);
}
function campo(nome, rotulo, controle, ajuda, largo) {
  return '<div class="campo' + (largo ? ' largo' : '') + '"><label for="f-' + nome + '">' + rotulo + '</label>' +
    controle.replace('<input', '<input id="f-' + nome + '"') + (ajuda ? '<small>' + ajuda + '</small>' : '') + '</div>';
}
function opcao(nome, valor, titulo, texto, marcado) {
  return '<label class="opcao"><input type="radio" name="' + nome + '" value="' + valor + '"' + (marcado ? ' checked' : '') + '><b>' + titulo + '</b><span>' + texto + '</span></label>';
}
async function lerFotoArquivo(input) {
  const arquivo = input && input.files && input.files[0];
  if (!arquivo) return null;
  const dataUrl = await new Promise((resolve, reject) => {
    const leitor = new FileReader();
    leitor.onload = () => resolve(leitor.result); leitor.onerror = reject;
    leitor.readAsDataURL(arquivo);
  });
  const img = await imagemParaJpeg(dataUrl, 1100);
  return img ? img.dataUrl : null;
}
let aberturaChamadoEmAndamento = false;
let aberturaChamadoConcluida = false;
async function enviarChamado(ev) {
  ev.preventDefault();
  if (aberturaChamadoEmAndamento || aberturaChamadoConcluida) return;
  const form = ev.target, btn = $('#btn-enviar');
  const dados = Object.fromEntries(new FormData(form).entries());
  if (soDigitos(dados.whatsapp).length < 10) { toast('Confira o WhatsApp com DDD.'); return; }
  aberturaChamadoEmAndamento = true;
  btn.disabled = true; btn.textContent = 'Gerando OS e enviando…';
  try {
    const chamado = novoChamado(dados);
    const foto = await lerFotoArquivo($('#foto-abertura'));
    if (foto) chamado.fotos.abertura = foto;
    if (chamado.tipo !== 'remoto') {
      try { chamado.destino = await geocodificar(chamado.endereco + ', ' + chamado.cidade); } catch {}
    }
    LS.set('cliente', { nome: chamado.nome, whatsapp: chamado.whatsapp, email: chamado.email, endereco: chamado.endereco, cidade: chamado.cidade });
    const meus = LS.get('meusChamados', []);
    meus.unshift({ codigo: chamado.codigo, token: chamado.token, abertura: chamado.abertura });
    LS.set('meusChamados', meus.slice(0, 20));
    // caixa de entrada do técnico (canal gratuito em tempo real)
    const topico = await topicoCaixa();
    mqtt.publicar(topico, await cifrar({ tipo: 'novo-chamado', em: agora(), chamado }, SENHA_CANAL), { qos: 1, retain: false });
    await publicarEstado(chamado);
    const link = linkCliente(chamado);
    aberturaChamadoConcluida = true;
    // Avisos ao Leandro sem travar a tela do cliente: e-mail (Netlify Forms)
    // e Telegram/WhatsApp automático (Netlify Function, se configurada).
    // Falha ou limite de cota aqui não cancela nem duplica o chamado; o botão
    // de WhatsApp abaixo continua como reforço manual.
    void avisarChamadoPorEmail(chamado, link);
    void avisarChamadoAutomatico(chamado);
    $('#resultado-chamado').innerHTML =
      '<div class="aviso aviso-ok"><strong>✅ Chamado aberto e OS gerada!</strong><br>' +
      'Guarde seu código de acompanhamento. Quando o técnico sair para o seu atendimento, você recebe o link do mapa neste WhatsApp e também pode abrir pelo código abaixo.</div>' +
      '<div class="codigo-grande">' + esc(chamado.codigo) + '</div>' +
      '<div class="acoes"><a class="btn btn-zap btn-grande btn-aviso-whatsapp" target="_blank" rel="noopener" href="' + esc(linkAvisoWhatsApp(chamado)) + '">💬 Avisar o Leandro no WhatsApp</a></div>' +
      '<p class="ajuda-aviso">Se quiser reforçar, toque no botão verde para enviar ao Leandro ' + APP.whatsappTexto + ' o aviso já pronto, com código, OS, urgência, problema e link do painel.</p>' +
      '<div class="link-copiar"><input readonly id="link-acompanhar" value="' + esc(link) + '">' +
      '<button type="button" class="btn btn-escuro" id="btn-copiar-link">Copiar link</button></div>' +
      '<div class="acoes"><a class="btn btn-primario btn-grande" href="#acompanhar?c=' + encodeURIComponent(chamado.codigo) + '&k=' + encodeURIComponent(chamado.token) + '">Acompanhar meu chamado</a></div>' +
      htmlSLA(chamado);
    $('#btn-copiar-link').onclick = () => copiar(link);
    btn.textContent = 'Chamado enviado ✓';
    window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' });
  } catch (e) {
    console.error(e);
    if (!aberturaChamadoConcluida) {
      toast('Não consegui enviar agora. Confira a internet e tente de novo.');
      btn.disabled = false; btn.textContent = 'Enviar chamado e gerar OS';
    }
  } finally {
    aberturaChamadoEmAndamento = false;
  }
}
function copiar(texto) {
  if (navigator.clipboard) navigator.clipboard.writeText(texto).then(() => toast('Link copiado!'));
  else toast(texto);
}
function htmlSLA(chamado) {
  const nomes = { resposta: 'Primeira resposta', deslocamento: 'Iniciar deslocamento', chegada: 'Chegada ao local', conclusao: 'Conclusão do chamado', pdf: 'Envio do PDF da OS' };
  let html = '<div class="cartao" style="margin-top:16px"><h3>⏱️ SLA automático de cada atividade</h3>' +
    '<p style="margin-bottom:8px">Prazos calculados pela urgência <strong>' + esc(URGENCIAS[chamado.urgencia]) + '</strong>' +
    (chamado.pausaInicio ? ' · <strong style="color:var(--amber)">pausado: ' + esc(chamado.pausaMotivo || 'aguardando') + '</strong>' : '') + '</p>';
  for (const k of Object.keys(nomes)) {
    const e = estadoSLA(chamado, k);
    if (!e) continue;
    const classe = e.feito ? (e.ok ? 'sla-ok' : 'sla-estourado') : (e.estourado ? 'sla-estourado' : e.alerta ? 'sla-atencao' : 'sla-ok');
    const situacao = e.feito
      ? (e.ok ? '✅ cumprido em ' + fmtDuracao(e.realizadoMin) : '🔴 estourado em ' + fmtDuracao(e.excedidoMin))
      : (e.estourado ? '🔴 ' + fmtRestante(e.restanteMs) : (e.alerta ? '🟡 ' : '🟢 ') + fmtRestante(e.restanteMs));
    html += '<div class="sla-item"><div class="sla-cab"><b>' + nomes[k] + '</b>' +
      '<span class="sla-mini ' + classe + '">' + situacao + '</span></div>' +
      '<small style="color:var(--mut)">Prazo: ' + fmtDuracao(e.prazoMin) + ' · limite: ' + fmtDataHora(e.limite) + '</small>' +
      '<div class="barra"><i class="' + (e.estourado || (e.feito && !e.ok) ? 'estourado' : e.alerta ? 'atencao' : '') + '" style="width:' + e.pct + '%"></i></div></div>';
  }
  return html + '</div>';
}
function htmlLinhaTempo(chamado) {
  let html = '<ul class="linha-tempo">';
  const ordem = ETAPAS.map(e => e.id);
  const atualIdx = ordem.findIndex(id => !(chamado.etapas && chamado.etapas[id]));
  ETAPAS.forEach((etapa, i) => {
    const quando = chamado.etapas && chamado.etapas[etapa.id];
    const classe = quando ? 'feito' : (i === atualIdx ? 'atual' : '');
    html += '<li class="' + classe + '"><span class="ponto">' + (quando ? '✓' : etapa.icone) + '</span><div><b>' + etapa.nome + '</b>' +
      '<small>' + (quando ? fmtDataHora(quando) : (i === atualIdx ? 'Etapa atual' : 'Aguardando')) + '</small></div></li>';
  });
  return html + '</ul>';
}

/* ---- Lia no site (v1.6): chat falado igual ao APK ----
   A voz só começa depois que o cliente toca para iniciar/ativar o som
   (exigência dos navegadores). Microfone só pede permissão ao tocar.
   Sem TTS/reconhecimento, a conversa escrita continua normalmente. */
let liaSite = null;
function novoEstadoLiaSite() {
  return { iniciada: false, passo: -1, respostas: {}, destino: null, chamado: null,
    vozLigada: LS.get('liaVozLigada', true) !== false, somAtivado: false,
    ouvindo: false, reconhecimento: null, roteando: false, avisouDeslocamento: false,
    avisouFinalizado: false, assinaturaCodigo: '' };
}
function pararVozLiaSite() {
  try { if (window.speechSynthesis) speechSynthesis.cancel(); } catch {}
  try { if (liaSite && liaSite.reconhecimento) liaSite.reconhecimento.stop(); } catch {}
  if (liaSite) liaSite.ouvindo = false;
}
function atualizarControlesVozLia() {
  if (!liaSite) return;
  const btn = $('#btn-voz-lia');
  if (btn) {
    btn.textContent = liaSite.vozLigada ? '🔊 Voz da Lia ligada' : '🔇 Voz da Lia desligada';
    btn.setAttribute('aria-pressed', liaSite.vozLigada ? 'true' : 'false');
  }
  const mic = $('#btn-mic-lia');
  if (mic) {
    mic.classList.toggle('ouvindo', liaSite.ouvindo);
    mic.textContent = liaSite.ouvindo ? '⏹️' : '🎤';
    mic.setAttribute('aria-label', liaSite.ouvindo ? 'Parar de ouvir' : 'Responder falando');
  }
}
function statusVozLia(texto) {
  const el = $('#lia-voz-status');
  if (el) el.textContent = texto;
}
function falarLiaSite(texto) {
  if (!liaSite || !liaSite.vozLigada || !liaSite.somAtivado) return;
  const limpo = textoParaFala(texto);
  if (!limpo) return;
  try {
    if (!window.speechSynthesis || typeof SpeechSynthesisUtterance === 'undefined') {
      statusVozLia('Voz indisponível neste navegador; a conversa escrita continua.');
      return;
    }
    const fala = new SpeechSynthesisUtterance(limpo);
    fala.lang = 'pt-BR'; fala.rate = 0.96; fala.pitch = 1.05;
    const voz = escolherVozFeminina(speechSynthesis.getVoices ? speechSynthesis.getVoices() : []);
    if (voz) fala.voice = voz;
    speechSynthesis.speak(fala);
  } catch { statusVozLia('Não consegui falar agora; a conversa escrita continua.'); }
}
function rolarLiaSite() {
  const el = $('#lia-fim');
  if (el) el.scrollIntoView({ behavior: 'smooth', block: 'end' });
}
function bolhaLiaSite(quem, texto) {
  const chat = $('#lia-chat');
  if (!chat) return null;
  const d = document.createElement('div');
  d.className = 'lia-bolha ' + (quem === 'lia' ? 'lia' : 'eu');
  d.innerHTML = (quem === 'lia' ? '<span class="quem">Lia</span>' : '') + esc(texto);
  chat.appendChild(d); rolarLiaSite();
  return d;
}
function liaSiteDiz(texto, opcoes) {
  return new Promise(resolve => {
    const chat = $('#lia-chat');
    if (!chat) { resolve(); return; }
    const dig = document.createElement('div');
    dig.className = 'lia-digitando'; dig.innerHTML = '<i></i><i></i><i></i>';
    chat.appendChild(dig); rolarLiaSite();
    setTimeout(() => {
      dig.remove(); bolhaLiaSite('lia', texto); falarLiaSite(texto);
      if (opcoes) mostrarRapidasLiaSite(opcoes);
      resolve();
    }, 550 + Math.min(850, texto.length * 8));
  });
}
function mostrarRapidasLiaSite(opcoes) {
  const caixa = $('#lia-rapidas');
  if (!caixa) return;
  caixa.innerHTML = '';
  opcoes.forEach(([valor, rotulo]) => {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = rotulo;
    b.onclick = () => { caixa.innerHTML = ''; responderLiaSite(valor, rotulo); };
    caixa.appendChild(b);
  });
  rolarLiaSite();
}
function mostrarEntradaLiaSite(mostrar, teclado) {
  const barra = $('#lia-barra');
  if (barra) barra.classList.toggle('ativa', !!mostrar);
  const entrada = $('#lia-entrada');
  if (entrada) {
    entrada.type = teclado === 'tel' ? 'tel' : 'text';
    entrada.inputMode = teclado === 'tel' ? 'tel' : 'text';
    if (mostrar) setTimeout(() => entrada.focus(), 80);
  }
}
function vistaLia() {
  marcarMenu('lia');
  liaSite = novoEstadoLiaSite();
  assinarPresencaERoteamento();
  appEl().innerHTML =
  '<div class="pagina-titulo"><span class="selo" style="background:#e7f7ee;color:#14532d;border-color:#bfe6cf">🎙️ Atendimento por voz</span>' +
  '<h1>Fale com a Lia</h1><p>Ela conversa com você, abre o chamado, direciona para o técnico online há mais tempo e entrega o link para acompanhar no mapa.</p></div>' +
  '<div class="wrap"><div class="lia-shell">' +
    '<div class="lia-topo"><div class="lia-avatar" aria-hidden="true">💬</div><div>' +
      '<h2>Lia · Atendimento</h2><p>Leandro Consultoria Digital 360 · assistente virtual</p></div>' +
      '<img src="logo-escura.png" alt="Leandro Consultoria Digital 360 — Informática e Consultoria"></div>' +
    '<div class="lia-controles">' +
      '<button class="btn btn-primario btn-grande" id="btn-iniciar-lia-voz" type="button">▶️ Começar atendimento com voz</button>' +
      '<button class="btn btn-linha" id="btn-iniciar-lia-texto" type="button">Começar só por texto</button>' +
      '<button class="btn btn-linha" id="btn-voz-lia" type="button" aria-pressed="true">🔊 Voz da Lia ligada</button>' +
      '<span class="lia-status-voz" id="lia-voz-status">Toque para começar: a Lia fala as respostas e você pode responder pelo microfone ou digitando.</span>' +
    '</div>' +
    '<div id="lia-chat" class="lia-chat" aria-live="polite"></div>' +
    '<div id="lia-rapidas" class="lia-rapidas"></div>' +
    '<div id="lia-extra"></div><div id="lia-fim"></div>' +
    '<div class="lia-barra" id="lia-barra">' +
      '<button class="mic" id="btn-mic-lia" type="button" aria-label="Responder falando">🎤</button>' +
      '<input id="lia-entrada" autocomplete="off" placeholder="Digite ou toque no microfone…">' +
      '<button id="btn-enviar-lia" type="button" aria-label="Enviar">➤</button>' +
    '</div>' +
    '<p class="lia-status-voz">🔒 Não informe senha de computador, banco ou e-mail. A localização do técnico só aparece durante o deslocamento do seu chamado.</p>' +
  '</div></div>';
  atualizarControlesVozLia();
  bolhaLiaSite('lia', 'Oi! Eu sou a Lia, do atendimento da Leandro Consultoria. 😊 Toque em “Começar atendimento com voz” que eu falo com você e abro seu chamado.');
  $('#btn-iniciar-lia-voz').onclick = () => iniciarLiaSite(true);
  $('#btn-iniciar-lia-texto').onclick = () => iniciarLiaSite(false);
  $('#btn-voz-lia').onclick = () => {
    liaSite.vozLigada = !liaSite.vozLigada;
    LS.set('liaVozLigada', liaSite.vozLigada);
    if (liaSite.vozLigada) {
      liaSite.somAtivado = true;
      atualizarControlesVozLia();
      statusVozLia('🔊 Voz ligada.');
      falarLiaSite('Voz ligada. Pode falar comigo pelo microfone ou digitar.');
    } else {
      pararVozLiaSite(); atualizarControlesVozLia();
      statusVozLia('🔇 Voz desligada. A conversa continua por texto.');
    }
  };
  $('#btn-mic-lia').onclick = ouvirClienteLiaSite;
  $('#btn-enviar-lia').onclick = () => {
    const v = $('#lia-entrada').value.trim();
    if (v) responderLiaSite(v);
  };
  $('#lia-entrada').addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      const v = $('#lia-entrada').value.trim();
      if (v) responderLiaSite(v);
    }
  });
  if (window.speechSynthesis && speechSynthesis.onvoiceschanged !== undefined)
    speechSynthesis.onvoiceschanged = () => {};
}
async function iniciarLiaSite(comVoz) {
  if (!liaSite || liaSite.iniciada) return;
  liaSite.iniciada = true;
  liaSite.somAtivado = !!comVoz;
  if (comVoz) { liaSite.vozLigada = true; LS.set('liaVozLigada', true); }
  atualizarControlesVozLia();
  const b1 = $('#btn-iniciar-lia-voz'), b2 = $('#btn-iniciar-lia-texto');
  if (b1) b1.disabled = true;
  if (b2) b2.disabled = true;
  statusVozLia(comVoz ? '🔊 Voz ativada. Toque no microfone para responder falando.' :
    'Conversa por texto. Você pode ligar a voz quando quiser.');
  const salvo = LS.get('cliente', {});
  liaSite.respostas = { nome: salvo.nome || '', whatsapp: salvo.whatsapp || '',
    endereco: salvo.endereco || '', cidade: salvo.cidade || '' };
  await liaSiteDiz('Perfeito! Me conta o que aconteceu que eu já abro seu chamado e direciono para o técnico certo.');
  liaSite.passo = 0;
  perguntarLiaSite();
}
async function perguntarLiaSite() {
  const passo = TRIAGEM_LIA[liaSite.passo];
  if (!passo) return mostrarResumoLiaSite();
  let pergunta = passo.pergunta;
  if (passo.id === 'nome' && liaSite.respostas.nome)
    pergunta = 'Posso te chamar de ' + liaSite.respostas.nome.split(' ')[0] + ' mesmo? Se for outro nome, é só falar ou digitar.';
  await liaSiteDiz(pergunta, passo.opcoes);
  mostrarEntradaLiaSite(!passo.opcoes, passo.teclado);
  const entrada = $('#lia-entrada');
  if (entrada) entrada.value = (passo.livre && liaSite.respostas[passo.id]) || passo.padrao || '';
}
async function responderLiaSite(valor, rotulo) {
  const passo = TRIAGEM_LIA[liaSite.passo];
  if (!passo) return;
  bolhaLiaSite('eu', rotulo || valor);
  mostrarEntradaLiaSite(false);
  const erro = validarRespostaTriagemLia(passo.id, valor);
  if (erro) {
    await liaSiteDiz(erro, passo.opcoes);
    mostrarEntradaLiaSite(!passo.opcoes, passo.teclado);
    return;
  }
  liaSite.respostas[passo.id] = String(valor).trim();
  const reacoes = { local: 'Perfeito, anotei.', equipamento: 'Entendi. E me conta melhor:',
    problema: 'Poxa, sinto muito pelo transtorno. Já vou cuidar disso.',
    urgencia: 'Certo, já calculo os prazos de atendimento por essa urgência.',
    nome: 'Prazer!', whatsapp: 'Anotado. É nele que você acompanha o técnico.',
    endereco: 'Ótimo, endereço anotado.', cidade: 'Fechou! Deixa eu conferir tudo com você.' };
  liaSite.passo++;
  if (liaSite.passo < TRIAGEM_LIA.length) await liaSiteDiz(reacoes[passo.id] || 'Anotado!');
  perguntarLiaSite();
}
function definirOuvindoLiaSite(ouvindo) {
  if (!liaSite) return;
  liaSite.ouvindo = !!ouvindo;
  atualizarControlesVozLia();
  if (liaSite.ouvindo) statusVozLia('🎤 Ouvindo… pode falar.');
}
function usarFalaLiaSite(texto, final) {
  const limpo = String(texto || '').trim();
  if (!limpo || !liaSite) return;
  const passo = TRIAGEM_LIA[liaSite.passo];
  if (passo && passo.opcoes) {
    const valor = interpretarFalaOpcao(limpo, passo.opcoes);
    if (final && valor) {
      definirOuvindoLiaSite(false);
      const caixa = $('#lia-rapidas'); if (caixa) caixa.innerHTML = '';
      responderLiaSite(valor, limpo);
    } else if (final) {
      definirOuvindoLiaSite(false);
      statusVozLia('Não entendi a opção. Toque em um botão ou fale de novo.');
      toast('Não entendi a opção. Toque em um botão ou fale de novo.');
    }
    return;
  }
  const entrada = $('#lia-entrada');
  if (entrada) entrada.value = limpo;
  if (final) {
    definirOuvindoLiaSite(false);
    if (passo && passo.livre) responderLiaSite(limpo);
  }
}
function ouvirClienteLiaSite() {
  if (!liaSite) return;
  if (!liaSite.iniciada) { iniciarLiaSite(true).then(() => ouvirClienteLiaSite()); return; }
  try { if (window.speechSynthesis) speechSynthesis.cancel(); } catch {}
  if (liaSite.ouvindo) {
    try { if (liaSite.reconhecimento) liaSite.reconhecimento.stop(); } catch {}
    definirOuvindoLiaSite(false);
    return;
  }
  const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Rec) {
    statusVozLia('Microfone indisponível neste navegador; pode digitar normalmente.');
    toast('Microfone indisponível; pode digitar.');
    return;
  }
  try {
    const rec = new Rec();
    liaSite.reconhecimento = rec;
    rec.lang = 'pt-BR'; rec.interimResults = true; rec.maxAlternatives = 1;
    rec.onresult = ev => {
      let parcial = '', final = '';
      for (const r of ev.results) {
        if (r.isFinal) final += r[0].transcript; else parcial += r[0].transcript;
      }
      if (final) usarFalaLiaSite(final, true);
      else if (parcial) usarFalaLiaSite(parcial, false);
    };
    rec.onerror = ev => {
      definirOuvindoLiaSite(false);
      statusVozLia(ev && ev.error === 'not-allowed'
        ? 'Microfone não permitido. Você pode digitar normalmente.'
        : 'Não consegui ouvir agora. Toque no microfone para tentar de novo ou digite.');
    };
    rec.onend = () => { if (liaSite && liaSite.ouvindo) definirOuvindoLiaSite(false); };
    definirOuvindoLiaSite(true);
    rec.start();
  } catch {
    definirOuvindoLiaSite(false);
    statusVozLia('Microfone indisponível agora; pode digitar.');
  }
}
function linhaResumoLiaSite(rotulo, valor) {
  return '<div class="lia-resumo-linha"><span>' + esc(rotulo) + '</span><b>' + esc(valor || '—') + '</b></div>';
}
async function mostrarResumoLiaSite() {
  mostrarEntradaLiaSite(false);
  const r = liaSite.respostas;
  await liaSiteDiz('Confere comigo se está tudo certinho? Se estiver, eu abro o chamado agora e já direciono para o técnico online há mais tempo.');
  const extra = $('#lia-extra');
  if (!extra) return;
  extra.innerHTML =
  '<div class="cartao"><h3>Resumo do seu chamado</h3>' +
    linhaResumoLiaSite('Atendimento', r.local === 'empresa' ? 'Empresa' : 'Casa') +
    linhaResumoLiaSite('Equipamento', r.equipamento) +
    linhaResumoLiaSite('Problema', r.problema) +
    linhaResumoLiaSite('Urgência', URGENCIAS[r.urgencia]) +
    linhaResumoLiaSite('Nome', r.nome) +
    linhaResumoLiaSite('WhatsApp', fmtFone(r.whatsapp)) +
    linhaResumoLiaSite('Endereço', r.endereco + ' - ' + r.cidade) +
    '<div class="campo" style="margin-top:14px"><label>Foto do problema (opcional)</label>' +
      '<input type="file" id="foto-lia-site" accept="image/*"><small>Ajuda o técnico a já chegar preparado.</small></div>' +
    '<div class="acoes"><button class="btn btn-linha" id="btn-local-lia-site" type="button">📍 Compartilhar minha localização</button></div>' +
    '<p id="local-lia-site-txt" style="color:var(--mut)">A localização é opcional e só ajuda a escolher o técnico mais perto e mostrar a chegada no mapa.</p>' +
    '<button class="btn btn-primario btn-grande" id="btn-confirmar-lia-site" type="button">✅ Está certo, abrir meu chamado</button>' +
    '<button class="btn btn-linha btn-grande" id="btn-recomecar-lia-site" type="button">Corrigir alguma coisa</button></div>';
  rolarLiaSite();
  $('#btn-recomecar-lia-site').onclick = () => {
    liaSite.passo = 0; extra.innerHTML = ''; perguntarLiaSite();
  };
  $('#btn-local-lia-site').onclick = () => {
    if (!navigator.geolocation) { toast('Localização indisponível neste aparelho.'); return; }
    $('#local-lia-site-txt').textContent = 'Procurando sua localização…';
    navigator.geolocation.getCurrentPosition(pos => {
      liaSite.destino = { lat: pos.coords.latitude, lng: pos.coords.longitude,
        rotulo: 'Localização compartilhada pelo cliente' };
      $('#local-lia-site-txt').textContent = '📍 Localização compartilhada. Obrigada!';
    }, () => {
      $('#local-lia-site-txt').textContent = 'Não consegui pegar a localização. Sem problema: uso o endereço que você passou.';
    }, { enableHighAccuracy: true, timeout: 15000 });
  };
  $('#btn-confirmar-lia-site').onclick = abrirChamadoLiaSite;
}
async function enviarAtribuicaoLiaSite(chamado, tecnico) {
  mqtt.publicar(await topicoTecnico(tecnico.id), await cifrar({ tipo: 'atribuicao', em: agora(), chamado,
    prazoAceite: chamado.direcionamento.prazoAceite, motivo: chamado.direcionamento.motivo }, SENHA_CANAL), { qos: 1 });
}
async function abrirChamadoLiaSite() {
  const btn = $('#btn-confirmar-lia-site');
  if (btn) { btn.disabled = true; btn.textContent = 'Abrindo seu chamado…'; }
  try {
    const chamado = novoChamado(dadosChamadoDaTriagemLia(liaSite.respostas));
    chamado.destino = liaSite.destino;
    if (!chamado.destino) {
      try { chamado.destino = await geocodificar(chamado.endereco + ', ' + chamado.cidade); } catch {}
    }
    const foto = await lerFotoArquivo($('#foto-lia-site'));
    if (foto) chamado.fotos.abertura = foto;
    liaSite.chamado = chamado;
    LS.set('cliente', { nome: chamado.nome, whatsapp: chamado.whatsapp,
      endereco: chamado.endereco, cidade: chamado.cidade });
    const meus = LS.get('meusChamados', []);
    meus.unshift({ codigo: chamado.codigo, token: chamado.token, abertura: chamado.abertura });
    LS.set('meusChamados', meus.slice(0, 20));
    await new Promise(r => setTimeout(r, 2500));
    const tecnico = escolherTecnico(listaTecnicos(), chamado);
    chamado.direcionamento = { estado: tecnico ? 'aguardando-aceite' : 'fila',
      tecnicoId: tecnico ? tecnico.id : null, tecnicoNome: tecnico ? tecnico.nome : '',
      motivo: motivoDirecionamento(tecnico, chamado), atribuidoEm: agora(),
      prazoAceite: tecnico ? agora() + PRAZO_ACEITE_MS : null,
      categoria: classificarChamado(chamado),
      tentativas: tecnico ? [{ tecnicoId: tecnico.id, tecnicoNome: tecnico.nome, em: agora(), resultado: 'aguardando' }] : [] };
    chamado.tecnicoNome = tecnico ? tecnico.nome : '';
    mqtt.publicar(await topicoCaixa(), await cifrar({ tipo: 'novo-chamado', em: agora(), chamado }, SENHA_CANAL), { qos: 1 });
    await publicarEstado(chamado);
    if (tecnico) await enviarAtribuicaoLiaSite(chamado, tecnico);
    const link = linkCliente(chamado);
    void avisarChamadoPorEmail(chamado, link);
    void avisarChamadoAutomatico(chamado);
    acompanharChamadoLiaSite(chamado);
    await liaSiteDiz(tecnico
      ? 'Pronto, ' + chamado.nome.split(' ')[0] + '! Seu chamado foi aberto e eu já direcionei para o técnico ' + tecnico.nome + ', que está online há mais tempo. Ele tem até 2 minutos para aceitar; se não responder, eu passo para o próximo automaticamente.'
      : 'Pronto, ' + chamado.nome.split(' ')[0] + '! Seu chamado foi aberto. Neste momento nenhum técnico está online no aplicativo, então ele ficou na fila e eu já avisei o Leandro por e-mail, Telegram e WhatsApp. Assim que um técnico ficar online, eu direciono na hora.');
    desenharStatusLiaSite();
    aCada(10000, vigiarDirecionamentoLiaSite);
  } catch (e) {
    console.error(e);
    if (btn) { btn.disabled = false; btn.textContent = '✅ Está certo, abrir meu chamado'; }
    toast('Não consegui abrir agora. Confira a internet e tente de novo.');
  }
}
function desenharStatusLiaSite() {
  const chamado = liaSite && liaSite.chamado;
  const extra = $('#lia-extra');
  if (!chamado || !extra) return;
  const d = chamado.direcionamento || {};
  const estados = { fila: '📥 Na fila — aguardando um técnico ficar online',
    'aguardando-aceite': '⏳ Aguardando o aceite de ' + (d.tecnicoNome || 'técnico'),
    aceito: '✅ Aceito por ' + (chamado.tecnicoNome || d.tecnicoNome || 'técnico') };
  const link = linkCliente(chamado);
  extra.innerHTML =
  '<div class="cartao"><h3>Seu chamado</h3><div class="codigo-grande">' + esc(chamado.codigo) + '</div>' +
  '<p style="text-align:center"><span class="status st-' + chamado.status + '">' + esc(STATUS[chamado.status] || chamado.status) + '</span></p>' +
  linhaResumoLiaSite('OS', chamado.osNumero || 'A confirmar no painel') +
  linhaResumoLiaSite('Direcionamento', estados[d.estado] || 'Em andamento') +
  (chamado.tecnicoNome ? linhaResumoLiaSite('Técnico', chamado.tecnicoNome) : '') +
  linhaResumoLiaSite('Urgência', URGENCIAS[chamado.urgencia]) +
  linhaResumoLiaSite('Primeira resposta até', textoPrazoSLA(chamado, 'resposta')) +
  linhaResumoLiaSite('Chegada até', textoPrazoSLA(chamado, 'chegada')) +
  '<div class="link-copiar"><input readonly value="' + esc(link) + '">' +
  '<button type="button" class="btn btn-escuro" id="btn-copiar-lia-site">Copiar link</button></div>' +
  '<a class="btn btn-primario btn-grande" href="#acompanhar?c=' + encodeURIComponent(chamado.codigo) +
    '&k=' + encodeURIComponent(chamado.token) + '">📍 Acompanhar meu chamado no mapa</a>' +
  '<a class="btn btn-zap btn-grande" target="_blank" rel="noopener" href="' + esc(linkAvisoWhatsApp(chamado)) + '">💬 Avisar o Leandro no WhatsApp</a>' +
  htmlSLA(chamado) + '</div>';
  const copiarBtn = $('#btn-copiar-lia-site');
  if (copiarBtn) copiarBtn.onclick = () => copiar(link);
  rolarLiaSite();
}
async function acompanharChamadoLiaSite(chamado) {
  if (liaSite.assinaturaCodigo === chamado.codigo) return;
  liaSite.assinaturaCodigo = chamado.codigo;
  mqtt.assinar(await topicoChamado(chamado.codigo, chamado.token), async payload => {
    try {
      const msg = await decifrar(payload, chamado.token);
      if (!liaSite || !liaSite.chamado || liaSite.chamado.codigo !== chamado.codigo) return;
      if (msg.tipo === 'estado' && msg.chamado &&
          (msg.chamado.atualizadoEm || 0) >= (liaSite.chamado.atualizadoEm || 0)) {
        const dir = liaSite.chamado.direcionamento;
        liaSite.chamado = { ...msg.chamado, token: chamado.token,
          direcionamento: dir && dir.estado === 'aceito' ? dir : (msg.chamado.direcionamento || dir) };
        if (dir && dir.tecnicoNome && !liaSite.chamado.tecnicoNome)
          liaSite.chamado.tecnicoNome = dir.tecnicoNome;
        desenharStatusLiaSite();
        if (liaSite.chamado.status === 'deslocamento' && !liaSite.avisouDeslocamento) {
          liaSite.avisouDeslocamento = true;
          liaSiteDiz('O técnico saiu para o seu atendimento. Toque em acompanhar para ver o deslocamento no mapa.');
        }
        if (liaSite.chamado.status === 'finalizado' && !liaSite.avisouFinalizado) {
          liaSite.avisouFinalizado = true;
          liaSiteDiz('Atendimento finalizado. Obrigada pela confiança! O PDF da ordem de serviço fica no link de acompanhamento.');
        }
      }
    } catch {}
  });
  mqtt.assinar(await topicoRoteamento(), async payload => {
    try {
      const msg = await decifrar(payload, SENHA_CANAL);
      if (normalizarCodigo(msg.codigo || '') !== normalizarCodigo(chamado.codigo)) return;
      if (msg.tipo === 'resposta-atribuicao') await tratarRespostaTecnicoLiaSite(msg);
    } catch {}
  });
}
async function tratarRespostaTecnicoLiaSite(msg) {
  const chamado = liaSite && liaSite.chamado;
  if (!chamado || liaSite.roteando) return;
  const d = chamado.direcionamento;
  if (!d || d.estado !== 'aguardando-aceite' || d.tecnicoId !== msg.tecnicoId) return;
  if (msg.aceito) {
    d.estado = 'aceito';
    chamado.tecnicoNome = msg.tecnicoNome || d.tecnicoNome;
    d.tentativas.forEach(t => { if (t.tecnicoId === msg.tecnicoId) t.resultado = 'aceitou'; });
    await publicarDirecionamento(chamado, (msg.tecnicoNome || 'Técnico') + ' aceitou o chamado.');
    await liaSiteDiz('Boa notícia! O técnico ' + chamado.tecnicoNome + ' aceitou seu chamado. Quando ele sair para o seu endereço, o mapa aparece no link de acompanhamento.');
    desenharStatusLiaSite();
    return;
  }
  d.tentativas.forEach(t => { if (t.tecnicoId === msg.tecnicoId) t.resultado = 'recusou'; });
  await redirecionarLiaSite('O técnico anterior não pôde pegar agora, então já passei para o próximo da fila.');
}
async function redirecionarLiaSite(aviso) {
  const chamado = liaSite && liaSite.chamado;
  if (!chamado || liaSite.roteando) return;
  liaSite.roteando = true;
  try {
    const d = chamado.direcionamento;
    const excluir = (d.tentativas || []).filter(t => t.resultado !== 'aguardando').map(t => t.tecnicoId);
    const proximo = escolherTecnico(listaTecnicos(), chamado, agora(), excluir);
    if (proximo) {
      d.tentativas.push({ tecnicoId: proximo.id, tecnicoNome: proximo.nome, em: agora(), resultado: 'aguardando' });
      chamado.direcionamento = { ...d, estado: 'aguardando-aceite', tecnicoId: proximo.id,
        tecnicoNome: proximo.nome, motivo: motivoDirecionamento(proximo, chamado),
        atribuidoEm: agora(), prazoAceite: agora() + PRAZO_ACEITE_MS };
      chamado.tecnicoNome = proximo.nome;
      await enviarAtribuicaoLiaSite(chamado, proximo);
      await publicarDirecionamento(chamado, 'Redirecionado para ' + proximo.nome + '. ' + chamado.direcionamento.motivo);
      await liaSiteDiz(aviso + ' Agora é com o técnico ' + proximo.nome + '.');
    } else {
      chamado.direcionamento = { ...d, estado: 'fila', tecnicoId: null, tecnicoNome: '',
        atribuidoEm: agora(), prazoAceite: null,
        motivo: 'Nenhum técnico online no momento; chamado na fila.' };
      chamado.tecnicoNome = '';
      await publicarDirecionamento(chamado, 'Chamado na fila aguardando técnico online.');
      await liaSiteDiz('Neste momento não há outro técnico online. Seu chamado ficou na fila, o Leandro já foi avisado e, assim que alguém ficar online, eu direciono automaticamente.');
    }
    desenharStatusLiaSite();
  } finally { liaSite.roteando = false; }
}
async function vigiarDirecionamentoLiaSite() {
  const chamado = liaSite && liaSite.chamado;
  if (!chamado) return;
  const d = chamado.direcionamento;
  if (!d) return;
  if (d.estado === 'aguardando-aceite' && d.prazoAceite && agora() > d.prazoAceite) {
    d.tentativas.forEach(t => {
      if (t.tecnicoId === d.tecnicoId && t.resultado === 'aguardando') t.resultado = 'sem-resposta';
    });
    await redirecionarLiaSite('O técnico anterior não respondeu em 2 minutos.');
  } else if (d.estado === 'fila') {
    const excluir = (d.tentativas || []).filter(t => t.resultado !== 'aguardando').map(t => t.tecnicoId);
    if (escolherTecnico(listaTecnicos(), chamado, agora(), excluir))
      await redirecionarLiaSite('Um técnico ficou online!');
  }
}

function vistaConsultar() {
  marcarMenu('consultar');
  const meus = LS.get('meusChamados', []);
  appEl().innerHTML =
  '<div class="pagina-titulo"><span class="selo" style="background:#e7f7ee;color:#14532d;border-color:#bfe6cf">🔎 Acompanhamento</span>' +
  '<h1>Acompanhar meu chamado</h1><p>Use o link que você recebeu ou abra um dos chamados deste aparelho. Durante o deslocamento, o mapa mostra o técnico a caminho.</p></div>' +
  '<div class="wrap"><div class="formulario"><h3 style="margin-top:0;color:var(--navy)">Chamados neste aparelho</h3>' +
  (meus.length ? meus.map(m =>
    '<div class="sla-item"><div class="sla-cab"><b>Chamado ' + esc(m.codigo) + '</b><span style="color:var(--mut)">' + fmtDataHora(m.abertura) + '</span></div>' +
    '<div class="acoes"><a class="btn btn-primario" href="#acompanhar?c=' + encodeURIComponent(m.codigo) + '&k=' + encodeURIComponent(m.token) + '">Abrir acompanhamento</a></div></div>').join('')
    : '<div class="vazio"><div class="icone">📩</div><p>Nenhum chamado aberto neste aparelho ainda.</p><a class="btn btn-primario" href="#chamado">Abrir chamado</a></div>') +
  '<div class="aviso aviso-info">Recebeu o link pelo WhatsApp? É só tocar nele: ele abre direto o acompanhamento do seu chamado, sem senha.</div>' +
  '</div></div>';
}

let clienteAtual = null; // {codigo, token, chamado, mapa}
async function vistaAcompanhar(params) {
  marcarMenu('consultar');
  const codigo = params.get('c') || '', token = params.get('k') || '';
  clienteAtual = { codigo, token, chamado: null, mapa: null };
  appEl().innerHTML =
  '<div class="pagina-titulo"><span class="selo" style="background:#e7f7ee;color:#14532d;border-color:#bfe6cf">📍 Acompanhamento do chamado</span>' +
  '<h1>Chamado ' + esc(codigo || '—') + '</h1><p id="acomp-sub">Conectando ao atendimento…</p></div>' +
  '<div class="wrap"><div id="acomp-corpo"><div class="vazio"><div class="icone">⏳</div><p>Buscando o seu chamado…</p></div></div></div>';
  if (!codigo || !token) {
    $('#acomp-corpo').innerHTML = '<div class="aviso aviso-erro">Este link está incompleto. Abra o link exatamente como recebeu no WhatsApp ou fale com o suporte ' + APP.whatsappTexto + '.</div>';
    return;
  }
  const topico = await topicoChamado(codigo, token);
  mqtt.assinar(topico, async payload => {
    try {
      const msg = await decifrar(payload, token);
      if (!clienteAtual || clienteAtual.codigo !== codigo) return;
      if (msg.tipo === 'estado' && msg.chamado) {
        if (!clienteAtual.chamado || (msg.chamado.atualizadoEm || 0) >= (clienteAtual.chamado.atualizadoEm || 0)) {
          clienteAtual.chamado = msg.chamado;
          desenharAcompanhamento();
        }
      } else if (msg.tipo === 'localizacao' && clienteAtual.chamado && clienteAtual.chamado.status === 'deslocamento') {
        clienteAtual.chamado.localizacao = msg.localizacao;
        atualizarMapaCliente();
      }
    } catch {}
  });
  aCada(30000, () => { if (clienteAtual && clienteAtual.chamado) desenharAcompanhamento(true); });
  setTimeout(() => {
    if (clienteAtual && clienteAtual.codigo === codigo && !clienteAtual.chamado) {
      const corpo = $('#acomp-corpo');
      if (corpo) corpo.innerHTML = '<div class="aviso aviso-alerta"><strong>Ainda não recebi as informações deste chamado.</strong><br>' +
        'Confira a internet e aguarde alguns segundos. Se o chamado acabou de ser aberto, o técnico ainda vai confirmar o recebimento. ' +
        'Qualquer dúvida, chame no WhatsApp <a target="_blank" rel="noopener" href="https://wa.me/' + APP.whatsapp + '">' + APP.whatsappTexto + '</a> informando o código <strong>' + esc(codigo) + '</strong>.</div>';
    }
  }, 12000);
}
function desenharAcompanhamento(manterMapa) {
  const chamado = clienteAtual.chamado;
  if (!chamado) return;
  const sub = $('#acomp-sub');
  if (sub) sub.innerHTML = 'OS <strong>' + esc(chamado.osNumero || 'a confirmar') + '</strong> · ' + esc(chamado.nome) +
    ' · <span class="status st-' + chamado.status + '">' + esc(STATUS[chamado.status] || chamado.status) + '</span>';
  const corpo = $('#acomp-corpo');
  if (!corpo) return;
  let topo = '';
  if (chamado.status === 'deslocamento') {
    topo = '<div class="aviso aviso-alerta" style="font-size:17px"><strong>🚗 O técnico está em deslocamento para o seu atendimento.</strong><br>' +
      'Acompanhe abaixo, em tempo real, até ele chegar. A localização sai do ar assim que o chamado for finalizado.</div>' +
      htmlMapa('mapa-cliente') + '<div class="chegada" id="chegada-info"></div>';
  } else if (chamado.status === 'finalizado') {
    topo = '<div class="aviso aviso-ok" style="font-size:17px"><strong>✅ Atendimento finalizado. Obrigado pela confiança!</strong><br>' +
      '🔒 Localização encerrada: o mapa saiu do ar e o técnico não é mais acompanhado.</div>' +
      '<div class="cartao"><h3>📄 PDF do atendimento</h3><p>Baixe a OS completa, com dados, etapas, SLA e imagem de cada etapa.</p>' +
      '<div class="acoes"><button class="btn btn-primario btn-grande" id="btn-pdf-cliente">Baixar PDF da OS</button>' +
      '<a class="btn btn-zap" target="_blank" rel="noopener" href="https://wa.me/' + APP.whatsapp + '?text=' + encodeURIComponent('Olá, Leandro! Sobre o chamado ' + chamado.codigo + ' (OS ' + (chamado.osNumero || '') + '), obrigado pelo atendimento.') + '">Falar com o técnico</a></div>' +
      '<h3>Como foi o atendimento?</h3><div class="estrelas" id="estrelas">' +
      [1,2,3,4,5].map(n => '<button type="button" data-nota="' + n + '" class="' + (chamado.avaliacao >= n ? 'marcada' : '') + '" aria-label="' + n + ' estrelas">★</button>').join('') +
      '</div><p id="avaliacao-txt">' + (chamado.avaliacao ? 'Sua avaliação: ' + chamado.avaliacao + ' de 5. Obrigado!' : 'Toque nas estrelas para avaliar.') + '</p></div>';
  } else if (chamado.status === 'chegou' || chamado.status === 'servico') {
    topo = '<div class="aviso aviso-info" style="font-size:17px"><strong>📍 O técnico chegou e o atendimento está em andamento.</strong><br>O mapa de deslocamento foi encerrado.</div>';
  } else if (chamado.status === 'cancelado') {
    topo = '<div class="aviso aviso-erro"><strong>Este chamado foi cancelado.</strong> Se precisar, abra um novo chamado ou chame no WhatsApp ' + APP.whatsappTexto + '.</div>';
  } else {
    const dir = chamado.direcionamento;
    topo = '<div class="aviso aviso-info" style="font-size:17px"><strong>📩 Chamado recebido.</strong><br>' +
      (dir && dir.estado === 'fila'
        ? 'Nossa atendente virtual Lia colocou seu chamado na fila e já avisou a equipe. Assim que um técnico ficar online, ele é direcionado para você.'
        : chamado.tecnicoNome
          ? 'A Lia direcionou seu chamado para <strong>' + esc(chamado.tecnicoNome) + '</strong>. Assim que ele sair para o seu endereço, esta tela mostra o deslocamento no mapa.'
          : 'Assim que o técnico sair para o seu endereço, esta tela passa a mostrar o deslocamento no mapa, com distância e tempo de chegada.') + '</div>';
  }
  corpo.innerHTML = topo +
    '<div class="detalhe" style="margin-top:18px"><div>' +
      '<div class="cartao"><h3>Etapas do atendimento</h3>' + htmlLinhaTempo(chamado) + '</div>' +
      htmlSLA(chamado) +
    '</div><div>' +
      '<div class="cartao"><h3>Dados da OS</h3>' +
      '<p><strong>OS:</strong> ' + esc(chamado.osNumero || 'a confirmar') + ' · <strong>Chamado:</strong> ' + esc(chamado.codigo) + '<br>' +
      '<strong>Cliente:</strong> ' + esc(chamado.nome) + '<br><strong>Endereço:</strong> ' + esc(chamado.endereco) + (chamado.cidade ? ' - ' + esc(chamado.cidade) : '') + '<br>' +
      '<strong>Tipo:</strong> ' + esc(chamado.tipo) + ' · <strong>Urgência:</strong> ' + esc(URGENCIAS[chamado.urgencia] || chamado.urgencia) + '<br>' +
      (chamado.tecnicoNome ? '<strong>Técnico:</strong> ' + esc(chamado.tecnicoNome) + '<br>' : '') +
      (chamado.equipamento ? '<strong>Equipamento:</strong> ' + esc(chamado.equipamento) + '<br>' : '') +
      '<strong>Problema:</strong> ' + esc(chamado.problema) + '</p>' +
      (chamado.servicoFeito ? '<p style="margin-top:10px"><strong>Serviço executado:</strong> ' + esc(chamado.servicoFeito) + '<br><strong>Valor:</strong> ' + esc(fmtMoeda(chamado.valor)) +
        (chamado.garantia ? ' · <strong>Garantia:</strong> ' + esc(chamado.garantia) : '') + '</p>' : '') +
      '<div class="acoes"><a class="btn btn-zap" target="_blank" rel="noopener" href="https://wa.me/' + APP.whatsapp + '?text=' +
        encodeURIComponent('Olá, Leandro! Sou ' + chamado.nome + ', do chamado ' + chamado.codigo + '.') + '">💬 Falar com o técnico</a></div></div>' +
    '</div></div>';
  if (chamado.status === 'deslocamento') {
    clienteAtual.mapa = new Mapa($('#mapa-cliente'), { centro: chamado.destino || chamado.localizacao || undefined });
    ligarMapa(clienteAtual.mapa);
    atualizarMapaCliente();
  } else clienteAtual.mapa = null;
  const btnPdf = $('#btn-pdf-cliente');
  if (btnPdf) btnPdf.onclick = () => baixarPDFOS(chamado);
  document.querySelectorAll('#estrelas button').forEach(b => b.onclick = async () => {
    chamado.avaliacao = Number(b.dataset.nota);
    desenharAcompanhamento();
    const topico = await topicoChamado(clienteAtual.codigo, clienteAtual.token);
    mqtt.publicar(topico, await cifrar({ tipo: 'avaliacao', em: agora(), nota: chamado.avaliacao }, clienteAtual.token), { qos: 1 });
    toast('Avaliação enviada. Obrigado!');
  });
}
function atualizarMapaCliente() {
  const chamado = clienteAtual && clienteAtual.chamado;
  if (!chamado || chamado.status !== 'deslocamento') return;
  if (clienteAtual.mapa) clienteAtual.mapa.definir(chamado.localizacao, chamado.destino);
  const info = $('#chegada-info');
  if (!info) return;
  const km = haversineKm(chamado.localizacao, chamado.destino);
  const eta = etaMinutos(km, chamado.localizacao && chamado.localizacao.velocidadeKmh);
  const chegada = eta ? new Date(agora() + eta * 60000) : null;
  const slaChegada = estadoSLA(chamado, 'chegada');
  info.innerHTML =
    '<div class="indicador"><b>' + (km == null ? '—' : km < 1 ? Math.round(km * 1000) + ' m' : km.toFixed(1).replace('.', ',') + ' km') + '</b><span>distância do técnico</span></div>' +
    '<div class="indicador"><b>' + (eta == null ? '—' : eta + ' min') + '</b><span>tempo estimado de chegada</span></div>' +
    '<div class="indicador"><b>' + (chegada ? fmtHora(chegada.getTime()) : '—') + '</b><span>chegada prevista' +
      (slaChegada && !slaChegada.feito ? ' · SLA: ' + fmtRestante(slaChegada.restanteMs) : '') + '</span></div>';
}

/* ---- painel do técnico ---- */
let filtroPainel = 'todos';
let gpsWatch = null, gpsChamadoId = null, ultimoEnvioGPS = 0;
let gpsPermissao = 'desconhecida', gpsPosicaoAtual = null, gpsErroSinal = false;
let gpsPermissaoConsultada = false, gpsObjetoPermissao = null;
function tecnicoLiberado() { return sessionStorage.getItem('lic360:tecnico') === '1'; }
async function vistaPainel() {
  marcarMenu('painel');
  if (!tecnicoLiberado()) {
    const temPin = !!LS.get('pinTecnico', null);
    appEl().innerHTML =
    '<div class="pagina-titulo"><span class="selo" style="background:#e7f7ee;color:#14532d;border-color:#bfe6cf">🔐 Área do técnico</span>' +
    '<h1>Painel do técnico</h1><p>' + (temPin ? 'Digite seu PIN para entrar.' : 'Primeiro acesso: crie um PIN de 4 a 8 números para proteger o painel neste aparelho.') + '</p></div>' +
    '<div class="wrap"><form class="formulario" id="form-pin" style="max-width:480px">' +
    '<div class="campo"><label for="pin">PIN do técnico</label><input id="pin" inputmode="numeric" autocomplete="off" type="password" minlength="4" maxlength="8" required placeholder="••••"></div>' +
    '<div class="acoes"><button class="btn btn-primario btn-grande" type="submit">' + (temPin ? 'Entrar no painel' : 'Criar PIN e entrar') + '</button></div>' +
    '<p style="color:var(--mut)">O PIN fica só neste aparelho. Os chamados recebidos também ficam guardados aqui; use sempre o mesmo celular/computador no atendimento.</p></form></div>';
    $('#form-pin').addEventListener('submit', async ev => {
      ev.preventDefault();
      const pin = $('#pin').value.trim();
      const hash = await sha256hex('lic360-pin:' + pin);
      if (!temPin) { LS.set('pinTecnico', hash); }
      else if (LS.get('pinTecnico', null) !== hash) { toast('PIN incorreto.'); return; }
      sessionStorage.setItem('lic360:tecnico', '1');
      vistaPainel();
    });
    return;
  }
  assinarCaixaEntrada();
  assinarPresencaERoteamento();
  prepararLocalizacaoAutomatica();
  desenharPainel();
  aCada(15000, () => { verificarDirecionamentos(); if (location.hash.startsWith('#painel')) desenharPainel(true); });
}
let caixaAssinada = false;
async function assinarCaixaEntrada() {
  if (caixaAssinada) return;
  caixaAssinada = true;
  const topico = await topicoCaixa();
  mqtt.assinar(topico, async payload => {
    try {
      const msg = await decifrar(payload, SENHA_CANAL);
      if (msg.tipo === 'novo-chamado' && msg.chamado) {
        const existente = lerChamados().find(c => normalizarCodigo(c.codigo) === normalizarCodigo(msg.chamado.codigo));
        if (!existente) {
          const chamado = msg.chamado;
          if (!chamado.osNumero) chamado.osNumero = proximoOS();
          upsertChamado(chamado);
          if (chamado.direcionamento) registrarDirecionamento(chamado, chamado.direcionamento.estado === 'fila'
            ? 'Lia colocou o chamado na fila: nenhum técnico online.'
            : 'Lia direcionou para ' + (chamado.direcionamento.tecnicoNome || 'técnico') + '. ' + (chamado.direcionamento.motivo || ''));
          await publicarEstado(chamado);
          toast('📩 Novo chamado ' + chamado.codigo + ' de ' + chamado.nome);
          if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
          if (location.hash.startsWith('#painel')) desenharPainel(true);
        }
      }
    } catch {}
  });
}

/* ---- presença dos técnicos e direcionamento da Lia (v1.5) ----
   Técnicos do APK publicam presença (online, tempo livre, chamados hoje,
   localização) e o painel mostra a equipe, a fila e o histórico. O painel
   também é a reserva do roteamento: se o celular do cliente fechar ou o
   prazo de aceite estourar sem resposta, ele redireciona ao próximo. */
const tecnicosPresenca = new Map();
let presencaAssinada = false;
function registrarDirecionamento(chamado, texto) {
  const lista = LS.get('historicoDirecionamento', []);
  lista.unshift({ em: agora(), codigo: chamado.codigo, texto });
  LS.set('historicoDirecionamento', lista.slice(0, 60));
}
async function assinarPresencaERoteamento() {
  if (presencaAssinada) return;
  presencaAssinada = true;
  mqtt.assinar(await topicoPresenca(), async payload => {
    try {
      const msg = await decifrar(payload, SENHA_CANAL);
      if (msg.tipo === 'presenca' && msg.tecnico && msg.tecnico.id &&
          msg.tecnico.empresaHash === EMPRESA_CODIGO_HASH) {
        tecnicosPresenca.set(msg.tecnico.id, msg.tecnico);
        if (location.hash.startsWith('#painel')) desenharPainel(true);
      }
    } catch {}
  });
  mqtt.assinar(await topicoRoteamento(), async payload => {
    try {
      const msg = await decifrar(payload, SENHA_CANAL);
      if (!msg.codigo) return;
      const chamado = lerChamados().find(c => normalizarCodigo(c.codigo) === normalizarCodigo(msg.codigo));
      if (!chamado) return;
      let mudou = false;
      if (msg.tipo === 'direcionamento' && msg.direcionamento) {
        chamado.direcionamento = msg.direcionamento;
        chamado.tecnicoNome = msg.direcionamento.tecnicoNome || chamado.tecnicoNome || '';
        registrarDirecionamento(chamado, msg.texto || ('Direcionamento: ' + msg.direcionamento.estado));
        mudou = true;
      } else if (msg.tipo === 'resposta-atribuicao') {
        registrarDirecionamento(chamado, (msg.tecnicoNome || 'Técnico') +
          (msg.aceito ? ' aceitou o chamado.' : ' recusou; Lia redireciona ao próximo.'));
        mudou = true;
      } else if (msg.tipo === 'atualizacao-chamado') {
        if (msg.status) chamado.status = msg.status;
        if (msg.tecnicoNome) chamado.tecnicoNome = msg.tecnicoNome;
        if (msg.etapas) chamado.etapas = { ...chamado.etapas, ...msg.etapas };
        if (msg.servicoFeito) chamado.servicoFeito = msg.servicoFeito;
        if (msg.texto) registrar(chamado, msg.texto);
        mudou = true;
      }
      if (mudou) {
        upsertChamado(chamado);
        if (detalheAtual && detalheAtual.id === chamado.id) { detalheAtual = chamado; desenharDetalhe(true); }
        else if (location.hash.startsWith('#painel')) desenharPainel(true);
      }
    } catch {}
  });
}
function listaTecnicos() { return Array.from(tecnicosPresenca.values()); }
async function publicarDirecionamento(chamado, texto) {
  const topico = await topicoRoteamento();
  mqtt.publicar(topico, await cifrar({ tipo: 'direcionamento', em: agora(), codigo: chamado.codigo,
    direcionamento: chamado.direcionamento, texto }, SENHA_CANAL), { qos: 1 });
  await publicarEstado(chamado);
}
async function atribuirPeloPainel(chamado, tecnico, motivoExtra) {
  const tentativas = (chamado.direcionamento && chamado.direcionamento.tentativas) || [];
  tentativas.push({ tecnicoId: tecnico.id, tecnicoNome: tecnico.nome, em: agora(), resultado: 'aguardando' });
  chamado.direcionamento = { estado: 'aguardando-aceite', tecnicoId: tecnico.id, tecnicoNome: tecnico.nome,
    motivo: motivoDirecionamento(tecnico, chamado), atribuidoEm: agora(),
    prazoAceite: agora() + PRAZO_ACEITE_MS, tentativas, categoria: classificarChamado(chamado) };
  chamado.tecnicoNome = tecnico.nome;
  upsertChamado(chamado);
  const topico = await topicoTecnico(tecnico.id);
  mqtt.publicar(topico, await cifrar({ tipo: 'atribuicao', em: agora(), chamado,
    prazoAceite: chamado.direcionamento.prazoAceite, motivo: chamado.direcionamento.motivo }, SENHA_CANAL), { qos: 1 });
  registrarDirecionamento(chamado, 'Painel direcionou para ' + tecnico.nome + '. ' +
    chamado.direcionamento.motivo + (motivoExtra ? ' ' + motivoExtra : ''));
  await publicarDirecionamento(chamado, 'Direcionado para ' + tecnico.nome + ' pelo painel.');
}
/* Reserva do roteamento: só age com folga depois do prazo, para não
   disputar com o aplicativo do cliente, que é quem direciona primeiro. */
async function verificarDirecionamentos() {
  if (!tecnicoLiberado()) return;
  for (const chamado of lerChamados()) {
    const d = chamado.direcionamento;
    if (!d || ['finalizado', 'cancelado'].includes(chamado.status)) continue;
    const tentativas = d.tentativas || [];
    const excluir = tentativas.filter(t => t.resultado !== 'aguardando').map(t => t.tecnicoId);
    if (d.estado === 'aguardando-aceite' && d.prazoAceite && agora() > d.prazoAceite + 30000) {
      tentativas.forEach(t => { if (t.tecnicoId === d.tecnicoId && t.resultado === 'aguardando') t.resultado = 'sem-resposta'; });
      excluir.push(d.tecnicoId);
      const proximo = escolherTecnico(listaTecnicos(), chamado, agora(), excluir);
      if (proximo) await atribuirPeloPainel(chamado, proximo, 'O anterior não respondeu em 2 minutos.');
      else {
        chamado.direcionamento = { ...d, estado: 'fila', tentativas };
        upsertChamado(chamado);
        registrarDirecionamento(chamado, 'Sem técnico online para redirecionar; chamado na fila.');
        await publicarDirecionamento(chamado, 'Chamado na fila aguardando técnico online.');
      }
    } else if (d.estado === 'fila' && agora() - (d.atribuidoEm || chamado.abertura) > 60000) {
      const proximo = escolherTecnico(listaTecnicos(), chamado, agora(), excluir);
      if (proximo) await atribuirPeloPainel(chamado, proximo, 'Técnico ficou online com o chamado na fila.');
    }
  }
}
function htmlTecnicosEFila(chamados) {
  const tecnicos = ordenarTecnicos(listaTecnicos(), null)
    .concat(listaTecnicos().filter(t => !tecnicoOnline(t)).sort((a, b) => (b.atualizadoEm || 0) - (a.atualizadoEm || 0)));
  const fila = chamados.filter(c => c.direcionamento && ['fila', 'aguardando-aceite'].includes(c.direcionamento.estado) &&
    !['finalizado', 'cancelado'].includes(c.status));
  const historico = LS.get('historicoDirecionamento', []);
  let html = '<h3 style="margin:22px 0 10px;color:var(--navy)">🤖 Lia — técnicos e direcionamento</h3>';
  html += tecnicos.length
    ? '<div class="tabela-wrap"><table><thead><tr><th>Técnico</th><th>Status</th><th>Online há</th><th>Livre há</th><th>Chamados hoje</th></tr></thead><tbody>' +
      tecnicos.map(t => {
        const online = tecnicoOnline(t);
        return '<tr><td><strong>' + esc(t.nome) + '</strong></td>' +
          '<td>' + (online ? '<span class="status st-aceito">🟢 online</span>' : '<span class="status st-cancelado">⚪ offline</span>') + '</td>' +
          '<td>' + (t.onlineDesde ? fmtDuracao((agora() - t.onlineDesde) / 60000) : '—') + '</td>' +
          '<td>' + (online ? fmtDuracao(tempoLivreMs(t) / 60000) : '—') + '</td>' +
          '<td>' + (t.chamadosHoje || 0) + '</td></tr>';
      }).join('') + '</tbody></table></div>'
    : '<div class="vazio"><div class="icone">🧑‍🔧</div><p>Nenhum técnico do aplicativo apareceu ainda. No APK, o técnico entra no modo Técnico com nome, PIN e o código da empresa, e toca em ficar online.</p></div>';
  html += '<div class="detalhe" style="margin-top:16px"><div class="cartao"><h3>📥 Fila de direcionamento</h3>' +
    (fila.length ? fila.map(c => '<div class="sla-item"><div class="sla-cab"><b>' + esc(c.codigo) + ' · ' + esc(c.nome) + '</b>' +
      '<span class="sla-mini ' + (c.direcionamento.estado === 'fila' ? 'sla-atencao' : 'sla-ok') + '">' +
      (c.direcionamento.estado === 'fila' ? 'na fila, aguardando técnico online'
        : 'aguardando aceite de ' + esc(c.direcionamento.tecnicoNome || '')) + '</span></div>' +
      '<small style="color:var(--mut)">' + esc(c.direcionamento.motivo || '') + '</small></div>').join('')
      : '<p>Nenhum chamado aguardando direcionamento.</p>') + '</div>' +
    '<div class="cartao"><h3>🧭 Histórico de direcionamento</h3>' +
    (historico.length ? '<ul class="linha-tempo">' + historico.slice(0, 12).map(h =>
      '<li><span class="ponto">•</span><div><strong>' + esc(h.codigo) + '</strong> — ' + esc(h.texto) +
      '<small>' + fmtDataHora(h.em) + '</small></div></li>').join('') + '</ul>'
      : '<p>Quando a Lia direcionar um chamado, o motivo aparece aqui.</p>') + '</div></div>';
  return html;
}
function htmlDirecionamentoDetalhe(c) {
  const d = c.direcionamento;
  if (!d) return '';
  const estados = { fila: '📥 Na fila, aguardando técnico online', 'aguardando-aceite': '⏳ Aguardando aceite do técnico',
    aceito: '✅ Aceito pelo técnico', atribuido: '🧭 Direcionado' };
  return '<div class="cartao" style="margin-top:16px"><h3>🤖 Direcionamento da Lia</h3><p>' +
    '<strong>Estado:</strong> ' + esc(estados[d.estado] || d.estado) +
    (d.tecnicoNome ? '<br><strong>Técnico:</strong> ' + esc(d.tecnicoNome) : '') +
    (d.categoria ? '<br><strong>Categoria:</strong> ' + esc(d.categoria) : '') +
    (d.motivo ? '<br><strong>Motivo:</strong> ' + esc(d.motivo) : '') + '</p>' +
    ((d.tentativas || []).length ? '<ul class="linha-tempo">' + d.tentativas.map(t =>
      '<li><span class="ponto">•</span><div>' + esc(t.tecnicoNome) + ' — ' + esc(t.resultado) +
      '<small>' + fmtDataHora(t.em) + '</small></div></li>').join('') + '</ul>' : '') + '</div>';
}

function desenharPainel(manterFiltro) {
  const chamados = lerChamados().slice().sort((a, b) =>
    (riscoSLA(b) - riscoSLA(a)) || (b.abertura - a.abertura));
  const abertos = chamados.filter(c => !['finalizado', 'cancelado'].includes(c.status));
  const emRisco = abertos.filter(c => riscoSLA(c) >= 2);
  const estourados = abertos.filter(c => riscoSLA(c) === 3);
  const hoje = chamados.filter(c => new Date(c.abertura).toDateString() === new Date().toDateString());
  const filtrados = chamados.filter(c => {
    if (filtroPainel === 'todos') return true;
    if (filtroPainel === 'abertos') return !['finalizado', 'cancelado'].includes(c.status);
    if (filtroPainel === 'risco') return riscoSLA(c) >= 2;
    return c.status === filtroPainel;
  });
  appEl().innerHTML =
  '<div class="wrap" style="padding-top:26px">' +
  '<div class="painel-topo"><img src="simbolo.png" onerror="this.onerror=null;this.src=\'logo.png\'" class="painel-logo" alt="Leandro Consultoria Digital 360">' +
  '<div><h2>Painel do técnico — ' + APP.nomeSistema + '</h2><small style="color:var(--mut)">Chamados ordenados por risco de SLA · atualização automática · v' + APP.versao + '</small></div>' +
  '<span style="margin-left:auto" class="acoes">' +
  '<button class="btn btn-linha" id="btn-teste">🧪 Chamado de teste</button>' +
  '<button class="btn btn-linha" id="btn-sair">Sair</button></span></div>' +
  '<div id="gps-status-painel">' + htmlStatusGPS() + '</div>' +
  '<div class="indicadores">' +
    indicador(chamados.length, 'chamados no total') +
    indicador(abertos.length, 'em aberto') +
    indicador(hoje.length, 'abertos hoje') +
    indicador(emRisco.length, 'SLA em atenção', emRisco.length ? 'atencao' : '') +
    indicador(estourados.length, 'SLA estourado', estourados.length ? 'risco' : '') +
  '</div>' +
  '<div class="filtros">' +
    [['todos', 'Todos'], ['abertos', 'Em aberto'], ['novo', 'Novos'], ['deslocamento', 'Em deslocamento'], ['risco', '⚠️ SLA em risco'], ['finalizado', 'Finalizados']]
    .map(([v, r]) => '<button class="chip' + (filtroPainel === v ? ' ativo' : '') + '" data-filtro="' + v + '">' + r + '</button>').join('') +
  '</div>' +
  (filtrados.length ?
    '<div class="tabela-wrap"><table><thead><tr><th>OS / Chamado</th><th>Cliente</th><th>Problema</th><th>Status</th><th>Urgência</th><th>SLA da próxima etapa</th><th>Abertura</th></tr></thead><tbody>' +
    filtrados.map(c => {
      const prox = proximaEtapaSLA(c);
      const slaHtml = ['finalizado', 'cancelado'].includes(c.status) ? '<span class="sla-mini sla-ok">encerrado</span>'
        : prox ? '<span class="sla-mini ' + (prox.sla.estourado ? 'sla-estourado' : prox.sla.alerta ? 'sla-atencao' : 'sla-ok') + '">' +
          esc(prox.etapa.nome) + ': ' + fmtRestante(prox.sla.restanteMs) + '</span>'
        : '<span class="sla-mini sla-ok">em dia</span>';
      return '<tr class="clicavel" data-abrir="' + esc(c.id) + '"><td><strong>OS ' + esc(c.osNumero || '—') + '</strong><br>' + esc(c.codigo) + '</td>' +
        '<td><strong>' + esc(c.nome) + '</strong><br>' + esc(fmtFone(c.whatsapp)) + '<br><small>' + esc(c.endereco) + '</small></td>' +
        '<td>' + esc(c.problema.slice(0, 90)) + (c.problema.length > 90 ? '…' : '') + '</td>' +
        '<td><span class="status st-' + c.status + '">' + esc(STATUS[c.status] || c.status) + '</span>' +
        (c.tecnicoNome ? '<br><small>🧑‍🔧 ' + esc(c.tecnicoNome) + '</small>' : '') +
        (c.pausaInicio ? '<br><small style="color:var(--amber);font-weight:700">⏸️ pausado</small>' : '') + '</td>' +
        '<td class="urgencia urg-' + c.urgencia + '">' + esc(URGENCIAS[c.urgencia] || c.urgencia) + '</td>' +
        '<td>' + slaHtml + '</td><td>' + fmtDataHora(c.abertura) + '</td></tr>';
    }).join('') + '</tbody></table></div>'
    : '<div class="vazio"><div class="icone">📭</div><p>Nenhum chamado aqui ainda. Quando um cliente abrir pelo site, ele aparece nesta lista automaticamente — deixe esta página aberta no seu aparelho.</p></div>') +
  htmlTecnicosEFila(chamados) +
  '<div class="aviso aviso-info">📱 <strong>Como funciona:</strong> deixe o painel aberto para receber chamados novos. A localização fica <strong>ativa automática</strong> depois da primeira permissão do navegador, sem pedir de novo. Ao tocar em <strong>“Iniciar deslocamento”</strong>, o cliente recebe o link do mapa e acompanha você até a chegada. Ao <strong>finalizar</strong>, a localização some da tela do cliente e o PDF da OS é gerado.</div>' +
  '</div>';
  document.querySelectorAll('[data-filtro]').forEach(b => b.onclick = () => { filtroPainel = b.dataset.filtro; desenharPainel(); });
  document.querySelectorAll('[data-abrir]').forEach(tr => tr.onclick = () => { location.hash = '#chamado-tecnico?id=' + encodeURIComponent(tr.dataset.abrir); });
  ligarBotaoAtivarGPS();
  $('#btn-sair').onclick = () => { pararGPS(); sessionStorage.removeItem('lic360:tecnico'); vistaPainel(); };
  $('#btn-teste').onclick = criarChamadoTeste;
}
function indicador(valor, rotulo, classe) {
  return '<div class="indicador ' + (classe || '') + '"><b>' + valor + '</b><span>' + rotulo + '</span></div>';
}
async function criarChamadoTeste() {
  const chamado = novoChamado({
    nome: 'Cliente de Teste', whatsapp: '21970542015', endereco: 'Rua de Teste, 100 - Centro', cidade: 'Rio de Janeiro / RJ',
    tipo: 'presencial', equipamento: 'Notebook de teste', problema: 'Chamado de teste para conferir OS, SLA, mapa e PDF.',
    urgencia: 'urgente', destino: { lat: -22.9068, lng: -43.1729, rotulo: 'Centro, Rio de Janeiro' }
  });
  chamado.osNumero = proximoOS();
  upsertChamado(chamado);
  await publicarEstado(chamado);
  toast('Chamado de teste criado: ' + chamado.codigo);
  location.hash = '#chamado-tecnico?id=' + encodeURIComponent(chamado.id);
}

let detalheAtual = null;
async function vistaChamadoTecnico(params) {
  marcarMenu('painel');
  if (!tecnicoLiberado()) { location.hash = '#painel'; return; }
  assinarCaixaEntrada();
  assinarPresencaERoteamento();
  prepararLocalizacaoAutomatica();
  const id = params.get('id');
  const chamado = lerChamados().find(c => c.id === id);
  if (!chamado) {
    appEl().innerHTML = '<div class="wrap"><div class="vazio"><div class="icone">🔎</div><p>Chamado não encontrado neste aparelho.</p><a class="btn btn-primario" href="#painel">Voltar ao painel</a></div></div>';
    return;
  }
  detalheAtual = chamado;
  // avaliação do cliente chega pelo mesmo canal
  const topico = await topicoChamado(chamado.codigo, chamado.token);
  mqtt.assinar(topico, async payload => {
    try {
      const msg = await decifrar(payload, chamado.token);
      if (msg.tipo === 'avaliacao' && detalheAtual && detalheAtual.id === chamado.id) {
        detalheAtual.avaliacao = msg.nota;
        registrar(detalheAtual, 'Cliente avaliou o atendimento com ' + msg.nota + ' de 5.');
        upsertChamado(detalheAtual);
        toast('⭐ Cliente avaliou: ' + msg.nota + ' de 5');
      }
    } catch {}
  });
  desenharDetalhe();
  aCada(30000, () => { if (location.hash.startsWith('#chamado-tecnico')) desenharDetalhe(true); });
}
function botoesAcao(c) {
  const b = [];
  if (c.status === 'novo') b.push('<button class="btn btn-primario btn-grande" data-acao="aceitar">✅ Aceitar chamado</button>');
  if (['novo', 'aceito'].includes(c.status) && c.tipo !== 'remoto')
    b.push('<button class="btn btn-primario btn-grande" data-acao="deslocar">🚗 Iniciar deslocamento</button>');
  if (c.status === 'deslocamento') {
    b.push('<button class="btn btn-primario btn-grande" data-acao="cheguei">📍 Cheguei ao local</button>');
    b.push('<button class="btn btn-linha" data-acao="reenviar-link">🔗 Reenviar link do mapa</button>');
  }
  if (['chegou', 'aceito'].includes(c.status))
    b.push('<button class="btn btn-primario btn-grande" data-acao="servico">🛠️ Iniciar serviço</button>');
  if (['chegou', 'servico', 'aceito'].includes(c.status))
    b.push('<button class="btn btn-escuro btn-grande" data-acao="finalizar">✅ Finalizar e gerar PDF</button>');
  if (!['finalizado', 'cancelado'].includes(c.status)) {
    b.push(c.pausaInicio
      ? '<button class="btn btn-alerta" data-acao="retomar">▶️ Retomar SLA</button>'
      : '<button class="btn btn-linha" data-acao="pausar">⏸️ Pausar SLA</button>');
    b.push('<button class="btn btn-linha" data-acao="cancelar">Cancelar chamado</button>');
  }
  if (c.status === 'finalizado') {
    b.push('<button class="btn btn-primario btn-grande" data-acao="pdf">📄 Baixar PDF da OS</button>');
    b.push('<button class="btn btn-zap" data-acao="pdf-zap">💬 Avisar cliente no WhatsApp</button>');
  }
  b.push('<a class="btn btn-linha" href="#os?id=' + encodeURIComponent(c.id) + '">🧾 Ver OS</a>');
  b.push('<a class="btn btn-linha" href="#painel">← Painel</a>');
  return b.join('');
}
function desenharDetalhe(manter) {
  const c = detalheAtual;
  if (!c) return;
  const link = linkCliente(c);
  appEl().innerHTML =
  '<div class="wrap" style="padding-top:26px">' +
  '<div class="painel-topo"><div><h2>OS ' + esc(c.osNumero || '—') + ' · Chamado ' + esc(c.codigo) + '</h2>' +
  '<small style="color:var(--mut)">' + esc(c.nome) + ' · ' + esc(fmtFone(c.whatsapp)) + ' · aberto em ' + fmtDataHora(c.abertura) + '</small></div>' +
  '<span class="status st-' + c.status + '" style="margin-left:auto;font-size:14px;padding:8px 14px">' + esc(STATUS[c.status] || c.status) + '</span></div>' +
  '<div class="acoes">' + botoesAcao(c) + '</div>' +
  '<div id="gps-info">' + htmlStatusGPS() + '</div>' +
  (c.status === 'deslocamento' ? htmlMapa('mapa-tecnico') + '<div class="chegada" id="chegada-tecnico"></div>' : '') +
  '<div class="detalhe"><div>' +
    '<div class="cartao"><h3>Dados do atendimento</h3><p>' +
    '<strong>Cliente:</strong> ' + esc(c.nome) + '<br><strong>WhatsApp:</strong> ' + esc(fmtFone(c.whatsapp)) +
    (c.email ? '<br><strong>E-mail:</strong> ' + esc(c.email) : '') +
    '<br><strong>Endereço:</strong> ' + esc(c.endereco) + (c.cidade ? ' - ' + esc(c.cidade) : '') +
    '<br><strong>Tipo:</strong> ' + esc(c.tipo) + ' · <strong>Urgência:</strong> <span class="urgencia urg-' + c.urgencia + '">' + esc(URGENCIAS[c.urgencia]) + '</span>' +
    (c.equipamento ? '<br><strong>Equipamento:</strong> ' + esc(c.equipamento) : '') +
    '<br><strong>Problema:</strong> ' + esc(c.problema) +
    (c.observacoes ? '<br><strong>Observações:</strong> ' + esc(c.observacoes) : '') +
    (c.avaliacao ? '<br><strong>Avaliação do cliente:</strong> ' + '★'.repeat(c.avaliacao) + ' (' + c.avaliacao + '/5)' : '') +
    '</p><div class="acoes">' +
    '<a class="btn btn-zap" target="_blank" rel="noopener" href="' + linkWhatsCliente(c, 'Olá, ' + c.nome + '! Aqui é o Leandro, da Leandro Informática & Consultoria, sobre o chamado ' + c.codigo + ' (OS ' + (c.osNumero || '') + ').') + '">💬 WhatsApp do cliente</a>' +
    '<button class="btn btn-linha" id="btn-copiar-acomp">🔗 Copiar link de acompanhamento</button>' +
    (c.destino ? '' : '<button class="btn btn-linha" id="btn-geocodificar">📍 Localizar endereço no mapa</button>') +
    '</div><div class="link-copiar"><input readonly value="' + esc(link) + '"></div></div>' +
    htmlDirecionamentoDetalhe(c) +
    '<div class="cartao" style="margin-top:16px"><h3>Etapas</h3>' + htmlLinhaTempo(c) + '</div>' +
    htmlSLA(c) +
  '</div><div>' +
    '<div class="formulario"><h3 style="margin-top:0;color:var(--navy)">Fechamento da OS</h3><div class="campos">' +
      '<div class="campo largo"><label for="servico-feito">Serviço executado</label><textarea id="servico-feito" placeholder="Ex.: Troca do SSD, instalação do Windows e backup dos arquivos.">' + esc(c.servicoFeito || '') + '</textarea></div>' +
      '<div class="campo"><label for="valor">Valor (R$)</label><input id="valor" inputmode="decimal" value="' + esc(c.valor || '') + '" placeholder="Ex.: 250,00"></div>' +
      '<div class="campo"><label for="garantia">Garantia</label><input id="garantia" value="' + esc(c.garantia || '') + '" placeholder="Ex.: 90 dias"></div>' +
    '</div><div class="acoes"><button class="btn btn-linha" id="btn-salvar-fechamento">Salvar dados da OS</button></div></div>' +
    '<div class="cartao" style="margin-top:16px"><h3>📸 Foto de cada etapa</h3><p style="margin-bottom:12px">As fotos entram no PDF final. Etapa sem foto entra com registro automático de data e hora.</p>' +
    '<div class="fotos">' + ETAPAS.map(etapa =>
      '<div class="foto-etapa">' +
      (c.fotos && c.fotos[etapa.id] ? '<img src="' + c.fotos[etapa.id] + '" alt="Foto da etapa ' + esc(etapa.nome) + '">' : '<div style="height:150px;display:flex;align-items:center;justify-content:center;font-size:52px;background:#e8efec;border-radius:12px">' + etapa.icone + '</div>') +
      '<b>' + etapa.nome + '</b><small>' + (c.etapas && c.etapas[etapa.id] ? fmtDataHora(c.etapas[etapa.id]) : 'ainda não registrada') + '</small>' +
      '<label class="btn btn-linha btn-pequeno">📷 ' + (c.fotos && c.fotos[etapa.id] ? 'Trocar foto' : 'Adicionar foto') +
      '<input type="file" accept="image/*" capture="environment" data-foto-etapa="' + etapa.id + '" hidden></label></div>').join('') +
    '</div></div>' +
    '<div class="cartao" style="margin-top:16px"><h3>Histórico</h3><ul class="linha-tempo">' +
      (c.historico || []).slice().reverse().map(h => '<li><span class="ponto">•</span><div>' + esc(h.texto) + '<small>' + fmtDataHora(h.em) + '</small></div></li>').join('') +
    '</ul></div>' +
  '</div></div></div>';
  document.querySelectorAll('[data-acao]').forEach(b => b.onclick = () => acaoTecnico(b.dataset.acao));
  ligarBotaoAtivarGPS();
  $('#btn-copiar-acomp').onclick = () => copiar(link);
  const btnGeo = $('#btn-geocodificar');
  if (btnGeo) btnGeo.onclick = async () => {
    btnGeo.disabled = true; btnGeo.textContent = 'Localizando…';
    try {
      c.destino = await geocodificar(c.endereco + ', ' + c.cidade);
      if (c.destino) { upsertChamado(c); await publicarEstado(c); toast('Endereço localizado no mapa.'); desenharDetalhe(); }
      else { toast('Não achei esse endereço. Confira rua, número e bairro.'); btnGeo.disabled = false; btnGeo.textContent = '📍 Localizar endereço no mapa'; }
    } catch { toast('Falha ao localizar. Confira a internet.'); btnGeo.disabled = false; }
  };
  $('#btn-salvar-fechamento').onclick = async () => {
    salvarFechamento(c);
    upsertChamado(c); await publicarEstado(c);
    toast('Dados da OS salvos.');
  };
  document.querySelectorAll('[data-foto-etapa]').forEach(input => input.onchange = async () => {
    const foto = await lerFotoArquivo(input);
    if (!foto) return;
    c.fotos = c.fotos || {};
    c.fotos[input.dataset.fotoEtapa] = foto;
    upsertChamado(c);
    toast('Foto da etapa salva. Ela entra no PDF final.');
    desenharDetalhe();
  });
  if (c.status === 'deslocamento') {
    detalheAtual.mapa = new Mapa($('#mapa-tecnico'), { centro: c.localizacao || c.destino || undefined });
    ligarMapa(detalheAtual.mapa);
    atualizarMapaTecnico();
    prepararLocalizacaoAutomatica();
  }
}
function salvarFechamento(c) {
  const servico = $('#servico-feito'), valor = $('#valor'), garantia = $('#garantia');
  if (servico) c.servicoFeito = servico.value.trim();
  if (valor) c.valor = valor.value.trim().replace(/\./g, '').replace(',', '.');
  if (garantia) c.garantia = garantia.value.trim();
}
function atualizarMapaTecnico() {
  const c = detalheAtual;
  if (!c || c.status !== 'deslocamento') return;
  if (c.mapa) c.mapa.definir(c.localizacao, c.destino);
  const info = $('#chegada-tecnico');
  if (info) {
    const km = haversineKm(c.localizacao, c.destino);
    const eta = etaMinutos(km, c.localizacao && c.localizacao.velocidadeKmh);
    info.innerHTML =
      '<div class="indicador"><b>' + (km == null ? '—' : km < 1 ? Math.round(km * 1000) + ' m' : km.toFixed(1).replace('.', ',') + ' km') + '</b><span>distância até o cliente</span></div>' +
      '<div class="indicador"><b>' + (eta == null ? '—' : eta + ' min') + '</b><span>tempo estimado</span></div>' +
      '<div class="indicador"><b>' + (c.localizacao ? fmtHora(c.localizacao.em) : '—') + '</b><span>última posição enviada</span></div>';
  }
  atualizarStatusGPS();
}
function htmlStatusGPS() {
  const emDeslocamento = !!(detalheAtual && detalheAtual.status === 'deslocamento') ||
    !!chamadoEmDeslocamento(lerChamados());
  if (!navigator.geolocation)
    return '<div class="aviso aviso-erro">📍 <strong>Localização indisponível</strong> neste aparelho/navegador.</div>';
  if (gpsPermissao === 'denied')
    return '<div class="aviso aviso-erro">📍 <strong>Localização bloqueada.</strong> Libere uma vez nas permissões deste site no navegador (ícone ao lado do endereço → Permissões → Localização → Permitir). Depois ela fica automática, sem pedir de novo.' +
      '<div class="acoes" style="margin-top:10px"><button class="btn btn-primario" data-ativar-gps>Ativar localização</button></div></div>';
  if (gpsWatch != null || gpsPermissao === 'granted') {
    const detalhe = gpsPosicaoAtual
      ? 'atualizada às ' + fmtHora(gpsPosicaoAtual.em) + (gpsPosicaoAtual.precisao ? ' · precisão de ' + gpsPosicaoAtual.precisao + ' m' : '')
      : (gpsErroSinal ? 'procurando sinal do GPS…' : 'procurando sua posição…');
    return '<div class="aviso ' + (emDeslocamento ? 'aviso-alerta' : 'aviso-info') + '">📍 <strong>Localização ativa</strong> · ' + detalhe + '. ' +
      (emDeslocamento
        ? '🚗 Enviando automaticamente para o cliente acompanhar no mapa. Mantenha a tela aberta; ao tocar em “Cheguei”, finalizar ou cancelar, o envio para.'
        : 'Ela só é enviada a um cliente durante um chamado em deslocamento.') + '</div>';
  }
  return '<div class="aviso aviso-info">📍 <strong>Localização automática:</strong> toque uma vez para permitir. Depois o navegador lembra e ela liga sozinha ao abrir o painel, sem solicitar de novo.' +
    '<div class="acoes" style="margin-top:10px"><button class="btn btn-primario" data-ativar-gps>Ativar localização</button></div></div>';
}
function ligarBotaoAtivarGPS() {
  document.querySelectorAll('[data-ativar-gps]').forEach(b => b.onclick = () => ativarLocalizacao(true));
}
function atualizarStatusGPS() {
  ['#gps-status-painel', '#gps-info'].forEach(sel => {
    const el = $(sel);
    if (el) el.innerHTML = htmlStatusGPS();
  });
  ligarBotaoAtivarGPS();
}
async function consultarPermissaoGPS() {
  if (!navigator.geolocation) { gpsPermissao = 'indisponivel'; return gpsPermissao; }
  if (navigator.permissions && navigator.permissions.query) {
    try {
      const resultado = await navigator.permissions.query({ name: 'geolocation' });
      gpsPermissao = resultado.state;
      gpsPermissaoConsultada = true;
      if (gpsObjetoPermissao !== resultado) {
        gpsObjetoPermissao = resultado;
        resultado.onchange = () => {
          gpsPermissao = resultado.state;
          if (gpsPermissao === 'granted') { LS.set('gpsPermitido', true); iniciarWatchGPS(); }
          else if (gpsPermissao === 'denied') { LS.set('gpsPermitido', false); pararWatchGPS(); }
          atualizarStatusGPS();
        };
      }
      return gpsPermissao;
    } catch {}
  }
  /* Navegador sem Permissions API: se já deu certo antes neste aparelho,
     tenta ligar direto; se a permissão tiver sido revogada, o erro abaixo
     marca como bloqueada e não fica pedindo em loop. */
  gpsPermissao = LS.get('gpsPermitido', false) ? 'granted' : 'desconhecida';
  return gpsPermissao;
}
async function prepararLocalizacaoAutomatica() {
  if (!tecnicoLiberado()) return;
  const permissao = await consultarPermissaoGPS();
  if (decidirLocalizacao(permissao, { semGeolocalizacao: !navigator.geolocation }) === 'iniciar-automatico')
    iniciarWatchGPS();
  atualizarStatusGPS();
}
async function ativarLocalizacao(toqueDoTecnico) {
  if (!navigator.geolocation) { atualizarStatusGPS(); return; }
  const permissao = gpsPermissaoConsultada ? gpsPermissao : await consultarPermissaoGPS();
  const decisao = decidirLocalizacao(permissao, { toqueDoTecnico: !!toqueDoTecnico });
  if (['iniciar-automatico', 'pedir-uma-vez', 'tentar-uma-vez'].includes(decisao)) iniciarWatchGPS(true);
  atualizarStatusGPS();
}
function iniciarWatchGPS(forcarNovaTentativa) {
  if (!navigator.geolocation) return;
  if (gpsWatch != null && !forcarNovaTentativa) { aplicarPosicaoAtual(); return; }
  pararWatchGPS();
  gpsErroSinal = false;
  gpsWatch = navigator.geolocation.watchPosition(pos => {
    gpsPermissao = 'granted';
    gpsErroSinal = false;
    LS.set('gpsPermitido', true);
    gpsPosicaoAtual = {
      lat: pos.coords.latitude, lng: pos.coords.longitude,
      precisao: Math.round(pos.coords.accuracy || 0),
      velocidadeKmh: pos.coords.speed ? Math.round(pos.coords.speed * 3.6) : null,
      em: agora()
    };
    aplicarPosicaoAtual();
    atualizarStatusGPS();
  }, erro => {
    if (erro && erro.code === 1) { /* PERMISSION_DENIED: não insistir em loop */
      gpsPermissao = 'denied';
      LS.set('gpsPermitido', false);
      pararWatchGPS();
      toast('Localização bloqueada. Libere nas permissões deste site; depois ela fica automática.');
    } else {
      gpsErroSinal = true; /* sem sinal/timeout: o watch continua tentando sozinho */
    }
    atualizarStatusGPS();
  }, { enableHighAccuracy: true, maximumAge: 3000, timeout: 20000 });
  atualizarStatusGPS();
}
function aplicarPosicaoAtual() {
  if (!gpsPosicaoAtual) return;
  let alvo = (detalheAtual && detalheAtual.status === 'deslocamento') ? detalheAtual
    : chamadoEmDeslocamento(lerChamados());
  if (!alvo) return; /* fora de deslocamento: só mostra ativa no painel, não envia */
  alvo.localizacao = gpsPosicaoAtual;
  if (detalheAtual && detalheAtual.id === alvo.id) {
    detalheAtual.localizacao = gpsPosicaoAtual;
    atualizarMapaTecnico();
  }
  if (agora() - ultimoEnvioGPS > 5000 || gpsChamadoId !== alvo.id) {
    ultimoEnvioGPS = agora();
    gpsChamadoId = alvo.id;
    upsertChamado(alvo);
    publicarLocalizacao(alvo);
  }
}
function pararWatchGPS() {
  if (gpsWatch != null && navigator.geolocation) navigator.geolocation.clearWatch(gpsWatch);
  gpsWatch = null;
}
function pararGPS() { pararWatchGPS(); gpsChamadoId = null; }
/* Chegou/finalizou/cancelou: para de enviar ao cliente na hora. O GPS do
   painel continua ativo (sem enviar a ninguém) para o próximo deslocamento
   já começar automático, sem solicitar permissão de novo. */
function pararEnvioLocalizacao() { gpsChamadoId = null; ultimoEnvioGPS = 0; }
async function acaoTecnico(acao) {
  const c = detalheAtual;
  if (!c) return;
  salvarFechamento(c);
  if (acao === 'aceitar') {
    ativarLocalizacao(true); /* se ainda não permitiu, pede uma vez neste toque */
    c.status = 'aceito'; marcarEtapa(c, 'resposta');
    registrar(c, 'Chamado aceito pelo técnico.');
    upsertChamado(c); await publicarEstado(c);
    toast('Chamado aceito. SLA de resposta cumprido.');
  } else if (acao === 'deslocar') {
    ativarLocalizacao(true); /* concedida: começa na hora; senão pede uma vez neste toque */
    ultimoEnvioGPS = 0;
    if (!c.destino) {
      try { c.destino = await geocodificar(c.endereco + ', ' + c.cidade); } catch {}
    }
    c.status = 'deslocamento';
    marcarEtapa(c, 'resposta'); marcarEtapa(c, 'deslocamento');
    registrar(c, 'Técnico iniciou o deslocamento. Link do mapa liberado para o cliente.');
    upsertChamado(c); await publicarEstado(c);
    desenharDetalhe();
    aplicarPosicaoAtual();
    const texto = 'Olá, ' + c.nome + '! Aqui é o Leandro, da Leandro Informática & Consultoria. 🚗 Estou em deslocamento para o seu atendimento (chamado ' + c.codigo + ', OS ' + (c.osNumero || '') + '). Acompanhe minha chegada no mapa: ' + linkCliente(c) + ' — a localização some assim que eu finalizar o chamado.';
    window.open(linkWhatsCliente(c, texto), '_blank');
    toast('Deslocamento iniciado. Enviei o link do mapa para o cliente no WhatsApp.');
    return;
  } else if (acao === 'reenviar-link') {
    const texto = 'Olá, ' + c.nome + '! Segue o link para acompanhar minha chegada no mapa (chamado ' + c.codigo + '): ' + linkCliente(c);
    window.open(linkWhatsCliente(c, texto), '_blank');
    return;
  } else if (acao === 'cheguei') {
    pararEnvioLocalizacao();
    c.status = 'chegou'; c.localizacao = null;
    marcarEtapa(c, 'chegada');
    registrar(c, 'Técnico chegou ao local. Mapa de deslocamento encerrado.');
    upsertChamado(c); await publicarEstado(c);
    toast('Chegada registrada. O cliente não vê mais sua localização.');
  } else if (acao === 'servico') {
    c.status = 'servico';
    registrar(c, 'Serviço iniciado.');
    upsertChamado(c); await publicarEstado(c);
  } else if (acao === 'pausar') {
    const motivo = prompt('Motivo da pausa do SLA (ex.: aguardando cliente, aguardando peça):', 'aguardando cliente');
    if (motivo == null) return;
    c.pausaInicio = agora(); c.pausaMotivo = motivo;
    registrar(c, 'SLA pausado: ' + motivo + '.');
    upsertChamado(c); await publicarEstado(c);
    toast('SLA pausado. Os prazos serão ajustados automaticamente.');
  } else if (acao === 'retomar') {
    if (c.pausaInicio) c.pausadoTotalMs = (c.pausadoTotalMs || 0) + (agora() - c.pausaInicio);
    registrar(c, 'SLA retomado após pausa de ' + fmtDuracao((agora() - c.pausaInicio) / 60000) + '.');
    c.pausaInicio = null; c.pausaMotivo = '';
    upsertChamado(c); await publicarEstado(c);
  } else if (acao === 'cancelar') {
    if (!confirm('Cancelar este chamado? O cliente verá o cancelamento e a localização sai do ar.')) return;
    pararEnvioLocalizacao();
    c.status = 'cancelado'; c.localizacao = null;
    registrar(c, 'Chamado cancelado pelo técnico.');
    upsertChamado(c); await publicarEstado(c);
  } else if (acao === 'finalizar') {
    if (!c.servicoFeito && !confirm('Você ainda não escreveu o serviço executado. Finalizar mesmo assim e gerar o PDF?')) return;
    pararEnvioLocalizacao();
    if (c.mapa) { const snap = c.mapa.snapshot(); if (snap && !(c.fotos && c.fotos.deslocamento)) { c.fotos = c.fotos || {}; c.fotos.deslocamento = snap; } }
    c.status = 'finalizado'; c.localizacao = null;
    marcarEtapa(c, 'resposta'); marcarEtapa(c, 'chegada'); marcarEtapa(c, 'servico'); marcarEtapa(c, 'conclusao');
    registrar(c, 'Chamado finalizado. Localização encerrada e PDF da OS gerado.');
    upsertChamado(c); await publicarEstado(c);
    desenharDetalhe();
    await baixarPDFOS(c);
    marcarEtapa(c, 'pdf');
    upsertChamado(c); await publicarEstado(c);
    const texto = 'Olá, ' + c.nome + '! Atendimento finalizado ✅ Chamado ' + c.codigo + ' (OS ' + (c.osNumero || '') + '). Baixe o PDF completo do atendimento, com a OS e as imagens de cada etapa, neste link: ' + linkCliente(c) + ' — a localização já foi encerrada. Obrigado pela confiança! Leandro Informática & Consultoria';
    window.open(linkWhatsCliente(c, texto), '_blank');
    toast('Chamado finalizado, PDF gerado e cliente avisado no WhatsApp.');
    desenharDetalhe();
    return;
  } else if (acao === 'pdf') {
    await baixarPDFOS(c);
    if (!(c.etapas && c.etapas.pdf)) { marcarEtapa(c, 'pdf'); upsertChamado(c); await publicarEstado(c); }
    return;
  } else if (acao === 'pdf-zap') {
    const texto = 'Olá, ' + c.nome + '! Segue o link do atendimento finalizado (chamado ' + c.codigo + ', OS ' + (c.osNumero || '') + '), com o PDF completo da OS: ' + linkCliente(c);
    window.open(linkWhatsCliente(c, texto), '_blank');
    return;
  }
  desenharDetalhe();
}

function vistaOS(params) {
  marcarMenu('painel');
  const c = lerChamados().find(x => x.id === params.get('id'));
  if (!c) { appEl().innerHTML = '<div class="wrap"><div class="vazio"><p>OS não encontrada neste aparelho.</p><a class="btn btn-primario" href="#painel">Painel</a></div></div>'; return; }
  appEl().innerHTML =
  '<div class="wrap"><div class="acoes nao-imprimir"><a class="btn btn-linha" href="#chamado-tecnico?id=' + encodeURIComponent(c.id) + '">← Voltar ao chamado</a>' +
  '<button class="btn btn-primario" id="btn-pdf-os">📄 Baixar PDF da OS</button>' +
  '<button class="btn btn-linha" onclick="window.print()">🖨️ Imprimir</button></div>' +
  '<article class="os-doc"><div class="os-cab"><img src="logo.png" alt="Leandro Consultoria Digital 360 — Informática e Consultoria">' +
  '<div class="os-num"><span>ORDEM DE SERVIÇO</span><b>OS ' + esc(c.osNumero || '—') + '</b><span>Chamado ' + esc(c.codigo) + '</span></div></div>' +
  '<div class="os-grade">' +
    osItem('Status', STATUS[c.status] || c.status) + osItem('Abertura', fmtDataHora(c.abertura)) +
    osItem('Cliente', c.nome) + osItem('WhatsApp', fmtFone(c.whatsapp)) +
    osItem('Endereço', c.endereco + (c.cidade ? ' - ' + c.cidade : '')) + osItem('Tipo / Urgência', c.tipo + ' · ' + (URGENCIAS[c.urgencia] || c.urgencia)) +
    osItem('Equipamento', c.equipamento || '—') + osItem('Valor', fmtMoeda(c.valor)) +
  '</div>' +
  '<h3>Problema relatado</h3><p>' + esc(c.problema) + '</p>' +
  (c.observacoes ? '<p><strong>Observações:</strong> ' + esc(c.observacoes) + '</p>' : '') +
  '<h3>Serviço executado</h3><p>' + esc(c.servicoFeito || 'A registrar no fechamento do atendimento.') + '</p>' +
  (c.garantia ? '<p><strong>Garantia:</strong> ' + esc(c.garantia) + '</p>' : '') +
  '<h3>Etapas e SLA automático</h3>' + htmlLinhaTempo(c) + htmlSLA(c) +
  '<div class="assinaturas"><div class="assinatura">Assinatura do cliente</div><div class="assinatura">Assinatura do técnico — Leandro</div></div>' +
  '<p style="color:var(--mut);margin-top:26px">A localização do técnico é exibida somente durante o deslocamento deste chamado e encerrada na finalização. ' + APP.marca + ' · Suporte ' + APP.whatsappTexto + '.</p>' +
  '</article></div>';
  $('#btn-pdf-os').onclick = () => baixarPDFOS(c);
}
function osItem(rotulo, valor) {
  return '<div><span>' + esc(rotulo) + '</span><strong>' + esc(valor) + '</strong></div>';
}

/* ---- rotas ---- */
function rotear() {
  limparTemporizadores();
  if (!location.hash.startsWith('#lia')) pararVozLiaSite();
  if (!location.hash.startsWith('#chamado-tecnico')) { /* GPS continua só no detalhe em deslocamento */ }
  const hash = location.hash.replace(/^#/, '') || 'inicio';
  const [rota, query] = hash.split('?');
  const params = new URLSearchParams(query || '');
  window.scrollTo(0, 0);
  if (rota === 'inicio' || rota === 'servicos') { vistaInicio(); if (rota === 'servicos') setTimeout(() => { const el = $('#servicos'); if (el) el.scrollIntoView(); }, 50); }
  else if (rota === 'lia') vistaLia();
  else if (rota === 'chamado') vistaChamado();
  else if (rota === 'consultar') vistaConsultar();
  else if (rota === 'acompanhar') vistaAcompanhar(params);
  else if (rota === 'painel') vistaPainel();
  else if (rota === 'chamado-tecnico') vistaChamadoTecnico(params);
  else if (rota === 'os') vistaOS(params);
  else vistaInicio();
}
window.addEventListener('hashchange', rotear);
document.addEventListener('DOMContentLoaded', rotear);
if (document.readyState !== 'loading') rotear();
window.LIC360 = { gerarPDFOS, novoChamado, estadoSLA };
}
