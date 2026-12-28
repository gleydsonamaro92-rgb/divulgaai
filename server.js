// DivulgaAI v16.1 — propaganda de afiliado com IA, radar, links rastreados,
// video vertical automatico (ffmpeg) e postagem no YouTube Shorts (Fase 1).
// v15: atalho por canal — ver abaixo.
// atalho por canal (grupo/status/instagram/youtube/tiktok/anuncio) —
// o mesmo produto gera um atalho para cada origem e o placar separa os cliques.
// v14: rotas /api protegidas por senha (API_TOKEN no Environment).
// Sem API_TOKEN definido, a API fica bloqueada (a pagina e os /c/:id seguem abertos).
const express = require('express');
const path = require('path');
const zlib = require('zlib');

const app = express();
const PORT = process.env.PORT || 3000;
const API_TOKEN = (process.env.API_TOKEN || '').trim();

app.use(express.json({ limit: '12mb' })); // v16.1: foto enviada do celular (base64)
app.use(express.static(path.join(__dirname, 'public')));
app.get('/', (req, res) => { res.sendFile(path.join(__dirname, 'public', 'divulgacao.html')); });

// ===== v14: SENHA DA API =====
app.use('/api', (req, res, next) => {
  if (!API_TOKEN) return res.status(503).json({ ok: false, text: 'API_TOKEN nao definido no Environment — API bloqueada por seguranca.' });
  const enviado = String(req.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (enviado !== API_TOKEN) return res.status(401).json({ ok: false, text: 'Senha invalida.' });
  next();
});

const dormir = (ms) => new Promise(r => setTimeout(r, ms));
const NAVEGADOR = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
const CABECALHOS = { 'User-Agent': NAVEGADOR, 'Accept-Language': 'pt-BR,pt;q=0.9' };

// ===== COFRE OPCIONAL (Upstash) =====
function temCofre() {
  return (process.env.UPSTASH_URL || '').trim().length > 0 && (process.env.UPSTASH_TOKEN || '').trim().length > 0;
}
async function redis(comando) {
  const endereco = String(process.env.UPSTASH_URL).trim().replace(/\/+$/, '');
  const r = await fetch(endereco + '/', {
    method: 'POST',
    headers: { 'Authorization': 'Bearer ' + process.env.UPSTASH_TOKEN, 'Content-Type': 'application/json' },
    body: JSON.stringify(comando)
  });
  return await r.json();
}

const DESCRICAO_TOM = {
  engracada: 'bem engracada e informal, com humor leve e emojis divertidos',
  profissional: 'profissional e elegante, focada em beneficios e confianca, com poucos emojis',
  urgencia: 'com sensacao de urgencia (oferta por tempo limitado, ultimas unidades), sem inventar informacoes falsas',
  emocional: 'emocional e calorosa, falando de como o produto melhora o dia a dia de quem compra'
};
const DESCRICAO_MODO = {
  grupo: 'uma mensagem para postar num grupo de WhatsApp ou Telegram, direta, com linhas curtas e faceis de ler',
  status: 'uma mensagem MUITO curta, de no maximo 3 linhas, para status do WhatsApp, com um gancho forte logo no comeco',
  instagram: 'uma legenda de post de Instagram com emojis, terminando com 5 hashtags relevantes ao produto, tudo pronto pra copiar e colar',
  anuncio: 'uma descricao mais completa, de 5 a 8 linhas, para anuncio de marketplace, destacando caracteristicas e beneficios do produto',
  roteiro: 'um roteiro de video curto (tipo Short ou Reels) de 20 a 30 segundos para o produto, com gancho forte nos primeiros 3 segundos, uma linha por cena dizendo o que aparece na tela e o que se fala, terminando com uma chamada pra clicar no link'
};

function formatarPreco(valor) {
  const n = Number(valor);
  if (!isFinite(n) || n <= 0) return '';
  return 'R$ ' + n.toFixed(2).replace('.', ',');
}
function acharFotoNoHtml(html) {
  if (!html) return '';
  let m = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i);
  if (!m) m = html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i);
  if (!m) m = html.match(/<meta[^>]+name=["']twitter:image["'][^>]+content=["']([^"']+)["']/i);
  return m ? m[1].replace(/&amp;/g, '&') : '';
}
function acharTituloNoHtml(html) {
  if (!html) return '';
  let m = html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i);
  if (!m) m = html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:title["']/i);
  return m ? m[1].replace(/&amp;/g, '&') : '';
}
function acharPrecoNoHtml(html) {
  if (!html) return '';
  let m = html.match(/itemprop=["']price["'][^>]*content=["']([0-9]+(?:\.[0-9]{1,2})?)["']/i);
  if (!m) m = html.match(/content=["']([0-9]+(?:\.[0-9]{1,2})?)["'][^>]*itemprop=["']price["']/i);
  if (!m) m = html.match(/property=["']product:price:amount["'][^>]*content=["']([0-9]+(?:\.[0-9]{1,2})?)["']/i);
  return m ? formatarPreco(m[1]) : '';
}
async function espiarPagina(link) {
  try {
    const r = await fetch(link, { redirect: 'follow', headers: CABECALHOS });
    const urlFinal = r.url || link;
    let html = '';
    try { html = (await r.text()).substring(0, 400000); } catch (e) { }
    return { urlFinal, html };
  } catch (e) { return { urlFinal: link, html: '' }; }
}
async function portaCatalogoML(id) {
  try {
    const r = await fetch('https://api.mercadolibre.com/products/' + id, { headers: CABECALHOS });
    const d = await r.json();
    if (!d || d.error) return null;
    const titulo = d.display_name || d.name || '';
    let preco = '', foto = '';
    if (d.buy_box_winner && d.buy_box_winner.price) preco = formatarPreco(d.buy_box_winner.price);
    if (d.photos && d.photos[0] && d.photos[0].url) foto = String(d.photos[0].url).replace('http://', 'https://');
    if (titulo || foto) return { titulo, preco, foto };
    return null;
  } catch (e) { return null; }
}
async function portaItemML(id) {
  try {
    const r = await fetch('https://api.mercadolibre.com/items/' + id, { headers: CABECALHOS });
    const d = await r.json();
    if (!d || d.error || !d.title) return null;
    let foto = '';
    if (d.secure_thumbnail) foto = d.secure_thumbnail;
    else if (d.thumbnail) foto = String(d.thumbnail).replace('http://', 'https://');
    else if (d.pictures && d.pictures[0] && d.pictures[0].url) foto = d.pictures[0].url;
    return { titulo: d.title, preco: formatarPreco(d.price), foto };
  } catch (e) { return null; }
}

app.post('/api/produto', async (req, res) => {
  try {
    let link = String(req.body.link || '').trim();
    if (!link) return res.json({ ok: false, text: 'Cole um link!' });
    if (link.indexOf('http') !== 0) link = 'https://' + link;
    const pagina = await espiarPagina(link);
    let resultado = null, mlb = null;
    const mUrl = pagina.urlFinal.match(/MLB-?(\d{4,})/i);
    if (mUrl) mlb = mUrl;
    else if (pagina.html) mlb = pagina.html.substring(0, 250000).match(/MLB-?(\d{4,})/i);
    if (mlb) {
      const id = 'MLB' + mlb[1];
      if (pagina.urlFinal.indexOf('/p/') !== -1) resultado = await portaCatalogoML(id);
      if (!resultado) resultado = await portaItemML(id);
      if (!resultado) resultado = await portaCatalogoML(id);
    }
    if (!resultado || !resultado.foto) {
      const foto = acharFotoNoHtml(pagina.html);
      if (foto) {
        resultado = {
          titulo: resultado && resultado.titulo ? resultado.titulo : acharTituloNoHtml(pagina.html),
          preco: resultado && resultado.preco ? resultado.preco : acharPrecoNoHtml(pagina.html),
          foto
        };
      }
    }
    if (!resultado || !resultado.foto) {
      return res.json({ ok: false, text: 'Nao achei a foto dessa vez. Plano B: segure o dedo na foto no site e toque "Adicionar as Fotos"!' });
    }
    res.json({ ok: true, titulo: resultado.titulo || '', preco: resultado.preco || '', foto: resultado.foto });
  } catch (e) { res.json({ ok: false, text: 'Erro: ' + e.message }); }
});

// ===== IA (Gemini com modelos de reserva) =====
async function chamarModelo(modelo, chave, pedido) {
  const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + modelo + ':generateContent', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': chave },
    body: JSON.stringify({ contents: [{ parts: [{ text: pedido }] }] })
  });
  const d = await r.json();
  const texto = d && d.candidates && d.candidates[0] && d.candidates[0].content && d.candidates[0].content.parts && d.candidates[0].content.parts[0].text;
  if (texto) return { ok: true, text: texto };
  const lotado = r.status === 429 || r.status === 503 || (d && d.error && d.error.message && d.error.message.indexOf('high demand') !== -1);
  return { ok: false, lotado, msg: d && d.error ? d.error.message : 'sem texto' };
}
async function pedirIA(chave, pedido) {
  const modelos = ['gemini-2.5-flash', 'gemini-flash-latest', 'gemini-2.0-flash', 'gemini-2.5-flash-lite', 'gemini-2.0-flash-lite', 'gemini-flash-lite-latest'];
  for (let rodada = 1; rodada <= 2; rodada++) {
    let lotado = false;
    for (const m of modelos) {
      const r = await chamarModelo(m, chave, pedido);
      if (r.ok) return { ok: true, text: r.text };
      if (r.lotado) lotado = true;
    }
    if (rodada === 1 && lotado) await dormir(6000);
  }
  return { ok: false, text: 'O Google esta com a fila cheia agora. Tenta de novo em alguns minutinhos!' };
}
function chaveGemini() { return (process.env.GEMINI_API_KEY || '').trim(); }

async function pegarTendencias() {
  let termos = [];
  try {
    const r = await fetch('https://api.mercadolibre.com/trends/lookup/MLB', { headers: CABECALHOS });
    if (r.ok) {
      const d = await r.json();
      const vetor = Array.isArray(d) ? d : (d && Array.isArray(d.results) ? d.results : []);
      for (const it of vetor) {
        const k = it && (it.keyword || it.name || it.term || it.query);
        if (k) termos.push(String(k));
      }
    }
  } catch (e) { }
  if (termos.length === 0) {
    try {
      const r = await fetch('https://trends.google.com/trending/rss?geo=BR', { headers: CABECALHOS });
      if (r.ok) {
        const xml = await r.text();
        const blocos = xml.split('<item>');
        for (let i = 1; i < blocos.length && termos.length < 15; i++) {
          const m = blocos[i].match(/<title>([\s\S]*?)<\/title>/);
          if (m) {
            const t = m[1].replace(/&amp;/g, '&').replace(/<!\[CDATA\[/g, '').replace(/\]\]>/g, '').trim();
            if (t) termos.push(t);
          }
        }
      }
    } catch (e) { }
  }
  return termos;
}

app.post('/api/radar', async (req, res) => {
  try {
    const chave = chaveGemini();
    if (!chave) return res.json({ ok: false, text: 'Chave ausente no Render!' });
    const tendencias = await pegarTendencias();
    const momento = tendencias.length ? ' As buscas em alta no Brasil agora incluem: ' + tendencias.join(', ') + '. Use isso como pista quando fizer sentido.' : ' ';
    const pedido = 'Voce e consultor de afiliados no Brasil, especialista em achar produtos que vendem forte.' + momento +
      ' Sugira 8 produtos concretos e bem especificos para divulgar hoje no Mercado Livre e na Magalu. ' +
      'Formato OBRIGATORIO: sem numeracao, cada produto em UMA linha exatamente assim: ' +
      'Nome do produto | preco aproximado em reais | loja sugerida | motivo curto com menos de 8 palavras. ' +
      'Nao invente marcas incertas, prefira generico e real. ' +
      'No final, escreva a palavra DICA: e diga em uma frase qual produto divulgar primeiro hoje e por que.';
    res.json(await pedirIA(chave, pedido));
  } catch (e) { res.json({ ok: false, text: 'Erro: ' + e.message }); }
});

// ===== ATALHOS RASTREADOS (cofre ou memoria) =====
let LINKS = {};
const ALFABETO = 'abcdefghjkmnpqrstuvwxyz23456789';
function novoId() {
  let s = '';
  for (let i = 0; i < 6; i++) s += ALFABETO[Math.floor(Math.random() * ALFABETO.length)];
  return s;
}
const CANAIS = ['grupo', 'status', 'instagram', 'youtube', 'tiktok', 'anuncio', 'geral'];
function normalizarCanal(c) {
  const v = String(c || '').trim().toLowerCase();
  return CANAIS.indexOf(v) !== -1 ? v : 'geral';
}
async function acharAtalho(destino, base, canal) {
  canal = normalizarCanal(canal);
  try {
    if (temCofre()) {
      const r = await redis(['HGET', 'mapa', destino + '|' + canal]);
      if (r && r.result) return base + '/c/' + r.result;
      // compatibilidade: atalhos criados antes da v15 nao tinham canal
      if (canal === 'geral') {
        const antigo = await redis(['HGET', 'mapa', destino]);
        if (antigo && antigo.result) return base + '/c/' + antigo.result;
      }
    } else {
      for (const id in LINKS) {
        if (LINKS[id] && LINKS[id].destino === destino && normalizarCanal(LINKS[id].canal) === canal) return base + '/c/' + id;
      }
    }
  } catch (e) { }
  return null;
}
async function garantirAtalho(destino, nome, base, canal) {
  canal = normalizarCanal(canal);
  const jaTem = await acharAtalho(destino, base, canal);
  if (jaTem) return { curto: jaTem, id: jaTem.split('/c/')[1], canal, novo: false };
  let id = novoId();
  for (let tent = 0; tent < 10; tent++) {
    const ocupado = temCofre()
      ? Boolean((await redis(['GET', 'l:c:' + id])).result)
      : Boolean(LINKS[id]);
    if (!ocupado) break;
    id = novoId();
  }
  if (temCofre()) {
    await redis(['HSET', 'mapa', destino + '|' + canal, id]);
    await redis(['SET', 'l:c:' + id, destino]);
    await redis(['SET', 'l:n:' + id, nome]);
    await redis(['SET', 'l:k:' + id, '0']);
    await redis(['SET', 'l:canal:' + id, canal]);
  } else {
    LINKS[id] = { nome, destino, canal, cliques: 0, criado: Date.now() };
  }
  return { curto: base + '/c/' + id, id, canal, novo: true };
}

app.post('/api/links', async (req, res) => {
  try {
    const destino = String(req.body.destino || '').trim();
    const nome = String(req.body.nome || '').trim() || 'Produto';
    const canal = normalizarCanal(req.body.canal);
    if (!destino || destino.indexOf('http') !== 0) return res.json({ ok: false, text: 'Cola um link de afiliado valido!' });
    const base = 'https://' + req.get('host');
    const hospedeiro = String(req.get('host') || '');
    if (destino.indexOf('/c/') !== -1 && destino.indexOf(hospedeiro) !== -1) {
      return res.json({ ok: false, text: 'Esse ja e atalho rastreado! Cola o link de AFILIADO direto.' });
    }
    const at = await garantirAtalho(destino, nome, base, canal);
    res.json({ ok: true, curto: at.curto, id: at.id, canal: at.canal });
  } catch (e) { res.json({ ok: false, text: 'Erro: ' + e.message }); }
});

app.get('/c/:id', async (req, res) => {
  try {
    const id = req.params.id;
    if (temCofre()) {
      const alvo = await redis(['GET', 'l:c:' + id]);
      if (!alvo || !alvo.result) return res.status(404).send('Link nao encontrado.');
      try { await redis(['INCR', 'l:k:' + id]); } catch (e2) { }
      return res.redirect(302, alvo.result);
    }
    const l = LINKS[id];
    if (l) { l.cliques++; return res.redirect(302, l.destino); }
    res.status(404).send('Link nao encontrado.');
  } catch (e) { res.status(500).send('Erro.'); }
});

app.get('/api/links', async (req, res) => {
  try {
    if (temCofre()) {
      const ch = await redis(['KEYS', 'l:c:*']);
      const lista = (ch && ch.result) ? ch.result : [];
      const mapa = {};
      for (const k of lista) {
        const id = k.slice(4);
        const d = await redis(['GET', k]);
        const n = await redis(['GET', 'l:n:' + id]);
        const c = await redis(['GET', 'l:k:' + id]);
        const canal = await redis(['GET', 'l:canal:' + id]);
        mapa[id] = { nome: (n && n.result) || 'Produto', destino: (d && d.result) || '', canal: normalizarCanal(canal && canal.result), cliques: Number((c && c.result) || 0) };
      }
      return res.json({ ok: true, links: mapa });
    }
    res.json({ ok: true, links: LINKS });
  } catch (e) { res.json({ ok: false, text: 'Erro: ' + e.message }); }
});

app.get('/api/cofre', async (req, res) => {
  if (!temCofre()) return res.json({ ok: false, text: 'Cofre OFF - funciona do mesmo jeito, mas os cliques zeram quando o Render dorme.' });
  try {
    await redis(['SET', 'ping', 'ok']);
    const r = await redis(['GET', 'ping']);
    if (r && r.result === 'ok') return res.json({ ok: true, text: 'Cofre Upstash funcionando perfeitamente!' });
    res.json({ ok: false, text: 'Cofre respondeu estranho: ' + JSON.stringify(r).substring(0, 100) });
  } catch (e) { res.json({ ok: false, text: 'Erro ao falar com o cofre: ' + e.message }); }
});

app.post('/api/ia', async (req, res) => {
  try {
    const { produto, preco, loja, link } = req.body;
    const tom = req.body.tom || 'engracada';
    const modo = req.body.modo || 'grupo';
    if (!produto || !link) return res.json({ ok: false, text: 'Preencha produto e link!' });
    const chave = chaveGemini();
    if (!chave) return res.json({ ok: false, text: 'Chave ausente no Render!' });
    const canal = normalizarCanal(req.body.canal);
    let linkFinal = link;
    try {
      // v15: toda propaganda sai com o atalho DO CANAL escolhido (cria se nao existir)
      const at = await garantirAtalho(link, produto, 'https://' + req.get('host'), canal);
      if (at && at.curto) linkFinal = at.curto;
    } catch (e) { }
    const pedido = 'Escreva em portugues brasileiro ' + (DESCRICAO_MODO[modo] || DESCRICAO_MODO.grupo) +
      '. O tom deve ser ' + (DESCRICAO_TOM[tom] || DESCRICAO_TOM.engracada) +
      '. Produto: ' + produto + '. Preco: ' + (preco || 'nao informado') +
      '. Loja: ' + (loja || 'Mercado Livre') +
      '. Termine com o link em uma linha propria: ' + linkFinal;
    const r = await pedirIA(chave, pedido);
    if (r.ok) return res.json({ ok: true, text: r.text, linkUsado: linkFinal, canal, rastreado: linkFinal !== link });
    res.json(r);
  } catch (e) { res.json({ ok: false, text: 'Erro: ' + e.message }); }
});

app.post('/api/vitrine', async (req, res) => {
  try {
    const nomes = (Array.isArray(req.body.nomes) ? req.body.nomes : []).map(n => String(n || '').trim()).filter(Boolean).slice(0, 3);
    if (!nomes.length) return res.json({ ok: false, text: 'Sem produtos pra vitrine!' });
    const chave = chaveGemini();
    if (!chave) return res.json({ ok: false, text: 'Chave ausente no Render!' });
    const pedido = 'Voce escreve posts pra uma loja de achados no WhatsApp. Escreva em portugues brasileiro uma mensagem curta, de no maximo 8 linhas, para status/stories do WhatsApp, animada e com emojis, apresentando os produtos do dia: ' + nomes.join('; ') + '. Nao invente precos. Termine convidando a pessoa a mandar mensagem pra receber os links.';
    res.json(await pedirIA(chave, pedido));
  } catch (e) { res.json({ ok: false, text: 'Erro: ' + e.message }); }
});

// ===== ICONE DO APP (foguete desenhado pelo servidor) =====
function crc32tabela() {
  const t = [];
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c >>> 0;
  }
  return t;
}
const T32 = crc32tabela();
function crc32buf(b) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < b.length; i++) c = T32[(c ^ b[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}
function chunkPng(tipo, dados) {
  const len = Buffer.alloc(4); len.writeUInt32BE(dados.length, 0);
  const td = Buffer.concat([Buffer.from(tipo, 'ascii'), dados]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32buf(td), 0);
  return Buffer.concat([len, td, crc]);
}
function misturar(a, b, f) {
  return [Math.round(a[0] + (b[0] - a[0]) * f), Math.round(a[1] + (b[1] - a[1]) * f), Math.round(a[2] + (b[2] - a[2]) * f)];
}
function lado(x1, y1, x2, y2, px, py) { return (x2 - x1) * (py - y1) - (y2 - y1) * (px - x1); }
function noTri(px, py, a, b, c) {
  const d1 = lado(a[0], a[1], b[0], b[1], px, py);
  const d2 = lado(b[0], b[1], c[0], c[1], px, py);
  const d3 = lado(c[0], c[1], a[0], a[1], px, py);
  return !(((d1 < 0) || (d2 < 0) || (d3 < 0)) && ((d1 > 0) || (d2 > 0) || (d3 > 0)));
}
function noCorpo(x, y) {
  const cx = 90, topo = 46, r = 13, base = 104;
  if (x < cx - r || x > cx + r || y < topo - r || y > base) return false;
  if (y < topo + r) return Math.hypot(x - cx, y - (topo + r)) <= r;
  return true;
}
function corPixel(x, y) {
  let cor = misturar([123, 47, 247], [241, 7, 163], (x + y) / 360);
  const d = Math.hypot(x - 24, y - 24) / 110;
  if (d < 1) cor = misturar(cor, [255, 255, 255], (1 - d) * 0.28);
  if (noTri(x, y, [83, 102], [97, 102], [90, 136])) cor = [255, 140, 60];
  if (noTri(x, y, [86, 102], [94, 102], [90, 126])) cor = [255, 214, 84];
  if (noTri(x, y, [77, 92], [57, 124], [77, 114])) cor = [255, 255, 255];
  if (noTri(x, y, [103, 92], [123, 124], [103, 114])) cor = [255, 255, 255];
  if (noCorpo(x, y)) cor = [255, 255, 255];
  if (Math.hypot(x - 90, y - 70) <= 9) cor = [48, 43, 98];
  return cor;
}
function gerarIcone() {
  const W = 180, S = 2;
  const raw = Buffer.alloc((W * 4 + 1) * W);
  let p = 0;
  for (let j = 0; j < W; j++) {
    raw[p++] = 0;
    for (let i = 0; i < W; i++) {
      let r = 0, g = 0, b = 0;
      for (let sy = 0; sy < S; sy++) for (let sx = 0; sx < S; sx++) {
        const c = corPixel(i + (sx + 0.5) / S, j + (sy + 0.5) / S);
        r += c[0]; g += c[1]; b += c[2];
      }
      raw[p++] = Math.round(r / (S * S));
      raw[p++] = Math.round(g / (S * S));
      raw[p++] = Math.round(b / (S * S));
      raw[p++] = 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(W, 4);
  ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]),
    chunkPng('IHDR', ihdr),
    chunkPng('IDAT', zlib.deflateSync(raw)),
    chunkPng('IEND', Buffer.alloc(0))
  ]);
}
app.get('/icon.png', (req, res) => {
  res.set('Content-Type', 'image/png');
  res.set('Cache-Control', 'public, max-age=604800');
  res.send(gerarIcone());
});


// ===== v16 FASE 1: VIDEO AUTOMATICO + YOUTUBE SHORTS =====
// Video vertical 1080x1920 gerado com ffmpeg (foto + textos animados simples,
// sem narracao). TikTok: baixar o MP4 e postar na mao (API exige aprovacao).
// YouTube: upload oficial via YouTube Data API v3 (resumable), OAuth por
// variaveis de ambiente. Sem credenciais, a rota explica o que falta.
const fs = require('fs');
const os = require('os');
const { spawn, spawnSync } = require('child_process');

let FFMPEG_CACHE = null;
function acharFfmpeg() {
  if (FFMPEG_CACHE !== null) return FFMPEG_CACHE;
  const candidatos = [];
  if ((process.env.FFMPEG_PATH || '').trim()) candidatos.push(process.env.FFMPEG_PATH.trim());
  try { candidatos.push(require('@ffmpeg-installer/ffmpeg').path); } catch (e) { }
  candidatos.push('ffmpeg');
  for (const c of candidatos) {
    try {
      const r = spawnSync(c, ['-version'], { encoding: 'utf8', timeout: 8000 });
      if (r && r.status === 0) { FFMPEG_CACHE = c; return c; }
    } catch (e) { }
  }
  FFMPEG_CACHE = '';
  return '';
}
function acharFonte() {
  const candidatos = [];
  if ((process.env.VIDEO_FONTE || '').trim()) candidatos.push(process.env.VIDEO_FONTE.trim());
  try {
    const base = path.dirname(require.resolve('dejavu-fonts-ttf/package.json'));
    candidatos.push(path.join(base, 'ttf', 'DejaVuSans-Bold.ttf'));
    candidatos.push(path.join(base, 'ttf', 'DejaVuSans.ttf'));
  } catch (e) { }
  candidatos.push('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf');
  candidatos.push('/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf');
  for (const c of candidatos) { try { if (fs.existsSync(c)) return c; } catch (e) { } }
  return '';
}
function quebrarTexto(texto, maxChars, maxLinhas) {
  const palavras = String(texto || '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  const linhas = [];
  let atual = '';
  for (const p of palavras) {
    if ((atual + ' ' + p).trim().length > maxChars && atual) { linhas.push(atual); atual = p; }
    else atual = (atual + ' ' + p).trim();
    if (linhas.length >= maxLinhas) break;
  }
  if (atual && linhas.length < maxLinhas) linhas.push(atual);
  return linhas.join('\n');
}
function escaparFiltro(p) { return String(p).replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'"); }

const VIDEOS = {}; // id -> {arquivo, produto, preco, loja, link, criado}
function limparVideosVelhos() {
  const agora = Date.now();
  for (const id in VIDEOS) {
    if (agora - VIDEOS[id].criado > 2 * 60 * 60 * 1000) {
      try { fs.unlinkSync(VIDEOS[id].arquivo); } catch (e) { }
      delete VIDEOS[id];
    }
  }
}

async function baixarFoto(urlFoto, destino) {
  const r = await fetch(urlFoto, { headers: CABECALHOS, redirect: 'follow' });
  if (!r.ok) throw new Error('foto respondeu ' + r.status);
  const tipo = String(r.headers.get('content-type') || '');
  if (tipo && tipo.indexOf('image') === -1) throw new Error('o link da foto nao e imagem (' + tipo + ')');
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length < 1000) throw new Error('foto muito pequena/quebrada');
  if (buf.length > 12 * 1024 * 1024) throw new Error('foto maior que 12 MB');
  fs.writeFileSync(destino, buf);
  return destino;
}

// v16.1: foto enviada direto do celular (data URL base64). A Magalu bloqueia
// a leitura automatica da foto pelo link, entao o caminho confiavel e o
// Gleydson escolher a foto salva no aparelho. Valida tipo e tamanho de verdade.
function salvarFotoEnviada(dataUrl, destino) {
  const m = String(dataUrl || '').match(/^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=\s]+)$/);
  if (!m) throw new Error('A foto enviada nao veio num formato aceito (JPG, PNG ou WebP). Tenta outra foto ou um print da tela do produto.');
  const buf = Buffer.from(m[2].replace(/\s/g, ''), 'base64');
  if (buf.length < 1000) throw new Error('A foto enviada veio muito pequena/quebrada. Escolhe outra foto do produto.');
  if (buf.length > 8 * 1024 * 1024) throw new Error('A foto enviada passou de 8 MB. Escolhe uma foto menor ou um print.');
  const ehJpeg = buf[0] === 0xff && buf[1] === 0xd8;
  const ehPng = buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  const ehWebp = buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP';
  if (!ehJpeg && !ehPng && !ehWebp) throw new Error('O arquivo enviado nao parece ser uma foto JPG, PNG ou WebP de verdade.');
  fs.writeFileSync(destino, buf);
  return destino;
}

function rodarFfmpeg(args, timeoutMs) {
  return new Promise((resolve, reject) => {
    const ff = acharFfmpeg();
    if (!ff) return reject(new Error('SEM_FFMPEG'));
    const proc = spawn(ff, args);
    let erro = '';
    const relogio = setTimeout(() => { try { proc.kill('SIGKILL'); } catch (e) { } reject(new Error('ffmpeg demorou demais e foi cancelado')); }, timeoutMs || 120000);
    proc.stderr.on('data', d => { erro += d.toString(); if (erro.length > 8000) erro = erro.slice(-8000); });
    proc.on('error', e => { clearTimeout(relogio); reject(e); });
    proc.on('close', codigo => {
      clearTimeout(relogio);
      if (codigo === 0) resolve(true);
      else reject(new Error('ffmpeg falhou (codigo ' + codigo + '): ' + erro.slice(-600)));
    });
  });
}

// Gera o MP4 vertical. Retorna {id, arquivo, tamanho}.
async function gerarVideoVertical(dados) {
  const ff = acharFfmpeg();
  if (!ff) {
    const e = new Error('ffmpeg nao encontrado neste servidor. No Render, confira se o deploy instalou as dependencias do package.json v16 (@ffmpeg-installer/ffmpeg). Sem ffmpeg nao da pra gerar video.');
    e.codigo = 'SEM_FFMPEG';
    throw e;
  }
  const fonte = acharFonte();
  if (!fonte) {
    const e = new Error('Fonte de texto nao encontrada (pacote dejavu-fonts-ttf). Confira as dependencias do package.json v16 no deploy.');
    e.codigo = 'SEM_FONTE';
    throw e;
  }
  const produto = String(dados.produto || '').trim();
  const preco = String(dados.preco || '').trim();
  const loja = String(dados.loja || 'Magalu').trim();
  if (!produto) throw new Error('Preencha o produto!');
  const fotoEnviada = String(dados.fotoBase64 || '').trim();
  let fotoUrl = String(dados.foto || '').trim();
  const link = String(dados.link || '').trim();
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'divulga-video-'));
  const fotoArq = path.join(pasta, 'foto.img');
  let temFoto = false;
  let fonteFoto = 'nenhuma';
  if (fotoEnviada) {
    // Foto do celular tem prioridade e, se vier quebrada, avisa em vez de
    // gerar video sem foto em silencio (foi o problema da v16).
    salvarFotoEnviada(fotoEnviada, fotoArq);
    temFoto = true; fonteFoto = 'celular';
  } else {
    if (!fotoUrl && link) {
      const pagina = await espiarPagina(link);
      fotoUrl = acharFotoNoHtml(pagina.html);
      if (fotoUrl) fonteFoto = 'link';
    } else if (fotoUrl) fonteFoto = 'url';
    if (fotoUrl) {
      try { await baixarFoto(fotoUrl, fotoArq); temFoto = true; }
      catch (e) { temFoto = false; fonteFoto = 'nenhuma'; }
    }
  }
  const textos = {
    marca: 'KG ACHADOS',
    gancho: 'OFERTA DO DIA',
    nome: quebrarTexto(produto, 22, 3),
    preco: preco ? (preco.indexOf('R$') === -1 && /^[0-9]/.test(preco) ? 'R$ ' + preco : preco) : '',
    loja: loja ? 'na ' + loja : '',
    chamada: 'Link na descrição\ne nos comentários'
  };
  const arqTexto = {};
  for (const k in textos) {
    arqTexto[k] = path.join(pasta, 'txt-' + k + '.txt');
    fs.writeFileSync(arqTexto[k], textos[k], 'utf8');
  }
  const F = escaparFiltro(fonte);
  const T = k => "textfile='" + escaparFiltro(arqTexto[k]) + "'";
  const DUR = 15;
  // Fundo roxo da marca + faixas; foto no meio com zoom lento; textos por cena.
  const filtros = [];
  filtros.push('[0:v]drawbox=x=0:y=0:w=1080:h=210:color=0x2a1350@1:t=fill,' +
    'drawbox=x=0:y=1640:w=1080:h=280:color=0x2a1350@1:t=fill[bg]');
  let ultimo = 'bg';
  if (temFoto) {
    filtros.push('[1:v]scale=980:980:force_original_aspect_ratio=decrease,' +
      'pad=980:980:(ow-iw)/2:(oh-ih)/2:color=white,' +
      "zoompan=z='min(1+0.0009*on,1.12)':d=" + (DUR * 30) + ":s=980x980:fps=30[foto]");
    filtros.push('[' + ultimo + '][foto]overlay=(W-w)/2:430[comfoto]');
    ultimo = 'comfoto';
  }
  const dt = (txt, tam, cor, y, extra) =>
    "drawtext=fontfile='" + F + "':" + T(txt) + ':fontsize=' + tam + ':fontcolor=' + cor +
    ':x=(w-text_w)/2:y=' + y + ':line_spacing=14:shadowcolor=black@0.55:shadowx=3:shadowy=3' + (extra || '');
  const cena = (ini, fim) => ":enable='between(t," + ini + ',' + fim + ")'";
  filtros.push('[' + ultimo + ']' +
    dt('marca', 74, 'white', 62) + ',' +
    dt('gancho', 92, '0xffd54f', 250, cena(0, 4)) + ',' +
    dt('nome', 58, 'white', 1445, cena(0, DUR)) +
    (textos.preco ? ',' + dt('preco', 104, '0x00e676', 252, ":enable='gte(t,4)'") : '') +
    (textos.loja ? ',' + dt('loja', 46, '0xc9b8ff', 375, ":enable='gte(t,4)'") : '') +
    ',' + dt('chamada', 60, 'white', 1700, ":enable='gte(t,10)'") +
    '[vout]');
  const saida = path.join(pasta, 'video.mp4');
  const args = ['-y',
    '-f', 'lavfi', '-i', 'color=c=0x12002b:s=1080x1920:r=30:d=' + DUR];
  if (temFoto) args.push('-loop', '1', '-i', fotoArq);
  args.push('-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=44100',
    '-filter_complex', filtros.join(';'),
    '-map', '[vout]', '-map', (temFoto ? '2:a' : '1:a'),
    '-t', String(DUR), '-r', '30',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '96k', '-shortest',
    '-movflags', '+faststart', saida);
  await rodarFfmpeg(args, 180000);
  const tamanho = fs.statSync(saida).size;
  const id = novoId() + novoId();
  limparVideosVelhos();
  VIDEOS[id] = { arquivo: saida, pasta, produto, preco, loja, link, criado: Date.now() };
  return { id, arquivo: saida, tamanho, temFoto, fonteFoto };
}

app.get('/api/video/status', (req, res) => {
  const faltam = ['YT_CLIENT_ID', 'YT_CLIENT_SECRET', 'YT_REFRESH_TOKEN']
    .filter(k => !(process.env[k] || '').trim());
  res.json({
    ok: true,
    ffmpeg: Boolean(acharFfmpeg()),
    fonte: Boolean(acharFonte()),
    youtubeConfigurado: faltam.length === 0,
    youtubeFaltam: faltam,
    privacidade: privacidadeYoutube()
  });
});

app.post('/api/video/gerar', async (req, res) => {
  try {
    const v = await gerarVideoVertical(req.body || {});
    const buf = fs.readFileSync(v.arquivo);
    res.json({
      ok: true, videoId: v.id, tamanho: v.tamanho, temFoto: v.temFoto, fonteFoto: v.fonteFoto,
      nomeArquivo: 'kg-achados-' + v.id + '.mp4',
      videoBase64: buf.toString('base64')
    });
  } catch (e) { res.json({ ok: false, text: e.message }); }
});

// ===== YOUTUBE (API oficial, resumable upload) =====
function privacidadeYoutube() {
  const p = String(process.env.YT_PRIVACIDADE || 'private').trim().toLowerCase();
  return ['private', 'unlisted', 'public'].indexOf(p) !== -1 ? p : 'private';
}
function faltamCredenciaisYoutube() {
  return ['YT_CLIENT_ID', 'YT_CLIENT_SECRET', 'YT_REFRESH_TOKEN']
    .filter(k => !(process.env[k] || '').trim());
}
async function tokenYoutube() {
  const corpo = new URLSearchParams({
    client_id: process.env.YT_CLIENT_ID.trim(),
    client_secret: process.env.YT_CLIENT_SECRET.trim(),
    refresh_token: process.env.YT_REFRESH_TOKEN.trim(),
    grant_type: 'refresh_token'
  });
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: corpo.toString()
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.access_token) {
    throw new Error('Google recusou o refresh token (' + r.status + '): ' +
      ((d && (d.error_description || d.error)) || 'sem detalhe') +
      '. Confira YT_CLIENT_ID/YT_CLIENT_SECRET/YT_REFRESH_TOKEN no Environment (guia GUIA-YOUTUBE.md).');
  }
  return d.access_token;
}
function tituloDescricaoYoutube(v, atalho) {
  const precoTxt = v.preco ? ' por ' + (String(v.preco).indexOf('R$') === -1 && /^[0-9]/.test(v.preco) ? 'R$ ' + v.preco : v.preco) : '';
  let titulo = (v.produto + precoTxt + ' #Shorts').replace(/\s+/g, ' ').trim();
  if (titulo.length > 100) titulo = titulo.slice(0, 92).trim() + ' #Shorts';
  const linhas = [
    v.produto + precoTxt + (v.loja ? ' na ' + v.loja : '') + '.',
    ''
  ];
  if (atalho) linhas.push('🛒 Link da oferta: ' + atalho, '');
  linhas.push(
    '⚠️ Link de afiliado: se voce comprar por ele, a KG Achados pode receber uma comissao, sem custo extra pra voce.',
    'Preco e disponibilidade podem mudar na loja. Confira antes de finalizar a compra.',
    '',
    '#Shorts #ofertas #achados #promocao #kgachados'
  );
  return { titulo, descricao: linhas.join('\n') };
}
async function postarNoYoutube(v, base) {
  const faltam = faltamCredenciaisYoutube();
  if (faltam.length) {
    throw new Error('YouTube ainda nao conectado: faltam as variaveis ' + faltam.join(', ') +
      ' no Environment do Render. Segue o GUIA-YOUTUBE.md (projeto no Google Cloud + YouTube Data API v3 + OAuth) e cola os valores la — nunca no codigo nem no chat.');
  }
  let atalho = '';
  if (v.link) {
    try {
      const at = await garantirAtalho(v.link, v.produto, base, 'youtube');
      if (at && at.curto) atalho = at.curto;
    } catch (e) { }
  }
  const { titulo, descricao } = tituloDescricaoYoutube(v, atalho);
  const token = await tokenYoutube();
  const bytes = fs.readFileSync(v.arquivo);
  const meta = {
    snippet: {
      title: titulo,
      description: descricao,
      tags: ['ofertas', 'achados', 'promocao', 'kgachados', 'shorts'],
      categoryId: String(process.env.YT_CATEGORIA || '22').trim() || '22',
      defaultLanguage: 'pt-BR'
    },
    status: {
      privacyStatus: privacidadeYoutube(),
      selfDeclaredMadeForKids: false
    }
  };
  const inicio = await fetch('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status', {
    method: 'POST',
    headers: {
      'Authorization': 'Bearer ' + token,
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Type': 'video/mp4',
      'X-Upload-Content-Length': String(bytes.length)
    },
    body: JSON.stringify(meta)
  });
  if (!inicio.ok) {
    const d = await inicio.json().catch(() => ({}));
    throw new Error('YouTube recusou o inicio do upload (' + inicio.status + '): ' +
      ((d && d.error && d.error.message) || 'sem detalhe') +
      (inicio.status === 403 ? ' — pode ser quota diaria da API (padrao ~6 uploads/dia) ou API nao ativada no projeto.' : ''));
  }
  const urlUpload = inicio.headers.get('location');
  if (!urlUpload) throw new Error('YouTube nao devolveu a URL de upload.');
  const envio = await fetch(urlUpload, {
    method: 'PUT',
    headers: { 'Content-Type': 'video/mp4', 'Content-Length': String(bytes.length) },
    body: bytes
  });
  const d = await envio.json().catch(() => ({}));
  if (!envio.ok || !d.id) {
    throw new Error('Falha no envio do video (' + envio.status + '): ' +
      ((d && d.error && d.error.message) || 'sem detalhe'));
  }
  return { youtubeId: d.id, url: 'https://youtu.be/' + d.id, titulo, privacidade: privacidadeYoutube(), atalho };
}

app.post('/api/video/youtube', async (req, res) => {
  try {
    limparVideosVelhos();
    let v = req.body && req.body.videoId ? VIDEOS[req.body.videoId] : null;
    if (!v) {
      const gerado = await gerarVideoVertical(req.body || {});
      v = VIDEOS[gerado.id];
    }
    const r = await postarNoYoutube(v, 'https://' + req.get('host'));
    res.json({ ok: true, ...r });
  } catch (e) { res.json({ ok: false, text: e.message }); }
});

// ===== CACADOR DO DIA (radar IA nas categorias vencedoras) =====
// Honesto: a Magalu bloqueia leitura automatica das paginas de busca
// (testado em 2026-12-27: 403/parede de robo), e o link que rende comissao
// e o de afiliado do painel — entao o cacador sugere O QUE divulgar e o
// usuario cola o link de afiliado (1 passo manual, de proposito).
const CATEGORIAS_VENCEDORAS = ['notebook', 'geladeira', 'fogao 5 bocas', 'smartphone', 'ar-condicionado split inverter'];
app.post('/api/cacar', async (req, res) => {
  try {
    const chave = chaveGemini();
    if (!chave) return res.json({ ok: false, text: 'Chave ausente no Render!' });
    const categoria = CATEGORIAS_VENCEDORAS.indexOf(String(req.body.categoria || '')) !== -1
      ? req.body.categoria
      : CATEGORIAS_VENCEDORAS[new Date().getDate() % CATEGORIAS_VENCEDORAS.length];
    const tendencias = await pegarTendencias();
    const pista = tendencias.length ? ' Buscas em alta no Brasil agora: ' + tendencias.slice(0, 10).join(', ') + '.' : '';
    const pedido = 'Voce e consultor de afiliados no Brasil. Sugira 1 (um) produto concreto da categoria "' + categoria +
      '" para divulgar hoje na Magalu, pensando em ticket alto e procura forte.' + pista +
      ' Responda em UMA linha exatamente assim: Nome do produto | preco aproximado em reais | Magalu | motivo curto com menos de 8 palavras. Sem numeracao, sem texto extra.';
    const r = await pedirIA(chave, pedido);
    if (!r.ok) return res.json(r);
    const linha = String(r.text || '').split('\n').map(s => s.trim()).filter(Boolean)[0] || '';
    const p = linha.split('|').map(s => s.trim());
    res.json({
      ok: true, categoria,
      produto: p[0] || linha, preco: p[1] || '', loja: p[2] || 'Magalu', motivo: p[3] || '',
      aviso: 'Sugestao da IA com preco aproximado — confere o preco real e cola teu link de afiliado do painel antes de gerar o video.'
    });
  } catch (e) { res.json({ ok: false, text: 'Erro: ' + e.message }); }
});

// ===== AGENDAMENTO OPCIONAL (desligado por padrao) =====
// AUTO_POSTAR_HORA=9 (hora de Fortaleza) + AUTO_PRODUTO_JSON={"produto":...,
// "preco":...,"loja":"Magalu","link":"https://...","foto":"https://..."}
// Aviso: Render Free dorme sem acesso e o DivulgaAI fica fora do ping do
// UptimeRobot (750h/mes do workspace) — se estiver dormindo na hora, nao posta.
let ULTIMO_AUTO_DIA = '';
function ligarAgendamento() {
  const hora = parseInt(process.env.AUTO_POSTAR_HORA || '', 10);
  if (!isFinite(hora) || hora < 0 || hora > 23) return;
  console.log('Agendamento automatico ligado para as ' + hora + 'h (Fortaleza), se o servico estiver acordado.');
  setInterval(async () => {
    try {
      const agora = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Fortaleza' }));
      const dia = agora.toISOString().slice(0, 10);
      if (agora.getHours() !== hora || ULTIMO_AUTO_DIA === dia) return;
      ULTIMO_AUTO_DIA = dia;
      const dados = JSON.parse(process.env.AUTO_PRODUTO_JSON || '{}');
      if (!dados.produto || !dados.link) { console.log('AUTO: AUTO_PRODUTO_JSON sem produto/link, pulando.'); return; }
      const gerado = await gerarVideoVertical(dados);
      const base = (process.env.PUBLIC_BASE_URL || '').trim().replace(/\/+$/, '') || 'https://divulgaai-5.onrender.com';
      const r = await postarNoYoutube(VIDEOS[gerado.id], base);
      console.log('AUTO: postado no YouTube ' + r.url + ' (' + r.privacidade + ')');
    } catch (e) { console.log('AUTO: falhou — ' + e.message); }
  }, 10 * 60 * 1000);
}
ligarAgendamento();

app.listen(PORT, () => console.log('DivulgaAI v16.1 no ar — API ' + (API_TOKEN ? 'protegida por senha' : 'BLOQUEADA (defina API_TOKEN)') + '!'));
