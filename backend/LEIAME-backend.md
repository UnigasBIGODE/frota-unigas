# Backend da Gestão de Frota (Planilha Google + Drive + login)

Projeto Apps Script **só da frota**. Não tem relação com o Portal NC. A Luma (assistente com IA) é uma ação deste mesmo projeto.

## O que ele faz
- **Login e perfis:** usuários na aba `DB_Usuarios` (senha com sal e hash, nunca em texto), sessão de 12 h, bloqueio de 15 min após 5 senhas erradas, troca obrigatória da senha provisória.
- **Perfis:** Administrador (tudo, usuários, configurações), Gestor (cadastros e operação), Operador (uso, checklists, ocorrências), Consulta (somente leitura).
- **Filiais por usuário:** o servidor só entrega e só aceita registros das filiais liberadas para aquele usuário.
- **Dados:** uma aba por assunto (`DB_Veiculos`, `DB_Condutores`, `DB_Documentos`, `DB_Multas`, `DB_Checklists`, `DB_Manutencoes`, `DB_Ocorrencias`, `DB_Uso_Frota`, `DB_Alertas`, `DB_Arquivos`, `DB_Config`). Cada linha tem a coluna `json` (não edite) e colunas legíveis ao lado.
- **Documentos e fotos:** pasta "Frota Unigás - Documentos" no Drive (subpastas Imagens e Documentos). O sistema entrega o arquivo ao usuário logado sem exigir acesso ao Drive.
- **Auditoria:** aba `DB_Auditoria` com logins, falhas, bloqueios, alterações de usuários e gravações.

## Passo a passo

### 1. Planilha e projeto
1. Em sheets.google.com crie uma planilha chamada **Frota Unigás - Banco** (use uma conta da empresa).
2. **Extensões > Apps Script**. Apague o código de exemplo e cole o conteúdo de `Banco.gs`.
3. Engrenagem **Configurações do projeto > Mostrar "appsscript.json"** e substitua o conteúdo pelo arquivo `appsscript.json` desta pasta.

### 2. Primeiro administrador
Em **Configurações do projeto > Propriedades do script** crie:
- `ADMIN_EMAIL` = seu e-mail (será o login).
- `ADMIN_SENHA` = uma senha provisória (8+ caracteres, com letras e números).
- `DRIVE_FOLDER_ID` = (opcional) ID de uma pasta do Drive já existente. Se vazio, o script cria a pasta.

### 3. Instalar
1. No editor escolha a função `instalar` e clique em **Executar**. Autorize (Planilhas e Drive). Se aparecer "app não verificado": **Avançado > Acessar (não seguro)**; é o seu próprio script.
2. Confira as abas `DB_...` criadas. **Apague a propriedade `ADMIN_SENHA`** depois.

### 4. Implantar
1. **Implantar > Nova implantação > App da Web**. Executar como: **Eu**. Quem pode acessar: **Qualquer pessoa** (o login é feito pelo próprio sistema).
2. Copie a URL que termina em `/exec`.
3. Ao mudar o código depois, use **Implantar > Gerenciar implantações > editar > Nova versão** (assim a URL não muda).

### 5. Site no GitHub Pages
1. Crie um repositório e envie o conteúdo desta pasta (ou só `site/` e `.github/`).
2. **Settings > Pages > Source: GitHub Actions**. O fluxo `.github/workflows/pages.yml` publica a pasta `site/` a cada push na `main`.
3. Opcional: em `site/index.html`, procure `API_URL_PADRAO` e cole a URL `/exec` para ninguém precisar digitar.

### 6. Primeiro acesso
1. Abra o site, **Configurar servidor**, cole a URL `/exec`.
2. Entre com `ADMIN_EMAIL` e a senha provisória. O sistema pede a nova senha.
3. Banco vazio: escolha **Começar vazio** (dados reais) ou **Enviar dados de exemplo**.
4. Em **Usuários e acesso** crie as pessoas: perfil, filiais e senha provisória (mostrada uma vez; repasse por canal seguro). Na primeira entrada cada pessoa troca a senha.

## Segurança: o que está e o que não está coberto
- Permissões e filiais são aplicadas **no servidor**. Esconder botões no site é só conveniência.
- Senhas: sal individual + SHA-256 repetido 400 vezes. O Apps Script não tem bcrypt; use senhas longas.
- Não há segundo fator, nem recuperação de senha por e-mail: quem esquece pede ao administrador para redefinir.
- O bloqueio por tentativas é por conta, não por IP (o Apps Script não informa o IP).
- A aba `DB_Arquivos` é legível por todos os usuários logados; quem conhece o ID de um arquivo de outra filial consegue baixá-lo. Se isso for problema, mantenha filiais sensíveis em planilhas separadas.
- Quem tem acesso de edição à planilha ou ao projeto Apps Script contorna tudo: restrinja esses acessos a poucas pessoas.
- A gravação substitui a aba inteira com checagem de versão. Duas pessoas editando a mesma aba ao mesmo tempo: a segunda recebe aviso e a tela recarrega. Para usuários com filial limitada, registros de outras filiais são preservados.
- Fechar a página durante o envio de um arquivo perde esse envio (o navegador avisa).
- Os **e-mails de alerta** diários ainda não foram portados para este backend.
- Não edite as abas `DB_...` à mão com o sistema em uso. Backup: **Arquivo > Histórico de versões** da planilha.


## Luma com IA (opcional, no mesmo projeto)

A Luma já responde sozinha, por regras. Para ela conversar com IA:

1. Crie uma chave em https://aistudio.google.com/apikey (use uma chave nova; nunca cole a chave no site, no GitHub nem em conversa).
2. No Apps Script: Configurações do projeto → Propriedades do script → adicione `GEMINI_API_KEY` com a chave. (Opcional: `GEMINI_MODEL`, padrão `gemini-3.8-flash`.)
3. No arquivo `appsscript.json` (Configurações do projeto → marque "Mostrar arquivo de manifesto appsscript.json"), confira se a lista `oauthScopes` inclui `https://www.googleapis.com/auth/script.external_request`; sem ele a IA dá erro de permissão. Depois, no editor, escolha a função `instalar`, clique em Executar e **autorize** as novas permissões.
4. Como o código mudou, publique uma nova versão: Implantar → Gerenciar implantações → lápis → Versão: **Nova versão** → Implantar. A URL `/exec` continua a mesma.
5. No sistema: Configurações → Luma → "Verificar IA no servidor".

Só usuários logados podem usar a IA (limite de 12 perguntas por minuto por usuário). Cada pergunta envia ao Gemini um resumo dos dados da frota; a auditoria registra apenas que houve uma pergunta, sem o texto. Sem `GEMINI_API_KEY`, a Luma continua funcionando no modo local.


## Como os arquivos ficam organizados no Drive

Dentro da pasta "Frota Unigás - Documentos" (ou da pasta indicada em `DRIVE_FOLDER_ID`):

- `Veículos / PLACA / Checklists, Multas, Manutenções, Ocorrências ou Documentos`
- `Colaboradores / Nome do condutor / Documentos` (CNH, cursos e outros documentos do condutor)

Cada arquivo recebe uma descrição com a placa ou o colaborador e quem enviou. Arquivos enviados antes desta versão continuam nas pastas antigas "Documentos" e "Imagens". Os links já gravados na planilha seguem funcionando.
