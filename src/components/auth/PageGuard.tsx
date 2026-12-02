import React from 'react';
import { useNavigate, Navigate } from 'react-router-dom';
import { usePermissions } from '@/hooks/usePermissions';
import { useAuth } from '@/contexts/AuthContext';
import { ShieldAlert, Home } from 'lucide-react';
import { Button } from '@/components/ui/button';

const PAGE_ROUTE_MAP: { key: string; path: string }[] = [
  { key: 'dashboard', path: '/' },
  { key: 'gestao_pessoas', path: '/gestao-pessoas' },
  { key: 'colaboradores', path: '/colaboradores' },
  { key: 'ponto', path: '/ponto' },
  { key: 'ferias', path: '/ferias' },
  { key: 'atestados', path: '/atestados' },
  { key: 'gestao_equipamentos', path: '/equipamentos/cadastro' },
  { key: 'medicao_porto', path: '/medicao-porto/lancamentos' },
  { key: 'cco_painel', path: '/cco' },
  { key: 'cco_programacao', path: '/cco/programacao' },
  { key: 'cco_operacao', path: '/cco/operacao' },
  { key: 'cco_corretivas', path: '/cco/corretivas' },
  { key: 'cco_medicao', path: '/cco/medicao' },
  { key: 'cco_relatorios', path: '/cco/relatorios' },
  { key: 'cco_cadastros', path: '/cco/cadastros' },
  { key: 'eventos', path: '/eventos' },
  { key: 'evolucao', path: '/evolucao' },
  { key: 'notificacoes', path: '/notificacoes' },
  { key: 'configuracoes', path: '/configuracoes' },
  { key: 'admin', path: '/admin' },
];

export function AccessDenied() {
  const navigate = useNavigate();
  const { canView } = usePermissions();
  const fallbackRoute = PAGE_ROUTE_MAP.find((item) => canView(item.key))?.path || '/configuracoes';
  return (
    <div className="min-h-[70vh] flex flex-col items-center justify-center text-center p-6 space-y-4">
      <div className="p-4 bg-destructive/10 text-destructive rounded-full">
        <ShieldAlert className="w-12 h-12" />
      </div>
      <h2 className="text-2xl font-bold tracking-tight">Acesso Restrito</h2>
      <p className="text-muted-foreground text-sm max-w-md">
        Seu perfil de acesso não possui permissão para visualizar este módulo ou página.
        Se você acredita que isto é um erro, solicite a liberação de acesso ao Administrador do sistema.
      </p>
      <Button onClick={() => navigate(fallbackRoute)} variant="outline" className="gap-2">
        <Home className="w-4 h-4" /> Voltar para o Início
      </Button>
    </div>
  );
}

export function PageGuard({ pageKey, children }: { pageKey: string; children: React.ReactNode }) {
  const { canView } = usePermissions();
  const { isAdmin, loading } = useAuth();

  if (loading) return null;
  if (isAdmin || canView(pageKey)) {
    return <>{children}</>;
  }

  // Se a rota for o Dashboard ('/') e o usuário não tiver permissão de ver o dashboard,
  // redireciona automaticamente para o primeiro módulo permitido.
  if (pageKey === 'dashboard') {
    const firstAllowed = PAGE_ROUTE_MAP.find((item) => item.key !== 'dashboard' && canView(item.key));
    if (firstAllowed) {
      return <Navigate to={firstAllowed.path} replace />;
    }
  }

  return <AccessDenied />;
}
