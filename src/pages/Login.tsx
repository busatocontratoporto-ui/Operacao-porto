import { useState } from 'react';
import { Navigate, useSearchParams } from 'react-router-dom';
import {
  LS_EXTERNAL_PWA_ROUTE_KEY,
  isRunningAsInstalledApp,
} from '@/lib/pwa-alert-engine';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { motion } from 'framer-motion';
import { LogIn, Eye, EyeOff, Lock, ShieldCheck } from 'lucide-react';
import { FastInput } from '@/components/ui/fast-input';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { toast } from 'sonner';
import busatoLogo from '@/assets/busato-logo-full.png';
import loginBg from '@/assets/login-bg.jpg';

export default function Login() {
  const { user, loading: authLoading } = useAuth();
  const [searchParams] = useSearchParams();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  if (authLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="text-muted-foreground text-sm font-semibold tracking-widest uppercase">
          Inicializando Sistema...
        </div>
      </div>
    );
  }
  if (user) return <Navigate to="/" replace />;

  // Se foi instalado como App Android a partir de um link externo de trabalho (/mecanico-campo ou /status-equipamentos),
  // abre direto na tela de trabalho sem cair na tela de login administrativo.
  if (isRunningAsInstalledApp() && searchParams.get('erp') !== '1') {
    try {
      const savedExternal = localStorage.getItem(LS_EXTERNAL_PWA_ROUTE_KEY);
      if (
        savedExternal &&
        (savedExternal.startsWith('/mecanico-campo/') ||
          savedExternal.startsWith('/status-equipamentos/'))
      ) {
        return <Navigate to={savedExternal} replace />;
      }
    } catch {
      // ignore
    }
  }

  async function handleForgotPassword() {
    const cleanEmail = email.trim();
    if (!cleanEmail) {
      toast.error('Digite seu e-mail corporativo para recuperar a senha.');
      return;
    }
    setLoading(true);
    const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    if (error) {
      toast.error('Não foi possível enviar o e-mail de recuperação agora. Tente novamente.');
    } else {
      // Mensagem neutra (OWASP): evita enumeração de contas cadastradas
      toast.success(
        'Se o e-mail estiver cadastrado, enviaremos as instruções de recuperação para sua caixa de entrada.'
      );
    }
    setLoading(false);
  }

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !password) {
      toast.error('Preencha e-mail corporativo e senha.');
      return;
    }

    setLoading(true);
    const { error } = await supabase.auth.signInWithPassword({
      email: cleanEmail,
      password,
    });
    if (error) {
      toast.error('E-mail ou senha incorretos.');
      setLoading(false);
    } else {
      try {
        localStorage.removeItem(LS_EXTERNAL_PWA_ROUTE_KEY);
      } catch {
        // ignore
      }
      window.location.replace('/');
    }
  }

  return (
    <div
      className="min-h-screen flex flex-col items-center justify-center p-4 relative"
      style={{
        backgroundImage: `url(${loginBg})`,
        backgroundSize: 'cover',
        backgroundPosition: 'center',
        backgroundAttachment: 'fixed',
      }}
    >
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm z-0" />

      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.4, ease: 'easeOut' }}
        className="w-full max-w-md relative z-10"
      >
        <div className="bg-white/95 backdrop-blur-xl border border-white/40 shadow-2xl rounded-3xl p-8 sm:p-10 space-y-7 relative overflow-hidden">
          <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-blue-500 via-primary to-blue-500 opacity-80" />

          <div className="text-center space-y-4">
            <div className="mb-2 transition-transform hover:scale-105 duration-300">
              <img
                src={busatoLogo}
                alt="Busato Group"
                className="h-14 w-auto mx-auto object-contain drop-shadow-sm"
              />
            </div>

            <div className="space-y-1">
              <h1 className="text-2xl font-bold tracking-tight text-slate-900">
                Acesso ao Sistema
              </h1>
              <p className="text-sm font-medium text-slate-500">
                Insira suas credenciais corporativas autorizadas
              </p>
            </div>
          </div>

          <form onSubmit={handleLogin} className="space-y-5">
            <div className="space-y-1.5">
              <Label className="text-slate-700 font-semibold">E-mail corporativo</Label>
              <FastInput
                type="email"
                placeholder="seu@busato.com.br"
                value={email}
                onValueChange={setEmail}
                autoComplete="email"
                className="bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-400 focus-visible:ring-primary/50 focus-visible:border-primary/50 transition-all h-12 rounded-xl"
              />
            </div>
            <div className="space-y-1.5">
              <div className="flex justify-between items-center">
                <Label className="text-slate-700 font-semibold">Senha</Label>
                <button
                  type="button"
                  onClick={handleForgotPassword}
                  className="text-[11px] font-semibold text-primary/80 hover:text-primary transition-colors uppercase tracking-wider"
                  disabled={loading}
                >
                  Esqueci a senha
                </button>
              </div>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none">
                  <Lock className="h-4 w-4 text-slate-400" />
                </div>
                <FastInput
                  type={showPassword ? 'text' : 'password'}
                  placeholder="••••••••"
                  value={password}
                  onValueChange={setPassword}
                  autoComplete="current-password"
                  className="bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-400 focus-visible:ring-primary/50 focus-visible:border-primary/50 transition-all h-12 rounded-xl pl-10 pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 transition-colors"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
            <Button
              type="submit"
              className="w-full h-12 rounded-xl bg-primary hover:bg-primary/90 text-white font-semibold text-base shadow-lg shadow-primary/20 transition-all active:scale-[0.98]"
              disabled={loading}
            >
              {loading ? (
                <div className="flex items-center gap-2">
                  <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  <span>Autenticando...</span>
                </div>
              ) : (
                <>
                  <LogIn className="w-5 h-5 mr-2" /> Entrar no Sistema
                </>
              )}
            </Button>
          </form>

          {/* Aviso de Privacidade, LGPD e Acesso Monitorado */}
          <div className="pt-3 border-t border-slate-200/80 space-y-1.5 text-center">
            <p className="text-[11px] font-semibold text-slate-600 flex items-center justify-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              Ambiente Corporativo Protegido • LGPD (Lei 13.709/2018) &amp; ISO 27001
            </p>
            <p className="text-[10px] leading-relaxed text-slate-500">
              Acesso exclusivo a usuários autorizados pela Gestão Busato. Todas as ações e acessos a dados pessoais são monitorados e auditados. Precisa de acesso? Solicite ao Administrador do sistema.
            </p>
          </div>
        </div>

        <div className="mt-6 text-center">
          <p className="text-[11px] font-medium tracking-widest uppercase text-white/50 mb-1">
            Busato Group &copy; {new Date().getFullYear()}
          </p>
          <p className="text-[10px] text-white/40">
            Plataforma de Gestão Corporativa e Operação Porto
          </p>
        </div>
      </motion.div>
    </div>
  );
}
