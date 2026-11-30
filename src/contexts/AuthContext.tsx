/* eslint-disable react-refresh/only-export-components */
import { createContext, useContext, useEffect, useState, ReactNode } from 'react';
import { supabase } from '@/integrations/supabase/client';
import type { User, Session } from '@supabase/supabase-js';
import { clearSensitiveLocalStorage } from '@/lib/security';

interface AuthContextType {
  user: User | null;
  session: Session | null;
  loading: boolean;
  isAdmin: boolean;
  userDepartment: string | null;
  userDepartments: string[];
  effectiveDepartment: string | null;
  isDepartmentLocked: boolean;
  userCargo: string | null;
  setEffectiveDepartment: (dept: string | null) => void;
  hasAccessToDept: (deptName?: string | null) => boolean;
  canViewHierarchy: (targetCargo?: string | null, isSelf?: boolean, isDirectSubordinate?: boolean) => boolean;
  permissions: Record<string, { can_view: boolean; can_create: boolean; can_edit: boolean; can_delete: boolean }>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  session: null,
  loading: true,
  isAdmin: false,
  userDepartment: null,
  userDepartments: [],
  effectiveDepartment: null,
  isDepartmentLocked: false,
  userCargo: null,
  setEffectiveDepartment: () => {},
  hasAccessToDept: () => true,
  canViewHierarchy: () => true,
  permissions: {},
  signOut: async () => {},
});

const ALL_APP_PAGES = [
  'dashboard', 'colaboradores', 'ponto', 'ferias', 'atestados', 'ausencias',
  'gestao_equipamentos', 'medicao_porto', 'eventos', 'evolucao', 'notificacoes', 'configuracoes',
  'cco', 'cco_painel', 'cco_programacao', 'cco_operacao',
  'cco_corretivas', 'cco_medicao', 'cco_relatorios', 'cco_cadastros', 'admin',
];

export const useAuth = () => useContext(AuthContext);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [isAdmin, setIsAdmin] = useState(false);
  const [userDepartment, setUserDepartment] = useState<string | null>(null);
  const [userDepartments, setUserDepartments] = useState<string[]>([]);
  const [effectiveDepartment, setEffectiveDepartment] = useState<string | null>(null);
  const [userCargo, setUserCargo] = useState<string | null>(null);
  const [permissions, setPermissions] = useState<
    Record<string, { can_view: boolean; can_create: boolean; can_edit: boolean; can_delete: boolean }>
  >({});

  useEffect(() => {
    // Limpa qualquer vestígio legado de backdoor local ou tokens antigos em localStorage
    try {
      localStorage.removeItem('dev_master_auth');
      Object.keys(localStorage).forEach((k) => {
        if (k.startsWith('sb-') && k.endsWith('-auth-token')) {
          localStorage.removeItem(k);
        }
      });
    } catch {
      // ignore
    }

    let pendingTimer: ReturnType<typeof setTimeout> | null = null;

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      setUser(nextSession?.user ?? null);
      if (nextSession?.user) {
        if (pendingTimer !== null) clearTimeout(pendingTimer);
        pendingTimer = setTimeout(() => {
          pendingTimer = null;
          fetchRoleAndPermissions(nextSession.user);
        }, 0);
      } else {
        setIsAdmin(false);
        setUserDepartment(null);
        setUserDepartments([]);
        setEffectiveDepartment(null);
        setUserCargo(null);
        setPermissions({});
        setLoading(false);
      }
    });

    supabase.auth.getSession().then(({ data: { session: initialSession } }) => {
      setSession(initialSession);
      setUser(initialSession?.user ?? null);
      if (initialSession?.user) {
        fetchRoleAndPermissions(initialSession.user);
      } else {
        setLoading(false);
      }
    });

    return () => {
      if (pendingTimer !== null) clearTimeout(pendingTimer);
      subscription.unsubscribe();
    };
  }, []);

  async function fetchRoleAndPermissions(authUser: User) {
    const userId = authUser.id;
    const { data: rolesData } = await supabase
      .from('user_roles')
      .select('role, profile_id')
      .eq('user_id', userId);
    const roles = rolesData?.map((r: { role: string; profile_id?: string }) => r.role) ?? [];
    const isUserAdmin = roles.includes('admin');
    setIsAdmin(isUserAdmin);

    // Identifica departamento e cargo do usuário autenticado
    let dept: string | null = (authUser.user_metadata?.departamento as string) || null;
    let cargo: string | null = (authUser.user_metadata?.cargo as string) || null;

    if (authUser.email) {
      const { data: func } = await supabase
        .from('funcionarios')
        .select('departamento, cargo')
        .ilike('email', authUser.email.trim())
        .maybeSingle();
      if (func?.cargo && !cargo) cargo = func.cargo;
      if (func?.departamento && !dept) dept = func.departamento;
    }

    if (!dept) {
      try {
        const { data: prof } = await supabase
          .from('profiles')
          .select('*')
          .eq('id', userId)
          .maybeSingle();
        if (prof && (prof as Record<string, unknown>).departamento) {
          dept = (prof as Record<string, unknown>).departamento as string;
        }
      } catch {
        // ignora se coluna não existir
      }
    }

    let deptsList: string[] = [];
    if (dept && dept !== 'all' && dept !== 'todos') {
      deptsList = dept.split(',').map((d) => d.trim()).filter(Boolean);
    }

    setUserDepartment(dept);
    setUserDepartments(deptsList);
    setEffectiveDepartment(deptsList[0] || dept || null);
    setUserCargo(cargo);

    const profileId = rolesData?.[0]?.profile_id;
    const permsMap: Record<
      string,
      { can_view: boolean; can_create: boolean; can_edit: boolean; can_delete: boolean }
    > = {};

    if (profileId) {
      const { data: permsRes } = await supabase
        .from('access_profile_permissions')
        .select('page, can_view, can_create, can_edit, can_delete')
        .eq('profile_id', profileId);

      permsRes?.forEach(
        (p: { page: string; can_view: boolean; can_create: boolean; can_edit: boolean; can_delete: boolean }) => {
          permsMap[p.page] = {
            can_view: p.can_view,
            can_create: p.can_create,
            can_edit: p.can_edit,
            can_delete: p.can_delete,
          };
        }
      );
    } else if (isUserAdmin) {
      ALL_APP_PAGES.forEach((page) => {
        permsMap[page] = { can_view: true, can_create: true, can_edit: true, can_delete: true };
      });
    }

    // Permissões individuais em user_permissions sobrescrevem/complementam o perfil (quando não-admin)
    const { data: individualPerms } = await supabase
      .from('user_permissions')
      .select('page, can_view, can_create, can_edit, can_delete')
      .eq('user_id', userId)
      .neq('page', 'banned');

    if (individualPerms && individualPerms.length > 0 && !isUserAdmin) {
      individualPerms.forEach(
        (p: { page: string; can_view: boolean; can_create: boolean; can_edit: boolean; can_delete: boolean }) => {
          permsMap[p.page] = {
            can_view: p.can_view,
            can_create: p.can_create,
            can_edit: p.can_edit,
            can_delete: p.can_delete,
          };
        }
      );
    }

    // Privilégio Mínimo (ISO 27001 A.5.15 / LGPD): usuário sem perfil e sem permissões configuradas
    // recebe acesso somente às próprias configurações até o administrador atribuir um perfil.
    if (!isUserAdmin && Object.keys(permsMap).length === 0) {
      permsMap['configuracoes'] = {
        can_view: true,
        can_create: false,
        can_edit: false,
        can_delete: false,
      };
    }

    setPermissions(permsMap);
    setLoading(false);
  }

  async function signOut() {
    clearSensitiveLocalStorage();
    try {
      sessionStorage.removeItem('busato_last_activity_at');
      Object.keys(sessionStorage).forEach((k) => {
        if (k.startsWith('sb-') && k.endsWith('-auth-token')) {
          sessionStorage.removeItem(k);
        }
      });
    } catch {
      // ignore
    }
    setUser(null);
    setSession(null);
    setIsAdmin(false);
    setPermissions({});
    setUserDepartment(null);
    setUserDepartments([]);
    setEffectiveDepartment(null);
    setUserCargo(null);
    await supabase.auth.signOut();
  }

  function hasAccessToDept(_deptName?: string | null): boolean {
    return true;
  }

  function canViewHierarchy(_targetCargo?: string | null, _isSelf = false, _isDirectSubordinate = false): boolean {
    return true;
  }

  const isDepartmentLocked = false;

  return (
    <AuthContext.Provider
      value={{
        user,
        session,
        loading,
        isAdmin,
        userDepartment,
        userDepartments,
        effectiveDepartment,
        isDepartmentLocked,
        userCargo,
        setEffectiveDepartment,
        hasAccessToDept,
        canViewHierarchy,
        permissions,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}
