-- ============================================================================
-- Links Externos para Atualização de Status de Equipamentos (Gestor de Frotas)
-- Exibe apenas os equipamentos da Frota Porto que NÃO estão confirmados
-- rodando na programação/operação do dia no CCO, permitindo filtrar por
-- Tipo de Equipamento e atualizar status, motivo, local, O.S. e previsão
-- em tempo real, sincronizando direto com Gestão Equipamentos e CCO.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.equipamentos_external_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token text NOT NULL UNIQUE,
  titulo text NOT NULL,
  responsavel_nome text NOT NULL DEFAULT '',
  tipo_escopo text NOT NULL DEFAULT 'TODOS',
  ativo boolean NOT NULL DEFAULT true,
  expires_at timestamptz,
  last_used_at timestamptz,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_equipamentos_external_links_token
  ON public.equipamentos_external_links(token);

ALTER TABLE public.equipamentos_external_links ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "rls_equipamentos_external_links_manage" ON public.equipamentos_external_links;
CREATE POLICY "rls_equipamentos_external_links_manage"
  ON public.equipamentos_external_links
  FOR ALL
  TO authenticated
  USING (
    public.has_module_permission('gestao_equipamentos', 'view')
    OR public.has_module_permission('cco', 'view')
  )
  WITH CHECK (
    public.has_module_permission('gestao_equipamentos', 'create')
    OR public.has_module_permission('gestao_equipamentos', 'edit')
    OR public.has_module_permission('cco', 'edit')
  );

-- Habilita Realtime em busato_cadastros para refletir atualizações externas ao vivo em Gestão Equipamentos
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.busato_cadastros;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN undefined_object THEN NULL;
END $$;

-- 1. Consultar contexto do link externo + equipamentos NÃO confirmados rodando na programação do dia
CREATE OR REPLACE FUNCTION public.get_external_equipamentos_status_context(
  p_token text,
  p_date text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_link_id text;
  v_link_titulo text;
  v_link_responsavel text;
  v_link_tipo_escopo text;
  v_link_row public.equipamentos_external_links%ROWTYPE;
  v_fb_link jsonb;
  v_today text := to_char(now() AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD');
  v_date text;
  v_cad_payload jsonb;
  v_all_equips jsonb;
  v_status_logs jsonb;
  v_datas jsonb;
  v_total_frota integer := 0;
  v_ocultos_operando integer := 0;
  v_equips_filtrados jsonb := '[]'::jsonb;
  v_logs_dia jsonb := '[]'::jsonb;
BEGIN
  -- 1) Valida token na tabela oficial equipamentos_external_links
  SELECT *
    INTO v_link_row
    FROM public.equipamentos_external_links
   WHERE token = trim(coalesce(p_token, ''))
     AND ativo = true
     AND (expires_at IS NULL OR expires_at > now())
   LIMIT 1;

  IF FOUND THEN
    v_link_id := v_link_row.id::text;
    v_link_titulo := v_link_row.titulo;
    v_link_responsavel := v_link_row.responsavel_nome;
    v_link_tipo_escopo := coalesce(nullif(trim(v_link_row.tipo_escopo), ''), 'TODOS');

    UPDATE public.equipamentos_external_links
       SET last_used_at = now()
     WHERE id = v_link_row.id;
  ELSE
    -- Compatibilidade com links salvos em busato_cadastros ('equipamentos_external_links_v1') antes da migration
    SELECT elem
      INTO v_fb_link
      FROM public.busato_cadastros c,
           jsonb_array_elements(
             CASE WHEN jsonb_typeof(c.payload->'links') = 'array' THEN c.payload->'links' ELSE '[]'::jsonb END
           ) elem
     WHERE c.id = 'equipamentos_external_links_v1'
       AND elem->>'token' = trim(coalesce(p_token, ''))
       AND coalesce((elem->>'ativo')::boolean, true) = true
     LIMIT 1;

    IF v_fb_link IS NULL THEN
      RETURN jsonb_build_object(
        'valid', false,
        'reason', 'Este link de atualização de status de equipamentos não existe, expirou ou foi desativado.'
      );
    END IF;

    v_link_id := coalesce(v_fb_link->>'id', 'fallback');
    v_link_titulo := coalesce(v_fb_link->>'titulo', 'Atualização de Status — Frota');
    v_link_responsavel := coalesce(v_fb_link->>'responsavel_nome', '');
    v_link_tipo_escopo := coalesce(nullif(trim(v_fb_link->>'tipo_escopo'), ''), 'TODOS');
  END IF;

  -- 2) Determina a data de referência
  IF nullif(trim(coalesce(p_date, '')), '') IS NOT NULL THEN
    v_date := trim(p_date);
  ELSE
    v_date := v_today;
  END IF;

  -- Datas recentes disponíveis na operação/programação
  SELECT coalesce(jsonb_agg(d ORDER BY d DESC), jsonb_build_array(v_today))
    INTO v_datas
    FROM (
      SELECT DISTINCT data AS d FROM (
        SELECT v_today AS data
        UNION
        SELECT data FROM public.busato_registros
        UNION
        SELECT data FROM public.busato_programacao
      ) u
      WHERE data IS NOT NULL AND data <> ''
      ORDER BY data DESC
      LIMIT 35
    ) recent;

  -- 3) Carrega cadastro oficial da Frota Porto (gestao_equipamentos_v1)
  SELECT c.payload
    INTO v_cad_payload
    FROM public.busato_cadastros c
   WHERE c.id = 'gestao_equipamentos_v1'
   LIMIT 1;

  v_all_equips := CASE
    WHEN v_cad_payload IS NOT NULL AND jsonb_typeof(v_cad_payload->'equipamentos') = 'array'
      THEN v_cad_payload->'equipamentos'
    ELSE '[]'::jsonb
  END;

  v_status_logs := CASE
    WHEN v_cad_payload IS NOT NULL AND jsonb_typeof(v_cad_payload->'statusLogs') = 'array'
      THEN v_cad_payload->'statusLogs'
    ELSE '[]'::jsonb
  END;

  v_total_frota := jsonb_array_length(v_all_equips);

  -- 4) Cruza cada equipamento com os registros do dia no CCO:
  --    Um equipamento é considerado CONFIRMADO RODANDO NA PROGRAMAÇÃO quando:
  --      - É a placa efetiva do atendimento (placaReserva se houve troca, senão placaPrincipal)
  --      - statusApresentacao IN ('NO_HORARIO', 'ATRASADO')
  --      - Não está em parada corretiva aberta (temParadaAberta = false e sem corretiva emAberto = true)
  --      - statusCodigo NOT IN ('NAO_APRESENTOU', 'INDISPONIVEL', 'CANCELADA', 'AGUARDANDO_APRESENTACAO')
  WITH cco_dia AS (
    SELECT
      r.id AS reg_id,
      r.payload,
      coalesce(r.payload->>'statusApresentacao', 'AGUARDANDO') AS status_apres,
      coalesce(r.payload->>'statusCodigo', '') AS status_cod,
      coalesce(r.payload->>'frenteServico', '') AS frente_servico,
      coalesce(r.payload->>'operador', '') AS operador,
      (
        coalesce((r.payload->>'temParadaAberta')::boolean, false)
        OR EXISTS (
          SELECT 1
            FROM jsonb_array_elements(
              CASE WHEN jsonb_typeof(r.payload->'corretivas') = 'array' THEN r.payload->'corretivas' ELSE '[]'::jsonb END
            ) corr
           WHERE coalesce((corr->>'emAberto')::boolean, false) = true
        )
      ) AS parada_aberta,
      (
        (
          coalesce((r.payload->>'houveTrocaEquipamento')::boolean, false)
          OR nullif(trim(coalesce(r.payload->>'placaReserva', '')), '') IS NOT NULL
        )
        AND upper(trim(coalesce(r.payload->>'placaReserva', ''))) NOT IN ('', 'NULL', 'A DEFINIR', 'S/PLACA')
      ) AS usa_reserva,
      regexp_replace(upper(coalesce(r.payload->>'placaPrincipal', '')), '[^A-Z0-9]', '', 'g') AS key_principal,
      regexp_replace(upper(coalesce(r.payload->>'placaReserva', '')), '[^A-Z0-9]', '', 'g') AS key_reserva,
      (
        SELECT coalesce(
          nullif(trim(corr->>'servico'), ''),
          nullif(trim(corr->>'motivo'), ''),
          'Parada corretiva em aberto no CCO'
        )
        FROM jsonb_array_elements(
          CASE WHEN jsonb_typeof(r.payload->'corretivas') = 'array' THEN r.payload->'corretivas' ELSE '[]'::jsonb END
        ) corr
        WHERE coalesce((corr->>'emAberto')::boolean, false) = true
        LIMIT 1
      ) AS motivo_parada_aberta
    FROM public.busato_registros r
    WHERE r.data = v_date
      AND coalesce(r.payload->>'statusCodigo', '') <> 'CANCELADA'
  ),
  prog_dia_keys AS (
    SELECT DISTINCT regexp_replace(upper(coalesce(
      CASE
        WHEN nullif(trim(coalesce(bp.payload->>'placaReserva', '')), '') IS NOT NULL
             AND upper(trim(coalesce(bp.payload->>'placaReserva', ''))) NOT IN ('NULL', 'A DEFINIR', 'S/PLACA')
          THEN bp.payload->>'placaReserva'
        ELSE bp.payload->>'placa'
      END,
    '')), '[^A-Z0-9]', '', 'g') AS k
    FROM public.busato_programacao bp
    WHERE bp.data = v_date
  ),
  confirmados_rodando AS (
    SELECT DISTINCT
      CASE WHEN c.usa_reserva THEN c.key_reserva ELSE c.key_principal END AS k
    FROM cco_dia c
    WHERE (CASE WHEN c.usa_reserva THEN c.key_reserva ELSE c.key_principal END) <> ''
      AND upper(CASE WHEN c.usa_reserva THEN c.key_reserva ELSE c.key_principal END) NOT IN ('ADEFINIR', 'SPLACA')
      AND c.status_apres IN ('NO_HORARIO', 'ATRASADO')
      AND NOT c.parada_aberta
      AND c.status_cod NOT IN ('NAO_APRESENTOU', 'INDISPONIVEL', 'CANCELADA', 'AGUARDANDO_APRESENTACAO')
  ),
  equips_parsed AS (
    SELECT
      eq,
      regexp_replace(upper(coalesce(eq->>'placa', '')), '[^A-Z0-9]', '', 'g') AS k_placa,
      regexp_replace(upper(coalesce(eq->>'placaOriginal', '')), '[^A-Z0-9]', '', 'g') AS k_orig,
      regexp_replace(upper(coalesce(eq->>'teTag', '')), '[^A-Z0-9]', '', 'g') AS k_tetag
    FROM jsonb_array_elements(v_all_equips) eq
  ),
  equips_annotated AS (
    SELECT
      ep.eq,
      EXISTS (
        SELECT 1 FROM confirmados_rodando cr
        WHERE cr.k <> ''
          AND (cr.k = ep.k_placa OR cr.k = ep.k_orig OR cr.k = ep.k_tetag)
      ) AS is_confirmado_rodando,
      (
        SELECT c.motivo_parada_aberta
        FROM cco_dia c
        WHERE c.parada_aberta
          AND (CASE WHEN c.usa_reserva THEN c.key_reserva ELSE c.key_principal END) IN (ep.k_placa, ep.k_orig, ep.k_tetag)
        LIMIT 1
      ) AS cco_parada_motivo,
      EXISTS (
        SELECT 1 FROM cco_dia c
        WHERE c.parada_aberta
          AND (CASE WHEN c.usa_reserva THEN c.key_reserva ELSE c.key_principal END) IN (ep.k_placa, ep.k_orig, ep.k_tetag)
      ) AS has_cco_parada_aberta,
      EXISTS (
        SELECT 1 FROM cco_dia c
        WHERE c.usa_reserva
          AND c.key_principal IN (ep.k_placa, ep.k_orig, ep.k_tetag)
      ) AS foi_substituido_reserva,
      EXISTS (
        SELECT 1 FROM cco_dia c
        WHERE c.status_apres = 'NAO_APRESENTOU'
          AND (CASE WHEN c.usa_reserva THEN c.key_reserva ELSE c.key_principal END) IN (ep.k_placa, ep.k_orig, ep.k_tetag)
      ) AS nao_apresentou_cco,
      EXISTS (
        SELECT 1 FROM cco_dia c
        WHERE c.status_apres = 'AGUARDANDO'
          AND (CASE WHEN c.usa_reserva THEN c.key_reserva ELSE c.key_principal END) IN (ep.k_placa, ep.k_orig, ep.k_tetag)
      ) OR EXISTS (
        SELECT 1 FROM prog_dia_keys pk
        WHERE pk.k <> '' AND pk.k IN (ep.k_placa, ep.k_orig, ep.k_tetag)
      ) AS aguardando_confirmacao_cco
    FROM equips_parsed ep
  )
  SELECT
    count(*) FILTER (WHERE is_confirmado_rodando),
    coalesce(
      jsonb_agg(
        (
          ea.eq || jsonb_build_object(
            'situacaoProgramacaoDia', CASE
              WHEN ea.has_cco_parada_aberta THEN 'PARADA_ABERTA_CCO'
              WHEN ea.foi_substituido_reserva THEN 'SUBSTITUIDO_POR_RESERVA'
              WHEN ea.nao_apresentou_cco THEN 'NAO_APRESENTOU_CCO'
              WHEN ea.aguardando_confirmacao_cco THEN 'AGUARDANDO_CONFIRMACAO_CCO'
              ELSE 'FORA_PROGRAMACAO'
            END,
            'detalheProgramacaoDia', coalesce(ea.cco_parada_motivo, '')
          )
        )
        ORDER BY
          CASE WHEN ea.has_cco_parada_aberta THEN 0 WHEN ea.foi_substituido_reserva THEN 1 ELSE 2 END,
          coalesce(ea.eq->>'tipoFamiliaCCO', ''),
          coalesce(ea.eq->>'placa', '')
      ) FILTER (
        WHERE NOT ea.is_confirmado_rodando
          AND (
            v_link_tipo_escopo = 'TODOS'
            OR upper(coalesce(ea.eq->>'tipoFamiliaCCO', '')) = upper(v_link_tipo_escopo)
          )
      ),
      '[]'::jsonb
    )
  INTO v_ocultos_operando, v_equips_filtrados
  FROM equips_annotated ea;

  -- Últimos logs registrados na data selecionada (até 40)
  SELECT coalesce(jsonb_agg(l), '[]'::jsonb)
    INTO v_logs_dia
    FROM (
      SELECT lg AS l
      FROM jsonb_array_elements(v_status_logs) lg
      WHERE coalesce(lg->>'dataAtualizacao', '') = v_date
      LIMIT 40
    ) sub;

  RETURN jsonb_build_object(
    'valid', true,
    'link', jsonb_build_object(
      'id', v_link_id,
      'titulo', v_link_titulo,
      'responsavel_nome', v_link_responsavel,
      'tipo_escopo', v_link_tipo_escopo
    ),
    'data', v_date,
    'datas_disponiveis', v_datas,
    'total_frota', v_total_frota,
    'ocultos_confirmados_operando', v_ocultos_operando,
    'equipamentos', v_equips_filtrados,
    'logs_dia', v_logs_dia
  );
END;
$$;

-- 2. Submeter atualização de status de equipamento pelo Gestor de Frotas (Link Externo)
CREATE OR REPLACE FUNCTION public.submit_external_equipamento_status(
  p_token text,
  p_equipamento_id integer,
  p_status_novo text,
  p_data_atualizacao text DEFAULT NULL,
  p_local_manutencao text DEFAULT '',
  p_previsao_data text DEFAULT '',
  p_os_manutencao text DEFAULT '',
  p_motivo text DEFAULT '',
  p_plano_acao text DEFAULT '',
  p_observacao text DEFAULT '',
  p_responsavel_nome text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_link_row public.equipamentos_external_links%ROWTYPE;
  v_fb_link jsonb;
  v_link_responsavel text := '';
  v_link_tipo_escopo text := 'TODOS';
  v_cad_payload jsonb;
  v_equips jsonb;
  v_logs jsonb;
  v_target_eq jsonb;
  v_updated_eq jsonb;
  v_new_equips jsonb;
  v_new_logs jsonb;
  v_log_entry jsonb;
  v_is_disp boolean;
  v_date text;
  v_hora text := to_char(now() AT TIME ZONE 'America/Sao_Paulo', 'HH24:MI');
  v_now_iso text := to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
  v_resp text;
  v_local text;
  v_norm_key text;
  v_default_payload jsonb;
  v_default_equips jsonb;
BEGIN
  -- 1) Valida token ativo
  SELECT *
    INTO v_link_row
    FROM public.equipamentos_external_links
   WHERE token = trim(coalesce(p_token, ''))
     AND ativo = true
     AND (expires_at IS NULL OR expires_at > now())
   LIMIT 1;

  IF FOUND THEN
    v_link_responsavel := coalesce(v_link_row.responsavel_nome, '');
    v_link_tipo_escopo := coalesce(nullif(trim(v_link_row.tipo_escopo), ''), 'TODOS');

    UPDATE public.equipamentos_external_links
       SET last_used_at = now()
     WHERE id = v_link_row.id;
  ELSE
    SELECT elem
      INTO v_fb_link
      FROM public.busato_cadastros c,
           jsonb_array_elements(
             CASE WHEN jsonb_typeof(c.payload->'links') = 'array' THEN c.payload->'links' ELSE '[]'::jsonb END
           ) elem
     WHERE c.id = 'equipamentos_external_links_v1'
       AND elem->>'token' = trim(coalesce(p_token, ''))
       AND coalesce((elem->>'ativo')::boolean, true) = true
     LIMIT 1;

    IF v_fb_link IS NULL THEN
      RETURN jsonb_build_object('ok', false, 'error', 'Link inválido, expirado ou desativado.');
    END IF;

    v_link_responsavel := coalesce(v_fb_link->>'responsavel_nome', '');
    v_link_tipo_escopo := coalesce(nullif(trim(v_fb_link->>'tipo_escopo'), ''), 'TODOS');
  END IF;

  -- 2) Valida status permitido
  IF p_status_novo NOT IN (
    'DISPONIVEL',
    'RESERVA',
    'MANUTENCAO_CORRETIVA',
    'MANUTENCAO_PREVENTIVA',
    'AGUARDANDO_PECA',
    'SINISTRO_BLOQUEADO',
    'INATIVO'
  ) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Status operacional inválido.');
  END IF;

  -- 3) Bloqueia linha de gestao_equipamentos_v1 para atualização atômica
  SELECT payload
    INTO v_cad_payload
    FROM public.busato_cadastros
   WHERE id = 'gestao_equipamentos_v1'
   FOR UPDATE;

  IF v_cad_payload IS NULL OR jsonb_typeof(v_cad_payload->'equipamentos') <> 'array' THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error', 'Cadastro de Gestão de Equipamentos ainda não inicializado na nuvem. Abra a tela Gestão Equipamentos uma vez para sincronizar.'
    );
  END IF;

  v_equips := v_cad_payload->'equipamentos';
  v_logs := CASE
    WHEN jsonb_typeof(v_cad_payload->'statusLogs') = 'array' THEN v_cad_payload->'statusLogs'
    ELSE '[]'::jsonb
  END;

  SELECT elem
    INTO v_target_eq
    FROM jsonb_array_elements(v_equips) elem
   WHERE coalesce((elem->>'id')::integer, -1) = p_equipamento_id
   LIMIT 1;

  IF v_target_eq IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Equipamento não encontrado no cadastro.');
  END IF;

  IF v_link_tipo_escopo <> 'TODOS'
     AND upper(coalesce(v_target_eq->>'tipoFamiliaCCO', '')) <> upper(v_link_tipo_escopo) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Equipamento fora do escopo de tipo deste link.');
  END IF;

  v_is_disp := p_status_novo IN ('DISPONIVEL', 'RESERVA');
  v_date := coalesce(
    nullif(trim(coalesce(p_data_atualizacao, '')), ''),
    to_char(now() AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD')
  );
  v_resp := coalesce(
    nullif(trim(coalesce(p_responsavel_nome, '')), ''),
    nullif(trim(v_link_responsavel), ''),
    'Gestor de Frotas'
  );
  v_local := CASE
    WHEN p_local_manutencao IN ('BASE', 'AREA', 'OFICINA_EXTERNA') THEN p_local_manutencao
    ELSE ''
  END;

  v_updated_eq := v_target_eq || jsonb_build_object(
    'statusAtual', p_status_novo,
    'situacao', CASE WHEN p_status_novo = 'INATIVO' THEN 'Inativo' ELSE 'Ativo' END,
    'ultimaAtualizacaoData', v_date,
    'ultimaAtualizacaoHora', v_hora,
    'ultimoResponsavel', v_resp,
    'ultimoResponsavelCargo', 'Gestor de Frotas',
    'ultimoResponsavelGrupo', 'Liderança',
    'previsaoDisponibilidadeData', CASE WHEN v_is_disp THEN '' ELSE trim(coalesce(p_previsao_data, '')) END,
    'disponivelDesdeData', CASE WHEN v_is_disp THEN v_date ELSE coalesce(v_target_eq->>'disponivelDesdeData', v_date) END,
    'disponivelDesdeHora', CASE WHEN v_is_disp THEN v_hora ELSE coalesce(v_target_eq->>'disponivelDesdeHora', '07:00') END,
    'localAtual', v_local,
    'osManutencaoAtual', CASE WHEN v_is_disp THEN '' ELSE trim(coalesce(p_os_manutencao, '')) END,
    'ultimoMotivo', CASE
      WHEN v_is_disp AND trim(coalesce(p_motivo, '')) = '' THEN ''
      ELSE trim(coalesce(p_motivo, ''))
    END,
    'ultimoPlanoAcao', trim(coalesce(p_plano_acao, '')),
    'updatedAt', v_now_iso
  );

  v_log_entry := jsonb_build_object(
    'id', 'st-ext-' || (extract(epoch from now()) * 1000)::bigint::text || '-' || substr(md5(random()::text), 1, 5),
    'equipamentoId', p_equipamento_id,
    'placa', coalesce(v_target_eq->>'placa', ''),
    'teTag', coalesce(v_target_eq->>'teTag', ''),
    'tipoFamiliaCCO', coalesce(v_target_eq->>'tipoFamiliaCCO', ''),
    'statusAnterior', coalesce(v_target_eq->>'statusAtual', 'DISPONIVEL'),
    'statusNovo', p_status_novo,
    'operadorAnteriorNome', nullif(coalesce(v_target_eq->>'operadorAtualNome', ''), ''),
    'operadorNovoId', nullif(coalesce(v_target_eq->>'operadorAtualId', ''), ''),
    'operadorNovoNome', nullif(coalesce(v_target_eq->>'operadorAtualNome', ''), ''),
    'operadorNovoCargo', nullif(coalesce(v_target_eq->>'operadorAtualCargo', ''), ''),
    'dataAtualizacao', v_date,
    'horaAtualizacao', v_hora,
    'turno', coalesce(v_target_eq->>'turnoHabitual', '12h'),
    'setor', coalesce(v_target_eq->>'setor', 'MFE'),
    'responsavelNome', v_resp,
    'responsavelCargo', 'Gestor de Frotas (Link Externo)',
    'responsavelGrupo', 'Liderança',
    'previsaoDisponibilidadeData', nullif(CASE WHEN v_is_disp THEN '' ELSE trim(coalesce(p_previsao_data, '')) END, ''),
    'liberacaoData', CASE WHEN v_is_disp THEN v_date ELSE NULL END,
    'localManutencao', v_local,
    'osManutencao', nullif(CASE WHEN v_is_disp THEN '' ELSE trim(coalesce(p_os_manutencao, '')) END, ''),
    'motivo', nullif(trim(coalesce(p_motivo, '')), ''),
    'planoAcao', nullif(trim(coalesce(p_plano_acao, '')), ''),
    'observacao', nullif(trim(coalesce(p_observacao, '')), ''),
    'createdAt', v_now_iso
  );

  -- Reconstrói lista de equipamentos preservando a ordem original
  SELECT coalesce(
    jsonb_agg(
      CASE
        WHEN coalesce((elem->>'id')::integer, -1) = p_equipamento_id THEN v_updated_eq
        ELSE elem
      END
      ORDER BY ord
    ),
    '[]'::jsonb
  )
  INTO v_new_equips
  FROM jsonb_array_elements(v_equips) WITH ORDINALITY AS t(elem, ord);

  -- Prepend do novo log mantendo os 2500 mais recentes
  SELECT coalesce(jsonb_agg(item ORDER BY ord), jsonb_build_array(v_log_entry))
    INTO v_new_logs
    FROM (
      SELECT v_log_entry AS item, 0::bigint AS ord
      UNION ALL
      SELECT lg AS item, ord
      FROM jsonb_array_elements(v_logs) WITH ORDINALITY AS t(lg, ord)
      WHERE ord <= 2499
    ) merged;

  UPDATE public.busato_cadastros
     SET payload = (v_cad_payload || jsonb_build_object(
           'equipamentos', v_new_equips,
           'statusLogs', v_new_logs,
           'updatedAt', v_now_iso
         )),
         updated_at = now()
   WHERE id = 'gestao_equipamentos_v1';

  -- Sincroniza também statusOperacional na lista de equipamentos do CCO ('default')
  v_norm_key := regexp_replace(upper(coalesce(v_target_eq->>'placa', v_target_eq->>'teTag', '')), '[^A-Z0-9]', '', 'g');
  IF v_norm_key <> '' THEN
    SELECT payload
      INTO v_default_payload
      FROM public.busato_cadastros
     WHERE id = 'default'
     FOR UPDATE;

    IF v_default_payload IS NOT NULL AND jsonb_typeof(v_default_payload->'equipamentos') = 'array' THEN
      SELECT coalesce(
        jsonb_agg(
          CASE
            WHEN regexp_replace(upper(coalesce(ce->>'placa', '')), '[^A-Z0-9]', '', 'g') = v_norm_key
              THEN ce || jsonb_build_object(
                'status', CASE WHEN p_status_novo = 'INATIVO' THEN 'INATIVO' ELSE 'ATIVO' END,
                'statusOperacional', p_status_novo
              )
            ELSE ce
          END
          ORDER BY ord
        ),
        v_default_payload->'equipamentos'
      )
      INTO v_default_equips
      FROM jsonb_array_elements(v_default_payload->'equipamentos') WITH ORDINALITY AS t(ce, ord);

      UPDATE public.busato_cadastros
         SET payload = (v_default_payload || jsonb_build_object('equipamentos', v_default_equips)),
             updated_at = now()
       WHERE id = 'default';
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'equipamento', v_updated_eq,
    'log', v_log_entry
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_external_equipamentos_status_context(text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_external_equipamento_status(text, integer, text, text, text, text, text, text, text, text, text) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
