-- Migration: Garantir colunas de Atestado Médico em daily_attendance, remover Falta Justificada das opções principais, adicionar Atestado Médico (sincronizado com Atestados) e Ajuste de Ponto no Link Externo
-- Preserva trava de expiração (expires_at) e escopo de letra (allowed_letra).

ALTER TABLE public.daily_attendance
  ADD COLUMN IF NOT EXISTS dias_afastamento integer,
  ADD COLUMN IF NOT EXISTS cid text,
  ADD COLUMN IF NOT EXISTS crm text;

CREATE OR REPLACE FUNCTION public.get_external_ponto_context(
  p_token text,
  p_device_id text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_link public.ponto_external_links%ROWTYPE;
  v_colaboradores jsonb;
  v_lancamentos jsonb;
BEGIN
  SELECT *
    INTO v_link
    FROM public.ponto_external_links
   WHERE token = trim(coalesce(p_token, ''))
     AND ativo = true
     AND (expires_at IS NULL OR expires_at > now())
   LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'valid', false,
      'reason', 'Este link de lançamento não existe, expirou ou foi desativado pela gestão.'
    );
  END IF;

  UPDATE public.ponto_external_links
     SET last_used_at = now()
   WHERE id = v_link.id;

  -- Minimização LGPD nos dados cadastrais: retorna apenas campos operacionais (sem CPF, RG, e-mail ou endereço)
  SELECT coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', f.id,
        'nome', f.nome,
        'cargo', f.cargo,
        'turno', f.turno,
        'letra', f.letra,
        'frente_atendimento', coalesce(f.frente_atendimento, '')
      )
      ORDER BY f.nome
    ),
    '[]'::jsonb
  )
  INTO v_colaboradores
  FROM public.funcionarios f
  WHERE upper(coalesce(f.status_colaborador, 'ATIVO')) <> 'DESLIGADO'
    AND (
      trim(coalesce(v_link.allowed_letra, '')) = ''
      OR upper(coalesce(f.letra, '')) = upper(trim(v_link.allowed_letra))
    );

  SELECT coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', da.id,
        'employee_id', da.employee_id,
        'employee_name', coalesce(f.nome, 'Colaborador'),
        'cargo', coalesce(f.cargo, ''),
        'letra', coalesce(f.letra, ''),
        'date', da.date,
        'status', CASE
                    WHEN da.status = 'falta' THEN 'falta_injustificada'
                    WHEN da.status IN ('presente', 'presenca') THEN 'extra'
                    ELSE da.status
                  END,
        'dias_afastamento', da.dias_afastamento,
        'cid', coalesce(da.cid, ''),
        'crm', coalesce(da.crm, ''),
        'observation', coalesce(da.observation, ''),
        'launched_by_name', coalesce(da.launched_by_name, ''),
        'created_at', da.created_at
      )
      ORDER BY da.date DESC, da.created_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_lancamentos
  FROM public.daily_attendance da
  LEFT JOIN public.funcionarios f ON f.id = da.employee_id
  WHERE da.external_link_id = v_link.id
    AND (
      trim(coalesce(v_link.responsavel_nome, '')) <> ''
      OR coalesce(da.launched_by_device, '') = coalesce(p_device_id, '')
    );

  RETURN jsonb_build_object(
    'valid', true,
    'link', jsonb_build_object(
      'id', v_link.id,
      'titulo', v_link.titulo,
      'responsavel_nome', v_link.responsavel_nome,
      'individual', trim(coalesce(v_link.responsavel_nome, '')) <> ''
    ),
    'colaboradores', v_colaboradores,
    'lancamentos', v_lancamentos
  );
END;
$$;

DROP FUNCTION IF EXISTS public.submit_external_ponto(text, uuid, date, text, text, text, text);
DROP FUNCTION IF EXISTS public.submit_external_ponto(text, uuid, date, text, text, text, text, integer, text, text);

CREATE OR REPLACE FUNCTION public.submit_external_ponto(
  p_token text,
  p_employee_id uuid,
  p_date date,
  p_status text,
  p_observation text DEFAULT '',
  p_launched_by_name text DEFAULT '',
  p_device_id text DEFAULT '',
  p_dias_afastamento integer DEFAULT 1,
  p_cid text DEFAULT NULL,
  p_crm text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_link public.ponto_external_links%ROWTYPE;
  v_emp public.funcionarios%ROWTYPE;
  v_db_status text;
  v_period_start date;
  v_period_end date;
  v_extras_count integer;
  v_existing public.daily_attendance%ROWTYPE;
  v_saved_id uuid;
  v_launcher text;
  v_dias integer;
  v_cid text;
  v_crm text;
BEGIN
  SELECT *
    INTO v_link
    FROM public.ponto_external_links
   WHERE token = trim(coalesce(p_token, ''))
     AND ativo = true
     AND (expires_at IS NULL OR expires_at > now())
   LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Link inválido, expirado ou desativado.');
  END IF;

  IF p_employee_id IS NULL OR p_date IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Selecione o colaborador e a data.');
  END IF;

  SELECT *
    INTO v_emp
    FROM public.funcionarios
   WHERE id = p_employee_id
   LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Colaborador não encontrado.');
  END IF;

  IF trim(coalesce(v_link.allowed_letra, '')) <> ''
     AND upper(coalesce(v_emp.letra, '')) <> upper(trim(v_link.allowed_letra)) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Este link é restrito à Letra ' || upper(trim(v_link.allowed_letra)) || '.');
  END IF;

  IF p_status NOT IN ('falta', 'falta_injustificada', 'extra', 'banco_horas', 'abono', 'ajuste_ponto', 'atestado', 'presente', 'presenca') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Tipo de apontamento inválido.');
  END IF;

  v_db_status := CASE
    WHEN p_status = 'falta_injustificada' THEN 'falta'
    WHEN p_status IN ('presente', 'presenca') THEN 'extra'
    ELSE p_status
  END;

  v_launcher := coalesce(nullif(trim(p_launched_by_name), ''), nullif(trim(v_link.responsavel_nome), ''), v_link.titulo);
  v_dias := CASE WHEN v_db_status = 'atestado' THEN greatest(1, coalesce(p_dias_afastamento, 1)) ELSE NULL END;
  v_cid := CASE WHEN v_db_status = 'atestado' THEN nullif(upper(trim(coalesce(p_cid, ''))), '') ELSE NULL END;
  v_crm := CASE WHEN v_db_status = 'atestado' THEN nullif(upper(trim(coalesce(p_crm, ''))), '') ELSE NULL END;

  -- Ciclo operacional Porto: dia 21 ao dia 20
  IF EXTRACT(DAY FROM p_date) >= 21 THEN
    v_period_start := make_date(EXTRACT(YEAR FROM p_date)::int, EXTRACT(MONTH FROM p_date)::int, 21);
    v_period_end := (v_period_start + INTERVAL '1 month' - INTERVAL '1 day')::date;
  ELSE
    v_period_end := make_date(EXTRACT(YEAR FROM p_date)::int, EXTRACT(MONTH FROM p_date)::int, 20);
    v_period_start := (make_date(EXTRACT(YEAR FROM p_date)::int, EXTRACT(MONTH FROM p_date)::int, 21) - INTERVAL '1 month')::date;
  END IF;

  -- Verifica se já existe registro para este colaborador nesta data
  SELECT *
    INTO v_existing
    FROM public.daily_attendance
   WHERE employee_id = p_employee_id
     AND date = p_date
   LIMIT 1;

  IF FOUND THEN
    IF v_existing.external_link_id IS DISTINCT FROM v_link.id THEN
      RETURN jsonb_build_object('ok', false, 'error', 'Já existe um registro lançado para este colaborador nesta data.');
    END IF;
  END IF;

  -- Valida teto de 3 horas extras por ciclo
  IF v_db_status = 'extra' THEN
    SELECT count(*)
      INTO v_extras_count
      FROM public.daily_attendance
     WHERE employee_id = p_employee_id
       AND status = 'extra'
       AND date >= v_period_start
       AND date <= v_period_end
       AND (v_existing.id IS NULL OR id <> v_existing.id);

    IF v_extras_count >= 3 THEN
      RETURN jsonb_build_object(
        'ok', false,
        'error', 'Limite atingido: este colaborador já possui 3 horas extras neste ciclo (' || to_char(v_period_start, 'DD/MM') || ' a ' || to_char(v_period_end, 'DD/MM') || ').'
      );
    END IF;
  END IF;

  IF v_existing.id IS NOT NULL THEN
    UPDATE public.daily_attendance
       SET status = v_db_status,
           observation = trim(coalesce(p_observation, '')),
           dias_afastamento = v_dias,
           cid = v_cid,
           crm = v_crm,
           launched_by_name = v_launcher,
           launched_by_device = coalesce(p_device_id, '')
     WHERE id = v_existing.id
     RETURNING id INTO v_saved_id;
  ELSE
    INSERT INTO public.daily_attendance (
      employee_id,
      date,
      status,
      dias_afastamento,
      cid,
      crm,
      observation,
      external_link_id,
      launched_by_name,
      launched_by_device
    )
    VALUES (
      p_employee_id,
      p_date,
      v_db_status,
      v_dias,
      v_cid,
      v_crm,
      trim(coalesce(p_observation, '')),
      v_link.id,
      v_launcher,
      coalesce(p_device_id, '')
    )
    RETURNING id INTO v_saved_id;
  END IF;

  UPDATE public.ponto_external_links
     SET last_used_at = now()
   WHERE id = v_link.id;

  RETURN jsonb_build_object('ok', true, 'id', v_saved_id);
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_external_ponto_context(text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_external_ponto(text, uuid, date, text, text, text, text, integer, text, text) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
