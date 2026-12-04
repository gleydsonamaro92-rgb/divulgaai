const express = require('express');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

function limparChave(bruta) {
  let t = (bruta || '').trim();
  const perfeita = t.match(/AIza[A-Za-z0-9_-]{35}/);
  if (perfeita) return perfeita[0];
  while (t.indexOf('GEMINI_API_KEY') === 0) {
    t = t.slice('GEMINI_API_KEY'.length).trim();
  }
  t = t.replace(/[^A-Za-z0-9_-]/g, '');
  const achada = t.match(/AIza[A-Za-z0-9_-]{35}/);
  if (achada) return achada[0];
  const i = t.indexOf('AIza');
  if (i >= 0) return t.slice(i, i + 39);
  return t;
}

app.get('/api/env', (req, res) => {
  const bruta = (process.env.GEMINI_API_KEY || '').trim();
  const limpa = limparChave(bruta);
  const parecidas = Object.keys(process.env).filter(n => /GEMINI|KEY|CHAVE/i.test(n));
  res.json({
    chaveNoServidor: bruta.length > 0,
    tamanhoBruto: bruta.length,
    tamanhoLimpo: limpa.length,
    comecaComAIza: limpa.indexOf('AIza') === 0,
    nomeGeminiColado: bruta.indexOf('GEMINI_API_KEY') === 0,


---

⚠️ **A resposta atingiu o limite de tamanho e parou aqui.** Envie **"continue"** que eu sigo exatamente de onde parei.
