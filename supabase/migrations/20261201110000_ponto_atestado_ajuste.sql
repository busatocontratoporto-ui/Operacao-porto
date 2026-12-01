-- Migration: Remover Falta Justificada das opções principais, adicionar Atestado Médico (sincronizado com Atestados) e Ajuste de Ponto no Link Externo
-- Mantém conformidade LGPD (sem coleta/exposição de CID ou CRM no link público) e preserva validação de expiração/escopo de letra.

CREATE OR REPLACE FUNCTION public.submit_external_ponto(
  p_token text,
  p_employee_id uuid,
  p_date date,
  p_status text,
  p_observation text DEFAULT '',
  p_launched_by_name text DEFAULT '',
  p_device_id text DEFAULT ''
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
           dias_afastamento = CASE WHEN v_db_status = 'atestado' THEN coalesce(dias_afastamento, 1) ELSE NULL END,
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
      observation,
      external_link_id,
      launched_by_name,
      launched_by_device
    )
    VALUES (
      p_employee_id,
      p_date,
      v_db_status,
      CASE WHEN v_db_status = 'atestado' THEN 1 ELSE NULL END,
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

GRANT EXECUTE ON FUNCTION public.submit_external_ponto(text, uuid, date, text, text, text, text) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
