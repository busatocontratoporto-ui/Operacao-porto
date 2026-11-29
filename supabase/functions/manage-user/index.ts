import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

function getCorsHeaders(req: Request) {
  const origin = req.headers.get('Origin') || '';
  const envAllowed = (Deno.env.get('ALLOWED_ORIGINS') || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  const isAllowed =
    envAllowed.includes(origin) ||
    /^https:\/\/[a-z0-9-]+\.vercel\.app$/i.test(origin) ||
    /^https:\/\/([a-z0-9-]+\.)?busato\.com\.br$/i.test(origin) ||
    /^http:\/\/localhost:(8080|5173|3000)$/i.test(origin);

  return {
    'Access-Control-Allow-Origin': isAllowed ? origin : envAllowed[0] || 'https://operacao-porto.vercel.app',
    'Vary': 'Origin',
    'Access-Control-Allow-Headers':
      'authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
  };
}

function validatePassword(password: string): string | null {
  if (!password || password.length < 10) return 'A senha deve ter no mínimo 10 caracteres.';
  if (!/[A-Z]/.test(password)) return 'A senha deve conter ao menos uma letra maiúscula.';
  if (!/[a-z]/.test(password)) return 'A senha deve conter ao menos uma letra minúscula.';
  if (!/[0-9]/.test(password)) return 'A senha deve conter ao menos um número.';
  if (!/[^A-Za-z0-9]/.test(password)) return 'A senha deve conter ao menos um símbolo.';
  return null;
}

serve(async (req) => {
  const corsHeaders = getCorsHeaders(req);
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return new Response(JSON.stringify({ error: 'Token de autenticação ausente.' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey);

    const supabaseClient = createClient(supabaseUrl, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: authHeader } },
    });
    const {
      data: { user: caller },
    } = await supabaseClient.auth.getUser();

    if (!caller) {
      return new Response(JSON.stringify({ error: 'Não autorizado.' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const { data: roles } = await supabaseAdmin
      .from('user_roles')
      .select('role')
      .eq('user_id', caller.id)
      .eq('role', 'admin');

    if (!roles || roles.length === 0) {
      return new Response(JSON.stringify({ error: 'Apenas administradores.' }), {
        status: 403,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const writeAudit = async (action: string, targetId?: string, details?: Record<string, unknown>) => {
      try {
        await supabaseAdmin.from('audit_log').insert({
          action,
          table_name: 'auth.users',
          record_id: targetId || null,
          user_id: caller.id,
          new_data: details || null,
        });
      } catch {
        // auditoria silenciosa
      }
    };

    const { action, user_id, email, full_name, password, departamento } = await req.json();

    if (action === 'list_users') {
      const {
        data: { users },
        error,
      } = await supabaseAdmin.auth.admin.listUsers();
      if (error) throw error;

      const { data: profiles } = await supabaseAdmin.from('profiles').select('*');
      const { data: allRoles } = await supabaseAdmin.from('user_roles').select('*');

      const now = new Date();
      const result =
        profiles?.map((p) => {
          const authUser = users.find((u) => u.id === p.id);
          const userRoles = allRoles?.filter((r) => r.user_id === p.id);
          const bannedUntil = authUser?.banned_until ? new Date(authUser.banned_until) : null;
          const isBanned = bannedUntil != null && bannedUntil > now;
          return {
            id: p.id,
            email: p.email,
            full_name: p.full_name,
            role: userRoles?.[0]?.role || 'user',
            profile_id: userRoles?.[0]?.profile_id || null,
            departamento:
              (authUser?.user_metadata?.departamento as string) || (p as Record<string, unknown>)?.departamento || null,
            banned: isBanned,
          };
        }) || [];

      return new Response(JSON.stringify({ success: true, users: result }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (!user_id) {
      return new Response(JSON.stringify({ error: 'ID do usuário não informado.' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (action === 'update') {
      const updates: Record<string, unknown> = {};
      if (email) updates.email = String(email).trim().toLowerCase();

      const userMetaUpdates: Record<string, unknown> = {};
      if (full_name !== undefined) userMetaUpdates.full_name = full_name;
      if (departamento !== undefined) userMetaUpdates.departamento = departamento;
      if (Object.keys(userMetaUpdates).length > 0) {
        updates.user_metadata = userMetaUpdates;
      }

      if (Object.keys(updates).length > 0) {
        const { error } = await supabaseAdmin.auth.admin.updateUserById(user_id, updates);
        if (error) throw error;
      }

      if (full_name) {
        try {
          await supabaseAdmin.from('profiles').update({ full_name }).eq('id', user_id);
        } catch {
          // ignore
        }
      }
      if (email) {
        try {
          await supabaseAdmin.from('profiles').update({ email }).eq('id', user_id);
        } catch {
          // ignore
        }
      }
      if (departamento !== undefined) {
        try {
          await supabaseAdmin.from('profiles').update({ departamento }).eq('id', user_id);
        } catch {
          // ignore
        }
      }

      await writeAudit('user_updated', user_id, { email, full_name, departamento });
      return new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (action === 'ban') {
      if (user_id === caller.id) {
        return new Response(JSON.stringify({ error: 'Você não pode bloquear sua própria conta.' }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      const { error } = await supabaseAdmin.auth.admin.updateUserById(user_id, {
        ban_duration: '876000h',
      });
      if (error) throw error;

      await writeAudit('user_banned', user_id);
      return new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (action === 'unban') {
      const { error } = await supabaseAdmin.auth.admin.updateUserById(user_id, {
        ban_duration: 'none',
      });
      if (error) throw error;

      await writeAudit('user_unbanned', user_id);
      return new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (action === 'change_password') {
      const pwdErr = validatePassword(String(password || ''));
      if (pwdErr) {
        return new Response(JSON.stringify({ error: pwdErr }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      const { error } = await supabaseAdmin.auth.admin.updateUserById(user_id, { password });
      if (error) throw error;

      await writeAudit('password_changed', user_id);
      return new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (action === 'delete') {
      if (user_id === caller.id) {
        return new Response(JSON.stringify({ error: 'Você não pode excluir sua própria conta.' }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      await supabaseAdmin.from('user_permissions').delete().eq('user_id', user_id);
      await supabaseAdmin.from('user_roles').delete().eq('user_id', user_id);
      await supabaseAdmin.from('profiles').delete().eq('id', user_id);
      const { error } = await supabaseAdmin.auth.admin.deleteUser(user_id);
      if (error) throw error;

      await writeAudit('user_deleted', user_id);
      return new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    return new Response(JSON.stringify({ error: 'Ação inválida.' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: (err as Error)?.message || 'Erro interno.' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
