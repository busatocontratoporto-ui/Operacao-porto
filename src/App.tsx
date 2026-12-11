import React, { useEffect } from "react";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { toast } from "sonner";
import { AuthProvider, useAuth } from "./contexts/AuthContext";
import { useOfflineSync } from "./hooks/useOfflineSync";
import { SESSION_IDLE_TIMEOUT_MS, SESSION_IDLE_WARNING_MS } from "@/lib/security";
import { logAudit } from "@/lib/audit";
import AppLayout from "./components/layout/AppLayout";
import Index from "./pages/Index";
import Configuracoes from "./pages/Configuracoes";
import Admin from "./pages/Admin";
import Login from "./pages/Login";
import ResetPassword from "./pages/ResetPassword";
import NotFound from "./pages/NotFound";
import FuncionarioProfile from "./pages/FuncionarioProfile";
import Eventos from "./pages/Eventos";
import Colaboradores from "./pages/Colaboradores";
import GestaoPessoasPainel from "./pages/GestaoPessoasPainel";
import Ponto from "./pages/Ponto";
import LancamentoPontoExterno from "./pages/LancamentoPontoExterno";
import ConfirmacaoOperacaoExterno from "./pages/ConfirmacaoOperacaoExterno";
import AtualizacaoStatusEquipamentosExterno from "./pages/AtualizacaoStatusEquipamentosExterno";
import MecanicoCampoExterno from "./pages/MecanicoCampoExterno";
import Ferias from "./pages/Ferias";
import Atestados from "./pages/Atestados";
import EvolucaoContrato from "./pages/EvolucaoContrato";
import GestaoNotificacoes from "./pages/GestaoNotificacoes";
import CCO from "./pages/CCO";
import MedicaoPorto from "./pages/MedicaoPorto";
import GestaoEquipamentos from "./pages/GestaoEquipamentos";
import { PWAUpdateHandler } from "./components/PWAUpdateHandler";
import { PageGuard } from "./components/auth/PageGuard";
import { usePermissions } from "./hooks/usePermissions";

class ErrorBoundary extends React.Component<
  React.PropsWithChildren,
  { hasError: boolean; errorId: string; errorMessage: string; errorStack: string }
> {
  constructor(props: React.PropsWithChildren) {
    super(props);
    this.state = { hasError: false, errorId: "", errorMessage: "", errorStack: "" };
  }
  static getDerivedStateFromError(error: Error) {
    const errorId = Math.random().toString(36).substring(2, 8).toUpperCase();
    return {
      hasError: true,
      errorId,
      errorMessage: error?.message || String(error),
      errorStack: error?.stack || "",
    };
  }
  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error("[ErrorBoundary] Erro capturado:", error, info);
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-background">
          <div className="text-center space-y-4 max-w-2xl p-8">
            <div className="text-6xl">⚠️</div>
            <h1 className="text-2xl font-bold text-foreground">Algo deu errado</h1>
            <p className="text-muted-foreground text-sm">
              Ocorreu um erro inesperado. Informe o código abaixo ao suporte técnico caso o problema persista.
            </p>
            {import.meta.env.DEV && (
              <div className="bg-destructive/10 text-destructive text-left p-4 rounded-md overflow-auto max-h-48 text-xs font-mono">
                <p className="font-bold mb-1">Error: {this.state.errorMessage}</p>
                <pre className="whitespace-pre-wrap">{this.state.errorStack}</pre>
              </div>
            )}
            <p className="text-xs text-muted-foreground font-mono">Código do incidente: {this.state.errorId}</p>
            <button
              onClick={() => window.location.reload()}
              className="px-6 py-2 bg-primary text-primary-foreground rounded-lg text-sm font-medium hover:bg-primary/90 transition-colors"
            >
              Recarregar página
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 5,
      gcTime: 1000 * 60 * 10,
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});

function AdminGuard({ children }: { children: React.ReactNode }) {
  const { isAdmin, loading } = useAuth();
  const { canView } = usePermissions();
  if (loading) return null;
  if (!isAdmin && !canView("admin")) return <Navigate to="/" replace />;
  return <>{children}</>;
}

function ProtectedRoutes() {
  const { user, loading, signOut } = useAuth();

  useOfflineSync();

  // Guardrail ISO 27001 / LGPD: encerramento automático de sessão após 45 min sem atividade
  // (também valida timestamp ao acordar computador/trocar aba via visibilitychange/focus)
  useEffect(() => {
    if (!user) return;
    const ACTIVITY_KEY = "busato_last_activity_at";
    let warnTimer: ReturnType<typeof setTimeout>;
    let logoutTimer: ReturnType<typeof setTimeout>;

    const expireSession = async () => {
      clearTimeout(warnTimer);
      clearTimeout(logoutTimer);
      await logAudit({
        action: 'session_idle_timeout',
        table_name: 'auth.sessions',
        new_data: { reason: '45min_inactivity' },
      });
      toast.info('Sessão encerrada automaticamente por inatividade.');
      await signOut();
    };

    const resetTimers = () => {
      try {
        sessionStorage.setItem(ACTIVITY_KEY, String(Date.now()));
      } catch {
        // ignore
      }
      clearTimeout(warnTimer);
      clearTimeout(logoutTimer);
      warnTimer = setTimeout(() => {
        toast.warning(
          'Sua sessão será encerrada em 2 minutos por inatividade (política de segurança). Interaja com a tela para continuar.',
          { duration: 15000 }
        );
      }, SESSION_IDLE_WARNING_MS);
      logoutTimer = setTimeout(expireSession, SESSION_IDLE_TIMEOUT_MS);
    };

    const checkElapsedOnWake = () => {
      if (document.visibilityState === "hidden") return;
      try {
        const last = Number(sessionStorage.getItem(ACTIVITY_KEY) || "0");
        if (last > 0 && Date.now() - last >= SESSION_IDLE_TIMEOUT_MS) {
          expireSession();
          return;
        }
      } catch {
        // ignore
      }
    };

    // Se já veio de uma aba hibernada há mais de 45min, encerra de imediato
    checkElapsedOnWake();

    const events = ['mousemove', 'keydown', 'click', 'scroll', 'touchstart'];
    events.forEach((ev) => window.addEventListener(ev, resetTimers, { passive: true }));
    window.addEventListener('focus', checkElapsedOnWake);
    document.addEventListener('visibilitychange', checkElapsedOnWake);
    resetTimers();

    return () => {
      clearTimeout(warnTimer);
      clearTimeout(logoutTimer);
      events.forEach((ev) => window.removeEventListener(ev, resetTimers));
      window.removeEventListener('focus', checkElapsedOnWake);
      document.removeEventListener('visibilitychange', checkElapsedOnWake);
    };
  }, [user, signOut]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="text-muted-foreground text-sm">Carregando...</div>
      </div>
    );
  }

  if (!user) return <Navigate to="/login" replace />;

  return (
    <ErrorBoundary>
      <Routes>
        <Route element={<AppLayout />}>
          <Route path="/" element={<PageGuard pageKey="dashboard"><Index /></PageGuard>} />

          {/* Gestão de Pessoas */}
          <Route path="/gestao-pessoas" element={<PageGuard pageKey="gestao_pessoas"><GestaoPessoasPainel /></PageGuard>} />
          <Route path="/colaboradores" element={<PageGuard pageKey="colaboradores"><Colaboradores /></PageGuard>} />
          <Route path="/cadastro" element={<Navigate to="/colaboradores" replace />} />
          <Route path="/funcionario/:id" element={<PageGuard pageKey="colaboradores"><FuncionarioProfile /></PageGuard>} />
          <Route path="/ponto" element={<PageGuard pageKey="ponto"><Ponto /></PageGuard>} />
          <Route path="/ferias" element={<PageGuard pageKey="ferias"><Ferias /></PageGuard>} />
          <Route path="/atestados" element={<PageGuard pageKey="atestados"><Atestados /></PageGuard>} />
          <Route path="/ausencias" element={<Navigate to="/ponto" replace />} />
          <Route path="/organograma" element={<Navigate to="/colaboradores" replace />} />

          {/* Operações, Contratos & SSMA */}
          <Route path="/equipamentos" element={<Navigate to="/equipamentos/cadastro" replace />} />
          <Route path="/equipamentos/:tab" element={<PageGuard pageKey="gestao_equipamentos"><GestaoEquipamentos /></PageGuard>} />
          <Route path="/medicao-porto" element={<Navigate to="/medicao-porto/lancamentos" replace />} />
          <Route path="/medicao-porto/:tab" element={<PageGuard pageKey="medicao_porto"><MedicaoPorto /></PageGuard>} />
          <Route path="/cco" element={<PageGuard pageKey="cco"><CCO /></PageGuard>} />
          <Route path="/cco/:tab" element={<PageGuard pageKey="cco"><CCO /></PageGuard>} />
          <Route path="/eventos" element={<PageGuard pageKey="eventos"><Eventos /></PageGuard>} />
          <Route path="/evolucao" element={<PageGuard pageKey="evolucao"><EvolucaoContrato /></PageGuard>} />
          <Route path="/notificacoes" element={<PageGuard pageKey="notificacoes"><GestaoNotificacoes /></PageGuard>} />

          {/* Sistema */}
          <Route path="/configuracoes" element={<PageGuard pageKey="configuracoes"><Configuracoes /></PageGuard>} />
          <Route path="/admin" element={<AdminGuard><Admin /></AdminGuard>} />

          {/* Redirecionamento limpo de URLs antigas desativadas */}
          <Route path="/desempenho/*" element={<Navigate to="/colaboradores" replace />} />
          <Route path="/feedbacks/*" element={<Navigate to="/colaboradores" replace />} />
          <Route path="/treinamentos" element={<Navigate to="/eventos" replace />} />
          <Route path="/assessments" element={<Navigate to="/colaboradores" replace />} />
          <Route path="/disc/*" element={<Navigate to="/colaboradores" replace />} />
          <Route path="/sucessao" element={<Navigate to="/colaboradores" replace />} />
          <Route path="/cadastro-metas" element={<Navigate to="/colaboradores" replace />} />
          <Route path="/novo" element={<Navigate to="/colaboradores" replace />} />
        </Route>
        <Route path="*" element={<NotFound />} />
      </Routes>
    </ErrorBoundary>
  );
}

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <Sonner />
      <PWAUpdateHandler />
      <BrowserRouter>
        <AuthProvider>
          <Routes>
            <Route path="/login" element={<Login />} />
            <Route path="/reset-password" element={<ResetPassword />} />
            <Route path="/lancamento-ponto/:token" element={<LancamentoPontoExterno />} />
            <Route path="/confirmacao-cco/:token" element={<ConfirmacaoOperacaoExterno />} />
            <Route path="/status-equipamentos/:token" element={<AtualizacaoStatusEquipamentosExterno />} />
            <Route path="/mecanico-campo/:token" element={<MecanicoCampoExterno />} />
            <Route path="/*" element={<ProtectedRoutes />} />
          </Routes>
        </AuthProvider>
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;
