const express = require('express');
const path = require('path');
const zlib = require('zlib');

const app = express();
const PORT = process.env.PORT || 3000;

app.get('/', (req, res) => { res.sendFile(path.join(__dirname, 'public', 'divulgacao.html')); });
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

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
  if (!m) { m = html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i); }
  if (!m) { m = html.match(/<meta[^>]+name=["']twitter:image["'][^>]+content=["']([^"']+)["']/i); }
  return m ? m[1].replace(/&amp;/g, '&') : '';
}

function acharTituloNoHtml(html) {
  if (!html) return '';
  let m = html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i);
  if (!m) { m = html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:title["']/i); }
  return m ? m[1].replace(/&amp;/g, '&') : '';
}

function acharPrecoNoHtml(html) {
  if (!html) return '';
  let m = html.match(/itemprop=["']price["'][^>]*content=["']([0-9]+(?:\.[0-9]{1,2})?)["']/i);
  if (!m) { m = html.match(/content=["']([0-9]+(?:\.[0-9]{1,2})?)["'][^>]*itemprop=["']price["']/i); }
  if (!m) { m = html.match(/property=["']product:price:amount["'][^>]*content=["']([0-9]+(?:\.[0-9]{1,2})?)["']/i); }
  return m ? formatarPreco(m[1]) : '';
}

async function espiarPagina(link) {
  try {
    const r = await fetch(link, { redirect: 'follow', headers: CABECALHOS });
    const urlFinal = r.url || link;
    let html = '';
    try { html = (await r.text()).substring(0, 400000); } catch (e) { }
    return { urlFinal: urlFinal, html: html };
  } catch (e) { return { urlFinal: link, html: '' }; }
}

async function portaCatalogoML(id) {
  try {
    const r = await fetch('https://api.mercadolibre.com/products/' + id, { headers: CABECALHOS });
    const d = await r.json();
    if (!d || d.error) return null;
    const titulo = d.display_name || d.name || '';
    let preco = '';
    let foto = '';
    if (d.buy_box_winner && d.buy_box_winner.price) { preco = formatarPreco(d.buy_box_winner.price); }
    if (d.photos && d.photos[0] && d.photos[0].url) { foto = String(d.photos[0].url).replace('http://', 'https://'); }
    if (titulo || foto) return { titulo: titulo, preco: preco, foto: foto };
    return null;
  } catch (e) { return null; }
}

async function portaItemML(id) {
  try {
    const r = await fetch('https://api.mercadolibre.com/items/' + id, { headers: CABECALHOS });
    const d = await r.json();
    if (!d || d.error || !d.title) return null;
    let foto = '';
    if (d.secure_thumbnail) { foto = d.secure_thumbnail; }
    else if (d.thumbnail) { foto = String(d.thumbnail).replace('http://', 'https://'); }
    else if (d.pictures && d.pictures[0] && d.pictures[0].url) { foto = d.pictures[0].url; }
    return { titulo: d.title, preco: formatarPreco(d.price), foto: foto };
  } catch (e) { return null; }
}

app.post('/api/produto', async (req, res) => {
  try {
    let link = String(req.body.link || '').trim();
    if (!link) { return res.json({ ok: false, text: 'Cole um link!' }); }
    if (link.indexOf('http') !== 0) { link = 'https://' + link; }
    const pagina = await espiarPagina(link);
    let resultado = null;
    let mlb = null;
    const mUrl = pagina.urlFinal.match(/MLB-?(\d{4,})/i);
    if (mUrl) { mlb = mUrl; }
    else if (pagina.html) {
      const mHtml = pagina.html.substring(0, 250000).match(/MLB-?(\d{4,})/i);
      if (mHtml) { mlb = mHtml; }
    }
    if (mlb) {
      const id = 'MLB' + mlb[1];
      if (pagina.urlFinal.indexOf('/p/') !== -1) { resultado = await portaCatalogoML(id); }
      if (!resultado) { resultado = await portaItemML(id); }
      if (!resultado) { resultado = await portaCatalogoML(id); }
    }
    if (!resultado || !resultado.foto) {
      const foto = acharFotoNoHtml(pagina.html);
      if (foto) {
        const titulo = resultado && resultado.titulo ? resultado.titulo : acharTituloNoHtml(pagina.html);
        const preco = resultado && resultado.preco ? resultado.preco : acharPrecoNoHtml(pagina.html);
        resultado = { titulo: titulo, preco: preco, foto: foto };
      }
    }
    if (!resultado || !resultado.foto) {
      return res.json({ ok: false, text: 'Nao achei a foto dessa vez. Plano B: segure o dedo na foto no site e toque "Adicionar as Fotos"!' });
    }
    res.json({ ok: true, titulo: resultado.titulo || '', preco: resultado.preco || '', foto: resultado.foto });
  } catch (e) {
    res.json({ ok: false, text: 'Erro: ' + e.message });
  }
});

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
    const chave = (process.env.GEMINI_API_KEY || '').trim();
    if (!chave) { return res.json({ ok: false, text: 'Chave ausente no Render!' }); }
    const tendencias = await pegarTendencias();
    const momento = tendencias.length ? ' As buscas em alta no Brasil agora incluem: ' + tendencias.join(', ') + '. Use isso como pista quando fizer sentido.' : ' ';
    const pedido = 'Voce e consultor de afiliados no Brasil, especialista em achar produtos que vendem forte.' + momento +
      ' Sugira 8 produtos concretos e bem especificos para divulgar hoje no Mercado Livre e na Magalu. ' +
      'Formato OBRIGATORIO: sem numeracao, cada produto em UMA linha exatamente assim: ' +
      'Nome do produto | preco aproximado em reais | loja sugerida | motivo curto com menos de 8 palavras. ' +
      'Nao invente marcas incertas, prefira generico e real. ' +
      'No final, escreva a palavra DICA: e diga em uma frase qual produto divulgar primeiro hoje e por que.';
    const modelos = ['gemini-2.5-flash', 'gemini-flash-latest', 'gemini-2.0-flash', 'gemini-2.5-flash-lite', 'gemini-2.0-flash-lite', 'gemini-flash-lite-latest'];
    for (let rodada = 1; rodada <= 2; rodada++) {
      let ficouLotado = false;
      for (const m of modelos) {
        const resultado = await chamarModelo(m, chave, pedido);
        if (resultado.ok) { return res.json({ ok: true, text: resultado.text }); }
        if (resultado.lotado) { ficouLotado = true; }
      }
      if (rodada === 1 && ficouLotado) { await dormir(6000); }
    }
    res.json({ ok: false, text: 'O Google esta com a fila cheia agora. Tenta de novo em alguns minutinhos!' });
  } catch (e) {
    res.json({ ok: false, text: 'Erro: ' + e.message });
  }
});

// ===== ATALHOS RASTREADOS (cofre ou memoria) =====
let LINKS = {};
const ALFABETO = 'abcdefghjkmnpqrstuvwxyz23456789';

function novoId() {
  let s = '';
  for (let i = 0; i < 6; i++) { s += ALFABETO[Math.floor(Math.random() * ALFABETO.length)]; }
  return s;
}

app.post('/api/links', async (req, res) => {
  try {
    let destino = String(req.body.destino || '').trim();
    const nome = String(req.body.nome || '').trim() || 'Produto';
    if (!destino || destino.indexOf('http') !== 0) { return res.json({ ok: false, text: 'Cola um link de afiliado valido!' }); }
    const base = 'https://' + req.get('host');
    const hospedeiro = String(req.get('host') || '');
    if (destino.indexOf('/c/') !== -1 && destino.indexOf(hospedeiro) !== -1) {
      return res.json({ ok: false, text: 'Esse ja e atalho rastreado! Cola o link de AFILIADO direto.' });
    }
    if (temCofre()) {
      const ja = await redis(['HGET', 'mapa', destino]);
      if (ja && ja.result) { return res.json({ ok: true, curto: base + '/c/' + ja.result, id: ja.result }); }
    } else {
      for (const id in LINKS) { if (LINKS[id] && LINKS[id].destino === destino) { return res.json({ ok: true, curto: base + '/c/' + id, id: id }); } }
    }
    const id = novoId();
    if (temCofre()) {
      await redis(['HSET', 'mapa', destino, id]);
      await redis(['SET', 'l:c:' + id, destino]);
      await redis(['SET', 'l:n:' + id, nome]);
      await redis(['SET', 'l:k:' + id, '0']);
    } else {
      LINKS[id] = { nome: nome, destino: destino, cliques: 0, criado: Date.now() };
    }
    res.json({ ok: true, curto: base + '/c/' + id, id: id });
  } catch (e) {
    res.json({ ok: false, text: 'Erro: ' + e.message });
  }
});

app.get('/c/:id', async (req, res) => {
  try {
    const id = req.params.id;
    if (temCofre()) {
      const alvo = await redis(['GET', 'l:c:' + id]);
      if (!alvo || !alvo.result) { return res.status(404).send('Link nao encontrado.'); }
      try { await redis(['INCR', 'l:k:' + id]); } catch (e2) { }
      return res.redirect(302, alvo.result);
    }
    const l = LINKS[id];
    if (l) { l.cliques++; return res.redirect(302, l.destino); }
    res.status(404).send('Link nao encontrado.');
  } catch (e) {
    res.status(500).send('Erro.');
  }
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
        mapa[id] = { nome: (n && n.result) || 'Produto', destino: (d && d.result) || '', cliques: Number((c && c.result) || 0) };
      }
      return res.json({ ok: true, links: mapa });
    }
    res.json({ ok: true, links: LINKS });
  } catch (e) {
    res.json({ ok: false, text: 'Erro: ' + e.message });
  }
});

// Procura se um link de afiliado JA tem atalho criado
async function acharAtalho(destino, base) {
  try {
    if (temCofre()) {
      const r = await redis(['HGET', 'mapa', destino]);
      if (r && r.result) { return base + '/c/' + r.result; }
    } else {
      for (const id in LINKS) { if (LINKS[id] && LINKS[id].destino === destino) { return base + '/c/' + id; } }
    }
  } catch (e) { }
  return null;
}

// ===== ICONE DO APP (foguete desenhado pelo servidor!) =====
function crc32tabela() {
  const t = [];
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) { c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1); }
    t[n] = c >>> 0;
  }
  return t;
}
const T32 = crc32tabela();

function crc32buf(b) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < b.length; i++) { c = T32[(c ^ b[i]) & 0xFF] ^ (c >>> 8); }
  return (c ^ 0xFFFFFFFF) >>> 0;
}

function chunkPng(tipo, dados) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(dados.length, 0);
  const td = Buffer.concat([Buffer.from(tipo, 'ascii'), dados]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32buf(td), 0);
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
  const temNeg = (d1 < 0) || (d2 < 0) || (d3 < 0);
  const temPos = (d1 > 0) || (d2 > 0) || (d3 > 0);
  return !(temNeg && temPos);
}

function noCorpo(x, y) {
  const cx = 90, topo = 46, r = 13, base = 104;
  if (x < cx - r || x > cx + r || y < topo - r || y > base) return false;
  if (y < topo + r) { return Math.hypot(x - cx, y - (topo + r)) <= r; }
  return true;
}

function corPixel(x, y) {
  let cor = misturar([123, 47, 247], [241, 7, 163], (x + y) / 360);
  const d = Math.hypot(x - 24, y - 24) / 110;
  if (d < 1) { cor = misturar(cor, [255, 255, 255], (1 - d) * 0.28); }
  if (noTri(x, y, [83, 102], [97, 102], [90, 136])) { cor = [255, 140, 60]; }
  if (noTri(x, y, [86, 102], [94, 102], [90, 126])) { cor = [255, 214, 84]; }
  if (noTri(x, y, [77, 92], [57, 124], [77, 114])) { cor = [255, 255, 255]; }
  if (noTri(x, y, [103, 92], [123, 124], [103, 114])) { cor = [255, 255, 255]; }
  if (noCorpo(x, y)) { cor = [255, 255, 255]; }
  if (Math.hypot(x - 90, y - 70) <= 9) { cor = [48, 43, 98]; }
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
      for (let sy = 0; sy < S; sy++) {
        for (let sx = 0; sx < S; sx++) {
          const c = corPixel(i + (sx + 0.5) / S, j + (sy + 0.5) / S);
          r += c[0]; g += c[1]; b += c[2];
        }
      }
      raw[p++] = Math.round(r / (S * S));
      raw[p++] = Math.round(g / (S * S));
      raw[p++] = Math.round(b / (S * S));
      raw[p++] = 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(W, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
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

// ===== CHECAR O COFRE =====
app.get('/api/cofre', async (req, res) => {
  if (!temCofre()) { return res.json({ ok: false, text: 'Cofre OFF - funciona do mesmo jeito, mas os cliques zeram quando o Render dorme.' }); }
  try {
    await redis(['SET', 'ping', 'ok']);
    const r = await redis(['GET', 'ping']);
    if (r && r.result === 'ok') { return res.json({ ok: true, text: 'Cofre Upstash funcionando perfeitamente!' }); }
    res.json({ ok: false, text: 'Cofre respondeu estranho: ' + JSON.stringify(r).substring(0, 100) });
  } catch (e) {
    res.json({ ok: false, text: 'Erro ao falar com o cofre: ' + e.message });
  }
});

app.get('/api/env', (req, res) => {
  const chave = (process.env.GEMINI_API_KEY || '').trim();
  res.json({
    chaveNoServidor: chave.length > 0,
    formatoDaChave: chave.startsWith('AQ.') ? 'NOVO (AQ.' : (chave.startsWith('AIza') ? 'classico (AIza)' : 'desconhecido'),
    tamanhoDaChave: chave.length
  });
});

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
  return { ok: false, lotado: lotado, msg: d && d.error ? d.error.message : 'sem texto' };
}

app.post('/api/ia', async (req, res) => {
  try {
    const produto = req.body.produto;
    const preco = req.body.preco;
    const loja = req.body.loja;
    const link = req.body.link;
    const tom = req.body.tom || 'engracada';
    const modo = req.body.modo || 'grupo';
    if (!produto || !link) { return res.json({ ok: false, text: 'Preencha produto e link!' }); }
    const chave = (process.env.GEMINI_API_KEY || '').trim();
    if (!chave) { return res.json({ ok: false, text: 'Chave ausente no Render!' }); }

    // MAGICA v12: se o link ja tem atalho rastreado, troca sozinho!
    let linkFinal = link;
    try {
      const base = 'https://' + req.get('host');
      const at = await acharAtalho(link, base);
      if (at) { linkFinal = at; }
    } catch (e) { }

    const descricaoTom = DESCRICAO_TOM[tom] || DESCRICAO_TOM.engracada;
    const descricaoModo = DESCRICAO_MODO[modo] || DESCRICAO_MODO.grupo;
    const pedido = 'Escreva em portugues brasileiro ' + descricaoModo + '. O tom deve ser ' + descricaoTom + '. Produto: ' + produto + '. Preco: ' + (preco || 'nao informado') + '. Loja: ' + (loja || 'Mercado Livre') + '. Termine com o link em uma linha propria: ' + linkFinal;
    const modelos = ['gemini-2.5-flash', 'gemini-flash-latest', 'gemini-2.0-flash', 'gemini-2.5-flash-lite', 'gemini-2.0-flash-lite', 'gemini-flash-lite-latest'];
    for (let rodada = 1; rodada <= 2; rodada++) {
      let ficouLotado = false;
      for (const m of modelos) {
        const resultado = await chamarModelo(m, chave, pedido);
        if (resultado.ok) {
          return res.json({ ok: true, text: resultado.text, linkUsado: linkFinal, rastreado: linkFinal !== link });
        }
        if (resultado.lotado) { ficouLotado = true; }
      }
      if (rodada === 1 && ficouLotado) { await dormir(6000); }
    }
    res.json({ ok: false, text: 'O Google esta com a fila muito cheia agora. Tente de novo em alguns minutinhos!' });
  } catch (e) {
    res.json({ ok: false, text: 'Erro: ' + e.message });
  }
});
// ===== v13: pedido genérico pra IA (reaproveita o que já existe) =====
async function pedirIA(chave, pedido) {
  const modelos = ['gemini-2.5-flash', 'gemini-flash-latest', 'gemini-2.0-flash', 'gemini-2.5-flash-lite', 'gemini-2.0-flash-lite', 'gemini-flash-lite-latest'];
  for (let rodada = 1; rodada <= 2; rodada++) {
    let lotado = false;
    for (const m of modelos) {
      const r = await chamarModelo(m, chave, pedido);
      if (r.ok) { return { ok: true, text: r.text }; }
      if (r.lotado) { lotado = true; }
    }
    if (rodada === 1 && lotado) { await dormir(6000); }
  }
  return { ok: false, text: 'O Google esta com a fila cheia agora. Tenta de novo em alguns minutinhos!' };
}

// ===== v13: vitrine do dia (pra status/stories do fim do pacote) =====
app.post('/api/vitrine', async (req, res) => {
  try {
    const nomes = (Array.isArray(req.body.nomes) ? req.body.nomes : []).map(n => String(n || '').trim()).filter(Boolean).slice(0, 3);
    if (!nomes.length) { return res.json({ ok: false, text: 'Sem produtos pra vitrine!' }); }
    const chave = (process.env.GEMINI_API_KEY || '').trim();
    if (!chave) { return res.json({ ok: false, text: 'Chave ausente no Render!' }); }
    const pedido = 'Voce escreve posts pra uma loja de achados no WhatsApp. Escreva em portugues brasileiro uma mensagem curta, de no maximo 8 linhas, para status/stories do WhatsApp, animada e com emojis, apresentando os produtos do dia: ' + nomes.join('; ') + '. Nao invente precos. Termine convidando a pessoa a mandar mensagem pra receber os links.';
    const r = await pedirIA(chave, pedido);
    return res.json(r);
  } catch (e) {
    res.json({ ok: false, text: 'Erro: ' + e.message });
  }
});
app.listen(PORT, () => console.log('DivulgaAI v12 - troca automatica de atalho no ar!'));
