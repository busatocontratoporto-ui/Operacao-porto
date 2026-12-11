import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Copy,
  ExternalLink,
  Link2,
  Loader2,
  MessageCircle,
  Plus,
  Power,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import {
  ColaboradorNameSelect,
  type ColaboradorOption,
} from '@/components/colaboradores/ColaboradorSearchSelect';
import {
  FALLBACK_MECANICO_DOC_ID,
  PRIORIDADE_MECANICO_META,
  ensureFallbackOrdensSyncedToTable,
  generateUuidV4,
  sortOrdensFilaAtiva,
  type MecanicoCampoExternalLink,
  type OrdemMecanicoCampo,
} from '@/lib/mecanico-campo-service';

interface LinksMecanicoCampoModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  colaboradores: ColaboradorOption[];
  ordensAtivas: OrdemMecanicoCampo[];
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

function generateSecureToken(): string {
  const bytes = new Uint8Array(18);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function LinksMecanicoCampoModal({
  open,
  onOpenChange,
  colaboradores,
  ordensAtivas,
}: LinksMecanicoCampoModalProps) {
  const { user } = useAuth();
  const [links, setLinks] = useState<MecanicoCampoExternalLink[]>([]);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [usingFallbackStore, setUsingFallbackStore] = useState(false);

  const [titulo, setTitulo] = useState('');
  const [mecanicoNome, setMecanicoNome] = useState('');

  const loadFallbackLinks = useCallback(async (): Promise<MecanicoCampoExternalLink[]> => {
    const { data } = await db
      .from('busato_cadastros')
      .select('payload')
      .eq('id', FALLBACK_MECANICO_DOC_ID)
      .maybeSingle();
    const list = data?.payload?.links;
    return Array.isArray(list) ? (list as MecanicoCampoExternalLink[]) : [];
  }, []);

  const saveFallbackLinks = useCallback(async (nextLinks: MecanicoCampoExternalLink[]) => {
    const { data } = await db
      .from('busato_cadastros')
      .select('payload')
      .eq('id', FALLBACK_MECANICO_DOC_ID)
      .maybeSingle();
    const current = (data?.payload as Record<string, unknown>) || { ordens: [] };
    const nowIso = new Date().toISOString();
    await db.from('busato_cadastros').upsert({
      id: FALLBACK_MECANICO_DOC_ID,
      payload: { ...current, links: nextLinks, updatedAt: nowIso },
      updated_at: nowIso,
    });
  }, []);

  const fetchLinks = useCallback(async () => {
    setLoading(true);
    try {
      const { data, error } = await db
        .from('mecanico_campo_links')
        .select('*')
        .order('created_at', { ascending: false });

      if (!error && Array.isArray(data)) {
        setUsingFallbackStore(false);
        setLinks(data as MecanicoCampoExternalLink[]);
        return;
      }

      setUsingFallbackStore(true);
      const fb = await loadFallbackLinks();
      setLinks(fb);
    } finally {
      setLoading(false);
    }
  }, [loadFallbackLinks]);

  const wasOpenRef = useRef(false);
  useEffect(() => {
    if (open && !wasOpenRef.current) {
      wasOpenRef.current = true;
      fetchLinks();
      ensureFallbackOrdensSyncedToTable().catch(() => {});
    } else if (!open) {
      wasOpenRef.current = false;
    }
  }, [open, fetchLinks]);

  const buildLinkUrl = (token: string) =>
    `${window.location.origin}/mecanico-campo/${token}`;

  const copyLink = async (token: string) => {
    const url = buildLinkUrl(token);
    try {
      await navigator.clipboard.writeText(url);
      toast.success('Link do Mecânico de Campo copiado!');
    } catch {
      toast.info(`Copie o link: ${url}`);
    }
  };

  const shareWhatsApp = (lnk: MecanicoCampoExternalLink) => {
    const url = buildLinkUrl(lnk.token);
    const filaEscopo = sortOrdensFilaAtiva(
      ordensAtivas.filter(
        (o) =>
          !lnk.mecanico_nome ||
          !o.mecanico_nome ||
          o.mecanico_nome.trim().toUpperCase() === lnk.mecanico_nome.trim().toUpperCase()
      )
    );

    const linhasFila =
      filaEscopo.length > 0
        ? filaEscopo
            .slice(0, 10)
            .map((o, idx) => {
              const prio = PRIORIDADE_MECANICO_META[o.prioridade]?.shortLabel || o.prioridade;
              const loc = o.local_detalhe ? `${o.local_tipo} (${o.local_detalhe})` : o.local_tipo;
              return `*${o.sequencia || idx + 1}º* — *${o.placa}* (${o.tipo_equipamento}) • [${prio}] • 📍 ${loc} — _${o.defeito_relatado}_`;
            })
            .join('\n')
        : '_Nenhuma demanda pendente na fila neste momento._';

    const saudacao = lnk.mecanico_nome ? `Olá, *${lnk.mecanico_nome}*!` : 'Olá!';
    const msg = [
      saudacao,
      '',
      '👨‍🔧 *Fila de Atendimento — Mecânico de Campo (Frota Porto)*',
      `📋 *Painel:* ${lnk.titulo}`,
      '',
      '*Sequência e Prioridade de Atendimento:*',
      linhasFila,
      '',
      '👉 *Acesse o link abaixo ao chegar em cada equipamento* para registrar chegada, o que foi consertado e o direcionamento da máquina:',
      url,
    ].join('\n');

    window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank', 'noopener,noreferrer');
  };

  const handleCreateLink = async () => {
    const cleanTitle =
      titulo.trim() ||
      (mecanicoNome.trim()
        ? `Mecânico de Campo — ${mecanicoNome.trim()}`
        : 'Painel Mobile — Mecânico de Campo');

    setCreating(true);
    try {
      const token = generateSecureToken();
      const newRow: MecanicoCampoExternalLink = {
        id: generateUuidV4(),
        token,
        titulo: cleanTitle,
        mecanico_nome: mecanicoNome.trim(),
        ativo: true,
        created_at: new Date().toISOString(),
      };

      const { data, error } = await db
        .from('mecanico_campo_links')
        .insert({
          token: newRow.token,
          titulo: newRow.titulo,
          mecanico_nome: newRow.mecanico_nome,
          ativo: true,
          created_by: user?.id || null,
        })
        .select('*')
        .single();

      if (!error && data) {
        setUsingFallbackStore(false);
        setLinks((prev) => [data as MecanicoCampoExternalLink, ...prev]);
        setTitulo('');
        await copyLink(newRow.token);
        return;
      }

      setUsingFallbackStore(true);
      const next = [newRow, ...links];
      await saveFallbackLinks(next);
      setLinks(next);
      setTitulo('');
      await copyLink(newRow.token);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erro ao gerar link do mecânico.');
    } finally {
      setCreating(false);
    }
  };

  const handleToggleLink = async (lnk: MecanicoCampoExternalLink) => {
    const nextAtivo = !lnk.ativo;
    if (!usingFallbackStore) {
      const { error } = await db
        .from('mecanico_campo_links')
        .update({ ativo: nextAtivo })
        .eq('id', lnk.id);
      if (!error) {
        setLinks((prev) => prev.map((x) => (x.id === lnk.id ? { ...x, ativo: nextAtivo } : x)));
        toast.success(nextAtivo ? 'Link reativado!' : 'Link desativado.');
        return;
      }
    }

    const next = links.map((x) => (x.id === lnk.id ? { ...x, ativo: nextAtivo } : x));
    await saveFallbackLinks(next);
    setLinks(next);
    toast.success(nextAtivo ? 'Link reativado!' : 'Link desativado.');
  };

  const handleDeleteLink = async (id: string) => {
    if (!window.confirm('Deseja excluir este link do Mecânico de Campo?')) return;
    if (!usingFallbackStore) {
      const { error } = await db.from('mecanico_campo_links').delete().eq('id', id);
      if (!error) {
        setLinks((prev) => prev.filter((x) => x.id !== id));
        toast.success('Link removido.');
        return;
      }
    }

    const next = links.filter((x) => x.id !== id);
    await saveFallbackLinks(next);
    setLinks(next);
    toast.success('Link removido.');
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl w-[calc(100%-2rem)] max-h-[88vh] overflow-y-auto overflow-x-hidden p-4 sm:p-5">
        <DialogHeader className="pr-6">
          <DialogTitle className="flex items-center gap-2 text-base sm:text-lg">
            <Link2 className="w-4 h-4 text-primary shrink-0" />
            Link &amp; Fila Mobile — Mecânico de Campo
          </DialogTitle>
          <DialogDescription className="text-xs leading-relaxed">
            Envie para o celular do Mecânico de Campo. Ele visualiza a fila na{' '}
            <strong>sequência e prioridade definidas</strong>, marca quando{' '}
            <strong>chegou no equipamento</strong>, informa <strong>o que consertou</strong> e o{' '}
            <strong>direcionamento da máquina</strong> (integrado automaticamente com Frota e CCO).
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 pt-1 min-w-0">
          <div className="p-3.5 rounded-xl bg-muted/30 border border-border space-y-3 min-w-0">
            <h4 className="text-[11px] font-bold uppercase tracking-wider text-primary">
              Gerar Novo Link para Mecânico de Campo
            </h4>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div className="space-y-1 min-w-0">
                <Label className="text-xs">Identificação do Link</Label>
                <Input
                  value={titulo}
                  onChange={(e) => setTitulo(e.target.value)}
                  placeholder="Ex: Mecânico de Campo — Turno Dia"
                  className="h-9 text-xs"
                />
              </div>

              <div className="space-y-1 min-w-0">
                <Label className="text-xs">Mecânico Dedicado (Opcional)</Label>
                <ColaboradorNameSelect
                  colaboradores={colaboradores}
                  value={mecanicoNome}
                  onValueChange={setMecanicoNome}
                  placeholder="Todos os mecânicos (ou selecione um)"
                  allowClear
                  allowCustom
                />
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <p className="text-[11px] text-muted-foreground leading-snug">
                O botão <strong>WhatsApp</strong> já envia a sequência atualizada da fila junto com o link.
              </p>
              <Button
                size="sm"
                onClick={handleCreateLink}
                disabled={creating}
                className="w-full sm:w-auto h-8 text-xs shrink-0"
              >
                {creating ? (
                  <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
                ) : (
                  <Plus className="w-3.5 h-3.5 mr-1.5" />
                )}
                Gerar e Copiar Link
              </Button>
            </div>
          </div>

          <div className="space-y-2 min-w-0">
            <h4 className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              Links Cadastrados ({links.length})
            </h4>

            {loading && links.length === 0 ? (
              <div className="py-6 flex items-center justify-center gap-2 text-xs text-muted-foreground">
                <Loader2 className="w-4 h-4 animate-spin" /> Carregando links...
              </div>
            ) : links.length === 0 ? (
              <div className="text-center py-6 text-xs text-muted-foreground border border-dashed border-border rounded-xl px-3">
                Nenhum link criado ainda. Clique em <strong>"Gerar e Copiar Link"</strong> acima.
              </div>
            ) : (
              <div className="space-y-2 max-h-[260px] overflow-y-auto pr-1">
                {links.map((lnk) => {
                  const fullUrl = buildLinkUrl(lnk.token);
                  return (
                    <div
                      key={lnk.id}
                      className={`p-3 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 min-w-0 ${
                        lnk.ativo
                          ? 'bg-card border-border'
                          : 'bg-muted/30 border-border/50 opacity-70'
                      }`}
                    >
                      <div className="min-w-0 flex-1 overflow-hidden space-y-0.5">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-bold text-xs sm:text-sm text-foreground truncate">
                            {lnk.titulo}
                          </span>
                          <Badge
                            variant={lnk.ativo ? 'default' : 'secondary'}
                            className="text-[10px] px-1.5 py-0"
                          >
                            {lnk.ativo ? 'Ativo' : 'Inativo'}
                          </Badge>
                          {lnk.mecanico_nome && (
                            <Badge
                              variant="outline"
                              className="text-[10px] px-1.5 py-0 max-w-[180px] truncate"
                            >
                              {lnk.mecanico_nome}
                            </Badge>
                          )}
                        </div>
                        <p
                          className="text-[11px] font-mono text-muted-foreground truncate"
                          title={fullUrl}
                        >
                          {fullUrl}
                        </p>
                      </div>

                      <div className="flex items-center justify-end gap-1 shrink-0 flex-wrap">
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-7 px-2.5 text-xs border-emerald-500/40 text-emerald-700 hover:bg-emerald-500/10"
                          onClick={() => shareWhatsApp(lnk)}
                          title="Enviar fila ordenada + link via WhatsApp"
                        >
                          <MessageCircle className="w-3 h-3 mr-1" /> WhatsApp Fila
                        </Button>

                        <Button
                          variant="outline"
                          size="sm"
                          className="h-7 px-2.5 text-xs"
                          onClick={() => copyLink(lnk.token)}
                        >
                          <Copy className="w-3 h-3 mr-1" /> Copiar
                        </Button>

                        <Button
                          variant="outline"
                          size="icon"
                          className="h-7 w-7"
                          asChild
                          title="Abrir tela do mecânico"
                        >
                          <a href={fullUrl} target="_blank" rel="noopener noreferrer">
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        </Button>

                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7"
                          onClick={() => handleToggleLink(lnk)}
                          title={lnk.ativo ? 'Desativar link' : 'Reativar link'}
                        >
                          <Power
                            className={`w-3.5 h-3.5 ${
                              lnk.ativo ? 'text-emerald-600' : 'text-muted-foreground'
                            }`}
                          />
                        </Button>

                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-destructive"
                          onClick={() => handleDeleteLink(lnk.id)}
                          title="Excluir link"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
