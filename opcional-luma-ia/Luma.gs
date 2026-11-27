/**
 * Luma — assistente da frota (IA opcional)
 * A chave do Gemini fica SÓ aqui, nas "Propriedades do script". Nunca vai para o site.
 *
 * Propriedades do script (Configurações do projeto > Propriedades do script):
 *   GEMINI_API_KEY  (obrigatória)  chave criada em https://aistudio.google.com/apikey
 *   LUMA_TOKEN      (recomendada)  código de acesso; o mesmo texto vai no campo "Código de acesso" do sistema
 *   GEMINI_MODEL    (opcional)     padrão: gemini-2.5-flash
 *
 * Implantar: Implantar > Nova implantação > App da Web > Executar como "Eu" > Acesso "Qualquer pessoa".
 * Copie a URL que termina em /exec para Configurações > Luma do sistema.
 */
function doPost(e) {
  try {
    var p = PropertiesService.getScriptProperties();
    var key = p.getProperty('GEMINI_API_KEY');
    if (!key) return saida_({ erro: 'GEMINI_API_KEY não configurada no script.' });
    var req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    var tokenOk = p.getProperty('LUMA_TOKEN');
    if (tokenOk && req.token !== tokenOk) return saida_({ erro: 'Código de acesso inválido.' });
    var pergunta = String(req.pergunta || '').slice(0, 400);
    if (!pergunta) return saida_({ erro: 'Pergunta vazia.' });

    // limite simples: 20 perguntas por minuto no total
    var cache = CacheService.getScriptCache(), n = Number(cache.get('luma_n') || 0);
    if (n >= 20) return saida_({ erro: 'Muitas perguntas seguidas. Tente em instantes.' });
    cache.put('luma_n', String(n + 1), 60);

    var contexto = JSON.stringify(req.contexto || {}).slice(0, 24000);
    var sistema = 'Você é a Luma, assistente de gestão de frota da Unigás (aquecimento a gás). ' +
      'Responda em português do Brasil, de forma curta, objetiva e profissional, sem emojis. ' +
      'Use SOMENTE os dados do contexto JSON; se a resposta não estiver nele, diga que não encontrou. ' +
      'Datas no formato dd/mm/aaaa e valores em reais. Use listas curtas quando ajudar. Não invente placas, nomes ou valores.';
    var modelo = p.getProperty('GEMINI_MODEL') || 'gemini-2.5-flash';
    var resp = UrlFetchApp.fetch('https://generativelanguage.googleapis.com/v1beta/models/' + modelo + ':generateContent', {
      method: 'post', contentType: 'application/json', muteHttpExceptions: true,
      headers: { 'x-goog-api-key': key },
      payload: JSON.stringify({
        systemInstruction: { parts: [{ text: sistema }] },
        contents: [{ role: 'user', parts: [{ text: 'Contexto (JSON):\n' + contexto + '\n\nPergunta: ' + pergunta }] }],
        generationConfig: { temperature: 0.3, maxOutputTokens: 700 }
      })
    });
    var j = JSON.parse(resp.getContentText());
    if (resp.getResponseCode() !== 200) return saida_({ erro: 'Gemini: ' + ((j.error && j.error.message) || resp.getResponseCode()) });
    var t = j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts;
    return saida_({ resposta: t ? t.map(function (x) { return x.text || ''; }).join('').trim() : '' });
  } catch (err) {
    return saida_({ erro: String(err).slice(0, 200) });
  }
}
function doGet() { return saida_({ ok: true, servico: 'Luma' }); }
function saida_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
