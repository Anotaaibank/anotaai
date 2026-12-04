# Acesso exclusivo da Minha Frota na infraestrutura paga existente

## Resultado e fronteira

A Minha Frota pode verificar uma credencial exclusiva em uma nova Edge Function do projeto pago, sem criar um usuario no Supabase Auth e sem depender de cadastro no site que usa esse projeto. O e-mail e o titular autorizados sao fixados no servidor do Anotai. Nenhum token do site concede acesso a frota, e a sessao da frota nao concede sessao no site nem no restante do Anotai.

Os veiculos, donos, custos e locacoes continuam no volume persistente existente em /data/minha-frota. O identificador ORIGINAL do titular e preservado. Nenhum banco real e importado, substituido ou enviado ao projeto pago. O codigo fica no Anotai, nunca no repositorio Tocto, Experiencia ou Logos.

No projeto pago, a unica adicao e a funcao minha-frota-private-auth e o segredo especifico MINHA_FROTA_PRIVATE_AUTH. O codigo nao usa Auth, banco, RPC, Storage, chave mestra ou service_role. Nao muda gatilhos, politicas RLS, clientes, papeis ou permissoes existentes. Supabase Auth e compartilhado por projeto; por isso cadastrar um usuario Auth comum nao oferece esta fronteira entre os sites.

O isolamento e logico: administradores e segredos de Edge Functions pertencem ao mesmo projeto pago; consumo, disponibilidade e administracao permanecem compartilhados. Nao cria isolamento fisico nem uma segunda franquia. Nao cria projeto adicional, assinatura ou alteracao de limite de gastos. Conferir as cotas existentes antes da ativacao.

## Protocolo e seguranca

O navegador envia e-mail e senha por HTTPS apenas para /minha-frota/api/session. O servidor limita o conjunto de tentativas de login privado a 10 em 10 minutos, valida a origem e chama exclusivamente a funcao configurada, sem seguir redirecionamentos. Outra conta ou e-mail nao sao encaminhados ao destino.

A funcao exige uma chave aleatoria de 256 bits propria da ponte. Sem essa chave, inclusive com JWT de cliente ou administrador do site, responde 403. A funcao verifica um hash PBKDF2-HMAC-SHA256 com 600000 iteracoes e sal aleatorio de 128 bits; senha em texto nao e salva. O segredo nunca vai para o navegador, GitHub ou imagem. A funcao nao permite CORS nem registra senha, hash ou chave. Limita o corpo a 2048 bytes. Somente verify e status existem.

A nova funcao usa verify_jwt=false porque faz sua propria autenticacao por chave privada e senha; nao desativa nem altera a autenticacao de nenhuma funcao existente. Nao instalar essa configuracao sobre o config.toml do Tocto. A chave da ponte nao e uma chave Supabase e nao concede acesso a seus dados.

A sessao e opaca, aleatoria, armazenada pelo hash na tabela fleet_private_sessions do SQLite do Anotai. Expira em 24 horas. Cookie anota-ai-fleet-session: HttpOnly, Secure, SameSite Strict, caminho /minha-frota. A cada leitura, status confirma que a credencial privada continua configurada; mudanca da senha invalida a versao anterior. Falha ou restricao do provedor nao remove protecoes nem usa o login antigo como alternativa. Logout exclui somente a sessao solicitada, sem chamadas ao Auth do site.

## Preparacao da senha pelo titular

O titular executa scripts/create-fleet-private-auth.ps1 no PowerShell, passando ProjectRef, OriginalOwnerId e Email, ja conferidos. A senha exclusiva tem de 4 a 12 caracteres, conforme solicitado pelo titular. Ele digita e confirma essa senha em prompt oculto no proprio computador; nunca no chat. O script nao redefine a senha de nenhum sistema. Nao executar com senha de exemplo em producao.

O script prepara dois arquivos ignorados dentro de .data: fleet-private-auth.supabase.json e fleet-private-auth.server.env. Eles contem segredos e nao devem ser publicados. Recusa sobrescrever arquivos existentes. O primeiro fornece o valor JSON do segredo MINHA_FROTA_PRIVATE_AUTH no projeto pago; o segundo fornece as quatro variaveis do servidor Anotai. Nenhum segredo e mostrado pelo script.

## Publicacao e ativacao

1. Publicar o codigo do Anotai via repositorio Anotaaibank/anotaai, preservando somente o servico icom/anotei e o volume persistente atual.
2. Revisar a nova funcao e o segredo com o titular antes da acao de criar acesso na interface. Publicar apenas fleet-auth-edge/index.ts e handler.ts como minha-frota-private-auth no projeto pago conferido. Nao substituir funcao existente com o mesmo nome sem investigar. Nenhuma migracao SQL e necessaria.
3. O titular prepara a senha. Configurar somente MINHA_FROTA_PRIVATE_AUTH e as variaveis abaixo. Nao solicitar senha no chat. Nao copiar service_role ou credenciais de terceiros.
4. ANOTA_FLEET_AUTH_URL: origem HTTPS do projeto pago; ANOTA_FLEET_BRIDGE_SECRET: chave da ponte; ANOTA_FLEET_LOGIN_EMAIL: e-mail exclusivo; ANOTA_FLEET_DATA_OWNER_ID: titular ORIGINAL, ja permitido em ANOTA_MANAGER_USER_IDS. Remover variaveis da preparacao antiga ANOTA_FLEET_AUTH_KEY e ANOTA_FLEET_AUTH_USER_ID, se presentes. Configuracao parcial ou antiga falha fechada.
5. Com todas as variaveis ausentes, o comportamento atual permanece. So ativa quando o destino e o segredo estiverem prontos. Nao abrir cadastro publico, adicionar permissoes ou alterar a senha antiga.
6. Validar a funcao implantada e o login REAL, feito pelo titular no navegador. Conferir veiculos existentes, recusa de outra conta, logout e persistencia apos reiniciar. Testes sinteticos e cadastro ativo nao substituem esse teste.

Antes da ativacao, o site continua sujeito ao bloqueio do provedor antigo; a implementacao preparada nao significa que o login ja foi recuperado. O teste real depende de publicacao, configuracao privada e entrada manual da senha pelo titular.
