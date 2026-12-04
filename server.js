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
      return res.json({ ok: false, text: 'Bati nas 3 portas e nenhuma abriu. Plano B: segure o dedo na foto no site e toque "Adicionar as Fotos"!' });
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

app.get('/api/trends', async (req, res) => {
  try {
    const termos = await pegarTendencias();
    if (termos.length === 0) {
      return res.json({ ok: false, text: 'O radar nao pegou nada agora. Plano B: abre https://www.mercadolivre.com.br/ofertas no navegador!' });
    }
    res.json({ ok: true, fonte: 'radar', termos: termos.slice(0, 30) });
  } catch (e) {
    res.json({ ok: false, text: 'Erro: ' + e.message });
  }
});

app.post('/api/radar', async (req, res) => {
  try {
    const chave = (process.env.GEMINI_API_KEY || '').trim();
    if (!chave) { return res.json({ ok: false, text: 'Chave ausente no Render!' }); }

    const tendencias = await pegarTendencias();
    const momento = tendencias.length
      ? ' As buscas em alta no Brasil agora incluem: ' + tendencias.join(', ') + '. Use isso como pista quando fizer sentido.'
      : ' ';

    const pedido = 'Voce e consultor de afiliados no Brasil, especialista em achar produtos que vendem forte.' + momento +
      ' Sugira 8 produtos concretos e bem especificos para divulgar hoje no Mercado Livre e na Magalu ' +
      '(pense em: fones, smartwatch, air fryer, caixa de som, cozinha, casa, fitness, tecnologia, moda infantil, brinquedos da epoca). ' +
      'Formato OBRIGATORIO: sem numeracao, cada produto em UMA linha exatamente assim: ' +
      'Nome do produto | preco aproximado em reais | loja sugerida | motivo curto com menos de 8 palavras. ' +
      'Nao invente marcas incertas, prefira generico e real (ex: Fone Bluetooth com cancelamento de ruido). ' +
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

    const descricaoTom = DESCRICAO_TOM[tom] || DESCRICAO_TOM.engracada;
    const descricaoModo = DESCRICAO_MODO[modo] || DESCRICAO_MODO.grupo;
    const pedido = 'Escreva em portugues brasileiro ' + descricaoModo + '. O tom deve ser ' + descricaoTom + '. Produto: ' + produto + '. Preco: ' + (preco || 'nao informado') + '. Loja: ' + (loja || 'Mercado Livre') + '. Termine com o link em uma linha propria: ' + link;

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
    res.json({ ok: false, text: 'O Google esta com a fila muito cheia agora. Tente de novo em alguns minutinhos!' });
  } catch (e) {
    res.json({ ok: false, text: 'Erro: ' + e.message });
  }
});

app.listen(PORT, () => console.log('DivulgaAI v10 - Radar completo no ar!'));
