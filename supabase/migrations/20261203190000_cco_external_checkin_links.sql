-- ============================================================================
-- Links Externos de Confirmação Diária CCO ao Vivo (Placa, Motorista e Frente)
-- Permite que motoristas, operadores e encarregados confirmem/atualizem em campo
-- (sem acesso interno ao ERP) a Placa, o Motorista e a Frente de Serviço do turno,
-- alimentando a Mesa de Operação Diária ao Vivo do CCO em tempo real.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.cco_external_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token text NOT NULL UNIQUE,
  titulo text NOT NULL,
  responsavel_nome text NOT NULL DEFAULT '',
  setor_escopo text NOT NULL DEFAULT 'TODOS',
  ativo boolean NOT NULL DEFAULT true,
  expires_at timestamptz,
  last_used_at timestamptz,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cco_external_links_token
  ON public.cco_external_links(token);

ALTER TABLE public.cco_external_links ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "rls_cco_external_links_manage" ON public.cco_external_links;
CREATE POLICY "rls_cco_external_links_manage"
  ON public.cco_external_links
  FOR ALL
  TO authenticated
  USING (
    public.has_module_permission('cco', 'view')
    OR public.has_module_permission('cco_operacao', 'view')
    OR public.has_module_permission('cco_programacao', 'view')
  )
  WITH CHECK (
    public.has_module_permission('cco', 'create')
    OR public.has_module_permission('cco', 'edit')
    OR public.has_module_permission('cco_operacao', 'create')
    OR public.has_module_permission('cco_operacao', 'edit')
    OR public.has_module_permission('cco_programacao', 'edit')
  );

-- Habilita Realtime em busato_registros para atualização ao vivo automática na Mesa CCO
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.busato_registros;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN undefined_object THEN NULL;
END $$;

-- 1. Consultar contexto do link externo CCO + demandas do dia + listas operacionais (LGPD-safe)
CREATE OR REPLACE FUNCTION public.get_external_cco_context(
  p_token text,
  p_date text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_link public.cco_external_links%ROWTYPE;
  v_today text := to_char(now() AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD');
  v_date text;
  v_count_reg integer := 0;
  v_max_reg_id bigint := 0;
  v_prog record;
  v_clean_equip text;
  v_novo_payload jsonb;
  v_registros jsonb;
  v_datas jsonb;
  v_colaboradores jsonb;
  v_placas jsonb;
  v_locais jsonb;
BEGIN
  SELECT *
    INTO v_link
    FROM public.cco_external_links
   WHERE token = trim(coalesce(p_token, ''))
     AND ativo = true
     AND (expires_at IS NULL OR expires_at > now())
   LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'valid', false,
      'reason', 'Este link de confirmação do CCO não existe, expirou ou foi desativado.'
    );
  END IF;

  UPDATE public.cco_external_links
     SET last_used_at = now()
   WHERE id = v_link.id;

  -- Determina a data alvo
  IF nullif(trim(coalesce(p_date, '')), '') IS NOT NULL THEN
    v_date := trim(p_date);
  ELSE
    IF EXISTS (SELECT 1 FROM public.busato_registros WHERE data = v_today)
       OR EXISTS (SELECT 1 FROM public.busato_programacao WHERE data = v_today) THEN
      v_date := v_today;
    ELSE
      SELECT coalesce(
        (SELECT max(data) FROM public.busato_programacao),
        (SELECT max(data) FROM public.busato_registros),
        v_today
      ) INTO v_date;
    END IF;
  END IF;

  -- Se houver programação para v_date mas ainda não foi sincronizada p/ busato_registros, gera automaticamente
  SELECT count(*) INTO v_count_reg FROM public.busato_registros WHERE data = v_date;
  IF v_count_reg = 0 AND EXISTS (SELECT 1 FROM public.busato_programacao WHERE data = v_date) THEN
    SELECT coalesce(max(id), 0) INTO v_max_reg_id FROM public.busato_registros;
    FOR v_prog IN
      SELECT payload FROM public.busato_programacao WHERE data = v_date ORDER BY id ASC
    LOOP
      v_max_reg_id := v_max_reg_id + 1;
      v_clean_equip := trim(
        regexp_replace(
          regexp_replace(
            coalesce(nullif(v_prog.payload->>'tagProgramacao', ''), v_prog.payload->>'tipoEquipamentoBruto', 'EQUIPAMENTO'),
            '^BUSATO_', '', 'i'
          ),
          '\s*-\s*TERCEIROS', '', 'gi'
        )
      );

      v_novo_payload := jsonb_build_object(
        'id', v_max_reg_id,
        'data', v_date,
        'setor', coalesce(v_prog.payload->>'setor', 'MFE'),
        'tipoEquipamento', coalesce(v_prog.payload->>'tipoEquipamento', 'Outro'),
        'subcategoria', CASE
          WHEN v_prog.payload->>'secao' = 'EVENTUAL' THEN 'Contingência / Eventual'
          WHEN v_prog.payload->>'periodoTurno' = 'NOITE' THEN 'Turno Noite'
          ELSE 'Habitual'
        END,
        'equipamentoNome', v_clean_equip,
        'equipamentoBruto', coalesce(v_prog.payload->>'tipoEquipamentoBruto', ''),
        'regimeHoras', coalesce((v_prog.payload->>'regimeHoras')::numeric, 12),
        'ordemServico', coalesce(v_prog.payload->>'os', ''),
        'responsavel', CASE
          WHEN coalesce(v_prog.payload->>'responsavelVale', '') <> ''
            THEN (v_prog.payload->>'responsavelVale') || ' (Letra ' || coalesce(v_prog.payload->>'letra', 'A') || ')'
          ELSE 'Letra ' || coalesce(v_prog.payload->>'letra', 'A') || ' (' || coalesce(v_prog.payload->>'periodoTurno', 'DIA') || ')'
        END,
        'frenteServico', CASE
          WHEN coalesce(v_prog.payload->>'sublocal', '') <> '' AND (v_prog.payload->>'sublocal') <> coalesce(v_prog.payload->>'local', '')
            THEN coalesce(v_prog.payload->>'local', 'PORTO') || ' - ' || (v_prog.payload->>'sublocal')
          ELSE coalesce(nullif(v_prog.payload->>'local', ''), 'Operação Portuária Geral')
        END,
        'atividade', coalesce(nullif(v_prog.payload->>'descricaoAtividade', ''), nullif(v_prog.payload->>'tagProgramacao', ''), v_prog.payload->>'tipoEquipamentoBruto', ''),
        'operador', upper(coalesce(v_prog.payload->>'operador', 'A DEFINIR')),
        'placaPrincipal', upper(coalesce(v_prog.payload->>'placa', 'A DEFINIR')),
        'placaReserva', v_prog.payload->'placaReserva',
        'statusCodigo', 'AGUARDANDO_APRESENTACAO',
        'statusApresentacao', 'AGUARDANDO',
        'horarioProgramadoApresentacao', coalesce(v_prog.payload->>'horarioInicio', '07:00'),
        'horarioApresentacao', coalesce(v_prog.payload->>'horarioInicio', '07:00'),
        'corretivas', '[]'::jsonb,
        'almoco', null,
        'desvios', '[]'::jsonb,
        'horasProgramadas', 10.5,
        'horasCorretiva', 0,
        'horasDisponiveis', 10.5,
        'minutosCorretiva', 0,
        'disponibilidadeFisica', 100,
        'origem', 'PORTO11_PROGRAMACAO',
        'letra', coalesce(v_prog.payload->>'letra', 'A'),
        'area', CASE WHEN v_prog.payload->>'setor' = 'TPM' THEN 'TPM' ELSE 'MINÉRIO' END
      );

      INSERT INTO public.busato_registros (id, data, payload, updated_at)
      VALUES (v_max_reg_id, v_date, v_novo_payload, now())
      ON CONFLICT (id) DO NOTHING;
    END LOOP;
  END IF;

  -- Datas recentes disponíveis
  SELECT coalesce(jsonb_agg(d ORDER BY d DESC), '[]'::jsonb)
    INTO v_datas
    FROM (
      SELECT DISTINCT data AS d FROM (
        SELECT data FROM public.busato_registros
        UNION
        SELECT data FROM public.busato_programacao
      ) u
      WHERE data IS NOT NULL AND data <> ''
      ORDER BY data DESC
      LIMIT 35
    ) recent;

  -- Registros operacionais do dia filtrados pelo escopo do link
  SELECT coalesce(
    jsonb_agg(r.payload ORDER BY r.id ASC),
    '[]'::jsonb
  )
  INTO v_registros
  FROM public.busato_registros r
  WHERE r.data = v_date
    AND coalesce(r.payload->>'statusCodigo', '') <> 'CANCELADA'
    AND (
      coalesce(v_link.setor_escopo, 'TODOS') = 'TODOS'
      OR upper(coalesce(r.payload->>'setor', 'MFE')) = upper(v_link.setor_escopo)
    );

  -- Colaboradores ativos (LGPD minimizado: apenas nome, cargo, turno, letra e frente)
  SELECT coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', f.id,
        'nome', upper(trim(f.nome)),
        'cargo', coalesce(f.cargo, ''),
        'turno', coalesce(f.turno, ''),
        'letra', coalesce(f.letra, ''),
        'frente_atendimento', coalesce(f.frente_atendimento, '')
      )
      ORDER BY f.nome
    ),
    '[]'::jsonb
  )
  INTO v_colaboradores
  FROM public.funcionarios f
  WHERE upper(coalesce(f.status_colaborador, 'ATIVO')) <> 'DESLIGADO';

  -- Placas cadastradas na Frota Porto + CCO
  SELECT coalesce(jsonb_agg(p ORDER BY p), '[]'::jsonb)
    INTO v_placas
    FROM (
      SELECT DISTINCT upper(trim(pl)) AS p
      FROM (
        SELECT jsonb_array_elements(c.payload->'equipamentos')->>'placa' AS pl
          FROM public.busato_cadastros c
         WHERE c.id IN ('gestao_equipamentos_v1', 'default')
           AND jsonb_typeof(c.payload->'equipamentos') = 'array'
        UNION
        SELECT r2.payload->>'placaPrincipal' AS pl
          FROM public.busato_registros r2
      ) raw_plates
      WHERE pl IS NOT NULL
        AND trim(pl) <> ''
        AND upper(trim(pl)) NOT IN ('A DEFINIR', 'S/PLACA')
    ) clean_plates;

  -- Frentes / Locais operacionais
  SELECT coalesce(jsonb_agg(loc ORDER BY loc), '[]'::jsonb)
    INTO v_locais
    FROM (
      SELECT DISTINCT upper(trim(nm)) AS loc
      FROM (
        SELECT jsonb_array_elements(c.payload->'locais')->>'nome' AS nm
          FROM public.busato_cadastros c
         WHERE c.id = 'default'
           AND jsonb_typeof(c.payload->'locais') = 'array'
        UNION
        SELECT r3.payload->>'frenteServico' AS nm
          FROM public.busato_registros r3
      ) raw_locs
      WHERE nm IS NOT NULL AND trim(nm) <> ''
    ) clean_locs;

  RETURN jsonb_build_object(
    'valid', true,
    'link', jsonb_build_object(
      'id', v_link.id,
      'titulo', v_link.titulo,
      'responsavel_nome', v_link.responsavel_nome,
      'setor_escopo', v_link.setor_escopo
    ),
    'data', v_date,
    'datas_disponiveis', v_datas,
    'registros', v_registros,
    'colaboradores', v_colaboradores,
    'placas', v_placas,
    'locais', v_locais
  );
END;
$$;

-- 2. Confirmar / Atualizar Placa, Motorista e Frente de Serviço em tempo real no CCO
CREATE OR REPLACE FUNCTION public.submit_external_cco_confirmation(
  p_token text,
  p_registro_id bigint,
  p_placa_principal text,
  p_placa_reserva text DEFAULT NULL,
  p_operador text DEFAULT '',
  p_frente_servico text DEFAULT '',
  p_status_apresentacao text DEFAULT 'NO_HORARIO',
  p_horario_apresentacao text DEFAULT NULL,
  p_observacao text DEFAULT '',
  p_confirmado_por text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_link public.cco_external_links%ROWTYPE;
  v_reg public.busato_registros%ROWTYPE;
  v_placa text;
  v_reserva text;
  v_operador text;
  v_frente text;
  v_status_apres text;
  v_hora_apres text;
  v_status_cod text;
  v_confirmado_por text;
  v_now_br text := to_char(now() AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI');
  v_hora_curta text := to_char(now() AT TIME ZONE 'America/Sao_Paulo', 'HH24:MI');
  v_new_payload jsonb;
  v_os text;
BEGIN
  SELECT *
    INTO v_link
    FROM public.cco_external_links
   WHERE token = trim(coalesce(p_token, ''))
     AND ativo = true
     AND (expires_at IS NULL OR expires_at > now())
   LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Link inválido, expirado ou desativado.');
  END IF;

  SELECT *
    INTO v_reg
    FROM public.busato_registros
   WHERE id = p_registro_id
   LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Atendimento não encontrado para confirmação.');
  END IF;

  v_placa := upper(trim(coalesce(nullif(p_placa_principal, ''), v_reg.payload->>'placaPrincipal', 'A DEFINIR')));
  v_reserva := nullif(upper(trim(coalesce(p_placa_reserva, ''))), '');
  v_operador := upper(trim(coalesce(nullif(p_operador, ''), v_reg.payload->>'operador', 'A DEFINIR')));
  v_frente := upper(trim(coalesce(nullif(p_frente_servico, ''), v_reg.payload->>'frenteServico', 'PORTO')));

  v_status_apres := CASE
    WHEN p_status_apresentacao IN ('NO_HORARIO', 'ATRASADO', 'NAO_APRESENTOU', 'AGUARDANDO')
      THEN p_status_apresentacao
    ELSE 'NO_HORARIO'
  END;

  v_hora_apres := coalesce(
    nullif(trim(coalesce(p_horario_apresentacao, '')), ''),
    v_reg.payload->>'horarioProgramadoApresentacao',
    '07:00'
  );

  v_status_cod := CASE
    WHEN v_status_apres = 'NAO_APRESENTOU' THEN 'NAO_APRESENTOU'
    WHEN coalesce((v_reg.payload->>'temParadaAberta')::boolean, false) THEN 'INDISPONIVEL'
    WHEN v_status_apres = 'ATRASADO' THEN 'ATRASO_PORTARIA'
    ELSE 'OPERANDO'
  END;

  v_confirmado_por := coalesce(
    nullif(trim(coalesce(p_confirmado_por, '')), ''),
    nullif(trim(v_link.responsavel_nome), ''),
    v_operador
  );

  v_new_payload := v_reg.payload || jsonb_build_object(
    'placaPrincipal', v_placa,
    'placaReserva', CASE WHEN v_reserva IS NULL THEN 'null'::jsonb ELSE to_jsonb(v_reserva) END,
    'houveTrocaEquipamento', (v_reserva IS NOT NULL),
    'operador', v_operador,
    'frenteServico', v_frente,
    'statusApresentacao', v_status_apres,
    'horarioApresentacao', v_hora_apres,
    'statusCodigo', v_status_cod,
    'observacaoExtra', CASE
      WHEN trim(coalesce(p_observacao, '')) <> '' THEN trim(p_observacao)
      ELSE coalesce(v_reg.payload->>'observacaoExtra', '')
    END,
    'confirmacaoCampo', jsonb_build_object(
      'confirmado', true,
      'confirmadoEm', v_now_br,
      'horarioCurto', v_hora_curta,
      'confirmadoPor', v_confirmado_por,
      'linkTitulo', v_link.titulo
    )
  );

  UPDATE public.busato_registros
     SET payload = v_new_payload,
         updated_at = now()
   WHERE id = v_reg.id;

  -- Mantém a Programação do dia sincronizada com a placa/motorista/local confirmados em campo
  v_os := trim(coalesce(v_reg.payload->>'ordemServico', ''));
  IF v_os <> '' THEN
    UPDATE public.busato_programacao bp
       SET payload = bp.payload || jsonb_build_object(
             'placa', v_placa,
             'placaReserva', CASE WHEN v_reserva IS NULL THEN 'null'::jsonb ELSE to_jsonb(v_reserva) END,
             'operador', v_operador,
             'local', v_frente
           ),
           updated_at = now()
     WHERE bp.data = v_reg.data
       AND coalesce(bp.payload->>'os', '') = v_os;
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'payload', v_new_payload
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_external_cco_context(text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_external_cco_confirmation(text, bigint, text, text, text, text, text, text, text, text) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
