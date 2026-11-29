-- ============================================================================
-- HARDENING DE SEGURANÇA, PRIVILÉGIO MÍNIMO (RLS), LGPD & ISO/IEC 27001
-- Busato Operação Porto — Migration 20261129140000
-- ============================================================================

-- 1. Garantir que o administrador principal real em auth.users tenha role = 'admin' em user_roles
--    (substituindo o antigo e-mail hardcoded no frontend)
DO $$
DECLARE
  v_admin_uid uuid;
BEGIN
  SELECT id INTO v_admin_uid
    FROM auth.users
   WHERE lower(email) = 'ramon.leonard@busato.com.br'
   LIMIT 1;

  IF v_admin_uid IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.user_roles WHERE user_id = v_admin_uid AND role = 'admin'
    ) THEN
      INSERT INTO public.user_roles (user_id, role) VALUES (v_admin_uid, 'admin');
    END IF;
  END IF;
END $$;

-- 2. Função central RBAC no banco (SECURITY DEFINER): Privilégio Mínimo real em PostgreSQL
--    Verifica: (1) role = 'admin', (2) override em user_permissions, (3) access_profile_permissions.
--    Negação por padrão (Deny-by-Default).
CREATE OR REPLACE FUNCTION public.has_module_permission(
  p_page_key text,
  p_action text DEFAULT 'view'
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_is_admin boolean := false;
  v_profile_id uuid;
  v_perm_allowed boolean;
BEGIN
  IF v_uid IS NULL THEN
    RETURN false;
  END IF;

  -- Administradores possuem acesso total
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles WHERE user_id = v_uid AND role = 'admin'
  ) INTO v_is_admin;

  IF v_is_admin THEN
    RETURN true;
  END IF;

  -- Verifica override individual em user_permissions
  SELECT CASE p_action
           WHEN 'view' THEN up.can_view
           WHEN 'create' THEN up.can_create
           WHEN 'edit' THEN up.can_edit
           WHEN 'delete' THEN up.can_delete
           ELSE false
         END
    INTO v_perm_allowed
    FROM public.user_permissions up
   WHERE up.user_id = v_uid
     AND up.page = p_page_key
   LIMIT 1;

  IF v_perm_allowed IS NOT NULL THEN
    RETURN v_perm_allowed;
  END IF;

  -- Verifica permissão pelo Perfil de Acesso (access_profile_permissions)
  SELECT ur.profile_id
    INTO v_profile_id
    FROM public.user_roles ur
   WHERE ur.user_id = v_uid
     AND ur.profile_id IS NOT NULL
   LIMIT 1;

  IF v_profile_id IS NOT NULL THEN
    SELECT CASE p_action
             WHEN 'view' THEN app.can_view
             WHEN 'create' THEN app.can_create
             WHEN 'edit' THEN app.can_edit
             WHEN 'delete' THEN app.can_delete
             ELSE false
           END
      INTO v_perm_allowed
      FROM public.access_profile_permissions app
     WHERE app.profile_id = v_profile_id
       AND app.page = p_page_key
     LIMIT 1;

    IF v_perm_allowed IS NOT NULL THEN
      RETURN v_perm_allowed;
    END IF;
  END IF;

  RETURN false;
END;
$$;

REVOKE ALL ON FUNCTION public.has_module_permission(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.has_module_permission(text, text) TO authenticated;

-- 3. View minimizada LGPD para seletores operacionais (sem CPF, e-mail, dados pessoais sensíveis)
CREATE OR REPLACE VIEW public.funcionarios_lookup AS
SELECT
  id,
  nome,
  cargo,
  turno,
  letra,
  departamento,
  frente_atendimento,
  status_colaborador
FROM public.funcionarios
WHERE upper(coalesce(status_colaborador, 'ATIVO')) <> 'DESLIGADO';

GRANT SELECT ON public.funcionarios_lookup TO authenticated;

-- 4. RLS Granular em daily_attendance — Segregação LGPD Art. 5º II (Dados de Saúde: atestado/afastamento)
ALTER TABLE public.daily_attendance ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow all access to daily_attendance" ON public.daily_attendance;
DROP POLICY IF EXISTS "Authenticated users can read daily_attendance" ON public.daily_attendance;
DROP POLICY IF EXISTS "Authenticated users can insert daily_attendance" ON public.daily_attendance;
DROP POLICY IF EXISTS "Authenticated users can update daily_attendance" ON public.daily_attendance;
DROP POLICY IF EXISTS "Authenticated users can delete daily_attendance" ON public.daily_attendance;
DROP POLICY IF EXISTS "rls_daily_attendance_select" ON public.daily_attendance;
DROP POLICY IF EXISTS "rls_daily_attendance_insert" ON public.daily_attendance;
DROP POLICY IF EXISTS "rls_daily_attendance_update" ON public.daily_attendance;
DROP POLICY IF EXISTS "rls_daily_attendance_delete" ON public.daily_attendance;

CREATE POLICY "rls_daily_attendance_select" ON public.daily_attendance
  FOR SELECT TO authenticated
  USING (
    CASE
      WHEN status IN ('atestado', 'afastamento') THEN public.has_module_permission('atestados', 'view')
      WHEN status = 'ferias' THEN public.has_module_permission('ferias', 'view') OR public.has_module_permission('ponto', 'view')
      ELSE public.has_module_permission('ponto', 'view') OR public.has_module_permission('dashboard', 'view')
    END
  );

CREATE POLICY "rls_daily_attendance_insert" ON public.daily_attendance
  FOR INSERT TO authenticated
  WITH CHECK (
    CASE
      WHEN status IN ('atestado', 'afastamento') THEN public.has_module_permission('atestados', 'create')
      WHEN status = 'ferias' THEN public.has_module_permission('ferias', 'create')
      ELSE public.has_module_permission('ponto', 'create')
    END
  );

CREATE POLICY "rls_daily_attendance_update" ON public.daily_attendance
  FOR UPDATE TO authenticated
  USING (
    CASE
      WHEN status IN ('atestado', 'afastamento') THEN public.has_module_permission('atestados', 'edit')
      WHEN status = 'ferias' THEN public.has_module_permission('ferias', 'edit')
      ELSE public.has_module_permission('ponto', 'edit')
    END
  )
  WITH CHECK (
    CASE
      WHEN status IN ('atestado', 'afastamento') THEN public.has_module_permission('atestados', 'edit')
      WHEN status = 'ferias' THEN public.has_module_permission('ferias', 'edit')
      ELSE public.has_module_permission('ponto', 'edit')
    END
  );

CREATE POLICY "rls_daily_attendance_delete" ON public.daily_attendance
  FOR DELETE TO authenticated
  USING (
    CASE
      WHEN status IN ('atestado', 'afastamento') THEN public.has_module_permission('atestados', 'delete')
      WHEN status = 'ferias' THEN public.has_module_permission('ferias', 'delete')
      ELSE public.has_module_permission('ponto', 'delete')
    END
  );

-- 5. RLS Granular em busato_cadastros — Segregação Financeira (Medição Porto vs Operação CCO/Equipamentos)
ALTER TABLE public.busato_cadastros ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "busato_cadastros_auth_all" ON public.busato_cadastros;
DROP POLICY IF EXISTS "rls_busato_cadastros_select" ON public.busato_cadastros;
DROP POLICY IF EXISTS "rls_busato_cadastros_write" ON public.busato_cadastros;

CREATE POLICY "rls_busato_cadastros_select" ON public.busato_cadastros
  FOR SELECT TO authenticated
  USING (
    CASE
      WHEN id LIKE 'medicao_porto_ciclo_%' THEN
        public.has_module_permission('medicao_porto', 'view')
        OR public.has_module_permission('gestao_equipamentos', 'view')
      ELSE
        public.has_module_permission('cco', 'view')
        OR public.has_module_permission('cco_painel', 'view')
        OR public.has_module_permission('cco_operacao', 'view')
        OR public.has_module_permission('gestao_equipamentos', 'view')
        OR public.has_module_permission('medicao_porto', 'view')
        OR public.has_module_permission('eventos', 'view')
    END
  );

CREATE POLICY "rls_busato_cadastros_write" ON public.busato_cadastros
  FOR ALL TO authenticated
  USING (
    CASE
      WHEN id LIKE 'medicao_porto_ciclo_%' THEN
        public.has_module_permission('medicao_porto', 'edit')
        OR public.has_module_permission('medicao_porto', 'create')
      WHEN id = 'gestao_equipamentos_v1' THEN
        public.has_module_permission('gestao_equipamentos', 'edit')
        OR public.has_module_permission('gestao_equipamentos', 'create')
      ELSE
        public.has_module_permission('cco_cadastros', 'edit')
        OR public.has_module_permission('cco', 'edit')
        OR public.has_module_permission('gestao_equipamentos', 'edit')
    END
  )
  WITH CHECK (
    CASE
      WHEN id LIKE 'medicao_porto_ciclo_%' THEN
        public.has_module_permission('medicao_porto', 'edit')
        OR public.has_module_permission('medicao_porto', 'create')
      WHEN id = 'gestao_equipamentos_v1' THEN
        public.has_module_permission('gestao_equipamentos', 'edit')
        OR public.has_module_permission('gestao_equipamentos', 'create')
      ELSE
        public.has_module_permission('cco_cadastros', 'edit')
        OR public.has_module_permission('cco', 'edit')
        OR public.has_module_permission('gestao_equipamentos', 'edit')
    END
  );

-- 6. RLS Granular em ponto_external_links — Somente gestores de Ponto / Admins podem ler ou criar tokens!
ALTER TABLE public.ponto_external_links ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.ponto_external_links
  ADD COLUMN IF NOT EXISTS expires_at timestamptz,
  ADD COLUMN IF NOT EXISTS allowed_letra text,
  ADD COLUMN IF NOT EXISTS last_used_at timestamptz;

DROP POLICY IF EXISTS "Authenticated users manage ponto_external_links" ON public.ponto_external_links;
DROP POLICY IF EXISTS "rls_ponto_external_links_manage" ON public.ponto_external_links;

CREATE POLICY "rls_ponto_external_links_manage" ON public.ponto_external_links
  FOR ALL TO authenticated
  USING (public.has_module_permission('ponto', 'create') OR public.has_module_permission('ponto', 'edit'))
  WITH CHECK (public.has_module_permission('ponto', 'create') OR public.has_module_permission('ponto', 'edit'));

-- 7. Atualizar RPCs do Link Externo para validar validade (expires_at), escopo (allowed_letra) e unificar 'presente' -> 'extra'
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

  -- Minimização LGPD: retorna apenas campos operacionais (sem CPF, RG, e-mail, endereço ou dados médicos)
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

-- Garante preservação explícita do acesso ao link externo (anon + authenticated via SECURITY DEFINER)
-- Todos os links antigos (com expires_at = NULL) continuam funcionando normalmente!
GRANT EXECUTE ON FUNCTION public.get_external_ponto_context(text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_external_ponto(text, uuid, date, text, text, text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_external_ponto(text, uuid, text) TO anon, authenticated;

-- 8. Imutabilidade da tabela audit_log (ISO/IEC 27001 A.8.15)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'audit_log') THEN
    ALTER TABLE public.audit_log ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS "Admins can read audit log" ON public.audit_log;
    DROP POLICY IF EXISTS "Authenticated users can insert audit log" ON public.audit_log;
    DROP POLICY IF EXISTS "rls_audit_log_select_admin" ON public.audit_log;
    DROP POLICY IF EXISTS "rls_audit_log_insert_self" ON public.audit_log;

    CREATE POLICY "rls_audit_log_select_admin" ON public.audit_log
      FOR SELECT TO authenticated
      USING (
        EXISTS (
          SELECT 1 FROM public.user_roles WHERE user_id = auth.uid() AND role = 'admin'
        )
      );

    CREATE POLICY "rls_audit_log_insert_self" ON public.audit_log
      FOR INSERT TO authenticated
      WITH CHECK (auth.uid() IS NOT NULL);
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
