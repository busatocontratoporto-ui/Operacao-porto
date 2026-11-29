# Política de Segurança da Informação, Privacidade (LGPD) e Governança de IA

**Organização:** Busato Transportes e Locações — Operação Porto (Contrato 5900053644)  
**Normas de Referência:** LGPD (Lei nº 13.709/2018) • ISO/IEC 27001:2022 • ISO/IEC 23894:2023 • ISO/IEC 42001:2023  
**Versão:** 1.0 (29/11/2026)

---

## 1. Classificação e Privacidade de Dados (LGPD — Lei nº 13.709/2018)

| Classe | Exemplos no Sistema | Base Legal (Art. 7º / Art. 11) | Controles Obrigatórios |
|---|---|---|---|
| **Público / Operacional** | Placas, modelos de equipamentos, DF%, MTTR, MTBF | Interesse legítimo / Execução contratual | Acesso autenticado; integridade e backup diário |
| **Restrito — Financeiro** | Medição Porto (QQP, valores unitários, memória de cálculo) | Execução de contrato | RLS dedicada (`medicao_porto`); proibida exibição em abas operacionais abertas |
| **Confidencial — Dados Pessoais (Art. 5º I)** | Nome, CPF, e-mail, cargo, turno, fotos, frequência | Execução de contrato de trabalho / Obrigação legal | Privilégio mínimo (RBAC + RLS); mascaramento de CPF (`maskCpf`); limpeza de cache local no logout |
| **Altamente Confidencial — Dados Sensíveis (Art. 5º II)** | Atestados médicos, **CID**, CRM, afastamentos, eventos médicos SSMA | Obrigação legal trabalhista / Tutela da saúde | Segregação RLS exclusiva (`atestados`); proibição de cache em Service Worker; trilha de auditoria (`audit_log`) |

### Direitos dos Titulares (Art. 18 LGPD) & Retenção
- O titular (colaborador) pode solicitar confirmação de tratamento, acesso, correção de dados incompletos e informações sobre compartilhamento ao Encarregado pelo Tratamento de Dados Pessoais (DPO / RH Busato).
- Dados trabalhistas/previdenciários seguem prazos legais de retenção; registros operacionais descartáveis são anonimizados após encerramento contratual.
- **Incidentes de Segurança (Art. 48):** qualquer suspeita de vazamento ou acesso indevido deve ser comunicada imediatamente à Administração/DPO para contenção (revogação de sessões/links externos), registro e eventual comunicação à ANPD.

---

## 2. Controles Técnicos Implementados (ISO/IEC 27001:2022)

- **A.5.15 / A.8.2 / A.8.3 — Controle de Acesso e Privilégio Mínimo:**
  - Autenticação exclusivamente via Supabase Auth (sem backdoors ou auto-cadastro público).
  - Negação por padrão (*Deny-by-Default*) para contas sem perfil atribuído.
  - Função `public.has_module_permission(page_key, action)` no PostgreSQL aplicando RLS granular por módulo e segregando saúde (`atestados`) e financeiro (`medicao_porto`).
- **A.5.17 — Informações de Autenticação:**
  - Política de senha forte nas Edge Functions (mínimo 10 caracteres, maiúscula, minúscula, número e símbolo).
  - Timeout automático por inatividade (45 minutos) com aviso prévio e limpeza de `localStorage`.
  - Recomendado habilitar MFA (TOTP) no Supabase Auth para todas as contas com perfil `admin` e `atestados`.
- **A.8.15 — Logging e Monitoramento:**
  - Tabela `audit_log` imutável (somente `INSERT` autenticado e `SELECT` para `admin`; sem `UPDATE`/`DELETE`).
  - Auditoria server-side nas Edge Functions (`create-user`, `manage-user`) e auditoria de exclusões, links externos e exportações.
- **A.8.20 / A.8.24 / A.8.28 — Rede, Criptografia e Desenvolvimento Seguro:**
  - Headers HTTP obrigatórios em `vercel.json`: `HSTS`, `CSP`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Permissions-Policy`.
  - Links externos de ponto com token CSPRNG de 256 bits (`crypto.getRandomValues`), validade configurável (`expires_at`), `X-Robots-Tag: noindex, nofollow` e `Cache-Control: no-store`.
  - Proteção contra *Excel/CSV Formula Injection* (`sanitizeSpreadsheetRows`) em todas as exportações.
  - Service Worker configurado como `NetworkOnly` para APIs Supabase (nunca retém dados pessoais em Cache Storage).
  - Pipeline CI de segurança (`.github/workflows/security-ci.yml` + Dependabot) com Gitleaks e `npm audit`.

---

## 3. Governança e Gestão de Riscos de IA (ISO/IEC 42001:2023 & ISO/IEC 23894:2023)

### 3.1. Princípios do Sistema de Gestão de IA (AIMS — ISO/IEC 42001)
1. **Inventário e Aprovação:** qualquer modelo, agente ou automação que processe dados do sistema deve estar catalogado com finalidade, responsável técnico, base de dados de entrada e critérios de revisão.
2. **Transparência e Explicabilidade:** indicadores automatizados (DF%, MTTR, MTBF, divergência de operador, alertas operacionais) devem sempre apresentar a fórmula e os registros de origem auditáveis pelo usuário.
3. **Proteção de Dados em Modelos Externos:** é estritamente proibido enviar **CPF, CID médico, atestados, nomes de colaboradores ou valores financeiros contratuais** para APIs de IA de terceiros sem contrato de processamento de dados (DPA), base legal LGPD e anonimização/pseudonimização prévia.

### 3.2. Gestão de Riscos de IA e Automações (ISO/IEC 23894)
1. **Supervisão Humana (*Human-in-the-Loop*):** nenhuma decisão com impacto trabalhista, disciplinar (advertências) ou financeiro (descontos/multas) pode ser tomada de forma exclusivamente automatizada — exige validação humana documentada (LGPD Art. 20).
2. **Qualidade e Integridade dos Dados:** divergências entre fontes (Status Diário × CCO × Medição) devem ser tratadas como alertas para verificação operacional, nunca como verdade absoluta sem conferência.
3. **Revisão Periódica:** revisão semestral dos acessos, tokens externos ativos, vulnerabilidades de dependências (`npm audit`) e conformidade dos controles desta política.
