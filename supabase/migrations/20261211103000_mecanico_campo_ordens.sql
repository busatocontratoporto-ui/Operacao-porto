-- ============================================================================
-- Gestão de Mecânico de Campo Integrada (Gestão de Frotas × Controles CCO)
-- Controla fila de demandas direcionadas ao mecânico de campo com Prioridade,
-- Sequência de Atendimento (1º, 2º, 3º...), horário exato de chegada no
-- equipamento, diagnóstico, o que foi consertado e direcionamento final,
-- atualizando automaticamente Gestão Equipamentos e Paradas Corretivas do CCO.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.mecanico_campo_ordens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  codigo_os text NOT NULL,
  data_referencia text NOT NULL,
  equipamento_id integer NOT NULL,
  placa text NOT NULL,
  te_tag text NOT NULL DEFAULT '',
  tipo_equipamento text NOT NULL DEFAULT '',
  modelo text NOT NULL DEFAULT '',
  setor text NOT NULL DEFAULT 'MFE',
  prioridade text NOT NULL DEFAULT 'NORMAL',
  sequencia integer NOT NULL DEFAULT 1,
  status text NOT NULL DEFAULT 'NA_FILA',
  local_tipo text NOT NULL DEFAULT 'AREA',
  local_detalhe text NOT NULL DEFAULT '',
  defeito_relatado text NOT NULL DEFAULT '',
  orientacao_gestor text NOT NULL DEFAULT '',
  mecanico_id text NOT NULL DEFAULT '',
  mecanico_nome text NOT NULL DEFAULT '',
  direcionado_por_nome text NOT NULL DEFAULT '',
  direcionado_em timestamptz NOT NULL DEFAULT now(),
  deslocamento_inicio_em timestamptz,
  chegada_equipamento_em timestamptz,
  concluido_em timestamptz,
  diagnostico_mecanico text NOT NULL DEFAULT '',
  servico_executado text NOT NULL DEFAULT '',
  pecas_utilizadas text NOT NULL DEFAULT '',
  direcionamento_equipamento text NOT NULL DEFAULT '',
  previsao_liberacao_data text NOT NULL DEFAULT '',
  os_manutencao text NOT NULL DEFAULT '',
  cco_registro_id bigint,
  cco_parada_id bigint,
  origem text NOT NULL DEFAULT 'FROTA',
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_mecanico_campo_ordens_status_seq
  ON public.mecanico_campo_ordens(status, sequencia);

CREATE INDEX IF NOT EXISTS idx_mecanico_campo_ordens_data
  ON public.mecanico_campo_ordens(data_referencia);

ALTER TABLE public.mecanico_campo_ordens ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "rls_mecanico_campo_ordens_select" ON public.mecanico_campo_ordens;
CREATE POLICY "rls_mecanico_campo_ordens_select"
  ON public.mecanico_campo_ordens
  FOR SELECT
  TO authenticated
  USING (
    public.has_module_permission('gestao_equipamentos', 'view')
    OR public.has_module_permission('cco', 'view')
    OR public.has_module_permission('cco_operacao', 'view')
    OR public.has_module_permission('cco_corretivas', 'view')
  );

DROP POLICY IF EXISTS "rls_mecanico_campo_ordens_write" ON public.mecanico_campo_ordens;
CREATE POLICY "rls_mecanico_campo_ordens_write"
  ON public.mecanico_campo_ordens
  FOR ALL
  TO authenticated
  USING (
    public.has_module_permission('gestao_equipamentos', 'create')
    OR public.has_module_permission('gestao_equipamentos', 'edit')
    OR public.has_module_permission('cco', 'edit')
    OR public.has_module_permission('cco_operacao', 'edit')
    OR public.has_module_permission('cco_corretivas', 'edit')
  )
  WITH CHECK (
    public.has_module_permission('gestao_equipamentos', 'create')
    OR public.has_module_permission('gestao_equipamentos', 'edit')
    OR public.has_module_permission('cco', 'edit')
    OR public.has_module_permission('cco_operacao', 'edit')
    OR public.has_module_permission('cco_corretivas', 'edit')
  );

-- Links externos dedicados ao celular do Mecânico de Campo
CREATE TABLE IF NOT EXISTS public.mecanico_campo_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token text NOT NULL UNIQUE,
  titulo text NOT NULL,
  mecanico_nome text NOT NULL DEFAULT '',
  ativo boolean NOT NULL DEFAULT true,
  expires_at timestamptz,
  last_used_at timestamptz,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_mecanico_campo_links_token
  ON public.mecanico_campo_links(token);

ALTER TABLE public.mecanico_campo_links ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "rls_mecanico_campo_links_manage" ON public.mecanico_campo_links;
CREATE POLICY "rls_mecanico_campo_links_manage"
  ON public.mecanico_campo_links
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

GRANT SELECT, INSERT, UPDATE, DELETE ON public.mecanico_campo_ordens TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.mecanico_campo_links TO authenticated;

-- Habilita Realtime para atualização instantânea entre Gestor, Mecânico e CCO
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.mecanico_campo_ordens;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN undefined_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.busato_cadastros;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN undefined_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.busato_registros;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN undefined_object THEN NULL;
END $$;

-- ============================================================================
-- 1. RPC: Consultar fila ordenada de demandas para o Mecânico de Campo
-- ============================================================================
CREATE OR REPLACE FUNCTION public.get_external_mecanico_campo_context(
  p_token text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_link_row public.mecanico_campo_links%ROWTYPE;
  v_fb_link jsonb;
  v_link_id text;
  v_link_titulo text;
  v_link_mecanico text;
  v_today text := to_char(now() AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD');
  v_ordens jsonb := '[]'::jsonb;
  v_concluidas_hoje jsonb := '[]'::jsonb;
BEGIN
  SELECT *
    INTO v_link_row
    FROM public.mecanico_campo_links
   WHERE token = trim(coalesce(p_token, ''))
     AND ativo = true
     AND (expires_at IS NULL OR expires_at > now())
   LIMIT 1;

  IF FOUND THEN
    v_link_id := v_link_row.id::text;
    v_link_titulo := v_link_row.titulo;
    v_link_mecanico := coalesce(v_link_row.mecanico_nome, '');

    UPDATE public.mecanico_campo_links
       SET last_used_at = now()
     WHERE id = v_link_row.id;
  ELSE
    SELECT elem
      INTO v_fb_link
      FROM public.busato_cadastros c,
           jsonb_array_elements(
             CASE WHEN jsonb_typeof(c.payload->'links') = 'array' THEN c.payload->'links' ELSE '[]'::jsonb END
           ) elem
     WHERE c.id = 'mecanico_campo_v1'
       AND elem->>'token' = trim(coalesce(p_token, ''))
       AND coalesce((elem->>'ativo')::boolean, true) = true
     LIMIT 1;

    IF v_fb_link IS NULL THEN
      RETURN jsonb_build_object(
        'valid', false,
        'reason', 'Este link do Mecânico de Campo não existe, expirou ou foi desativado.'
      );
    END IF;

    v_link_id := coalesce(v_fb_link->>'id', 'fallback');
    v_link_titulo := coalesce(v_fb_link->>'titulo', 'Atendimento — Mecânico de Campo');
    v_link_mecanico := coalesce(v_fb_link->>'mecanico_nome', '');
  END IF;

  -- Auto-importa eventuais ordens salvas no documento fallback ('mecanico_campo_v1') antes da migration
  INSERT INTO public.mecanico_campo_ordens (
    id, codigo_os, data_referencia, equipamento_id, placa, te_tag, tipo_equipamento,
    modelo, setor, prioridade, sequencia, status, local_tipo, local_detalhe,
    defeito_relatado, orientacao_gestor, mecanico_id, mecanico_nome, direcionado_por_nome,
    direcionado_em, deslocamento_inicio_em, chegada_equipamento_em, concluido_em,
    diagnostico_mecanico, servico_executado, pecas_utilizadas, direcionamento_equipamento,
    previsao_liberacao_data, os_manutencao, cco_registro_id, cco_parada_id, origem,
    created_at, updated_at
  )
  SELECT
    CASE
      WHEN coalesce(elem->>'id', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
        THEN (elem->>'id')::uuid
      ELSE gen_random_uuid()
    END,
    coalesce(elem->>'codigo_os', 'MC-1001'),
    coalesce(elem->>'data_referencia', v_today),
    coalesce((elem->>'equipamento_id')::integer, 0),
    coalesce(elem->>'placa', ''),
    coalesce(elem->>'te_tag', ''),
    coalesce(elem->>'tipo_equipamento', ''),
    coalesce(elem->>'modelo', ''),
    coalesce(elem->>'setor', 'MFE'),
    coalesce(elem->>'prioridade', 'NORMAL'),
    GREATEST(1, coalesce((elem->>'sequencia')::integer, 1)),
    coalesce(elem->>'status', 'NA_FILA'),
    coalesce(elem->>'local_tipo', 'AREA'),
    coalesce(elem->>'local_detalhe', ''),
    coalesce(elem->>'defeito_relatado', ''),
    coalesce(elem->>'orientacao_gestor', ''),
    coalesce(elem->>'mecanico_id', ''),
    coalesce(elem->>'mecanico_nome', ''),
    coalesce(elem->>'direcionado_por_nome', ''),
    coalesce(nullif(elem->>'direcionado_em', '')::timestamptz, now()),
    nullif(elem->>'deslocamento_inicio_em', '')::timestamptz,
    nullif(elem->>'chegada_equipamento_em', '')::timestamptz,
    nullif(elem->>'concluido_em', '')::timestamptz,
    coalesce(elem->>'diagnostico_mecanico', ''),
    coalesce(elem->>'servico_executado', ''),
    coalesce(elem->>'pecas_utilizadas', ''),
    coalesce(elem->>'direcionamento_equipamento', ''),
    coalesce(elem->>'previsao_liberacao_data', ''),
    coalesce(elem->>'os_manutencao', ''),
    nullif(elem->>'cco_registro_id', '')::bigint,
    nullif(elem->>'cco_parada_id', '')::bigint,
    coalesce(elem->>'origem', 'FROTA'),
    coalesce(nullif(elem->>'created_at', '')::timestamptz, now()),
    coalesce(nullif(elem->>'updated_at', '')::timestamptz, now())
  FROM public.busato_cadastros c,
       jsonb_array_elements(
         CASE WHEN jsonb_typeof(c.payload->'ordens') = 'array' THEN c.payload->'ordens' ELSE '[]'::jsonb END
       ) elem
  WHERE c.id = 'mecanico_campo_v1'
    AND coalesce(elem->>'codigo_os', '') <> ''
    AND NOT EXISTS (
      SELECT 1 FROM public.mecanico_campo_ordens ex
      WHERE ex.codigo_os = (elem->>'codigo_os')
    )
  ON CONFLICT (id) DO NOTHING;

  -- Fila ativa ordenada rigorosamente por:
  --   1) Em atendimento no equipamento primeiro
  --   2) Sequência definida pelo gestor (1º, 2º, 3º...)
  --   3) Peso de prioridade (URGENTE > ALTA > NORMAL > BAIXA)
  SELECT coalesce(
    jsonb_agg(
      to_jsonb(o)
      ORDER BY
        CASE WHEN o.status = 'NO_EQUIPAMENTO' THEN 0 WHEN o.status = 'EM_DESLOCAMENTO' THEN 1 ELSE 2 END,
        o.sequencia ASC,
        CASE o.prioridade
          WHEN 'URGENTE' THEN 0
          WHEN 'ALTA' THEN 1
          WHEN 'NORMAL' THEN 2
          ELSE 3
        END,
        o.direcionado_em ASC
    ),
    '[]'::jsonb
  )
  INTO v_ordens
  FROM public.mecanico_campo_ordens o
  WHERE o.status IN ('NA_FILA', 'EM_DESLOCAMENTO', 'NO_EQUIPAMENTO')
    AND (
      trim(v_link_mecanico) = ''
      OR trim(coalesce(o.mecanico_nome, '')) = ''
      OR upper(trim(o.mecanico_nome)) = upper(trim(v_link_mecanico))
    );

  -- Atendimentos concluídos hoje (para consulta rápida do mecânico)
  SELECT coalesce(
    jsonb_agg(to_jsonb(o) ORDER BY o.concluido_em DESC NULLS LAST),
    '[]'::jsonb
  )
  INTO v_concluidas_hoje
  FROM (
    SELECT *
    FROM public.mecanico_campo_ordens o2
    WHERE o2.status = 'CONCLUIDO'
      AND (
        o2.data_referencia = v_today
        OR to_char(coalesce(o2.concluido_em, o2.updated_at) AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD') = v_today
      )
      AND (
        trim(v_link_mecanico) = ''
        OR upper(trim(coalesce(o2.mecanico_nome, ''))) = upper(trim(v_link_mecanico))
      )
    ORDER BY o2.concluido_em DESC NULLS LAST
    LIMIT 25
  ) o;

  RETURN jsonb_build_object(
    'valid', true,
    'link', jsonb_build_object(
      'id', v_link_id,
      'titulo', v_link_titulo,
      'mecanico_nome', v_link_mecanico
    ),
    'hoje', v_today,
    'ordens_ativas', v_ordens,
    'concluidas_hoje', v_concluidas_hoje
  );
END;
$$;

-- ============================================================================
-- 2. RPC: Registrar Deslocamento, Chegada no Equipamento, Progresso ou
--         Conclusão (O que consertou + Direcionamento) integrado c/ Frota e CCO
-- ============================================================================
CREATE OR REPLACE FUNCTION public.submit_external_mecanico_campo_action(
  p_token text,
  p_ordem_id uuid,
  p_acao text, -- 'DESLOCAMENTO' | 'CHEGADA' | 'PROGRESSO' | 'CONCLUIR'
  p_mecanico_nome text DEFAULT '',
  p_diagnostico text DEFAULT '',
  p_servico_executado text DEFAULT '',
  p_pecas_utilizadas text DEFAULT '',
  p_direcionamento text DEFAULT '',
  p_previsao_data text DEFAULT '',
  p_os_manutencao text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_link_row public.mecanico_campo_links%ROWTYPE;
  v_fb_link jsonb;
  v_link_mecanico text := '';
  v_ordem public.mecanico_campo_ordens%ROWTYPE;
  v_mecanico_final text;
  v_today text := to_char(now() AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD');
  v_hora text := to_char(now() AT TIME ZONE 'America/Sao_Paulo', 'HH24:MI');
  v_now_iso text := to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
  v_novo_status_frota text;
  v_novo_local_frota text;
  v_is_disp boolean;
  v_dir_label text;
  v_cad_payload jsonb;
  v_target_eq jsonb;
  v_updated_eq jsonb;
  v_new_equips jsonb;
  v_new_logs jsonb;
  v_log_entry jsonb;
  v_duracao_reparo_horas numeric := 0;
  v_norm_key text;
  v_default_payload jsonb;
  v_default_equips jsonb;
  v_cco_reg public.busato_registros%ROWTYPE;
  v_new_corretivas jsonb;
  v_min_prog integer;
  v_min_paradas integer;
  v_min_corr integer;
  v_tem_aberta boolean;
BEGIN
  -- 1) Valida token ativo
  SELECT *
    INTO v_link_row
    FROM public.mecanico_campo_links
   WHERE token = trim(coalesce(p_token, ''))
     AND ativo = true
     AND (expires_at IS NULL OR expires_at > now())
   LIMIT 1;

  IF FOUND THEN
    v_link_mecanico := coalesce(v_link_row.mecanico_nome, '');
    UPDATE public.mecanico_campo_links SET last_used_at = now() WHERE id = v_link_row.id;
  ELSE
    SELECT elem
      INTO v_fb_link
      FROM public.busato_cadastros c,
           jsonb_array_elements(
             CASE WHEN jsonb_typeof(c.payload->'links') = 'array' THEN c.payload->'links' ELSE '[]'::jsonb END
           ) elem
     WHERE c.id = 'mecanico_campo_v1'
       AND elem->>'token' = trim(coalesce(p_token, ''))
       AND coalesce((elem->>'ativo')::boolean, true) = true
     LIMIT 1;

    IF v_fb_link IS NULL THEN
      RETURN jsonb_build_object('ok', false, 'error', 'Link inválido, expirado ou desativado.');
    END IF;
    v_link_mecanico := coalesce(v_fb_link->>'mecanico_nome', '');
  END IF;

  -- 2) Localiza a ordem de atendimento
  SELECT *
    INTO v_ordem
    FROM public.mecanico_campo_ordens
   WHERE id = p_ordem_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Ordem de atendimento não encontrada.');
  END IF;

  v_mecanico_final := coalesce(
    nullif(trim(coalesce(p_mecanico_nome, '')), ''),
    nullif(trim(v_ordem.mecanico_nome), ''),
    nullif(trim(v_link_mecanico), ''),
    'Mecânico de Campo'
  );

  -- 3) Executa transição solicitada
  IF p_acao = 'DESLOCAMENTO' THEN
    UPDATE public.mecanico_campo_ordens
       SET status = 'EM_DESLOCAMENTO',
           mecanico_nome = v_mecanico_final,
           deslocamento_inicio_em = coalesce(deslocamento_inicio_em, now()),
           updated_at = now()
     WHERE id = v_ordem.id
     RETURNING * INTO v_ordem;

    RETURN jsonb_build_object('ok', true, 'ordem', to_jsonb(v_ordem));

  ELSIF p_acao = 'CHEGADA' THEN
    UPDATE public.mecanico_campo_ordens
       SET status = 'NO_EQUIPAMENTO',
           mecanico_nome = v_mecanico_final,
           chegada_equipamento_em = coalesce(chegada_equipamento_em, now()),
           updated_at = now()
     WHERE id = v_ordem.id
     RETURNING * INTO v_ordem;

    -- Atualiza plano de ação em Gestão Equipamentos sinalizando presença do mecânico na máquina
    SELECT payload INTO v_cad_payload FROM public.busato_cadastros WHERE id = 'gestao_equipamentos_v1' FOR UPDATE;
    IF v_cad_payload IS NOT NULL AND jsonb_typeof(v_cad_payload->'equipamentos') = 'array' THEN
      SELECT coalesce(
        jsonb_agg(
          CASE
            WHEN coalesce((elem->>'id')::integer, -1) = v_ordem.equipamento_id
              THEN elem || jsonb_build_object(
                'ultimoPlanoAcao', '🔧 Mecânico ' || v_mecanico_final || ' NO EQUIPAMENTO desde ' || v_hora ||
                  CASE WHEN v_ordem.local_detalhe <> '' THEN ' (' || v_ordem.local_detalhe || ')' ELSE '' END,
                'updatedAt', v_now_iso
              )
            ELSE elem
          END
          ORDER BY ord
        ),
        v_cad_payload->'equipamentos'
      )
      INTO v_new_equips
      FROM jsonb_array_elements(v_cad_payload->'equipamentos') WITH ORDINALITY AS t(elem, ord);

      UPDATE public.busato_cadastros
         SET payload = (v_cad_payload || jsonb_build_object('equipamentos', v_new_equips, 'updatedAt', v_now_iso)),
             updated_at = now()
       WHERE id = 'gestao_equipamentos_v1';
    END IF;

    RETURN jsonb_build_object('ok', true, 'ordem', to_jsonb(v_ordem));

  ELSIF p_acao = 'PROGRESSO' THEN
    UPDATE public.mecanico_campo_ordens
       SET mecanico_nome = v_mecanico_final,
           diagnostico_mecanico = trim(coalesce(p_diagnostico, diagnostico_mecanico)),
           servico_executado = trim(coalesce(p_servico_executado, servico_executado)),
           pecas_utilizadas = trim(coalesce(p_pecas_utilizadas, pecas_utilizadas)),
           direcionamento_equipamento = trim(coalesce(p_direcionamento, direcionamento_equipamento)),
           previsao_liberacao_data = trim(coalesce(p_previsao_data, previsao_liberacao_data)),
           os_manutencao = trim(coalesce(p_os_manutencao, os_manutencao)),
           updated_at = now()
     WHERE id = v_ordem.id
     RETURNING * INTO v_ordem;

    RETURN jsonb_build_object('ok', true, 'ordem', to_jsonb(v_ordem));

  ELSIF p_acao = 'CONCLUIR' THEN
    IF trim(coalesce(p_servico_executado, '')) = '' THEN
      RETURN jsonb_build_object('ok', false, 'error', 'Informe o que foi consertado / serviço executado.');
    END IF;

    IF p_direcionamento NOT IN (
      'LIBERADO_OPERACAO',
      'LIBERADO_RESERVA',
      'OPERACAO_COM_RESTRICAO',
      'AGUARDANDO_PECA',
      'RECOLHER_OFICINA',
      'MANUTENCAO_EXTERNA',
      'BLOQUEADO_SINISTRO'
    ) THEN
      RETURN jsonb_build_object('ok', false, 'error', 'Selecione o direcionamento para o equipamento.');
    END IF;

    UPDATE public.mecanico_campo_ordens
       SET status = 'CONCLUIDO',
           mecanico_nome = v_mecanico_final,
           chegada_equipamento_em = coalesce(chegada_equipamento_em, now()),
           concluido_em = now(),
           diagnostico_mecanico = trim(coalesce(p_diagnostico, '')),
           servico_executado = trim(coalesce(p_servico_executado, '')),
           pecas_utilizadas = trim(coalesce(p_pecas_utilizadas, '')),
           direcionamento_equipamento = p_direcionamento,
           previsao_liberacao_data = trim(coalesce(p_previsao_data, '')),
           os_manutencao = trim(coalesce(p_os_manutencao, '')),
           updated_at = now()
     WHERE id = v_ordem.id
     RETURNING * INTO v_ordem;

    -- Mapeia Direcionamento -> Status Oficial da Gestão de Frotas
    CASE p_direcionamento
      WHEN 'LIBERADO_OPERACAO' THEN
        v_novo_status_frota := 'DISPONIVEL';
        v_novo_local_frota := 'AREA';
        v_is_disp := true;
        v_dir_label := 'Liberado p/ Operação Imediata';
      WHEN 'OPERACAO_COM_RESTRICAO' THEN
        v_novo_status_frota := 'DISPONIVEL';
        v_novo_local_frota := 'AREA';
        v_is_disp := true;
        v_dir_label := 'Liberado c/ Restrição (Agendar Intervenção)';
      WHEN 'LIBERADO_RESERVA' THEN
        v_novo_status_frota := 'RESERVA';
        v_novo_local_frota := 'BASE';
        v_is_disp := true;
        v_dir_label := 'Liberado p/ Reserva / Stand-by';
      WHEN 'AGUARDANDO_PECA' THEN
        v_novo_status_frota := 'AGUARDANDO_PECA';
        v_novo_local_frota := coalesce(nullif(v_ordem.local_tipo, ''), 'BASE');
        v_is_disp := false;
        v_dir_label := 'Parado — Aguardando Peça';
      WHEN 'RECOLHER_OFICINA' THEN
        v_novo_status_frota := 'MANUTENCAO_CORRETIVA';
        v_novo_local_frota := 'BASE';
        v_is_disp := false;
        v_dir_label := 'Recolher p/ Oficina / Base';
      WHEN 'MANUTENCAO_EXTERNA' THEN
        v_novo_status_frota := 'MANUTENCAO_CORRETIVA';
        v_novo_local_frota := 'OFICINA_EXTERNA';
        v_is_disp := false;
        v_dir_label := 'Encaminhado p/ Oficina Externa';
      WHEN 'BLOQUEADO_SINISTRO' THEN
        v_novo_status_frota := 'SINISTRO_BLOQUEADO';
        v_novo_local_frota := coalesce(nullif(v_ordem.local_tipo, ''), 'BASE');
        v_is_disp := false;
        v_dir_label := 'Mantido Bloqueado / Sinistro / SSMA';
      ELSE
        v_novo_status_frota := 'DISPONIVEL';
        v_novo_local_frota := 'AREA';
        v_is_disp := true;
        v_dir_label := 'Concluído';
    END CASE;

    IF v_ordem.chegada_equipamento_em IS NOT NULL AND v_ordem.concluido_em IS NOT NULL THEN
      v_duracao_reparo_horas := round(
        GREATEST(0, extract(epoch from (v_ordem.concluido_em - v_ordem.chegada_equipamento_em)) / 3600.0)::numeric,
        2
      );
    END IF;

    -- 4) Sincroniza Gestão Equipamentos (gestao_equipamentos_v1) + Log Oficial
    SELECT payload INTO v_cad_payload FROM public.busato_cadastros WHERE id = 'gestao_equipamentos_v1' FOR UPDATE;
    IF v_cad_payload IS NOT NULL AND jsonb_typeof(v_cad_payload->'equipamentos') = 'array' THEN
      SELECT elem
        INTO v_target_eq
        FROM jsonb_array_elements(v_cad_payload->'equipamentos') elem
       WHERE coalesce((elem->>'id')::integer, -1) = v_ordem.equipamento_id
       LIMIT 1;

      IF v_target_eq IS NOT NULL THEN
        v_updated_eq := v_target_eq || jsonb_build_object(
          'statusAtual', v_novo_status_frota,
          'situacao', 'Ativo',
          'ultimaAtualizacaoData', v_today,
          'ultimaAtualizacaoHora', v_hora,
          'ultimoResponsavel', v_mecanico_final,
          'ultimoResponsavelCargo', 'Mecânico de Campo',
          'ultimoResponsavelGrupo', 'Encarregado',
          'previsaoDisponibilidadeData', CASE WHEN v_is_disp THEN '' ELSE trim(coalesce(p_previsao_data, '')) END,
          'disponivelDesdeData', CASE WHEN v_is_disp THEN v_today ELSE coalesce(v_target_eq->>'disponivelDesdeData', v_today) END,
          'disponivelDesdeHora', CASE WHEN v_is_disp THEN v_hora ELSE coalesce(v_target_eq->>'disponivelDesdeHora', '07:00') END,
          'localAtual', v_novo_local_frota,
          'osManutencaoAtual', CASE WHEN v_is_disp THEN '' ELSE coalesce(nullif(trim(p_os_manutencao), ''), v_ordem.codigo_os) END,
          'ultimoMotivo', CASE
            WHEN p_direcionamento IN ('LIBERADO_OPERACAO', 'LIBERADO_RESERVA') THEN ''
            WHEN trim(coalesce(p_diagnostico, '')) <> '' THEN trim(p_diagnostico)
            ELSE v_ordem.defeito_relatado
          END,
          'ultimoPlanoAcao', '[' || v_dir_label || '] ' || trim(p_servico_executado) ||
            CASE WHEN trim(coalesce(p_pecas_utilizadas, '')) <> '' THEN ' | Peças: ' || trim(p_pecas_utilizadas) ELSE '' END,
          'updatedAt', v_now_iso
        );

        v_log_entry := jsonb_build_object(
          'id', 'st-mec-' || (extract(epoch from now()) * 1000)::bigint::text || '-' || substr(md5(random()::text), 1, 5),
          'equipamentoId', v_ordem.equipamento_id,
          'placa', coalesce(v_target_eq->>'placa', v_ordem.placa),
          'teTag', coalesce(v_target_eq->>'teTag', v_ordem.te_tag),
          'tipoFamiliaCCO', coalesce(v_target_eq->>'tipoFamiliaCCO', v_ordem.tipo_equipamento),
          'statusAnterior', coalesce(v_target_eq->>'statusAtual', 'MANUTENCAO_CORRETIVA'),
          'statusNovo', v_novo_status_frota,
          'operadorAnteriorNome', nullif(coalesce(v_target_eq->>'operadorAtualNome', ''), ''),
          'operadorNovoId', nullif(coalesce(v_target_eq->>'operadorAtualId', ''), ''),
          'operadorNovoNome', nullif(coalesce(v_target_eq->>'operadorAtualNome', ''), ''),
          'operadorNovoCargo', nullif(coalesce(v_target_eq->>'operadorAtualCargo', ''), ''),
          'dataAtualizacao', v_today,
          'horaAtualizacao', v_hora,
          'turno', coalesce(v_target_eq->>'turnoHabitual', '12h'),
          'setor', coalesce(v_target_eq->>'setor', v_ordem.setor),
          'responsavelNome', v_mecanico_final,
          'responsavelCargo', 'Mecânico de Campo (' || v_ordem.codigo_os || ')',
          'responsavelGrupo', 'Encarregado',
          'previsaoDisponibilidadeData', nullif(CASE WHEN v_is_disp THEN '' ELSE trim(coalesce(p_previsao_data, '')) END, ''),
          'liberacaoData', CASE WHEN v_is_disp THEN v_today ELSE NULL END,
          'liberacaoHora', CASE WHEN v_is_disp THEN v_hora ELSE NULL END,
          'horasIndisponivel', v_duracao_reparo_horas,
          'localManutencao', v_novo_local_frota,
          'osManutencao', coalesce(nullif(trim(p_os_manutencao), ''), v_ordem.codigo_os),
          'motivo', nullif(coalesce(nullif(trim(p_diagnostico), ''), v_ordem.defeito_relatado), ''),
          'planoAcao', trim(p_servico_executado),
          'observacao', v_dir_label ||
            CASE WHEN trim(coalesce(p_pecas_utilizadas, '')) <> '' THEN ' • Peças: ' || trim(p_pecas_utilizadas) ELSE '' END,
          'createdAt', v_now_iso
        );

        SELECT coalesce(
          jsonb_agg(
            CASE
              WHEN coalesce((elem->>'id')::integer, -1) = v_ordem.equipamento_id THEN v_updated_eq
              ELSE elem
            END
            ORDER BY ord
          ),
          '[]'::jsonb
        )
        INTO v_new_equips
        FROM jsonb_array_elements(v_cad_payload->'equipamentos') WITH ORDINALITY AS t(elem, ord);

        SELECT coalesce(jsonb_agg(item ORDER BY ord), jsonb_build_array(v_log_entry))
          INTO v_new_logs
          FROM (
            SELECT v_log_entry AS item, 0::bigint AS ord
            UNION ALL
            SELECT lg AS item, ord
            FROM jsonb_array_elements(
              CASE WHEN jsonb_typeof(v_cad_payload->'statusLogs') = 'array' THEN v_cad_payload->'statusLogs' ELSE '[]'::jsonb END
            ) WITH ORDINALITY AS t(lg, ord)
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
      END IF;
    END IF;

    -- 5) Sincroniza catálogo CCO ('default')
    v_norm_key := regexp_replace(upper(coalesce(v_ordem.placa, v_ordem.te_tag, '')), '[^A-Z0-9]', '', 'g');
    IF v_norm_key <> '' THEN
      SELECT payload INTO v_default_payload FROM public.busato_cadastros WHERE id = 'default' FOR UPDATE;
      IF v_default_payload IS NOT NULL AND jsonb_typeof(v_default_payload->'equipamentos') = 'array' THEN
        SELECT coalesce(
          jsonb_agg(
            CASE
              WHEN regexp_replace(upper(coalesce(ce->>'placa', '')), '[^A-Z0-9]', '', 'g') = v_norm_key
                THEN ce || jsonb_build_object('status', 'ATIVO', 'statusOperacional', v_novo_status_frota)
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

    -- 6) Sincroniza Controles Operacionais CCO (busato_registros):
    --    Se houver parada corretiva aberta para a máquina no dia, encerra automaticamente
    --    quando liberada para operação, ou anota diagnóstico/recolhimento à oficina!
    SELECT *
      INTO v_cco_reg
      FROM public.busato_registros r
     WHERE (
       (v_ordem.cco_registro_id IS NOT NULL AND r.id = v_ordem.cco_registro_id)
       OR (
         r.data = v_ordem.data_referencia
         AND v_norm_key <> ''
         AND regexp_replace(
           upper(coalesce(
             CASE
               WHEN coalesce((r.payload->>'houveTrocaEquipamento')::boolean, false)
                    AND nullif(trim(coalesce(r.payload->>'placaReserva', '')), '') IS NOT NULL
                 THEN r.payload->>'placaReserva'
               ELSE r.payload->>'placaPrincipal'
             END,
           '')),
           '[^A-Z0-9]', '', 'g'
         ) = v_norm_key
       )
     )
     AND jsonb_typeof(r.payload->'corretivas') = 'array'
     AND EXISTS (
       SELECT 1 FROM jsonb_array_elements(r.payload->'corretivas') c
       WHERE coalesce((c->>'emAberto')::boolean, false) = true
     )
     ORDER BY r.id DESC
     LIMIT 1
     FOR UPDATE;

    IF FOUND THEN
      IF p_direcionamento IN ('LIBERADO_OPERACAO', 'OPERACAO_COM_RESTRICAO') THEN
        -- Encerra a parada aberta com horário real e solução do mecânico e recalcula DF do turno
        SELECT coalesce(
          jsonb_agg(
            CASE
              WHEN coalesce((c->>'emAberto')::boolean, false) = true
                   AND (v_ordem.cco_parada_id IS NULL OR coalesce((c->>'paradaId')::bigint, 0) = v_ordem.cco_parada_id)
                THEN (
                  WITH calc AS (
                    SELECT
                      split_part(coalesce(c->>'inicio', '07:00'), ':', 1)::int * 60 +
                      split_part(coalesce(c->>'inicio', '07:00'), ':', 2)::int AS m_ini,
                      split_part(v_hora, ':', 1)::int * 60 +
                      split_part(v_hora, ':', 2)::int AS m_fim
                  )
                  SELECT c || jsonb_build_object(
                    'fim', v_hora,
                    'emAberto', false,
                    'duracaoMin', (
                      SELECT CASE WHEN m_fim >= m_ini THEN m_fim - m_ini ELSE 1440 - m_ini + m_fim END
                      FROM calc
                    ),
                    'solucao', '[Mecânico ' || v_mecanico_final || '] ' || trim(p_servico_executado)
                  )
                )
              ELSE c
            END
            ORDER BY ord
          ),
          v_cco_reg.payload->'corretivas'
        )
        INTO v_new_corretivas
        FROM jsonb_array_elements(v_cco_reg.payload->'corretivas') WITH ORDINALITY AS t(c, ord);

        SELECT
          coalesce(sum(coalesce((c->>'duracaoMin')::int, 0)), 0),
          bool_or(coalesce((c->>'emAberto')::boolean, false))
        INTO v_min_paradas, v_tem_aberta
        FROM jsonb_array_elements(v_new_corretivas) c;

        v_min_prog := round(coalesce((v_cco_reg.payload->>'horasProgramadas')::numeric, 10.5) * 60)::int;
        IF v_min_prog <= 0 OR v_min_prog = 720 THEN v_min_prog := 630; END IF;
        v_min_corr := LEAST(v_min_prog, GREATEST(0, v_min_paradas + coalesce((v_cco_reg.payload->>'atrasoMinutos')::int, 0)));

        UPDATE public.busato_registros
           SET payload = (v_cco_reg.payload || jsonb_build_object(
                 'corretivas', v_new_corretivas,
                 'temParadaAberta', coalesce(v_tem_aberta, false),
                 'statusCodigo', CASE
                   WHEN coalesce(v_tem_aberta, false) THEN 'INDISPONIVEL'
                   WHEN coalesce(v_cco_reg.payload->>'statusApresentacao', '') = 'ATRASADO' THEN 'ATRASO_PORTARIA'
                   ELSE 'OPERANDO'
                 END,
                 'minutosCorretiva', v_min_corr,
                 'horasCorretiva', round((v_min_corr / 60.0)::numeric, 2),
                 'horasDisponiveis', round(((v_min_prog - v_min_corr) / 60.0)::numeric, 2),
                 'disponibilidadeFisica', round((((v_min_prog - v_min_corr)::numeric / v_min_prog::numeric) * 100.0), 2)
               )),
               updated_at = now()
         WHERE id = v_cco_reg.id;
      ELSE
        -- Mantém parada aberta no CCO, mas atualiza diagnóstico/direcionamento do mecânico (ex: Recolher p/ Oficina)
        SELECT coalesce(
          jsonb_agg(
            CASE
              WHEN coalesce((c->>'emAberto')::boolean, false) = true
                THEN c || jsonb_build_object(
                  'localTipo', CASE WHEN p_direcionamento = 'RECOLHER_OFICINA' THEN 'BASE' ELSE coalesce(c->>'localTipo', 'AREA') END,
                  'localParada', CASE WHEN p_direcionamento = 'RECOLHER_OFICINA' THEN 'BASE / OFICINA' ELSE coalesce(c->>'localParada', 'ÁREA OPERACIONAL') END,
                  'solucao', '[' || v_dir_label || ' — Mec. ' || v_mecanico_final || ' às ' || v_hora || '] ' || trim(p_servico_executado)
                )
              ELSE c
            END
            ORDER BY ord
          ),
          v_cco_reg.payload->'corretivas'
        )
        INTO v_new_corretivas
        FROM jsonb_array_elements(v_cco_reg.payload->'corretivas') WITH ORDINALITY AS t(c, ord);

        UPDATE public.busato_registros
           SET payload = (v_cco_reg.payload || jsonb_build_object('corretivas', v_new_corretivas)),
               updated_at = now()
         WHERE id = v_cco_reg.id;
      END IF;
    END IF;

    RETURN jsonb_build_object('ok', true, 'ordem', to_jsonb(v_ordem));
  END IF;

  RETURN jsonb_build_object('ok', false, 'error', 'Ação desconhecida.');
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_external_mecanico_campo_context(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_external_mecanico_campo_action(text, uuid, text, text, text, text, text, text, text, text) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
