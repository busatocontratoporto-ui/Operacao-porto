import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  Copy,
  ExternalLink,
  Link2,
  Loader2,
  MessageCircle,
  Phone,
  Plus,
  RefreshCw,
  Save,
  Search,
  Send,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useBusato, formatBrDate } from "@/contexts/BusatoContext";
import { generateSecureToken } from "@/lib/security";
import {
  fetchProgramacaoDia,
  apiSincronizarProgramacaoParaOperacao,
  type ProgramacaoItem,
  type RegistroOperacional,
} from "@/lib/busato-service";

interface CcoExternalLinkRow {
  id: string;
  token: string;
  titulo: string;
  responsavel_nome: string;
  setor_escopo: string;
  ativo: boolean;
  last_used_at: string | null;
  created_at: string;
}

interface FuncionarioPhoneRow {
  id: string;
  nome: string;
  telefone: string | null;
  cargo: string;
  letra: string;
}

interface DemandaUnificadaRow {
  key: string;
  registroId: number | null;
  os: string;
  setor: string;
  periodoTurno: string;
  horario: string;
  tipoEquipamento: string;
  placa: string;
  placaReserva: string | null;
  operador: string;
  local: string;
  sublocal: string;
  descricaoAtividade: string;
  tagVale: string;
  responsavelVale: string;
  confirmadoCampoHora?: string;
}

const LS_OP_PHONES_KEY = "busato_cco_operator_phones_v1";

function normName(s?: string | null): string {
  return String(s || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase();
}

function cleanPhoneDigits(raw?: string | null): string {
  const digits = String(raw || "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.startsWith("55") && digits.length >= 12) return digits;
  if (digits.length === 10 || digits.length === 11) return `55${digits}`;
  return digits;
}

export function ProgramacaoLimpezaModal({
  open,
  initialTab = "DEMANDAS",
  onClose,
}: {
  open: boolean;
  initialTab?: "DEMANDAS" | "LINKS";
  onClose: () => void;
}) {
  const { user } = useAuth();
  const {
    apontamentoData,
    setApontamentoData,
    apontamentoRegistros,
    syncFromCloudNow,
  } = useBusato();

  const [tab, setTab] = useState<"DEMANDAS" | "LINKS">(initialTab);
  const [loading, setLoading] = useState<boolean>(true);
  const [progDia, setProgDia] = useState<ProgramacaoItem[]>([]);
  const [links, setLinks] = useState<CcoExternalLinkRow[]>([]);
  const [selectedLinkToken, setSelectedLinkToken] = useState<string>("");
  const [incluirLinkMsg, setIncluirLinkMsg] = useState<boolean>(true);

  const [funcPhones, setFuncPhones] = useState<FuncionarioPhoneRow[]>([]);
  const [localPhoneMap, setLocalPhoneMap] = useState<Record<string, string>>(() => {
    try {
      const raw = localStorage.getItem(LS_OP_PHONES_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  });
  const [editingPhoneKey, setEditingPhoneKey] = useState<string | null>(null);
  const [phoneInputVal, setPhoneInputVal] = useState<string>("");

  const [filtroCategoria, setFiltroCategoria] = useState<
    "TODAS" | "LIMPEZA" | "MFE" | "TPM" | "NOITE"
  >("TODAS");
  const [busca, setBusca] = useState<string>("");

  // Form novo link
  const [novoTitulo, setNovoTitulo] = useState("");
  const [novoResponsavel, setNovoResponsavel] = useState("");
  const [novoEscopo, setNovoEscopo] = useState("TODOS");
  const [creatingLink, setCreatingLink] = useState(false);
  const [syncingProg, setSyncingProg] = useState(false);

  useEffect(() => {
    if (open) setTab(initialTab);
  }, [open, initialTab]);

  const ensureAndLoadLinks = useCallback(async () => {
    const db = supabase as any;
    const { data, error } = await db
      .from("cco_external_links")
      .select("*")
      .order("created_at", { ascending: false });

    if (error) {
      // Fallback via busato_cadastros enquanto a migração SQL não for executada no painel Supabase
      const { data: fbRow } = await db
        .from("busato_cadastros")
        .select("payload")
        .eq("id", "cco_external_links_v1")
        .maybeSingle();

      let fbList: CcoExternalLinkRow[] = Array.isArray(fbRow?.payload?.links)
        ? fbRow.payload.links
        : [];
      if (!fbList.some((l) => l.ativo)) {
        const defaultLink: CcoExternalLinkRow = {
          id: `fb-${Date.now()}`,
          token: generateSecureToken("cco", 24),
          titulo: "Confirmação Diária CCO — Operação Porto",
          responsavel_nome: "",
          setor_escopo: "TODOS",
          ativo: true,
          last_used_at: null,
          created_at: new Date().toISOString(),
        };
        fbList = [defaultLink, ...fbList];
        await db.from("busato_cadastros").upsert({
          id: "cco_external_links_v1",
          payload: { links: fbList },
          updated_at: new Date().toISOString(),
        });
      }
      setLinks(fbList);
      const chosenFb = fbList.find((l) => l.ativo) || fbList[0];
      if (chosenFb) setSelectedLinkToken(chosenFb.token);
      return;
    }

    let list: CcoExternalLinkRow[] = Array.isArray(data) ? data : [];
    const activeOne = list.find((l) => l.ativo);

    if (!activeOne) {
      // Cria automaticamente um link padrão de Confirmação Diária CCO na primeira vez
      const token = generateSecureToken("cco", 24);
      const { data: created } = await db
        .from("cco_external_links")
        .insert({
          token,
          titulo: "Confirmação Diária CCO — Operação Porto",
          responsavel_nome: "",
          setor_escopo: "TODOS",
          ativo: true,
          created_by: user?.id || null,
        })
        .select()
        .single();
      if (created) {
        list = [created as CcoExternalLinkRow, ...list];
      }
    }

    setLinks(list);
    const chosen = list.find((l) => l.ativo) || list[0];
    if (chosen) setSelectedLinkToken(chosen.token);
  }, [user?.id]);

  const loadModalData = useCallback(async () => {
    if (!open) return;
    setLoading(true);
    try {
      const [pRows, fRes] = await Promise.all([
        fetchProgramacaoDia(apontamentoData),
        supabase
          .from("funcionarios")
          .select("id, nome, telefone, cargo, letra")
          .neq("status_colaborador", "DESLIGADO"),
        ensureAndLoadLinks(),
      ]);
      setProgDia(pRows || []);
      if (fRes.data) {
        setFuncPhones(fRes.data as FuncionarioPhoneRow[]);
      }
    } finally {
      setLoading(false);
    }
  }, [open, apontamentoData, ensureAndLoadLinks]);

  useEffect(() => {
    loadModalData();
  }, [loadModalData]);

  // Une Programação do dia + Operação ao Vivo para ter tanto a Descrição Completa da Limpeza quanto o ID ao vivo do CCO
  const demandasUnificadas = useMemo<DemandaUnificadaRow[]>(() => {
    const regByOs = new Map<string, RegistroOperacional>();
    const regByPlacaHora = new Map<string, RegistroOperacional>();

    for (const r of apontamentoRegistros) {
      if (r.ordemServico) regByOs.set(r.ordemServico.trim().toUpperCase(), r);
      const phKey = `${(r.placaPrincipal || "").trim().toUpperCase()}__${
        r.horarioProgramadoApresentacao || "07:00"
      }`;
      regByPlacaHora.set(phKey, r);
    }

    if (progDia.length > 0) {
      return progDia.map((p) => {
        const matchedReg =
          (p.os ? regByOs.get(p.os.trim().toUpperCase()) : undefined) ||
          regByPlacaHora.get(
            `${(p.placa || "").trim().toUpperCase()}__${p.horarioInicio || "07:00"}`
          ) ||
          null;

        return {
          key: `prog-${p.id}`,
          registroId: matchedReg?.id ?? null,
          os: p.os || matchedReg?.ordemServico || "",
          setor: p.setor || matchedReg?.setor || "MFE",
          periodoTurno: p.periodoTurno || "DIA",
          horario: p.horarioVale || `${p.horarioInicio || "07:00"} às ${p.horarioFim || "17:30"}`,
          tipoEquipamento: p.tipoEquipamentoBruto || matchedReg?.equipamentoNome || p.tipoEquipamento,
          placa: matchedReg?.placaPrincipal || p.placa || "A DEFINIR",
          placaReserva: matchedReg?.placaReserva ?? p.placaReserva ?? null,
          operador: matchedReg?.operador || p.operador || "A DEFINIR",
          local: matchedReg?.frenteServico || p.local || "PORTO",
          sublocal: p.sublocal || "",
          descricaoAtividade:
            p.descricaoAtividade || matchedReg?.atividade || p.tagProgramacao || "",
          tagVale: p.tagProgramacao || "",
          responsavelVale: p.responsavelVale || "",
          confirmadoCampoHora: matchedReg?.confirmacaoCampo?.confirmado
            ? matchedReg.confirmacaoCampo.horarioCurto || "OK"
            : undefined,
        };
      });
    }

    // Caso não exista planilha em busato_programacao na data, monta direto a partir de apontamentoRegistros
    return apontamentoRegistros.map((r) => {
      const isNoite = (r.horarioProgramadoApresentacao || "07:00") >= "18:00";
      return {
        key: `reg-${r.id}`,
        registroId: r.id,
        os: r.ordemServico || "",
        setor: r.setor || "MFE",
        periodoTurno: isNoite ? "NOITE" : "DIA",
        horario: isNoite ? "19 X 05:30" : "07 X 17:30",
        tipoEquipamento: r.equipamentoBruto || r.equipamentoNome || r.tipoEquipamento,
        placa: r.placaPrincipal || "A DEFINIR",
        placaReserva: r.placaReserva || null,
        operador: r.operador || "A DEFINIR",
        local: r.frenteServico || "PORTO",
        sublocal: "",
        descricaoAtividade: r.atividade || "",
        tagVale: "",
        responsavelVale: r.responsavel || "",
        confirmadoCampoHora: r.confirmacaoCampo?.confirmado
          ? r.confirmacaoCampo.horarioCurto || "OK"
          : undefined,
      };
    });
  }, [progDia, apontamentoRegistros]);

  const findMatchedFuncionario = useCallback(
    (operadorNome: string): FuncionarioPhoneRow | null => {
      const target = normName(operadorNome);
      if (!target || target === "A DEFINIR" || target === "NAO INFORMADO") return null;
      const exact = funcPhones.find((f) => normName(f.nome) === target);
      if (exact) return exact;
      // Match por primeiro + segundo nome quando na escala está abreviado (ex: "ODAIR", "FABIO JUNIOR")
      return (
        funcPhones.find((f) => {
          const fn = normName(f.nome);
          return fn.startsWith(target + " ") || target.startsWith(fn + " ");
        }) || null
      );
    },
    [funcPhones]
  );

  const getOperatorPhone = useCallback(
    (operadorNome: string): string => {
      const n = normName(operadorNome);
      if (localPhoneMap[n]) return localPhoneMap[n];
      const matched = findMatchedFuncionario(operadorNome);
      return matched?.telefone || "";
    },
    [localPhoneMap, findMatchedFuncionario]
  );

  const handleSaveOperatorPhone = async (operadorNome: string) => {
    const n = normName(operadorNome);
    const trimmed = phoneInputVal.trim();
    const nextMap = { ...localPhoneMap, [n]: trimmed };
    setLocalPhoneMap(nextMap);
    try {
      localStorage.setItem(LS_OP_PHONES_KEY, JSON.stringify(nextMap));
    } catch {
      // ignore
    }

    const matched = findMatchedFuncionario(operadorNome);
    if (matched) {
      await supabase
        .from("funcionarios")
        .update({ telefone: trimmed })
        .eq("id", matched.id);
      setFuncPhones((prev) =>
        prev.map((f) => (f.id === matched.id ? { ...f, telefone: trimmed } : f))
      );
    }
    setEditingPhoneKey(null);
    toast.success(`WhatsApp salvo para ${operadorNome}.`);
  };

  const buildCheckinUrl = (row?: DemandaUnificadaRow): string => {
    if (!selectedLinkToken) return "";
    const base = `${window.location.origin}/confirmacao-cco/${selectedLinkToken}`;
    const params = new URLSearchParams();
    if (apontamentoData) params.set("data", apontamentoData);
    if (row?.registroId) params.set("id", String(row.registroId));
    else if (row?.operador && row.operador !== "A DEFINIR") params.set("op", row.operador);
    return `${base}?${params.toString()}`;
  };

  const buildSingleWhatsAppMessage = (d: DemandaUnificadaRow): string => {
    const placaTxt = d.placaReserva ? `${d.placaReserva} (Reserva de ${d.placa})` : d.placa;
    const localTxt =
      d.sublocal && d.sublocal !== d.local ? `${d.local} — ${d.sublocal}` : d.local;
    const lines = [
      `📋 *PROGRAMAÇÃO DIÁRIA DE LIMPEZA — BUSATO PORTO*`,
      `📅 *Data:* ${formatBrDate(apontamentoData)}  |  *Horário:* ${d.horario}`,
      ``,
      `👷 *Operador:* ${d.operador}`,
      `🚜 *Equipamento:* ${d.tipoEquipamento}`,
      `🏷️ *Placa / TAG:* ${placaTxt}${d.os ? `  |  *O.S:* ${d.os}` : ""}`,
      `📍 *Frente / Local:* ${localTxt}`,
    ];
    if (d.descricaoAtividade) {
      lines.push(`🧹 *Demanda / Atividade:* ${d.descricaoAtividade}`);
    }
    const url = incluirLinkMsg ? buildCheckinUrl(d) : "";
    if (url) {
      lines.push(
        ``,
        `📲 *Confirme ou atualize sua Placa, Motorista e Frente ao vivo para o CCO:*`,
        url
      );
    }
    return lines.join("\n");
  };

  const buildGroupWhatsAppMessage = (list: DemandaUnificadaRow[]): string => {
    const lines = [
      `🧹 *PROGRAMAÇÃO DE LIMPEZA & OPERAÇÃO — BUSATO PORTO*`,
      `📅 *Data:* ${formatBrDate(apontamentoData)}  |  *Total:* ${list.length} demandas`,
      ``,
    ];
    list.forEach((d, idx) => {
      const placaTxt = d.placaReserva || d.placa;
      lines.push(
        `*${idx + 1}. ${d.operador}* — ${placaTxt} (${d.tipoEquipamento})`,
        `   📍 ${d.local}${d.os ? ` | OS ${d.os}` : ""} | ⏰ ${d.horario}`,
        d.descricaoAtividade ? `   🔹 ${d.descricaoAtividade}` : ""
      );
    });
    const generalUrl = incluirLinkMsg ? buildCheckinUrl() : "";
    if (generalUrl) {
      lines.push(
        ``,
        `📲 *LINK DE CONFIRMAÇÃO DIÁRIA AO VIVO (Placa, Motorista e Frente):*`,
        generalUrl
      );
    }
    return lines.filter(Boolean).join("\n");
  };

  const openWhatsAppWithText = (text: string, rawPhone?: string) => {
    const digits = cleanPhoneDigits(rawPhone);
    const encoded = encodeURIComponent(text);
    const url = digits
      ? `https://wa.me/${digits}?text=${encoded}`
      : `https://api.whatsapp.com/send?text=${encoded}`;
    window.open(url, "_blank", "noopener,noreferrer");
  };

  const filteredDemandas = useMemo(() => {
    const q = normName(busca);
    return demandasUnificadas.filter((d) => {
      if (filtroCategoria === "MFE" && d.setor !== "MFE") return false;
      if (filtroCategoria === "TPM" && d.setor !== "TPM") return false;
      if (filtroCategoria === "NOITE" && d.periodoTurno !== "NOITE") return false;
      if (filtroCategoria === "LIMPEZA") {
        const txt = normName(`${d.tipoEquipamento} ${d.descricaoAtividade} ${d.local}`);
        const isLimp =
          txt.includes("LIMPEZA") ||
          txt.includes("REMOCAO") ||
          txt.includes("ASPERSAO") ||
          txt.includes("PIPA") ||
          txt.includes("MINI") ||
          txt.includes("VARRICAO") ||
          txt.includes("PIER") ||
          txt.includes("PATIO");
        if (!isLimp) return false;
      }
      if (q) {
        const hay = normName(
          `${d.os} ${d.tipoEquipamento} ${d.placa} ${d.placaReserva || ""} ${d.operador} ${
            d.local
          } ${d.sublocal} ${d.descricaoAtividade}`
        );
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [demandasUnificadas, filtroCategoria, busca]);

  const handleSincronizarDiaParaOperacao = async () => {
    setSyncingProg(true);
    try {
      const res = await apiSincronizarProgramacaoParaOperacao(apontamentoData, "AGUARDANDO");
      await syncFromCloudNow();
      toast.success(
        `Programação sincronizada com a Operação ao Vivo (${res.criados} novos, ${res.atualizados} atualizados)!`
      );
      await loadModalData();
    } catch (err: any) {
      toast.error(err?.message || "Erro ao sincronizar programação.");
    } finally {
      setSyncingProg(false);
    }
  };

  const handleCreateNewLink = async () => {
    setCreatingLink(true);
    try {
      const db = supabase as any;
      const token = generateSecureToken("cco", 24);
      const titulo =
        novoTitulo.trim() ||
        (novoResponsavel.trim()
          ? `Confirmação CCO — ${novoResponsavel.trim()}`
          : `Confirmação Diária CCO (${novoEscopo})`);
      const { data, error } = await db
        .from("cco_external_links")
        .insert({
          token,
          titulo,
          responsavel_nome: novoResponsavel.trim(),
          setor_escopo: novoEscopo,
          ativo: true,
          created_by: user?.id || null,
        })
        .select()
        .single();

      if (error) {
        // Salva no fallback busato_cadastros caso a tabela cco_external_links ainda não esteja criada
        const fbCreated: CcoExternalLinkRow = {
          id: `fb-${Date.now()}`,
          token,
          titulo,
          responsavel_nome: novoResponsavel.trim(),
          setor_escopo: novoEscopo,
          ativo: true,
          last_used_at: null,
          created_at: new Date().toISOString(),
        };
        const nextList = [fbCreated, ...links];
        await db.from("busato_cadastros").upsert({
          id: "cco_external_links_v1",
          payload: { links: nextList },
          updated_at: new Date().toISOString(),
        });
        setLinks(nextList);
        setSelectedLinkToken(fbCreated.token);
        setNovoTitulo("");
        setNovoResponsavel("");
        toast.success("Novo link criado com sucesso!");
        return;
      }

      const created = data as CcoExternalLinkRow;
      setLinks((prev) => [created, ...prev]);
      setSelectedLinkToken(created.token);
      setNovoTitulo("");
      setNovoResponsavel("");
      const url = `${window.location.origin}/confirmacao-cco/${created.token}?data=${apontamentoData}`;
      try {
        await navigator.clipboard.writeText(url);
        toast.success("Novo link criado e copiado para a área de transferência!");
      } catch {
        toast.success("Novo link criado com sucesso!");
      }
    } finally {
      setCreatingLink(false);
    }
  };

  const handleToggleLink = async (lnk: CcoExternalLinkRow) => {
    const db = supabase as any;
    const { error } = await db
      .from("cco_external_links")
      .update({ ativo: !lnk.ativo })
      .eq("id", lnk.id);
    if (!error) {
      setLinks((prev) =>
        prev.map((x) => (x.id === lnk.id ? { ...x, ativo: !x.ativo } : x))
      );
      toast.success(lnk.ativo ? "Link pausado." : "Link ativado!");
    }
  };

  const handleDeleteLink = async (id: string) => {
    const db = supabase as any;
    const { error } = await db.from("cco_external_links").delete().eq("id", id);
    if (!error) {
      setLinks((prev) => prev.filter((x) => x.id !== id));
      toast.success("Link removido.");
    }
  };

  if (!open) return null;

  const generalCheckinUrl = buildCheckinUrl();

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-box"
        style={{ maxWidth: 1080, width: "96vw", maxHeight: "90vh", overflowY: "auto" }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Cabeçalho */}
        <div
          className="modal-header"
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 10,
            flexWrap: "wrap",
          }}
        >
          <div>
            <h3 style={{ fontSize: 16, fontWeight: 800, margin: 0 }}>
              🧹 Programação de Limpeza &amp; Confirmação Diária ao Vivo (WhatsApp)
            </h3>
            <p style={{ fontSize: 12, color: "var(--text-muted)", margin: "3px 0 0 0" }}>
              Envie as demandas diárias para cada operador via WhatsApp e receba a confirmação de{" "}
              <strong>Placa, Motorista e Frente de Serviço</strong> em tempo real no CCO
            </p>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <input
              type="date"
              className="form-control"
              style={{ width: 148, fontWeight: 700 }}
              value={apontamentoData}
              onChange={(e) => setApontamentoData(e.target.value)}
            />
            <button type="button" className="btn btn-outline btn-xs" onClick={onClose}>
              <X size={14} /> Fechar
            </button>
          </div>
        </div>

        {/* Sub-abas: Demandas WhatsApp vs Links de Confirmação */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
            flexWrap: "wrap",
            marginBottom: 12,
            paddingBottom: 10,
            borderBottom: "1px solid var(--border-subtle)",
          }}
        >
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <button
              type="button"
              className={`btn ${tab === "DEMANDAS" ? "btn-primary" : "btn-outline"}`}
              onClick={() => setTab("DEMANDAS")}
            >
              <MessageCircle size={14} /> Demandas p/ WhatsApp ({demandasUnificadas.length})
            </button>
            <button
              type="button"
              className={`btn ${tab === "LINKS" ? "btn-primary" : "btn-outline"}`}
              onClick={() => setTab("LINKS")}
            >
              <Link2 size={14} /> Link de Confirmação Diária ({links.filter((l) => l.ativo).length})
            </button>
          </div>

          {/* Barra rápida do Link de Confirmação do Dia */}
          {generalCheckinUrl && (
            <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
              <button
                type="button"
                className="btn btn-outline btn-xs"
                onClick={async () => {
                  await navigator.clipboard.writeText(generalCheckinUrl);
                  toast.success("Link de confirmação diária copiado!");
                }}
              >
                <Copy size={12} /> Copiar Link do Dia
              </button>
              <button
                type="button"
                className="btn btn-emerald btn-xs"
                onClick={() =>
                  openWhatsAppWithText(
                    `📲 *CONFIRMAÇÃO DIÁRIA DE FROTA & OPERAÇÃO — CCO PORTO (${formatBrDate(
                      apontamentoData
                    )})*\n\nAcesse o link abaixo para confirmar ou atualizar *Placa, Motorista e Frente de Serviço* do seu turno em tempo real:\n${generalCheckinUrl}`
                  )
                }
              >
                <Send size={12} /> Compartilhar Link no WhatsApp
              </button>
            </div>
          )}
        </div>

        {loading ? (
          <div style={{ padding: 40, textAlign: "center", color: "var(--text-muted)" }}>
            <Loader2 size={22} className="animate-spin" style={{ margin: "0 auto 8px" }} />
            Carregando programação e contatos...
          </div>
        ) : tab === "DEMANDAS" ? (
          <div>
            {/* Alerta se houver programação não sincronizada com a mesa ao vivo */}
            {progDia.length > 0 && apontamentoRegistros.length === 0 && (
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 10,
                  flexWrap: "wrap",
                  padding: "10px 14px",
                  borderRadius: 8,
                  background: "rgba(245, 158, 11, 0.1)",
                  border: "1px solid rgba(245, 158, 11, 0.35)",
                  marginBottom: 12,
                  fontSize: 12,
                }}
              >
                <span>
                  Encontradas <strong>{progDia.length} demandas</strong> na Programação de{" "}
                  <strong>{formatBrDate(apontamentoData)}</strong> que ainda não foram enviadas para
                  a Mesa Ao Vivo.
                </span>
                <button
                  type="button"
                  className="btn btn-amber btn-xs"
                  disabled={syncingProg}
                  onClick={handleSincronizarDiaParaOperacao}
                >
                  <RefreshCw size={12} /> Sincronizar com Operação ao Vivo
                </button>
              </div>
            )}

            {/* Filtros + Envio em Grupo */}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
                flexWrap: "wrap",
                marginBottom: 12,
              }}
            >
              <div style={{ display: "flex", gap: 5, flexWrap: "wrap", alignItems: "center" }}>
                {(
                  [
                    ["TODAS", "Todas"],
                    ["LIMPEZA", "Limpeza / Remoção / Aspersão"],
                    ["MFE", "MFE"],
                    ["TPM", "TPM"],
                    ["NOITE", "Turno Noite"],
                  ] as const
                ).map(([id, lbl]) => (
                  <button
                    key={id}
                    type="button"
                    className={`btn btn-xs ${
                      filtroCategoria === id ? "btn-primary" : "btn-outline"
                    }`}
                    onClick={() => setFiltroCategoria(id)}
                  >
                    {lbl}
                  </button>
                ))}

                <label
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 5,
                    fontSize: 11.5,
                    marginLeft: 8,
                    cursor: "pointer",
                    color: "var(--text-secondary)",
                  }}
                >
                  <input
                    type="checkbox"
                    checked={incluirLinkMsg}
                    onChange={(e) => setIncluirLinkMsg(e.target.checked)}
                  />
                  Incluir link de confirmação na mensagem
                </label>
              </div>

              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                <div style={{ position: "relative" }}>
                  <Search
                    size={13}
                    style={{
                      position: "absolute",
                      left: 8,
                      top: "50%",
                      transform: "translateY(-50%)",
                      color: "var(--text-muted)",
                    }}
                  />
                  <input
                    type="text"
                    className="form-control"
                    style={{ width: 215, paddingLeft: 26, fontSize: 11.5 }}
                    placeholder="Buscar operador, placa, local..."
                    value={busca}
                    onChange={(e) => setBusca(e.target.value)}
                  />
                </div>

                {filteredDemandas.length > 0 && (
                  <>
                    <button
                      type="button"
                      className="btn btn-outline btn-xs"
                      onClick={async () => {
                        await navigator.clipboard.writeText(
                          buildGroupWhatsAppMessage(filteredDemandas)
                        );
                        toast.success("Programação copiada para colar no grupo!");
                      }}
                    >
                      <Copy size={12} /> Copiar Lista ({filteredDemandas.length})
                    </button>
                    <button
                      type="button"
                      className="btn btn-emerald btn-xs"
                      onClick={() =>
                        openWhatsAppWithText(buildGroupWhatsAppMessage(filteredDemandas))
                      }
                    >
                      <Send size={12} /> Enviar Lista no Grupo
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Tabela de Demandas Diárias de Limpeza p/ Disparo Individual */}
            <div className="table-responsive">
              <table className="data-table" style={{ fontSize: 11.5 }}>
                <thead>
                  <tr>
                    <th>Nº O.S</th>
                    <th>Equipamento &amp; Placa</th>
                    <th>Operador / WhatsApp</th>
                    <th>Horário</th>
                    <th>Local &amp; Sublocal</th>
                    <th>Descrição da Atividade / Demanda</th>
                    <th style={{ textAlign: "right" }}>Enviar Demanda</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredDemandas.length === 0 ? (
                    <tr>
                      <td
                        colSpan={7}
                        style={{
                          textAlign: "center",
                          padding: 28,
                          color: "var(--text-muted)",
                        }}
                      >
                        Nenhuma demanda encontrada para {formatBrDate(apontamentoData)}. Importe a
                        planilha na aba <strong>Programação</strong> ou escale equipamentos no dia.
                      </td>
                    </tr>
                  ) : (
                    filteredDemandas.map((d) => {
                      const savedPhone = getOperatorPhone(d.operador);
                      const isEditingPhone = editingPhoneKey === d.key;

                      return (
                        <tr key={d.key}>
                          <td
                            style={{
                              fontFamily: "'JetBrains Mono','Consolas',monospace",
                              fontWeight: 700,
                              color: "var(--accent-blue)",
                              whiteSpace: "nowrap",
                            }}
                          >
                            {d.os || "—"}
                          </td>

                          <td>
                            <div style={{ fontWeight: 700, color: "var(--text-primary)" }}>
                              {d.tipoEquipamento}
                            </div>
                            <div style={{ display: "flex", gap: 5, alignItems: "center", marginTop: 2 }}>
                              <span className="badge-plate" style={{ fontSize: 10.5 }}>
                                {d.placaReserva || d.placa}
                              </span>
                              <span className="badge badge-info" style={{ fontSize: 9.5 }}>
                                {d.setor}
                              </span>
                              {d.confirmadoCampoHora && (
                                <span className="badge badge-success" style={{ fontSize: 9.5 }}>
                                  📲 {d.confirmadoCampoHora}
                                </span>
                              )}
                            </div>
                          </td>

                          <td style={{ minWidth: 180 }}>
                            <div style={{ fontWeight: 700 }}>{d.operador}</div>
                            {isEditingPhone ? (
                              <div style={{ display: "flex", gap: 4, marginTop: 3 }}>
                                <input
                                  type="tel"
                                  className="form-control"
                                  style={{ padding: "2px 6px", fontSize: 11, width: 125 }}
                                  placeholder="(27) 99999-9999"
                                  value={phoneInputVal}
                                  onChange={(e) => setPhoneInputVal(e.target.value)}
                                />
                                <button
                                  type="button"
                                  className="btn btn-emerald btn-xs"
                                  onClick={() => handleSaveOperatorPhone(d.operador)}
                                >
                                  <Save size={11} />
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingPhoneKey(d.key);
                                  setPhoneInputVal(savedPhone);
                                }}
                                style={{
                                  background: "none",
                                  border: "none",
                                  padding: 0,
                                  marginTop: 2,
                                  fontSize: 10.5,
                                  color: savedPhone ? "#15803d" : "var(--text-muted)",
                                  cursor: "pointer",
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: 4,
                                }}
                                title="Clique para cadastrar ou alterar o WhatsApp deste operador"
                              >
                                <Phone size={10} />
                                {savedPhone || "+ Adicionar WhatsApp"}
                              </button>
                            )}
                          </td>

                          <td
                            style={{
                              whiteSpace: "nowrap",
                              fontFamily: "'JetBrains Mono','Consolas',monospace",
                              fontSize: 11,
                            }}
                          >
                            {d.horario}
                          </td>

                          <td style={{ fontWeight: 600 }}>
                            📍 {d.local}
                            {d.sublocal && d.sublocal !== d.local && (
                              <div style={{ fontSize: 10.5, color: "var(--text-muted)" }}>
                                {d.sublocal}
                              </div>
                            )}
                          </td>

                          <td style={{ maxWidth: 290 }}>
                            <div style={{ color: "var(--text-primary)", lineHeight: 1.3 }}>
                              {d.descricaoAtividade || "—"}
                            </div>
                          </td>

                          <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                            <div style={{ display: "inline-flex", gap: 4 }}>
                              <button
                                type="button"
                                className="btn btn-emerald btn-xs"
                                onClick={() =>
                                  openWhatsAppWithText(buildSingleWhatsAppMessage(d), savedPhone)
                                }
                                title={
                                  savedPhone
                                    ? `Enviar direto para ${d.operador} (${savedPhone})`
                                    : "Abrir WhatsApp para selecionar o contato e enviar"
                                }
                              >
                                <MessageCircle size={12} /> WhatsApp
                              </button>
                              <button
                                type="button"
                                className="btn btn-outline btn-xs"
                                onClick={async () => {
                                  await navigator.clipboard.writeText(
                                    buildSingleWhatsAppMessage(d)
                                  );
                                  toast.success(`Mensagem de ${d.operador} copiada!`);
                                }}
                                title="Copiar mensagem desta demanda"
                              >
                                <Copy size={12} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          /* ABA 2: GERENCIAMENTO DOS LINKS DE CONFIRMAÇÃO DIÁRIA AO VIVO */
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div
              style={{
                background: "hsl(var(--muted) / 0.3)",
                border: "1px solid var(--border-subtle)",
                borderRadius: 10,
                padding: 14,
              }}
            >
              <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 8 }}>
                Criar Novo Link de Confirmação Diária (Campo ➔ CCO ao Vivo)
              </div>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))",
                  gap: 8,
                  alignItems: "end",
                }}
              >
                <div>
                  <label style={{ fontSize: 11, fontWeight: 700, color: "var(--text-muted)" }}>
                    TÍTULO DO LINK
                  </label>
                  <input
                    type="text"
                    className="form-control"
                    placeholder="Ex: Link Geral Motoristas / Líder MFE"
                    value={novoTitulo}
                    onChange={(e) => setNovoTitulo(e.target.value)}
                  />
                </div>
                <div>
                  <label style={{ fontSize: 11, fontWeight: 700, color: "var(--text-muted)" }}>
                    RESPONSÁVEL (OPCIONAL)
                  </label>
                  <input
                    type="text"
                    className="form-control"
                    placeholder="Ex: Encarregado Turno A"
                    value={novoResponsavel}
                    onChange={(e) => setNovoResponsavel(e.target.value)}
                  />
                </div>
                <div>
                  <label style={{ fontSize: 11, fontWeight: 700, color: "var(--text-muted)" }}>
                    SETOR / ESCOPO
                  </label>
                  <select
                    className="form-control"
                    value={novoEscopo}
                    onChange={(e) => setNovoEscopo(e.target.value)}
                  >
                    <option value="TODOS">Todos (MFE + TPM + Extra)</option>
                    <option value="MFE">Somente MFE</option>
                    <option value="TPM">Somente TPM</option>
                  </select>
                </div>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={creatingLink}
                  onClick={handleCreateNewLink}
                >
                  <Plus size={14} /> Gerar Link Seguro
                </button>
              </div>
            </div>

            <div className="table-responsive">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Título do Link</th>
                    <th>Escopo</th>
                    <th>Status</th>
                    <th>Último Acesso</th>
                    <th style={{ textAlign: "right" }}>Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {links.length === 0 ? (
                    <tr>
                      <td colSpan={5} style={{ textAlign: "center", padding: 24 }}>
                        Nenhum link cadastrado. Clique em "Gerar Link Seguro" acima.
                      </td>
                    </tr>
                  ) : (
                    links.map((lnk) => {
                      const url = `${window.location.origin}/confirmacao-cco/${lnk.token}?data=${apontamentoData}`;
                      return (
                        <tr key={lnk.id}>
                          <td>
                            <div style={{ fontWeight: 700 }}>{lnk.titulo}</div>
                            {lnk.responsavel_nome && (
                              <div style={{ fontSize: 11, color: "var(--text-muted)" }}>
                                Resp.: {lnk.responsavel_nome}
                              </div>
                            )}
                          </td>
                          <td>
                            <span className="badge badge-info">{lnk.setor_escopo}</span>
                          </td>
                          <td>
                            <span
                              className={`badge ${
                                lnk.ativo ? "badge-success" : "badge-danger"
                              }`}
                              style={{ cursor: "pointer" }}
                              onClick={() => handleToggleLink(lnk)}
                            >
                              {lnk.ativo ? "Ativo" : "Pausado"}
                            </span>
                          </td>
                          <td style={{ fontSize: 11, color: "var(--text-muted)" }}>
                            {lnk.last_used_at
                              ? new Date(lnk.last_used_at).toLocaleString("pt-BR")
                              : "Ainda não acessado"}
                          </td>
                          <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                            <div style={{ display: "inline-flex", gap: 5 }}>
                              <button
                                type="button"
                                className="btn btn-outline btn-xs"
                                onClick={async () => {
                                  await navigator.clipboard.writeText(url);
                                  toast.success("Link copiado!");
                                }}
                              >
                                <Copy size={12} /> Copiar Link
                              </button>
                              <button
                                type="button"
                                className="btn btn-emerald btn-xs"
                                onClick={() =>
                                  openWhatsAppWithText(
                                    `📲 *CONFIRMAÇÃO DIÁRIA — CCO PORTO (${formatBrDate(
                                      apontamentoData
                                    )})*\n\nEntre no link abaixo para confirmar ou atualizar *Placa, Motorista e Frente de Serviço*:\n${url}`
                                  )
                                }
                              >
                                <MessageCircle size={12} /> WhatsApp
                              </button>
                              <a
                                href={url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="btn btn-outline btn-xs"
                                style={{ textDecoration: "none" }}
                              >
                                <ExternalLink size={12} /> Abrir
                              </a>
                              <button
                                type="button"
                                className="btn btn-rose btn-xs"
                                onClick={() => handleDeleteLink(lnk.id)}
                              >
                                <Trash2 size={12} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
