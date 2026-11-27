# Luma com IA (opcional)

O sistema já traz a Luma funcionando sozinha (regras sobre os dados da frota). Para conversa livre com IA:

1. Crie uma chave em https://aistudio.google.com/apikey (use uma chave própria deste sistema, sem relação com a do portal de NCs).
2. No Google Apps Script do sistema, adicione o arquivo `Luma.gs` (cole o conteúdo).
3. Em Configurações do projeto > Propriedades do script, crie `GEMINI_API_KEY` (a chave) e `LUMA_TOKEN` (um texto secreto qualquer).
4. Implantar > Nova implantação > App da Web: executar como "Eu", acesso "Qualquer pessoa". Copie a URL `/exec`.
5. No sistema: Configurações > Luma. Cole a URL e o código de acesso, salve e clique em "Testar conexão".

Observações
- A chave nunca fica no site nem no GitHub.
- Com a IA ligada, a cada pergunta o sistema envia ao Gemini um resumo dos dados da frota (placas, nomes, prazos, valores). Desligue a opção para voltar ao modo local.
- O código de acesso fica no navegador de quem usa; serve para evitar uso acidental, não substitui login.
