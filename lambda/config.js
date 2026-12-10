// Supabase das listas (os mesmos valores de js/config.js do app).
// O token é o "código da skill" que aparece no app, no botão do microfone.
// Cole o token aqui pela aba Code do console da Alexa; não envie para o GitHub.
module.exports = {
  supabaseUrl: process.env.SUPABASE_URL || 'https://fmcrrwkwgyuzttzzmytj.supabase.co',
  supabaseKey: process.env.SUPABASE_KEY || 'sb_publishable_9lFDAl1o8W6pFw130pR-VQ_LbthT9xy',
  token: process.env.LISTAS_TOKEN || 'COLE-AQUI-O-CODIGO-DO-APP'
};
