const express = require('express');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

app.get('/api/status', (req, res) => {
  res.json({ ok: true, app: 'DivulgaAI', fase: 3 });
});

app.post('/api/ia', async (req, res) => {
  try {
    const { produto, preco, loja, link } = req.body;
    if (!produto || !link) return res.json({ ok: false, text: 'Preencha produto e link!' });
    const chave = process.env.GEMINI_API_KEY;
    if (!chave) return res.json({ ok: false, text: 'Chave GEMINI_API_KEY ausente no Render (Passo 2!' });

    const pedido = 'Escreva uma mensagem curta e animada de divulgação de afiliado em português brasileiro, com emojis, máximo 4 linhas. Produto: ' + produto + '. Preço: ' + (preco || 'não informado') + '. Loja: ' + (loja || 'Mercado Livre') + '. Termine com este link em uma linha própria: ' + link;

    const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.6-flash:generateContent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': chave },
      body: JSON.stringify({ contents: [{ parts: [{ text: pedido }] }] })
    });
    const d = await r.json();
    const texto = d && d.candidates && d.candidates[0].content.parts[0].text;
    res.json({ ok: true, text: texto || 'IA não respondeu' });
  } catch (e) {
    res.json({ ok: false, text: 'Erro: ' + e.message });
  }
});

app.listen(PORT, () => {
  console.log('DivulgaAI rodando!');
});
