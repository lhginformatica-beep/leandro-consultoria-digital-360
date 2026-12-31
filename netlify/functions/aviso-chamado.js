'use strict';
/* Aviso de novo chamado no Telegram — Leandro Consultoria Digital 360.
   Segredos só em variáveis de ambiente do Netlify:
   TELEGRAM_BOT_TOKEN e TELEGRAM_CHAT_ID. Nunca coloque o token neste arquivo,
   no GitHub, no site ou no chat. Sem as variáveis, a função responde 503 e o
   site segue normalmente (painel, e-mail e botão de WhatsApp continuam). */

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

function resposta(statusCode, objeto) {
  return {
    statusCode,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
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
  for (const [codigo, quando] of codigosAvisados) {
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

async function handler(event) {
  if (!event || event.httpMethod !== 'POST') return resposta(405, { ok: false, erro: 'metodo_nao_permitido' });

  const headers = event.headers || {};
  const origem = headers.origin || headers.Origin || '';
  if (origem && origem !== ORIGEM_PERMITIDA) return resposta(403, { ok: false, erro: 'origem_nao_permitida' });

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
  if (codigosAvisados.has(dados.codigo)) return resposta(200, { ok: true, duplicado: true });

  const token = String(process.env.TELEGRAM_BOT_TOKEN || '').trim();
  const chatId = String(process.env.TELEGRAM_CHAT_ID || '').trim();
  if (!/^\d+:[A-Za-z0-9_-]+$/.test(token) || !/^(@[A-Za-z0-9_]{5,}|-?\d+)$/.test(chatId)) {
    return resposta(503, { ok: false, configurado: false, erro: 'telegram_nao_configurado' });
  }

  const controlador = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controlador ? setTimeout(() => controlador.abort(), 8000) : null;
  try {
    const r = await fetch('https://api.telegram.org/bot' + token + '/sendMessage', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text: montarMensagemTelegram(dados),
        disable_web_page_preview: true
      }),
      signal: controlador ? controlador.signal : undefined
    });
    if (!r.ok) {
      console.error('Telegram recusou o aviso de chamado. Status:', r.status);
      return resposta(502, { ok: false, erro: 'telegram_recusou' });
    }
    codigosAvisados.set(dados.codigo, agoraMs);
    return resposta(200, { ok: true });
  } catch (e) {
    console.error('Falha ao enviar aviso ao Telegram:', e && e.name ? e.name : 'erro');
    return resposta(502, { ok: false, erro: 'telegram_indisponivel' });
  } finally {
    if (timer) clearTimeout(timer);
  }
}

module.exports = {
  handler,
  validarPayload,
  montarMensagemTelegram,
  _limparLimitesParaTeste() { tentativasPorIp.clear(); codigosAvisados.clear(); }
};
