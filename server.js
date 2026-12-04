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

const NAVEGADOR = { 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' };

app.post('/api/produto', async (req, res) => {
  try {
    let link = String(req.body.link || '').trim();
    if (!link) { return res.json({ ok: false, text: 'Cole um link!' }); }
    if (link.indexOf('http') !== 0) { link = 'https://' + link; }

    let id = null;
    try {
      const r = await fetch(link, { redirect: 'follow', headers: NAVEGADOR });
      const urlFinal = r.url || '';
      const m1 = urlFinal.match(/MLB-?(\d{4,})/i);
      if (m1) {
        id = m1[1];
      } else {
        const corpo = await r.text();
        const pedaco = corpo.substring(0, 300000);
        const m2 = pedaco.match(/MLB-?(\d{4,})/i);
        if (m2) { id = m2[1]; }
      }
    } catch (e) { }

    if (!id) {
      return res.json({ ok: false, text: 'Não achei produto do Mercado Livre nesse link. (Serve pra link de produto do ML, inclusive link de afiliado. Magalu ainda precisa de print!)' });
    }

    const rApi = await fetch('https://api.mercadolibre.com/items/MLB' + id, { headers: NAVEGADOR });
    const d = await rApi.json();

    if (!d || d.error || !d.title) {
      return res.json({ ok: false, text: 'O ML não me entregou esse produto agora. Tenta de novo!' });
    }

    let foto = '';
    if (d.thumbnail) { foto = String(d.thumbnail).replace('http://', 'https://'); }
    else if (d.pictures && d.pictures[0] && d.pictures[0].url) { foto = String(d.pictures[0].url).replace('http://', 'https://'); }

    let preco = '';
    if (d.price) {
      const valor = Number(d.price).toFixed(2).replace('.', ',');
      preco = d.currency_id === 'BRL' ? 'R$ ' + valor : valor;
    }

    res.json({ ok: true, titulo: d.title, preco: preco, foto: foto });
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
    if (!produto || !link) {
      return res.json({ ok: false, text: 'Preencha produto e link!' });
    }
    const chave = (process.env.GEMINI_API_KEY || '').trim();
    if (!chave) {
      return res.json({ ok: false, text: 'Chave ausente no Render!' });
    }
    const descricaoTom = DESCRICAO_TOM[tom] || DESCRICAO_TOM.engracada;
    const descricaoModo = DESCRICAO_MODO[modo] || DESCRICAO_MODO.grupo;
    const pedido = 'Escreva em portugues brasileiro ' + descricaoModo + '. O tom deve ser ' + descricaoTom + '. Produto: ' + produto + '. Preco: ' + (preco || 'nao informado') + '. Loja: ' + (loja || 'Mercado Livre') + '. Termine com o link em uma linha propria: ' + link;

    const modelos = ['gemini-2.5-flash', 'gemini-flash-latest', 'gemini-2.0-flash', 'gemini-2.5-flash-lite', 'gemini-2.0-flash-lite', 'gemini-flash-lite-latest'];

    for (let rodada = 1; rodada <= 2; rodada++) {
      let ficouLotado = false;
      for (const m of modelos) {
        const resultado = await chamarModelo(m, chave, pedido);
        if (resultado.ok) {
          return res.json({ ok: true, text: resultado.text });
        }
        if (resultado.lotado) { ficouLotado = true; }
      }
      if (rodada === 1 && ficouLotado) {
        await dormir(6000);
      }
    }
    res.json({ ok: false, text: 'O Google esta com a fila muito cheia agora. Tente de novo em alguns minutinhos!' });
  } catch (e) {
    res.json({ ok: false, text: 'Erro: ' + e.message });
  }
});

app.listen(PORT, () => console.log('DivulgaAI v7 com detector de produto no ar!'));
