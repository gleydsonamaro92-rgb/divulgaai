const express = require('express');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// LIMPADOR TURBO: apaga TODO caractere estranho (espaço, enter, :, =, aspas...) e extrai só a chave
function limparChave(bruta) {
  let t = (bruta || '');
  t = t.replace(/[^A-Za-z0-9_-]/g, '');
  const achada = t.match(/AIza[A-Za-z0-9_-]{35}/);
  return achada ? achada[0] : t;
}

app.get('/api/env', (req, res) => {
  const bruta = (process.env.GEMINI_API_KEY || '').trim();
  const limpa = limparChave(bruta);
  res.json({
    tamanhoDoValorColado: bruta.length,
    comecaComAIza: bruta.startsWith('AIza'),
    comecaComGEMINI: bruta.startsWith('GEMINI'),
    temAIzaEmAlgumLugar: bruta.indexOf('AIza') !== -1,
    temEspacoOuQuebraNoMeio: /\s/.test(bruta),
    temDoisPontosOuIgual: bruta.indexOf(':') !== -1 || bruta.indexOf('=') !== -1,
    chavePronta: limpa.startsWith('AIza') && limpa.length === 39,
    variaveisExistentesComKEY: Object.keys(process.env).filter(k => k.toUpperCase().includes('KEY'))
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
    const chave = limparChave(process.env.GEMINI_API_KEY || '');
    if (!chave.startsWith('AIza')) {
      return res.json({ ok: false, text: 'O valor colado no Render não contém uma chave completa (que começa com AIza). Recole direto do AI Studio com o botãozinho de copiar!' });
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

app.listen(PORT, () => console.log('DivulgaAI com Limpador Turbo no ar!'));
