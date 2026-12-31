'use strict';
/* Avisos de novo chamado no Telegram e no WhatsApp — Leandro Consultoria
   Digital 360. Segredos só em variáveis de ambiente do Netlify:
   TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID e PINGWA_KEY. Nunca coloque token ou
   chave neste arquivo, no GitHub, no site ou no chat. Cada canal é
   independente: sem configuração ou com falha em um, o chamado, o painel, o
   e-mail e o outro canal seguem normalmente. O WhatsApp usa o plano gratuito
   do pingwa.dev (até 30 mensagens/mês, podendo ser menos conforme o país);
   ao atingir o limite, só esse aviso para até renovar a cota. */

const LINK_PAINEL = 'https://leandroinfo.netlify.app/#painel';
const ORIGEM_PERMITIDA = 'https://leandroinfo.netlify.app';
const TAMANHO_MAX_CORPO = 12000;
const URGENCIAS = ['Normal', 'Urgente', 'Parou tudo'];
const TIPOS = ['Presencial', 'Remoto', 'Empresa'];

/* Limite simples em memória (por instância da função): segura abuso casual e
   evita aviso duplicado do mesmo código. Não é uma trava perfeita entre
   instâncias, por isso a validação de entrada abaixo continua essencial. */
const tentativasPorIp = new Map();
const codigosAvisados = new Map();
const JANELA_MS = 10 * 60 * 1000;
const MAX_TENTATIVAS_JANELA = 8;
const DUPLICADO_MS = 60 * 60 * 1000;

/* O APK da Lia chama esta função de dentro do aplicativo (origem "null" do
   WebView). A validação do payload, o limite por IP e o dedupe por código
   continuam valendo; nenhum segredo vai na resposta. */
const CABECALHOS_CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type'
};
function resposta(statusCode, objeto) {
  return {
    statusCode,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...CABECALHOS_CORS },
    body: JSON.stringify(objeto)
  };
}
function texto(valor, max) {
  return String(valor == null ? '' : valor)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, max);
}
function resumir(valor, max) {
  const limpo = texto(valor, max + 200).replace(/\s+/g, ' ');
  return limpo.length > max ? limpo.slice(0, max - 1).trimEnd() + '…' : limpo;
}

function validarPayload(bruto) {
  if (!bruto || typeof bruto !== 'object' || Array.isArray(bruto)) {
    return { erro: 'payload_invalido' };
  }
  const dados = {
    codigo: texto(bruto.codigo, 20).toUpperCase(),
    os: texto(bruto.os, 60) || 'A confirmar no painel',
    cliente: texto(bruto.cliente, 120),
    whatsapp: texto(bruto.whatsapp, 30),
    endereco: texto(bruto.endereco, 220),
    cidade: texto(bruto.cidade, 80),
    tipo: texto(bruto.tipo, 30),
    urgencia: texto(bruto.urgencia, 30),
    equipamento: texto(bruto.equipamento, 120),
    problema: resumir(bruto.problema, 700),
    abertura: texto(bruto.abertura, 60),
    slaResposta: texto(bruto.slaResposta, 100),
    slaChegada: texto(bruto.slaChegada, 100),
    slaConclusao: texto(bruto.slaConclusao, 100)
  };
  if (!/^[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(dados.codigo)) return { erro: 'codigo_invalido' };
  if (!dados.cliente) return { erro: 'cliente_obrigatorio' };
  if (!dados.problema) return { erro: 'problema_obrigatorio' };
  const digitosWhats = dados.whatsapp.replace(/\D/g, '');
  if (digitosWhats.length < 10 || digitosWhats.length > 13) return { erro: 'whatsapp_invalido' };
  if (!URGENCIAS.includes(dados.urgencia)) dados.urgencia = 'Normal';
  if (!TIPOS.includes(dados.tipo)) dados.tipo = 'Presencial';
  /* O link do painel é fixo aqui: nunca confie numa URL vinda do navegador. */
  dados.linkPainel = LINK_PAINEL;
  return { dados };
}

function montarMensagemWhatsApp(d) {
  const montar = problema => [
    '📩 Novo chamado aberto no site',
    '',
    'Código: ' + d.codigo,
    'OS: ' + d.os,
    'Cliente: ' + d.cliente,
    'WhatsApp do cliente: ' + d.whatsapp,
    'Urgência: ' + d.urgencia,
    'Problema: ' + problema,
    d.slaResposta ? 'SLA de resposta: ' + d.slaResposta : null,
    '',
    'Painel para acessar: ' + d.linkPainel
  ].filter(Boolean).join('\n');
  let mensagem = montar(resumir(d.problema, 420));
  if (mensagem.length > 1024) {
    const excesso = mensagem.length - 1024;
    mensagem = montar(resumir(d.problema, Math.max(40, 420 - excesso)));
  }
  /* Última trava do limite do pingwa, preservando o link fixo do painel. */
  if (mensagem.length > 1024) {
    const sufixo = '\n\nPainel para acessar: ' + d.linkPainel;
    mensagem = mensagem.slice(0, 1024 - sufixo.length).trimEnd() + sufixo;
  }
  return mensagem;
}

function montarMensagemTelegram(d) {
  const linhas = [
    '📩 Novo chamado aberto no site',
    '',
    'Código: ' + d.codigo,
    'OS: ' + d.os,
    'Cliente: ' + d.cliente,
    'WhatsApp: ' + d.whatsapp,
    d.endereco ? 'Endereço: ' + d.endereco + (d.cidade ? ' - ' + d.cidade : '') : null,
    'Tipo: ' + d.tipo + ' · Urgência: ' + d.urgencia,
    d.equipamento ? 'Equipamento: ' + d.equipamento : null,
    'Problema: ' + d.problema,
    d.abertura ? 'Abertura: ' + d.abertura : null,
    d.slaResposta ? 'SLA resposta: ' + d.slaResposta : null,
    d.slaChegada ? 'SLA chegada: ' + d.slaChegada : null,
    d.slaConclusao ? 'SLA conclusão: ' + d.slaConclusao : null,
    '',
    'Painel para acessar: ' + d.linkPainel
  ].filter(Boolean);
  return linhas.join('\n').slice(0, 3900);
}

function ipDoEvento(event) {
  const h = (event && event.headers) || {};
  const direto = h['x-nf-client-connection-ip'] || h['X-Nf-Client-Connection-Ip'];
  if (direto) return String(direto).slice(0, 80);
  const encaminhado = h['x-forwarded-for'] || h['X-Forwarded-For'] || '';
  return String(encaminhado).split(',')[0].trim().slice(0, 80) || 'sem-ip';
}
function limparMapas(agoraMs) {
  for (const [ip, lista] of tentativasPorIp) {
    const recentes = lista.filter(t => agoraMs - t < JANELA_MS);
    if (recentes.length) tentativasPorIp.set(ip, recentes); else tentativasPorIp.delete(ip);
  }
  for (const [codigo, registro] of codigosAvisados) {
    const quando = typeof registro === 'number' ? registro : registro.em;
    if (agoraMs - quando >= DUPLICADO_MS) codigosAvisados.delete(codigo);
  }
}
function excedeuLimite(ip, agoraMs) {
  limparMapas(agoraMs);
  const lista = tentativasPorIp.get(ip) || [];
  if (lista.length >= MAX_TENTATIVAS_JANELA) return true;
  lista.push(agoraMs);
  tentativasPorIp.set(ip, lista);
  return false;
}

async function fetchComTimeout(url, opcoes) {
  const controlador = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controlador ? setTimeout(() => controlador.abort(), 8000) : null;
  try {
    return await fetch(url, { ...opcoes, signal: controlador ? controlador.signal : undefined });
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function enviarTelegram(dados, token, chatId) {
  try {
    const r = await fetchComTimeout('https://api.telegram.org/bot' + token + '/sendMessage', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text: montarMensagemTelegram(dados),
        disable_web_page_preview: true
      })
    });
    if (!r.ok) {
      console.error('Telegram recusou o aviso de chamado. Status:', r.status);
      return 'falhou';
    }
    return 'enviado';
  } catch (e) {
    console.error('Falha ao enviar aviso ao Telegram:', e && e.name ? e.name : 'erro');
    return 'falhou';
  }
}

async function enviarWhatsAppPingwa(dados, chave) {
  try {
    const r = await fetchComTimeout('https://pingwa.dev/v1/notify', {
      method: 'POST',
      headers: {
        'Authorization': 'Bearer ' + chave,
        'Content-Type': 'application/json',
        'Idempotency-Key': 'leandroinfo-chamado-' + dados.codigo
      },
      body: JSON.stringify({ text: montarMensagemWhatsApp(dados) })
    });
    if (!r.ok) {
      /* 429/limite da cota gratuita também cai aqui: só o WhatsApp para. */
      console.error('pingwa recusou o aviso de chamado no WhatsApp. Status:', r.status);
      return 'falhou';
    }
    return 'enviado';
  } catch (e) {
    console.error('Falha ao enviar aviso ao WhatsApp via pingwa:', e && e.name ? e.name : 'erro');
    return 'falhou';
  }
}

async function handler(event) {
  if (event && event.httpMethod === 'OPTIONS') return resposta(204, {});
  if (!event || event.httpMethod !== 'POST') return resposta(405, { ok: false, erro: 'metodo_nao_permitido' });

  const headers = event.headers || {};
  const origem = headers.origin || headers.Origin || '';
  if (origem && origem !== ORIGEM_PERMITIDA && origem !== 'null') return resposta(403, { ok: false, erro: 'origem_nao_permitida' });

  const tipoConteudo = String(headers['content-type'] || headers['Content-Type'] || '').toLowerCase();
  if (!tipoConteudo.includes('application/json')) return resposta(415, { ok: false, erro: 'conteudo_nao_suportado' });

  let corpo = event.body || '';
  if (event.isBase64Encoded) {
    try { corpo = Buffer.from(corpo, 'base64').toString('utf8'); } catch { return resposta(400, { ok: false, erro: 'corpo_invalido' }); }
  }
  if (Buffer.byteLength(corpo, 'utf8') > TAMANHO_MAX_CORPO) return resposta(413, { ok: false, erro: 'corpo_muito_grande' });

  let bruto;
  try { bruto = JSON.parse(corpo || '{}'); } catch { return resposta(400, { ok: false, erro: 'json_invalido' }); }

  const validado = validarPayload(bruto);
  if (validado.erro) return resposta(400, { ok: false, erro: validado.erro });
  const dados = validado.dados;

  const agoraMs = Date.now();
  if (excedeuLimite(ipDoEvento(event), agoraMs)) return resposta(429, { ok: false, erro: 'muitas_tentativas' });
  limparMapas(agoraMs);

  const token = String(process.env.TELEGRAM_BOT_TOKEN || '').trim();
  const chatId = String(process.env.TELEGRAM_CHAT_ID || '').trim();
  const telegramConfigurado = /^\d+:[A-Za-z0-9_-]+$/.test(token) &&
    /^(@[A-Za-z0-9_]{5,}|-?\d+)$/.test(chatId);
  const pingwaKey = String(process.env.PINGWA_KEY || '').trim();
  const whatsappConfigurado = /^[A-Za-z0-9._-]{8,200}$/.test(pingwaKey);

  /* Dedupe por canal: uma nova tentativa do mesmo código só reenvia o canal
     que ainda não conseguiu, sem duplicar o que já chegou. */
  const registro = codigosAvisados.get(dados.codigo) || { em: agoraMs, telegram: false, whatsapp: false };
  const canais = {
    telegram: !telegramConfigurado ? 'nao_configurado' : (registro.telegram ? 'duplicado' : 'pendente'),
    whatsapp: !whatsappConfigurado ? 'nao_configurado' : (registro.whatsapp ? 'duplicado' : 'pendente')
  };

  if (!telegramConfigurado && !whatsappConfigurado) {
    return resposta(503, { ok: false, configurado: false, erro: 'avisos_nao_configurados', canais });
  }
  if (canais.telegram !== 'pendente' && canais.whatsapp !== 'pendente') {
    return resposta(200, { ok: true, duplicado: true, canais });
  }

  const [statusTelegram, statusWhatsApp] = await Promise.all([
    canais.telegram === 'pendente' ? enviarTelegram(dados, token, chatId) : Promise.resolve(canais.telegram),
    canais.whatsapp === 'pendente' ? enviarWhatsAppPingwa(dados, pingwaKey) : Promise.resolve(canais.whatsapp)
  ]);
  canais.telegram = statusTelegram;
  canais.whatsapp = statusWhatsApp;
  if (statusTelegram === 'enviado') registro.telegram = true;
  if (statusWhatsApp === 'enviado') registro.whatsapp = true;
  if (registro.telegram || registro.whatsapp) {
    registro.em = agoraMs;
    codigosAvisados.set(dados.codigo, registro);
  }

  const algumEnviado = ['enviado', 'duplicado'].includes(canais.telegram) ||
    ['enviado', 'duplicado'].includes(canais.whatsapp);
  const algumFalhou = canais.telegram === 'falhou' || canais.whatsapp === 'falhou';
  if (algumEnviado) {
    return resposta(200, algumFalhou ? { ok: true, parcial: true, canais } : { ok: true, canais });
  }
  return resposta(502, { ok: false, erro: 'avisos_indisponiveis', canais });
}

module.exports = {
  handler,
  validarPayload,
  montarMensagemTelegram,
  montarMensagemWhatsApp,
  _limparLimitesParaTeste() { tentativasPorIp.clear(); codigosAvisados.clear(); }
};
