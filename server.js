const express = require('express');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

function extrairChave() {
  return (process.env.GEMINI_API_KEY || '').trim();
}

const dormir = (ms) => new Promise(r => setTimeout(r, ms));

app.get('/api/env', (req, res) => {
  const bruta = process.env.GEMINI_API_KEY || '';
  const chave = bruta.trim();
  res.json({
    chaveNoServidor: chave.length > 0,
    formatoDaChave: chave.startsWith('AQ.') ? 'NOVO (AQ.' : (chave.startsWith('AIza') ? 'classico (AIza)' : 'desconhecido'),
    tamanhoDaChave: chave.length,
    retratoRobo: chave ? (chave.slice(0, 6) + '...' + chave.slice(-4)) : 'vazio'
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
  return { ok: false, lotado: r.status === 429 || r.status === 503 || (d && d.error && d.error.message && d.error.message.indexOf('high demand') !== -1), msg: d && d.error ? d.error.message : 'sem texto' };
}

app.post('/api/ia', async (req, res) => {
  try {
    const produto = req.body.produto;
    const preco = req.body.preco;
    const loja = req.body.loja;
    const link = req.body.link;
    if (!produto || !link) {
      return res.json({ ok: false, text: 'Preencha produto e link!' });
    }
    const chave = extrairChave();
    if (!chave) {
      return res.json({ ok: false, text: 'Chave ausente no Render!' });
    }
    const pedido = 'Escreva uma mensagem curta e animada de divulgação de afiliado em português brasileiro, com emojis, máximo 4 linhas. Produto: ' + produto + '. Preço: ' + (preco || 'não informado') + '. Loja: ' + (loja || 'Mercado Livre') + '. Termine com o link em uma linha própria: ' + link;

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
    res.json({ ok: false, text: 'O Google está com a fila muito cheia agora (alta demanda temporária). Tente de novo em alguns minutinhos!' });
  } catch (e) {
    res.json({ ok: false, text: 'Erro: ' + e.message });
  }
});

app.listen(PORT, () => console.log('DivulgaAI v4 blindado anti-fila no ar!'));
