# Ativação exclusiva da Minha Frota

A Minha Frota usa uma credencial própria no projeto pago existente, sem usuário no Supabase Auth e sem conta no site Hoje Tocto. E-mail e titular original são fixados no servidor do Anotaí. A sessão da frota não concede acesso ao site ou ao restante do Anotaí. Não se alteram usuários, perfis, clientes, papéis, tabelas, gatilhos ou políticas existentes do Hoje Tocto.

No modo paid os carros, proprietários, movimentos e configurações são persistidos no Supabase pago em minha_frota_private.fleet. Cada alteração é salva com controle de revisão. A sessão e o aplicativo web continuam no Anotaí. O banco SQLite original é preservado como cópia da transferência.

## Armazenamento privado no projeto pago

A migração em fleet-auth-edge/supabase/migrations é aplicada APENAS ao projeto pago identificado, nunca ao banco do Anotaí. Cria o esquema não exposto minha_frota_private e uma tabela credential com uma única linha: e-mail, hash PBKDF2 salgado e data. RLS ativada, sem políticas para usuários. PUBLIC, anon e authenticated não têm acesso.

Duas funções públicas SECURITY INVOKER com search_path vazio permitem apenas leitura e inserção inicial. EXECUTE é revogado de PUBLIC, anon e authenticated na mesma transação. Apenas service_role pode chamá-las, com SELECT e INSERT no objeto novo. Não há UPDATE, DELETE, substituição de senha ou redefinição. A inserção de id=1 ON CONFLICT DO NOTHING garante criação única, inclusive com concorrência.

A Edge Function minha-frota-private-auth chama exclusivamente essas duas RPCs fixas usando a chave padrão fornecida pela plataforma DENTRO da função. A chave do projeto nunca é copiada para o Anotaí ou navegador. Ela não consulta Auth nem tabelas do site. Administradores, cotas e disponibilidade do projeto continuam compartilhados; o isolamento é lógico, sem nova franquia ou assinatura.

## Protocolo e sessão

A função exige a ponte aleatória de 256 bits antes de acessar o armazenamento. Não aceita JWT do site como autorização. verify_jwt=false aplica-se somente a esta função, que verifica sua própria ponte; nenhuma função existente muda. Sem CORS, logs de credenciais ou redirecionamentos. Corpo máximo de 2048 bytes. Ações: status, verify e initialize. A compatibilidade com configuração antiga de hash estático não permite initialize.

O login usa /minha-frota/api/session por HTTPS, origem validada e limite global de 10 tentativas em 10 minutos. O servidor fixa o e-mail, destino e titular autorizado. PBKDF2-HMAC-SHA256 com 600000 iterações e sal aleatório de 128 bits; senha de 4 a 12 caracteres conforme pedido do titular. Nenhuma senha em texto é armazenada.

Sessão opaca aleatória de 256 bits, guardada por hash no SQLite local, expiração de 24 horas. Cookie HttpOnly, Secure, SameSite Strict e caminho /minha-frota. Status confirma a versão da credencial. Falhas do provedor falham fechadas; o login antigo não é usado como alternativa quando a configuração privada está presente. Logout revoga somente a sessão solicitada.

## Ativação no endereço definitivo

/minha-frota/ativar recebe um link privado cujo fragmento contém um token de 256 bits. O token não vai no caminho, consulta ou logs HTTP, e é retirado da barra assim que a página abre. O servidor recebe apenas seu hash e uma data limite de ativação. Sem token correto e não vencido, nenhuma credencial é criada. A página pública sozinha não permite tomar posse do acesso.

O titular escolhe e confirma a senha nessa página HTTPS, com Mostrar/Ocultar. POST /minha-frota/api/setup valida origem, corpo, token e prazo antes de gerar o hash. A inserção remota é única e não substitui uma senha já existente. Na mesma requisição o servidor verifica a senha escolhida pelo verificador real antes de criar a sessão e abrir os carros existentes. Se a resposta se perder, repetir a mesma senha permite entrar; uma senha diferente nunca substitui a primeira.

O token de ativação só cria a credencial se a tabela estiver vazia. Após a criação, a senha é sempre exigida, mesmo com o link antigo. Não há endpoint de redefinição. A página e APIs não fazem cache de dados privados e não enviam credenciais a terceiros.

## Publicação

1. Validar testes, typecheck, build e isolamento SQL com dados sintéticos.
2. Publicar pelo GitHub Anotaaibank/anotaai, apenas no serviço icom/anotei; manter volume e titular atual.
3. Aplicar apenas a migração dedicada no projeto pago, após conferir inexistência do esquema e RPCs.
4. Publicar apenas a função privada e configurar MINHA_FROTA_PRIVATE_AUTH como JSON com mode=database, email e bridgeKey. Não usar senha de exemplo. Não alterar segredos existentes.
5. Configurar no Anotaí: ANOTA_FLEET_AUTH_URL, ANOTA_FLEET_BRIDGE_SECRET, ANOTA_FLEET_LOGIN_EMAIL e ANOTA_FLEET_DATA_OWNER_ID. Manter o titular original já autorizado em ANOTA_MANAGER_USER_IDS. Acrescentar ANOTA_FLEET_SETUP_TOKEN_HASH e ANOTA_FLEET_SETUP_EXPIRES_AT. Não trocar SUPABASE_URL geral nem copiar service_role.
6. Gerar os segredos operacionais em memória ou armazenamento local protegido, nunca no GitHub/imagem/log. Não usar os auxiliares temporários localhost ou PowerShell de criação de senha.
7. Conferir privilégios novos, função privada negando chamadas sem ponte e endpoint de ativação recusando token incorreto. O titular entra a senha na página definitiva.
8. Validar login REAL, leitura dos carros existentes, logout e persistência. Cadastro ativo e testes sintéticos não equivalem a esse teste.

Enquanto a configuração de produção não estiver ativa e a senha não for confirmada pelo provedor real, não declarar o acesso recuperado.

## Transferência dos registros

Aplicar também a migração private_fleet_data no mesmo esquema privado. O segredo da função deve conter owner com o mesmo UUID de ANOTA_FLEET_DATA_OWNER_ID. Publicar handler.ts, records.ts e index.ts juntos. No serviço icom/anotei, implantar primeiro com ANOTA_FLEET_RECORDS_MODE=copy. Após confirmar que só resta a nova instância, executar node frota-us-start/scripts/migrate-paid.mjs no container. O comando abre somente para leitura o arquivo do titular original, exige consistência das chaves estrangeiras, copia com os IDs e valores originais e compara todos os campos com a releitura do destino. Só então implantar com ANOTA_FLEET_RECORDS_MODE=paid. Nesse modo, uma falha do provedor bloqueia a operação e não alterna o armazenamento. Confirmar login e registros pelo celular. O SQLite deixa de receber atualizações após a troca.
