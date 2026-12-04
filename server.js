const express = require('express');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'divulgacao.html'));
});

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const dormir = (ms) => new Promise(r => setTimeout(r, ms));

const NAVEGADOR = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
const CABECALHOS = { 'User-Agent': NAVEGADOR, 'Accept-Language': 'pt-BR,pt;q=0.9' };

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
    return { urlFinal: urlFinal, html: html };
  } catch (e) {
    return { urlFinal: link, html: '' };
  }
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
    if (titulo || foto) { return { titulo: titulo, preco: preco, foto: foto }; }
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
    if (!link) { return res.json({ ok: false, text: 'Cole um link!'

---

⚠️ **A resposta atingiu o limite de tamanho e parou aqui.** Envie **"continue"** que eu sigo exatamente de onde parei.
