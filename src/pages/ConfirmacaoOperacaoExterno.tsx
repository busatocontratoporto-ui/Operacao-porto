import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Loader2,
  MapPin,
  RefreshCw,
  RotateCcw,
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
import {
  CONTRACTUAL_SERVICE_LINES,
  RegistroOperacional,
  getFamiliaRealDaPlacaFrota,
  inferFamiliaEsperadaDaLinha,
  resolveLinhaAtendimentoForRecord,
} from "@/lib/busato-service";
import { FROTA_PORTO_SEED } from "@/lib/frota-porto-seed";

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

function normPlaca(raw?: string | null): string {
  return String(raw || "")
    .replace(/[\s-]/g, "")
    .trim()
    .toUpperCase();
}

function isPlacaValida(raw?: string | null): boolean {
  const n = normPlaca(raw);
  return Boolean(n && !["ADEFINIR", "SPLACA", "NULL", "SEMPLACA"].includes(n));
}

function familyDatalistId(familia?: string): string {
  if (!familia) return "cco-ext-placas";
  const slug = familia
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .toLowerCase();
  return `cco-ext-placas-${slug}`;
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
  const [abaStatus, setAbaStatus] = useState<"TODOS" | "PENDENTES" | "CONFIRMADOS" | "CONFLITOS">("TODOS");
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

  const inspectRecordAndDraft = useCallback(
    (r: ExternalRegistroItem, draftOverride?: CardDraftState) => {
      const d = draftOverride || drafts[r.id] || buildDraftFromRecord(r);
      const resolved = resolveLinhaAtendimentoForRecord(r as unknown as RegistroOperacional);
      const spec = resolved.tagContrato
        ? CONTRACTUAL_SERVICE_LINES.find(
            (s) => s.tagContrato.toUpperCase() === resolved.tagContrato.toUpperCase()
          )
        : undefined;

      const linhaNome = resolved.linhaNome;
      const placaTitularContrato = spec?.placaTitular || "";
      const placaReservaContrato = spec?.placaReserva || "";
      const familiaEsperada = inferFamiliaEsperadaDaLinha(linhaNome, r.tipoEquipamento);

      const reservaLimpa =
        d.usarReserva && d.placaReserva.trim() ? d.placaReserva.trim().toUpperCase() : "";
      const principalLimpa = d.placaPrincipal.trim().toUpperCase();
      const placaEfetiva = reservaLimpa || principalLimpa;
      const normEfetiva = normPlaca(placaEfetiva);

      const familiaReal = getFamiliaRealDaPlacaFrota(placaEfetiva);
      const tipoIncompativel =
        d.statusApresentacao !== "NAO_APRESENTOU" &&
        isPlacaValida(placaEfetiva) &&
        Boolean(familiaEsperada) &&
        Boolean(familiaReal) &&
        familiaEsperada.toUpperCase() !== familiaReal.toUpperCase();

      const alterouTitularDireto =
        d.statusApresentacao !== "NAO_APRESENTOU" &&
        Boolean(placaTitularContrato) &&
        !d.usarReserva &&
        isPlacaValida(principalLimpa) &&
        normPlaca(principalLimpa) !== normPlaca(placaTitularContrato);

      const isNoite = String(r.horarioProgramadoApresentacao || "07:00") >= "18:00";
      const conflitosConfirmados: string[] = [];
      const conflitosProgramados: string[] = [];

      if (d.statusApresentacao !== "NAO_APRESENTOU" && isPlacaValida(placaEfetiva)) {
        for (const other of registros) {
          if (other.id === r.id) continue;
          const otherNoite = String(other.horarioProgramadoApresentacao || "07:00") >= "18:00";
          if (otherNoite !== isNoite) continue;
          if (other.statusApresentacao === "NAO_APRESENTOU") continue;

          const otherRes = String(other.placaReserva || "").trim().toUpperCase();
          const otherUsaRes = isPlacaValida(otherRes);
          const otherPlate = otherUsaRes
            ? otherRes
            : String(other.placaPrincipal || "").trim().toUpperCase();

          if (normPlaca(otherPlate) === normEfetiva) {
            const otherLinha = resolveLinhaAtendimentoForRecord(
              other as unknown as RegistroOperacional
            ).linhaNome;
            if (other.confirmacaoCampo?.confirmado) {
              if (!conflitosConfirmados.includes(otherLinha)) {
                conflitosConfirmados.push(otherLinha);
              }
            } else {
              if (!conflitosProgramados.includes(otherLinha)) {
                conflitosProgramados.push(otherLinha);
              }
            }
          }
        }
      }

      const temConflitoCritico = conflitosConfirmados.length > 0 || tipoIncompativel;

      return {
        linhaNome,
        tagContrato: resolved.tagContrato,
        placaTitularContrato,
        placaReservaContrato,
        familiaEsperada,
        familiaReal,
        placaEfetiva,
        principalLimpa,
        reservaLimpa,
        tipoIncompativel,
        alterouTitularDireto,
        conflitosConfirmados,
        conflitosProgramados,
        temConflitoCritico,
      };
    },
    [drafts, registros]
  );

  const fleetPlatesCatalog = useMemo(() => {
    const map = new Map<string, { placa: string; familia: string }>();
    for (const item of FROTA_PORTO_SEED) {
      if (item.situacao === "Inativo") continue;
      const p = String(item.placa || "").trim().toUpperCase();
      if (!isPlacaValida(p)) continue;
      map.set(normPlaca(p), { placa: p, familia: item.tipoFamiliaCCO || "" });
    }
    for (const raw of placasFrota) {
      const p = String(raw || "").trim().toUpperCase();
      if (!isPlacaValida(p)) continue;
      const k = normPlaca(p);
      if (!map.has(k)) {
        map.set(k, { placa: p, familia: getFamiliaRealDaPlacaFrota(p) || "" });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.placa.localeCompare(b.placa));
  }, [placasFrota]);

  const familiasDatalist = useMemo(() => {
    const set = new Set<string>();
    for (const item of fleetPlatesCatalog) {
      if (item.familia) set.add(item.familia);
    }
    return Array.from(set);
  }, [fleetPlatesCatalog]);

  const handleConfirmRecord = async (r: ExternalRegistroItem) => {
    const d = drafts[r.id] || buildDraftFromRecord(r);
    const placaLimpa = d.placaPrincipal.trim().toUpperCase();
    const reservaLimpa = d.usarReserva ? d.placaReserva.trim().toUpperCase() : "";
    const operadorLimpo = d.operador.trim().toUpperCase();
    const frenteLimpa = d.frenteServico.trim().toUpperCase();

    if (!placaLimpa || placaLimpa === "A DEFINIR") {
      toast.error("Informe a placa do equipamento antes de confirmar.");
      return;
    }
    if (d.usarReserva && (!reservaLimpa || reservaLimpa === "A DEFINIR")) {
      toast.error("Informe a Placa Reserva que está operando ou desmarque a substituição.");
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

    const check = inspectRecordAndDraft(r, d);
    if (d.statusApresentacao !== "NAO_APRESENTOU") {
      if (check.conflitosConfirmados.length > 0) {
        toast.error(
          `Bloqueado: A placa ${check.placaEfetiva} já está CONFIRMADA na linha "${check.conflitosConfirmados.join(
            ", "
          )}" neste turno! Corrija a placa para não duplicar o equipamento.`
        );
        return;
      }

      if (check.tipoIncompativel) {
        const okTipo = window.confirm(
          `ATENÇÃO — EQUIPAMENTO DE OUTRA FAMÍLIA:\n\n` +
            `• Linha de Atendimento: ${check.linhaNome} (${check.familiaEsperada})\n` +
            `• Placa informada: ${check.placaEfetiva} (${check.familiaReal})\n\n` +
            `Tem certeza que ${check.placaEfetiva} está atendendo esta linha?`
        );
        if (!okTipo) return;
      }

      if (check.conflitosProgramados.length > 0) {
        const okProg = window.confirm(
          `ATENÇÃO — PLACA ESCALADA EM OUTRA LINHA:\n\n` +
            `A placa ${check.placaEfetiva} está prevista na linha "${check.conflitosProgramados.join(
              ", "
            )}" neste mesmo turno.\n\n` +
            `Confirma que ${check.placaEfetiva} foi remanejada para atender "${check.linhaNome}"?`
        );
        if (!okProg) return;
      }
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

  const inspectionsById = useMemo(() => {
    const m: Record<number, ReturnType<typeof inspectRecordAndDraft>> = {};
    for (const r of registros) {
      m[r.id] = inspectRecordAndDraft(r);
    }
    return m;
  }, [registros, inspectRecordAndDraft]);

  const stats = useMemo(() => {
    const total = registros.length;
    const confirmados = registros.filter((r) => r.confirmacaoCampo?.confirmado).length;
    const conflitos = registros.filter((r) => inspectionsById[r.id]?.temConflitoCritico).length;
    return { total, confirmados, pendentes: total - confirmados, conflitos };
  }, [registros, inspectionsById]);

  const filteredRegistros = useMemo(() => {
    const q = busca.trim().toUpperCase();
    const list = registros.filter((r) => {
      const isConf = Boolean(r.confirmacaoCampo?.confirmado);
      const info = inspectionsById[r.id];
      if (abaStatus === "PENDENTES" && isConf) return false;
      if (abaStatus === "CONFIRMADOS" && !isConf) return false;
      if (abaStatus === "CONFLITOS" && !info?.temConflitoCritico) return false;

      if (q) {
        const hay = `${info?.linhaNome || ""} ${info?.placaTitularContrato || ""} ${
          r.equipamentoNome
        } ${r.tipoEquipamento} ${r.placaPrincipal} ${r.placaReserva || ""} ${r.operador} ${
          r.frenteServico
        } ${r.ordemServico} ${r.atividade}`.toUpperCase();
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
  }, [registros, abaStatus, busca, focusIdParam, inspectionsById]);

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
      {/* Datalists nativos para seleção rápida no celular + priorização por família da linha */}
      <datalist id="cco-ext-placas">
        {fleetPlatesCatalog.map((item) => (
          <option key={item.placa} value={item.placa}>
            {item.familia || "Frota Porto"}
          </option>
        ))}
      </datalist>
      {familiasDatalist.map((fam) => {
        const sortedForFam = [...fleetPlatesCatalog].sort((a, b) => {
          const aMatch = a.familia.toUpperCase() === fam.toUpperCase() ? 0 : 1;
          const bMatch = b.familia.toUpperCase() === fam.toUpperCase() ? 0 : 1;
          if (aMatch !== bMatch) return aMatch - bMatch;
          return a.placa.localeCompare(b.placa);
        });
        return (
          <datalist key={fam} id={familyDatalistId(fam)}>
            {sortedForFam.map((item) => {
              const isMatch = item.familia.toUpperCase() === fam.toUpperCase();
              return (
                <option key={item.placa} value={item.placa}>
                  {isMatch
                    ? `✓ ${item.familia} (Compatível c/ a linha)`
                    : `⚠ ${item.familia || "Outro tipo"}`}
                </option>
              );
            })}
          </datalist>
        );
      })}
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
          <div className={`grid ${stats.conflitos > 0 ? "grid-cols-4" : "grid-cols-3"} gap-2 pt-1`}>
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
            {stats.conflitos > 0 && (
              <button
                type="button"
                onClick={() => setAbaStatus("CONFLITOS")}
                className={`rounded-lg p-2 text-center border transition-all ${
                  abaStatus === "CONFLITOS"
                    ? "border-rose-600 bg-rose-100"
                    : "border-rose-300 bg-rose-50"
                }`}
              >
                <div className="text-[10px] font-bold uppercase text-rose-700">Conflitos</div>
                <div className="text-lg font-extrabold text-rose-600">{stats.conflitos}</div>
              </button>
            )}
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
              const info = inspectionsById[r.id] || inspectRecordAndDraft(r, d);
              const isConfirmed = Boolean(r.confirmacaoCampo?.confirmado);
              const isHighlighted = focusIdParam && Number(focusIdParam) === r.id;
              const listIdForCard = familyDatalistId(info.familiaEsperada);

              return (
                <div
                  key={r.id}
                  className={`bg-white rounded-xl border p-3.5 shadow-sm transition-all space-y-3 ${
                    info.conflitosConfirmados.length > 0
                      ? "border-rose-500 ring-2 ring-rose-500/20"
                      : info.tipoIncompativel
                      ? "border-amber-400 ring-1 ring-amber-400/30"
                      : isHighlighted
                      ? "border-blue-600 ring-2 ring-blue-500/20"
                      : isConfirmed
                      ? "border-emerald-300"
                      : "border-slate-200"
                  }`}
                >
                  {/* Topo do Card: Linha Contratual, Placa Titular, Horário, OS e Status */}
                  <div className="flex items-start justify-between gap-2 flex-wrap">
                    <div className="space-y-1">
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
                        {info.familiaEsperada && (
                          <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                            {info.familiaEsperada}
                          </span>
                        )}
                      </div>
                      <div>
                        <div className="text-[10px] font-bold uppercase tracking-wide text-blue-700">
                          Linha de Atendimento
                        </div>
                        <h3 className="text-sm font-extrabold text-slate-900">
                          {info.linhaNome}
                        </h3>
                      </div>
                      <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                        {info.placaTitularContrato && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
                            📌 Titular da Linha: {info.placaTitularContrato}
                          </span>
                        )}
                        {isPlacaValida(info.placaEfetiva) &&
                          d.statusApresentacao !== "NAO_APRESENTOU" && (
                            <span
                              className={`inline-flex items-center gap-1 text-[10px] font-mono font-bold px-2 py-0.5 rounded border ${
                                info.conflitosConfirmados.length > 0
                                  ? "bg-rose-50 text-rose-800 border-rose-300"
                                  : d.usarReserva
                                  ? "bg-amber-50 text-amber-800 border-amber-300"
                                  : "bg-blue-50 text-blue-800 border-blue-200"
                              }`}
                            >
                              🚛 Quem Atende: {info.placaEfetiva}
                              {d.usarReserva ? " (Reserva)" : ""}
                            </span>
                          )}
                      </div>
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

                  {/* Alertas ao Vivo de Vínculo Placa x Linha */}
                  {info.conflitosConfirmados.length > 0 && (
                    <div className="bg-rose-50 border border-rose-300 rounded-lg p-2.5 text-xs text-rose-900 space-y-1.5">
                      <div className="font-bold flex items-start gap-1.5">
                        <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                        <span>
                          PLACA DUPLICADA NO TURNO: <strong>{info.placaEfetiva}</strong> já está
                          confirmada atendendo{" "}
                          <strong>{info.conflitosConfirmados.join(", ")}</strong>! Um equipamento
                          não pode operar em duas linhas ao mesmo tempo.
                        </span>
                      </div>
                      {info.placaTitularContrato &&
                        normPlaca(info.placaTitularContrato) !== normPlaca(info.placaEfetiva) && (
                          <button
                            type="button"
                            onClick={() =>
                              updateDraft(r.id, {
                                placaPrincipal: info.placaTitularContrato,
                                usarReserva: false,
                                placaReserva: "",
                              })
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white border border-rose-300 text-[11px] font-bold text-rose-800 hover:bg-rose-100"
                          >
                            <RotateCcw className="w-3 h-3" />
                            Restaurar Placa Titular ({info.placaTitularContrato})
                          </button>
                        )}
                    </div>
                  )}

                  {info.tipoIncompativel && (
                    <div className="bg-amber-50 border border-amber-300 rounded-lg p-2.5 text-xs text-amber-900 flex items-start gap-1.5">
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      <span>
                        <strong>Tipo de equipamento divergente:</strong> A placa{" "}
                        <strong className="font-mono">{info.placaEfetiva}</strong> é cadastrada na
                        Frota como <strong>{info.familiaReal}</strong>, mas esta linha exige{" "}
                        <strong>{info.familiaEsperada}</strong>. Confira se você está no card certo!
                      </span>
                    </div>
                  )}

                  {info.conflitosConfirmados.length === 0 &&
                    info.conflitosProgramados.length > 0 && (
                      <div className="bg-amber-50/80 border border-amber-200 rounded-lg px-2.5 py-2 text-[11px] text-amber-900">
                        ⚠️ A placa <strong className="font-mono">{info.placaEfetiva}</strong> também
                        consta escalada na linha{" "}
                        <strong>{info.conflitosProgramados.join(", ")}</strong> neste turno.
                      </div>
                    )}

                  {info.alterouTitularDireto &&
                    info.conflitosConfirmados.length === 0 &&
                    !info.tipoIncompativel && (
                      <div className="bg-blue-50/80 border border-blue-200 rounded-lg p-2.5 text-[11px] text-blue-900 flex flex-wrap items-center justify-between gap-2">
                        <span>
                          💡 A titular contratual desta linha é{" "}
                          <strong className="font-mono">{info.placaTitularContrato}</strong>. Se{" "}
                          <strong className="font-mono">{info.principalLimpa}</strong> está
                          substituindo hoje:
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            updateDraft(r.id, {
                              placaPrincipal: info.placaTitularContrato,
                              usarReserva: true,
                              placaReserva: info.principalLimpa,
                            })
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white border border-blue-300 font-bold text-blue-800 hover:bg-blue-100"
                        >
                          <ArrowLeftRight className="w-3 h-3" />
                          Usar {info.principalLimpa} como Reserva
                        </button>
                      </div>
                    )}

                  {/* Campos Editáveis: Placa, Motorista e Frente de Serviço */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div>
                      <label className="text-[11px] font-bold text-slate-600 flex items-center gap-1 mb-1">
                        <Truck className="w-3.5 h-3.5 text-blue-600" />
                        {info.placaTitularContrato ? "Placa Titular *" : "Placa Principal *"}
                      </label>
                      <Input
                        list={listIdForCard}
                        value={d.placaPrincipal}
                        onChange={(e) =>
                          updateDraft(r.id, { placaPrincipal: e.target.value.toUpperCase() })
                        }
                        placeholder={
                          info.placaTitularContrato
                            ? `Ex: ${info.placaTitularContrato}`
                            : "Ex: TOR0C66"
                        }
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
                        Placa Reserva que está atendendo {info.linhaNome} no lugar da titular:
                      </label>
                      <Input
                        list={listIdForCard}
                        value={d.placaReserva}
                        onChange={(e) =>
                          updateDraft(r.id, { placaReserva: e.target.value.toUpperCase() })
                        }
                        placeholder={
                          info.placaReservaContrato
                            ? `Ex: ${info.placaReservaContrato}`
                            : "Digite a placa reserva..."
                        }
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
