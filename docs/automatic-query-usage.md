# Redução das consultas automáticas — 03/12/2026

O Anotaí verificava as filas continuamente com intervalos fixos, mesmo quando estavam vazias. O agendador agora espera progressivamente quando não há trabalho: mensagens até 30 segundos, convites e comunicados até 60 segundos. Ao encontrar trabalho, volta ao intervalo rápido. Lembretes continuam sendo verificados uma vez por minuto, como já ocorria no limitador interno do servidor.

Um webhook autenticado que grava uma mensagem nova dispara o processamento após responder ao provedor, usando after do Next.js. Eventos ignorados, não autorizados ou duplicados não disparam esse processamento. O processador existente conserva claims, leases, identidade, permissões, revisão, confirmações e idempotência. A consulta periódica permanece como recuperação durável quando a execução após o webhook falha ou o processo reinicia.

Falhas de rede, respostas inválidas e erros do servidor usam espera progressiva de 30 segundos até cinco minutos. Retry-After maior é respeitado. Cada tarefa tem uma única execução em andamento e só agenda a próxima após finalizar. As filas e mensagens não são apagadas, nem alteradas para fingir sucesso.

## Validação

Os testes usam relógio e respostas sintéticas. Uma hora de filas vazias faz menos de 400 verificações, ante cerca de 5.640 no agendador anterior: redução superior a 90% nesse cenário. Não equivale à redução de tráfego medida em produção. Também foram verificados retorno ao intervalo rápido, erro prolongado, Retry-After, recuperação, resposta inválida, cancelamento e ausência de sobreposição.

Typecheck, 555 testes do Anotaí, 17 testes da frota e build passaram. A publicação e os resultados de consumo em produção devem ser conferidos na entrega.

## Acompanhamento

A página Usage da organização gzyulgzcggszdysoxvpq exibia 6,08 GB de tráfego para uma cota de 5 GB e 4,87 GB de ingestão de logs para 1 GB. Banco: 29,6 MB; arquivos: 0 GB. O ciclo mostrado era 14/11/2026 a 14/12/2026.

Esta otimização reduz consumo futuro; não desconta tráfego já servido nem remove a restrição atual do Supabase. Após liberação, comparar consumo diário e taxa de chamadas por alguns dias, mantendo o mesmo conjunto de projetos e período. O relatório de consultas frequentes é acumulado e não deve ser confundido com medição exclusiva do ciclo atual.

Nenhum dado foi excluído. Não há migração, alteração de plano, mudança de credenciais ou permissões. O Experiência Icom e seus serviços permanecem fora do escopo.

