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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  ColaboradorNameSelect,
  type ColaboradorOption,
} from '@/components/colaboradores/ColaboradorSearchSelect';

export interface EquipamentoExternalLinkRow {
  id: string;
  token: string;
  titulo: string;
  responsavel_nome: string;
  tipo_escopo: string;
  ativo: boolean;
  last_used_at?: string | null;
  created_at: string;
}

interface LinksStatusEquipamentosModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tiposDisponiveis: string[];
  colaboradores: ColaboradorOption[];
  onEnsureCloudSync?: () => Promise<void>;
}

const FALLBACK_CADASTRO_ID = 'equipamentos_external_links_v1';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

function generateSecureToken(): string {
  const bytes = new Uint8Array(18);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function LinksStatusEquipamentosModal({
  open,
  onOpenChange,
  tiposDisponiveis,
  colaboradores,
  onEnsureCloudSync,
}: LinksStatusEquipamentosModalProps) {
  const { user } = useAuth();
  const [links, setLinks] = useState<EquipamentoExternalLinkRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [usingFallbackStore, setUsingFallbackStore] = useState(false);

  const [titulo, setTitulo] = useState('');
  const [responsavelNome, setResponsavelNome] = useState('');
  const [tipoEscopo, setTipoEscopo] = useState('TODOS');

  const loadFallbackLinks = useCallback(async (): Promise<EquipamentoExternalLinkRow[]> => {
    const { data } = await db
      .from('busato_cadastros')
      .select('payload')
      .eq('id', FALLBACK_CADASTRO_ID)
      .maybeSingle();
    const list = data?.payload?.links;
    return Array.isArray(list) ? (list as EquipamentoExternalLinkRow[]) : [];
  }, []);

  const saveFallbackLinks = useCallback(
    async (nextLinks: EquipamentoExternalLinkRow[]) => {
      await db.from('busato_cadastros').upsert({
        id: FALLBACK_CADASTRO_ID,
        payload: { links: nextLinks, updatedAt: new Date().toISOString() },
        updated_at: new Date().toISOString(),
      });
    },
    []
  );

  const fetchLinks = useCallback(async () => {
    setLoading(true);
    try {
      const { data, error } = await db
        .from('equipamentos_external_links')
        .select('*')
        .order('created_at', { ascending: false });

      if (!error && Array.isArray(data)) {
        setUsingFallbackStore(false);
        setLinks(data as EquipamentoExternalLinkRow[]);
        return;
      }

      // Fallback transparente em busato_cadastros caso a tabela SQL ainda não tenha sido criada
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
      if (onEnsureCloudSync) {
        onEnsureCloudSync().catch(() => {});
      }
    } else if (!open) {
      wasOpenRef.current = false;
    }
  }, [open, fetchLinks, onEnsureCloudSync]);

  const buildLinkUrl = (token: string) =>
    `${window.location.origin}/status-equipamentos/${token}`;

  const copyLink = async (token: string) => {
    const url = buildLinkUrl(token);
    try {
      await navigator.clipboard.writeText(url);
      toast.success('Link copiado para a área de transferência!');
    } catch {
      toast.info(`Copie o link: ${url}`);
    }
  };

  const shareWhatsApp = (lnk: EquipamentoExternalLinkRow) => {
    const url = buildLinkUrl(lnk.token);
    const escopoTxt =
      lnk.tipo_escopo && lnk.tipo_escopo !== 'TODOS'
        ? `\n*Tipo de Equipamento:* ${lnk.tipo_escopo}`
        : '\n*Filtro:* Selecione o Tipo de Equipamento na tela';
    const saudacao = lnk.responsavel_nome ? `Olá, *${lnk.responsavel_nome}*!` : 'Olá!';

    const msg = [
      `${saudacao}`,
      '',
      `🔧 *Atualização de Status de Equipamentos — Frota Porto*`,
      `📋 *Link:* ${lnk.titulo}${escopoTxt}`,
      '',
      'Neste link aparecem *apenas os equipamentos que não estão confirmados rodando na programação do dia*. Selecione o tipo de equipamento e atualize o status de cada máquina:',
      url,
    ].join('\n');

    window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank', 'noopener,noreferrer');
  };

  const handleCreateLink = async () => {
    const cleanTitle =
      titulo.trim() ||
      (responsavelNome.trim()
        ? `Status Frota — ${responsavelNome.trim()}`
        : 'Atualização de Status — Gestor de Frotas');

    setCreating(true);
    try {
      if (onEnsureCloudSync) {
        await onEnsureCloudSync().catch(() => {});
      }

      const token = generateSecureToken();
      const newRow: EquipamentoExternalLinkRow = {
        id: crypto.randomUUID ? crypto.randomUUID() : `eq-lnk-${Date.now()}`,
        token,
        titulo: cleanTitle,
        responsavel_nome: responsavelNome.trim(),
        tipo_escopo: tipoEscopo || 'TODOS',
        ativo: true,
        created_at: new Date().toISOString(),
      };

      if (!usingFallbackStore) {
        const { data, error } = await db
          .from('equipamentos_external_links')
          .insert({
            token: newRow.token,
            titulo: newRow.titulo,
            responsavel_nome: newRow.responsavel_nome,
            tipo_escopo: newRow.tipo_escopo,
            ativo: true,
            created_by: user?.id || null,
          })
          .select('*')
          .single();

        if (!error && data) {
          setLinks((prev) => [data as EquipamentoExternalLinkRow, ...prev]);
          setTitulo('');
          await copyLink(newRow.token);
          return;
        }
      }

      // Fallback em busato_cadastros
      setUsingFallbackStore(true);
      const next = [newRow, ...links];
      await saveFallbackLinks(next);
      setLinks(next);
      setTitulo('');
      await copyLink(newRow.token);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erro ao gerar link externo.');
    } finally {
      setCreating(false);
    }
  };

  const handleToggleLink = async (lnk: EquipamentoExternalLinkRow) => {
    const nextAtivo = !lnk.ativo;
    if (!usingFallbackStore) {
      const { error } = await db
        .from('equipamentos_external_links')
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
    if (!window.confirm('Deseja excluir este link externo permanentemente?')) return;
    if (!usingFallbackStore) {
      const { error } = await db.from('equipamentos_external_links').delete().eq('id', id);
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
            Links Externos — Atualização de Status da Frota
          </DialogTitle>
          <DialogDescription className="text-xs leading-relaxed">
            Envie ao Gestor de Frotas / Manutenção. No link aparecem{' '}
            <strong>apenas os equipamentos que não estão confirmados rodando na programação</strong>,
            com filtro por Tipo de Equipamento e sincronização automática com Gestão Equipamentos e CCO.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 pt-1 min-w-0">
          {/* Formulário de Criação (mesmo padrão de Gestão de Pessoas) */}
          <div className="p-3.5 rounded-xl bg-muted/30 border border-border space-y-3 min-w-0">
            <h4 className="text-[11px] font-bold uppercase tracking-wider text-primary">
              Gerar Novo Link para Gestor de Frotas
            </h4>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className="space-y-1 min-w-0">
                <Label className="text-xs">Identificação do Link</Label>
                <Input
                  value={titulo}
                  onChange={(e) => setTitulo(e.target.value)}
                  placeholder="Ex: Frota Porto — Manutenção Diária"
                  className="h-9 text-xs"
                />
              </div>

              <div className="space-y-1 min-w-0">
                <Label className="text-xs">Gestor de Frotas / Responsável</Label>
                <ColaboradorNameSelect
                  colaboradores={colaboradores}
                  value={responsavelNome}
                  onValueChange={setResponsavelNome}
                  placeholder="Selecionar ou digitar nome"
                  allowClear
                  allowCustom
                />
              </div>

              <div className="space-y-1 min-w-0">
                <Label className="text-xs">Escopo de Tipo</Label>
                <Select value={tipoEscopo} onValueChange={setTipoEscopo}>
                  <SelectTrigger className="h-9 text-xs">
                    <SelectValue placeholder="Todos os Tipos" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="TODOS" className="text-xs font-semibold">
                      Todos os Tipos (filtra na tela)
                    </SelectItem>
                    {tiposDisponiveis.map((t) => (
                      <SelectItem key={t} value={t} className="text-xs">
                        Somente {t}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <p className="text-[11px] text-muted-foreground leading-snug">
                Equipamentos já confirmados operando na Mesa do CCO ficam ocultos automaticamente.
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

          {/* Lista de Links Criados */}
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
                Nenhum link externo criado ainda. Clique em <strong>"Gerar e Copiar Link"</strong> acima.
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
                          {lnk.tipo_escopo && lnk.tipo_escopo !== 'TODOS' && (
                            <Badge variant="outline" className="text-[10px] px-1.5 py-0">
                              {lnk.tipo_escopo}
                            </Badge>
                          )}
                          {lnk.responsavel_nome && (
                            <Badge
                              variant="outline"
                              className="text-[10px] px-1.5 py-0 max-w-[160px] truncate"
                            >
                              {lnk.responsavel_nome}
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
                          title="Enviar link via WhatsApp"
                        >
                          <MessageCircle className="w-3 h-3 mr-1" /> WhatsApp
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
                          title="Abrir página externa"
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
