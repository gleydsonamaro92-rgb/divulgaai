const express = require('express');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Porteiro demitido: entregamos a chave do jeito que estiver, e o GOOGLE é quem julga
function extrairChave() {
  return (process.env.GEMINI_API_KEY || '').trim();
}

app.get('/api/sys', (req, res) => {
  res.json({ ok: true, app: 'DivulgaAI' });
});

app.get('/api/env', (req, res) => {
  const bruta = process.env.GEMINI_API_KEY || '';
  const chave = bruta.trim();
  const formato = chave.startsWith('AIza') ? 'classico (AIza)' : (chave.startsWith('AQ.') ? 'NOVO (AQ.' : (chave ? 'desconhecido' : 'ausente'));
  res.json({
    chaveNoServidor: chave.length > 0,
    formatoDaChave: formato,
    tamanhoDaChave: chave.length,
    retratoRobo: chave ? (chave.slice(0, 6) + '...' + chave.slice(-4)) : 'vazio',
    temSujeiraNasBordas: chave !== bruta
  });
});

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

    const modelos = ['gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-flash-latest'];
    let ultimoErro = '';
    for (let i = 0; i < modelos.length; i++) {
      try {
        const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + modelos[i] + ':generateContent', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': chave },
          body: JSON.stringify({ contents: [{ parts: [{ text: pedido }] }] })
        });
        const d = await r.json();
        const texto = d && d.candidates && d.candidates[0] && d.candidates[0].content && d.candidates[0].content.parts && d.candidates[0].content.parts[0].text;
        if (texto) {
          return res.json({ ok: true, text: texto });
        }
        if (d && d.error && d.error.message) {
          ultimoErro = 'Google respondeu: ' + d.error.message;
        }
      } catch (e) {
        ultimoErro = 'Erro técnico: ' + e.message;
      }
    }
    res.json({ ok: false, text: 'Não consegui falar com a IA. ' + ultimoErro });
  } catch (e) {
    res.json({ ok: false, text: 'Erro: ' + e.message });
  }
});

app.listen(PORT, () => console.log('DivulgaAI aceitando formato novo de chave no ar!'));
