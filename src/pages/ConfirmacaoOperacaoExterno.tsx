import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import {
  CheckCircle2,
  Clock,
  Loader2,
  MapPin,
  RefreshCw,
  Search,
  ShieldAlert,
  Truck,
  UserCheck,
  ArrowLeftRight,
} from "lucide-react";
import { toast } from "sonner";
import busatoGlobo from "@/assets/busato-globo.png";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";

interface ExternalCcoLinkInfo {
  id: string;
  titulo: string;
  responsavel_nome: string;
  setor_escopo: string;
}

interface ColaboradorItem {
  id: string;
  nome: string;
  cargo: string;
  turno: string;
  letra: string;
  frente_atendimento: string;
}

interface ExternalRegistroItem {
  id: number;
  data: string;
  setor: string;
  tipoEquipamento: string;
  equipamentoNome: string;
  ordemServico: string;
  frenteServico: string;
  atividade: string;
  operador: string;
  placaPrincipal: string;
  placaReserva: string | null;
  statusApresentacao: string;
  horarioProgramadoApresentacao: string;
  horarioApresentacao: string;
  observacaoExtra?: string;
  confirmacaoCampo?: {
    confirmado?: boolean;
    confirmadoEm?: string;
    horarioCurto?: string;
    confirmadoPor?: string;
  };
}

interface CardDraftState {
  placaPrincipal: string;
  usarReserva: boolean;
  placaReserva: string;
  operador: string;
  frenteServico: string;
  statusApresentacao: "NO_HORARIO" | "ATRASADO" | "NAO_APRESENTOU";
  horarioApresentacao: string;
  observacao: string;
}

function formatDateBr(iso?: string | null): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return iso || "—";
  const [y, m, d] = iso.slice(0, 10).split("-");
  return `${d}/${m}/${y}`;
}

const LS_CONFIRMADOR_KEY = "busato_cco_confirmador_nome_v1";

export default function ConfirmacaoOperacaoExterno() {
  const { token } = useParams<{ token: string }>();
  const [searchParams, setSearchParams] = useSearchParams();

  const initialDateParam = searchParams.get("data") || "";
  const focusIdParam = searchParams.get("id") || "";
  const focusOpParam = searchParams.get("op") || "";

  const [loading, setLoading] = useState(true);
  const [valid, setValid] = useState(true);
  const [invalidReason, setInvalidReason] = useState("");
  const [linkInfo, setLinkInfo] = useState<ExternalCcoLinkInfo | null>(null);
  const [selectedDate, setSelectedDate] = useState<string>(initialDateParam);
  const [datasDisponiveis, setDatasDisponiveis] = useState<string[]>([]);
  const [registros, setRegistros] = useState<ExternalRegistroItem[]>([]);
  const [colaboradores, setColaboradores] = useState<ColaboradorItem[]>([]);
  const [placasFrota, setPlacasFrota] = useState<string[]>([]);
  const [locaisFrente, setLocaisFrente] = useState<string[]>([]);

  const [confirmadorNome, setConfirmadorNome] = useState<string>(() => {
    try {
      return localStorage.getItem(LS_CONFIRMADOR_KEY) || "";
    } catch {
      return "";
    }
  });

  const [busca, setBusca] = useState<string>(focusOpParam);
  const [abaStatus, setAbaStatus] = useState<"TODOS" | "PENDENTES" | "CONFIRMADOS">("TODOS");
  const [drafts, setDrafts] = useState<Record<number, CardDraftState>>({});
  const [savingId, setSavingId] = useState<number | null>(null);

  const buildDraftFromRecord = (r: ExternalRegistroItem): CardDraftState => ({
    placaPrincipal: r.placaPrincipal || "",
    usarReserva: Boolean(r.placaReserva && String(r.placaReserva).trim() !== ""),
    placaReserva: r.placaReserva || "",
    operador: r.operador === "A DEFINIR" ? "" : r.operador || "",
    frenteServico: r.frenteServico || "",
    statusApresentacao:
      r.statusApresentacao === "ATRASADO"
        ? "ATRASADO"
        : r.statusApresentacao === "NAO_APRESENTOU"
        ? "NAO_APRESENTOU"
        : "NO_HORARIO",
    horarioApresentacao:
      r.horarioApresentacao || r.horarioProgramadoApresentacao || "07:00",
    observacao: r.observacaoExtra || "",
  });

  const loadContext = useCallback(
    async (dateOverride?: string) => {
      if (!token) {
        setValid(false);
        setInvalidReason("Token de confirmação ausente.");
        setLoading(false);
        return;
      }
      setLoading(true);
      try {
        const db = supabase as any;
        const { data, error } = await db.rpc("get_external_cco_context", {
          p_token: token,
          p_date: dateOverride !== undefined ? dateOverride || null : selectedDate || null,
        });

        if (error) {
          // Fallback caso a migração RPC externa ainda não tenha sido rodada e o usuário esteja autenticado
          const targetDt =
            dateOverride ||
            selectedDate ||
            new Date().toISOString().slice(0, 10);
          const [{ data: regRows }, { data: funcRows }] = await Promise.all([
            db.from("busato_registros").select("payload").eq("data", targetDt).order("id"),
            supabase
              .from("funcionarios")
              .select("id, nome, cargo, turno, letra, frente_atendimento")
              .neq("status_colaborador", "DESLIGADO"),
          ]);

          if (Array.isArray(regRows)) {
            setValid(true);
            setLinkInfo({
              id: "direct",
              titulo: "Confirmação Diária CCO",
              responsavel_nome: "",
              setor_escopo: "TODOS",
            });
            setSelectedDate(targetDt);
            const regs = regRows.map((x: any) => x.payload).filter(Boolean);
            setRegistros(regs);
            setColaboradores((funcRows || []) as ColaboradorItem[]);
            const nextDrafts: Record<number, CardDraftState> = {};
            regs.forEach((r: ExternalRegistroItem) => {
              nextDrafts[r.id] = buildDraftFromRecord(r);
            });
            setDrafts(nextDrafts);
            return;
          }

          setValid(false);
          setInvalidReason(
            "Para acesso externo sem login no celular, aplique a migração SQL (20261203190000_cco_external_checkin_links.sql) no SQL Editor do Supabase."
          );
          return;
        }

        if (!data?.valid) {
          setValid(false);
          setInvalidReason(data?.reason || "Link inválido ou desativado.");
          return;
        }

        setValid(true);
        setLinkInfo(data.link);
        setSelectedDate(data.data);
        setDatasDisponiveis(Array.isArray(data.datas_disponiveis) ? data.datas_disponiveis : []);
        const regs: ExternalRegistroItem[] = Array.isArray(data.registros) ? data.registros : [];
        setRegistros(regs);
        setColaboradores(Array.isArray(data.colaboradores) ? data.colaboradores : []);
        setPlacasFrota(Array.isArray(data.placas) ? data.placas : []);
        setLocaisFrente(Array.isArray(data.locais) ? data.locais : []);

        const nextDrafts: Record<number, CardDraftState> = {};
        regs.forEach((r) => {
          nextDrafts[r.id] = buildDraftFromRecord(r);
        });
        setDrafts(nextDrafts);
      } finally {
        setLoading(false);
      }
    },
    [token, selectedDate]
  );

  useEffect(() => {
    loadContext(initialDateParam || undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const handleDateChange = (newDate: string) => {
    setSelectedDate(newDate);
    const next = new URLSearchParams(searchParams);
    if (newDate) next.set("data", newDate);
    setSearchParams(next, { replace: true });
    loadContext(newDate);
  };

  const updateDraft = (id: number, patch: Partial<CardDraftState>) => {
    setDrafts((prev) => ({
      ...prev,
      [id]: { ...(prev[id] || ({} as CardDraftState)), ...patch },
    }));
  };

  const handleConfirmRecord = async (r: ExternalRegistroItem) => {
    const d = drafts[r.id] || buildDraftFromRecord(r);
    const placaLimpa = d.placaPrincipal.trim().toUpperCase();
    const operadorLimpo = d.operador.trim().toUpperCase();
    const frenteLimpa = d.frenteServico.trim().toUpperCase();

    if (!placaLimpa || placaLimpa === "A DEFINIR") {
      toast.error("Informe a placa do equipamento antes de confirmar.");
      return;
    }
    if (d.statusApresentacao !== "NAO_APRESENTOU" && !operadorLimpo) {
      toast.error("Informe o nome do motorista / operador do turno.");
      return;
    }
    if (!frenteLimpa) {
      toast.error("Informe a frente de serviço / local de atuação.");
      return;
    }

    setSavingId(r.id);
    try {
      try {
        if (confirmadorNome.trim()) {
          localStorage.setItem(LS_CONFIRMADOR_KEY, confirmadorNome.trim());
        }
      } catch {
        // ignore
      }

      const db = supabase as any;
      const { data: res, error } = await db.rpc("submit_external_cco_confirmation", {
        p_token: token,
        p_registro_id: r.id,
        p_placa_principal: placaLimpa,
        p_placa_reserva: d.usarReserva && d.placaReserva.trim() ? d.placaReserva.trim().toUpperCase() : null,
        p_operador: operadorLimpo || "SEM OPERADOR",
        p_frente_servico: frenteLimpa,
        p_status_apresentacao: d.statusApresentacao,
        p_horario_apresentacao: d.horarioApresentacao || "07:00",
        p_observacao: d.observacao.trim(),
        p_confirmado_por: confirmadorNome.trim() || operadorLimpo,
      });

      if (error || !res?.ok) {
        // Fallback direto quando autenticado caso RPC ainda não esteja instalada
        if (error) {
          const nowBr = new Date().toLocaleString("pt-BR");
          const horaCurta = new Date().toTimeString().slice(0, 5);
          const reservaVal =
            d.usarReserva && d.placaReserva.trim()
              ? d.placaReserva.trim().toUpperCase()
              : null;
          const fallbackPayload: ExternalRegistroItem = {
            ...r,
            placaPrincipal: placaLimpa,
            placaReserva: reservaVal,
            operador: operadorLimpo || "SEM OPERADOR",
            frenteServico: frenteLimpa,
            statusApresentacao: d.statusApresentacao,
            horarioApresentacao: d.horarioApresentacao || "07:00",
            observacaoExtra: d.observacao.trim() || r.observacaoExtra,
            confirmacaoCampo: {
              confirmado: true,
              confirmadoEm: nowBr,
              horarioCurto: horaCurta,
              confirmadoPor: confirmadorNome.trim() || operadorLimpo,
            },
          };
          const { error: upErr } = await db
            .from("busato_registros")
            .update({ payload: fallbackPayload, updated_at: new Date().toISOString() })
            .eq("id", r.id);
          if (!upErr) {
            setRegistros((prev) =>
              prev.map((item) => (item.id === r.id ? fallbackPayload : item))
            );
            setDrafts((prev) => ({
              ...prev,
              [r.id]: buildDraftFromRecord(fallbackPayload),
            }));
            toast.success("Confirmado! Mesa do CCO atualizada em tempo real.");
            return;
          }
        }
        toast.error(res?.error || error?.message || "Falha ao confirmar no CCO.");
        return;
      }

      const updatedPayload = res.payload as ExternalRegistroItem;
      setRegistros((prev) =>
        prev.map((item) => (item.id === r.id ? updatedPayload : item))
      );
      setDrafts((prev) => ({
        ...prev,
        [r.id]: buildDraftFromRecord(updatedPayload),
      }));
      toast.success("Confirmado! Mesa do CCO atualizada em tempo real.");
    } finally {
      setSavingId(null);
    }
  };

  const stats = useMemo(() => {
    const total = registros.length;
    const confirmados = registros.filter((r) => r.confirmacaoCampo?.confirmado).length;
    return { total, confirmados, pendentes: total - confirmados };
  }, [registros]);

  const filteredRegistros = useMemo(() => {
    const q = busca.trim().toUpperCase();
    const list = registros.filter((r) => {
      const isConf = Boolean(r.confirmacaoCampo?.confirmado);
      if (abaStatus === "PENDENTES" && isConf) return false;
      if (abaStatus === "CONFIRMADOS" && !isConf) return false;

      if (q) {
        const hay = `${r.equipamentoNome} ${r.tipoEquipamento} ${r.placaPrincipal} ${
          r.placaReserva || ""
        } ${r.operador} ${r.frenteServico} ${r.ordemServico} ${r.atividade}`.toUpperCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    // Destaca no topo o item vindo do link direto (?id=...)
    if (focusIdParam) {
      const targetId = Number(focusIdParam);
      return [...list].sort((a, b) => {
        if (a.id === targetId) return -1;
        if (b.id === targetId) return 1;
        return 0;
      });
    }
    return list;
  }, [registros, abaStatus, busca, focusIdParam]);

  if (!loading && !valid) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-2xl p-6 text-center shadow-sm space-y-3">
          <div className="w-12 h-12 rounded-full bg-rose-100 text-rose-600 flex items-center justify-center mx-auto">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <h1 className="text-lg font-bold text-slate-900">Link Indisponível</h1>
          <p className="text-sm text-slate-600">{invalidReason}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 pb-12">
      {/* Datalists nativos para seleção rápida no celular + digitação livre */}
      <datalist id="cco-ext-placas">
        {placasFrota.map((p) => (
          <option key={p} value={p} />
        ))}
      </datalist>
      <datalist id="cco-ext-colaboradores">
        {colaboradores.map((c) => (
          <option key={c.id} value={c.nome}>
            {c.cargo} • Letra {c.letra}
          </option>
        ))}
      </datalist>
      <datalist id="cco-ext-locais">
        {locaisFrente.map((l) => (
          <option key={l} value={l} />
        ))}
      </datalist>

      {/* Cabeçalho Fixo Mobile */}
      <header className="bg-slate-900 text-white sticky top-0 z-20 shadow-md">
        <div className="max-w-3xl mx-auto px-4 py-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src={busatoGlobo}
              alt="Busato"
              className="w-8 h-8 rounded-lg bg-white/10 p-1 shrink-0"
            />
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-bold truncate">
                Confirmação Diária — CCO ao Vivo
              </h1>
              <p className="text-[11px] text-slate-300 truncate">
                {linkInfo?.titulo || "Operação Porto"} • Atualize Placa, Motorista e Frente
              </p>
            </div>
          </div>

          <Button
            variant="secondary"
            size="sm"
            className="h-8 text-xs gap-1.5 shrink-0"
            onClick={() => loadContext(selectedDate)}
            disabled={loading}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            Atualizar
          </Button>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-3 sm:px-4 pt-4 space-y-3">
        {/* Barra de Data, Responsável e Resumo */}
        <div className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-sm space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="text-[11px] font-bold uppercase text-slate-500 block mb-1">
                Data da Operação
              </label>
              <div className="flex gap-1.5">
                <Input
                  type="date"
                  value={selectedDate}
                  onChange={(e) => handleDateChange(e.target.value)}
                  className="h-9 text-xs font-semibold"
                />
                {datasDisponiveis.length > 0 && (
                  <select
                    className="h-9 rounded-md border border-slate-200 bg-slate-50 px-2 text-xs font-medium"
                    value={selectedDate}
                    onChange={(e) => handleDateChange(e.target.value)}
                  >
                    {datasDisponiveis.map((dt) => (
                      <option key={dt} value={dt}>
                        {formatDateBr(dt)}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>

            <div>
              <label className="text-[11px] font-bold uppercase text-slate-500 block mb-1">
                Seu Nome (Quem está confirmando)
              </label>
              <Input
                value={confirmadorNome}
                onChange={(e) => setConfirmadorNome(e.target.value)}
                placeholder="Ex: Encarregado / Motorista..."
                className="h-9 text-xs"
              />
            </div>
          </div>

          {/* Placar Rápido */}
          <div className="grid grid-cols-3 gap-2 pt-1">
            <button
              type="button"
              onClick={() => setAbaStatus("TODOS")}
              className={`rounded-lg p-2 text-center border transition-all ${
                abaStatus === "TODOS"
                  ? "border-blue-600 bg-blue-50/70"
                  : "border-slate-200 bg-slate-50"
              }`}
            >
              <div className="text-[10px] font-bold uppercase text-slate-500">Total Dia</div>
              <div className="text-lg font-extrabold text-slate-900">{stats.total}</div>
            </button>
            <button
              type="button"
              onClick={() => setAbaStatus("PENDENTES")}
              className={`rounded-lg p-2 text-center border transition-all ${
                abaStatus === "PENDENTES"
                  ? "border-amber-500 bg-amber-50"
                  : "border-slate-200 bg-slate-50"
              }`}
            >
              <div className="text-[10px] font-bold uppercase text-amber-700">Pendentes</div>
              <div className="text-lg font-extrabold text-amber-600">{stats.pendentes}</div>
            </button>
            <button
              type="button"
              onClick={() => setAbaStatus("CONFIRMADOS")}
              className={`rounded-lg p-2 text-center border transition-all ${
                abaStatus === "CONFIRMADOS"
                  ? "border-emerald-600 bg-emerald-50"
                  : "border-slate-200 bg-slate-50"
              }`}
            >
              <div className="text-[10px] font-bold uppercase text-emerald-700">Confirmados</div>
              <div className="text-lg font-extrabold text-emerald-600">{stats.confirmados}</div>
            </button>
          </div>

          {/* Busca Rápida */}
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <Input
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder="Buscar seu nome, placa, equipamento, frente ou O.S..."
              className="pl-9 h-9 text-xs"
            />
          </div>
        </div>

        {/* Lista de Cards de Confirmação */}
        {loading ? (
          <div className="py-16 flex flex-col items-center justify-center gap-2 text-slate-500">
            <Loader2 className="w-6 h-6 animate-spin text-blue-600" />
            <span className="text-xs">Carregando programação do dia...</span>
          </div>
        ) : filteredRegistros.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
            Nenhum atendimento encontrado para {formatDateBr(selectedDate)} com este filtro.
            {busca && (
              <div className="mt-2">
                <Button variant="outline" size="sm" onClick={() => setBusca("")}>
                  Limpar busca
                </Button>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            {filteredRegistros.map((r) => {
              const d = drafts[r.id] || buildDraftFromRecord(r);
              const isConfirmed = Boolean(r.confirmacaoCampo?.confirmado);
              const isHighlighted = focusIdParam && Number(focusIdParam) === r.id;

              return (
                <div
                  key={r.id}
                  className={`bg-white rounded-xl border p-3.5 shadow-sm transition-all space-y-3 ${
                    isHighlighted
                      ? "border-blue-600 ring-2 ring-blue-500/20"
                      : isConfirmed
                      ? "border-emerald-300"
                      : "border-slate-200"
                  }`}
                >
                  {/* Topo do Card: Equipamento, Horário, OS e Status */}
                  <div className="flex items-start justify-between gap-2 flex-wrap">
                    <div>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <Badge variant="outline" className="text-[10px] font-bold bg-slate-100">
                          {r.setor}
                        </Badge>
                        <span className="text-xs font-mono text-slate-500">
                          <Clock className="w-3 h-3 inline mr-0.5" />
                          {r.horarioProgramadoApresentacao || "07:00"}
                        </span>
                        {r.ordemServico && (
                          <span className="text-[11px] font-mono font-semibold text-blue-700">
                            OS {r.ordemServico}
                          </span>
                        )}
                      </div>
                      <h3 className="text-sm font-bold text-slate-900 mt-1">
                        {r.equipamentoNome}
                      </h3>
                    </div>

                    {isConfirmed ? (
                      <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Confirmado {r.confirmacaoCampo?.horarioCurto || ""}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-800">
                        Pendente
                      </span>
                    )}
                  </div>

                  {/* Descrição da Demanda / Atividade de Limpeza */}
                  {r.atividade && (
                    <div className="bg-slate-50 border border-slate-200/80 rounded-lg px-3 py-2 text-xs text-slate-700">
                      <span className="font-bold text-slate-900">Demanda: </span>
                      {r.atividade}
                    </div>
                  )}

                  {/* Campos Editáveis: Placa, Motorista e Frente de Serviço */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div>
                      <label className="text-[11px] font-bold text-slate-600 flex items-center gap-1 mb-1">
                        <Truck className="w-3.5 h-3.5 text-blue-600" />
                        Placa Principal *
                      </label>
                      <Input
                        list="cco-ext-placas"
                        value={d.placaPrincipal}
                        onChange={(e) =>
                          updateDraft(r.id, { placaPrincipal: e.target.value.toUpperCase() })
                        }
                        placeholder="Ex: TOR0C66"
                        className="h-9 text-xs font-mono font-bold uppercase"
                      />
                    </div>

                    <div>
                      <label className="text-[11px] font-bold text-slate-600 flex items-center gap-1 mb-1">
                        <UserCheck className="w-3.5 h-3.5 text-blue-600" />
                        Motorista / Operador *
                      </label>
                      <Input
                        list="cco-ext-colaboradores"
                        value={d.operador}
                        onChange={(e) =>
                          updateDraft(r.id, { operador: e.target.value.toUpperCase() })
                        }
                        placeholder="Selecione ou digite o nome"
                        className="h-9 text-xs font-semibold uppercase"
                      />
                    </div>

                    <div>
                      <label className="text-[11px] font-bold text-slate-600 flex items-center gap-1 mb-1">
                        <MapPin className="w-3.5 h-3.5 text-blue-600" />
                        Frente de Serviço / Local *
                      </label>
                      <Input
                        list="cco-ext-locais"
                        value={d.frenteServico}
                        onChange={(e) =>
                          updateDraft(r.id, { frenteServico: e.target.value.toUpperCase() })
                        }
                        placeholder="Ex: PÍER 01 / PÁTIO..."
                        className="h-9 text-xs font-semibold uppercase"
                      />
                    </div>
                  </div>

                  {/* Opção de Troca p/ Placa Reserva + Status Apresentação */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() =>
                        updateDraft(r.id, {
                          usarReserva: !d.usarReserva,
                          placaReserva: !d.usarReserva ? d.placaReserva : "",
                        })
                      }
                      className={`inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-md border transition-colors ${
                        d.usarReserva
                          ? "bg-amber-50 border-amber-400 text-amber-800"
                          : "bg-slate-50 border-slate-200 text-slate-600"
                      }`}
                    >
                      <ArrowLeftRight className="w-3.5 h-3.5" />
                      {d.usarReserva ? "Com Placa Reserva" : "Substituir p/ Reserva?"}
                    </button>

                    <div className="flex items-center gap-1">
                      {(
                        [
                          ["NO_HORARIO", "Na Frente"],
                          ["ATRASADO", "Com Atraso"],
                          ["NAO_APRESENTOU", "Sem Operação"],
                        ] as const
                      ).map(([stKey, stLabel]) => (
                        <button
                          key={stKey}
                          type="button"
                          onClick={() => updateDraft(r.id, { statusApresentacao: stKey })}
                          className={`px-2.5 py-1 rounded-md text-[11px] font-bold border transition-all ${
                            d.statusApresentacao === stKey
                              ? stKey === "NO_HORARIO"
                                ? "bg-emerald-600 text-white border-emerald-600"
                                : stKey === "ATRASADO"
                                ? "bg-amber-500 text-white border-amber-500"
                                : "bg-rose-600 text-white border-rose-600"
                              : "bg-white text-slate-600 border-slate-200"
                          }`}
                        >
                          {stLabel}
                        </button>
                      ))}
                    </div>
                  </div>

                  {d.usarReserva && (
                    <div className="bg-amber-50/70 border border-amber-200 rounded-lg p-2.5">
                      <label className="text-[11px] font-bold text-amber-800 block mb-1">
                        Placa Reserva que está operando no lugar da titular:
                      </label>
                      <Input
                        list="cco-ext-placas"
                        value={d.placaReserva}
                        onChange={(e) =>
                          updateDraft(r.id, { placaReserva: e.target.value.toUpperCase() })
                        }
                        placeholder="Digite a placa reserva..."
                        className="h-8 text-xs font-mono font-bold uppercase bg-white"
                      />
                    </div>
                  )}

                  {/* Botão de Confirmação ao Vivo */}
                  <Button
                    type="button"
                    onClick={() => handleConfirmRecord(r)}
                    disabled={savingId === r.id}
                    className={`w-full h-10 text-xs font-bold gap-2 ${
                      isConfirmed
                        ? "bg-emerald-600 hover:bg-emerald-700 text-white"
                        : "bg-blue-600 hover:bg-blue-700 text-white"
                    }`}
                  >
                    {savingId === r.id ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        Enviando para o CCO...
                      </>
                    ) : isConfirmed ? (
                      <>
                        <CheckCircle2 className="w-4 h-4" />
                        Atualizar Confirmação no CCO
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="w-4 h-4" />
                        Confirmar Placa, Motorista e Frente
                      </>
                    )}
                  </Button>
                </div>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}
