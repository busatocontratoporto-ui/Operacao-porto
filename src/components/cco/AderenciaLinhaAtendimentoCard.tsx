import React, { useMemo, useState } from "react";
import { useBusato, formatBrDate, formatNumber } from "@/contexts/BusatoContext";

function DfBadge({ df }: { df: number }) {
  const val = Number(df || 0);
  if (val >= 95) return <span className="badge badge-success">{formatNumber(val, 1)}%</span>;
  if (val >= 88) return <span className="badge badge-warning">{formatNumber(val, 1)}%</span>;
  return <span className="badge badge-danger">{formatNumber(val, 1)}%</span>;
}

export function AderenciaLinhaAtendimentoCard() {
  const {
    analytics,
    openFichaAtendimento,
    openCloseStopModal,
  } = useBusato();

  const [modoVisao, setModoVisao] = useState<"LINHAS" | "ATENDIMENTOS">("LINHAS");
  const [filtroRapidoLinha, setFiltroRapidoLinha] = useState<
    "TODAS" | "ABAIXO_META" | "NA_META" | "MULTI_PLACAS" | "EVENTUAIS"
  >("TODAS");
  const [filtroRapidoAtend, setFiltroRapidoAtend] = useState<
    "TODOS" | "PARCIAL" | "NAO_ATENDIDO" | "PLENO_100" | "COM_RESERVA"
  >("TODOS");
  const [setorFiltro, setSetorFiltro] = useState<string>("TODOS");
  const [ordenacaoLinha, setOrdenacaoLinha] = useState<
    "ADERENCIA_ASC" | "PERDA_DESC" | "ATEND_DESC" | "ORDEM_CONTRATO"
  >("ADERENCIA_ASC");
  const [busca, setBusca] = useState<string>("");
  const [linhaSelecionadaKey, setLinhaSelecionadaKey] = useState<string | null>(null);
  const [limiteAtendimentos, setLimiteAtendimentos] = useState<number>(40);

  const porLinhaAtendimento: any[] = analytics?.porLinhaAtendimento || [];
  const porAtendimento: any[] = analytics?.porAtendimento || [];
  const resumo = analytics?.resumoAtendimento || {
    totalLinhasAtivas: 0,
    linhasDentroMeta: 0,
    linhasAbaixoMeta: 0,
    linhasMultiplasPlacas: 0,
    totalAtendimentos: 0,
    atendimentosRealizados: 0,
    atendimentosPlenos: 0,
    atendimentosParciais: 0,
    atendimentosNaoAtendidos: 0,
    aderenciaHorasGlobalPct: 100,
    taxaCumprimentoGlobalPct: 100,
    taxaPlenosGlobalPct: 100,
  };

  const kpis = analytics?.kpis || {
    horasProgramadas: 0,
    horasDisponiveis: 0,
    horasCorretiva: 0,
  };

  const linhaSelecionadaObj = useMemo(
    () =>
      linhaSelecionadaKey
        ? porLinhaAtendimento.find((l) => l.linhaKey === linhaSelecionadaKey) || null
        : null,
    [porLinhaAtendimento, linhaSelecionadaKey]
  );

  const linhasFiltradas = useMemo(() => {
    const q = busca.trim().toUpperCase();
    const list = porLinhaAtendimento.filter((l) => {
      if (setorFiltro !== "TODOS" && l.setor !== setorFiltro) return false;
      if (filtroRapidoLinha === "ABAIXO_META" && l.aderenciaHorasPct >= 95) return false;
      if (filtroRapidoLinha === "NA_META" && l.aderenciaHorasPct < 95) return false;
      if (
        filtroRapidoLinha === "MULTI_PLACAS" &&
        l.placasDistintas.length <= 1 &&
        l.trocasReserva === 0
      ) {
        return false;
      }
      if (filtroRapidoLinha === "EVENTUAIS" && l.modalidade !== "EVENTUAL") return false;

      if (q) {
        const placasStr = (l.placasDistintas || []).map((p: any) => p.placa).join(" ");
        const frentesStr = (l.frentesAtendidas || []).join(" ");
        const hay = `${l.linhaNome} ${l.tagContrato || ""} ${l.tipoEquipamento} ${l.setor} ${placasStr} ${frentesStr}`.toUpperCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (ordenacaoLinha === "PERDA_DESC") {
        return b.horasPerdidas - a.horasPerdidas || a.aderenciaHorasPct - b.aderenciaHorasPct;
      }
      if (ordenacaoLinha === "ATEND_DESC") {
        return b.totalAtendimentos - a.totalAtendimentos || a.aderenciaHorasPct - b.aderenciaHorasPct;
      }
      if (ordenacaoLinha === "ORDEM_CONTRATO") {
        return (
          (a.ordemContrato || 999) - (b.ordemContrato || 999) ||
          a.linhaNome.localeCompare(b.linhaNome)
        );
      }
      return a.aderenciaHorasPct - b.aderenciaHorasPct || b.horasPerdidas - a.horasPerdidas;
    });
  }, [porLinhaAtendimento, setorFiltro, filtroRapidoLinha, busca, ordenacaoLinha]);

  const atendimentosFiltrados = useMemo(() => {
    const q = busca.trim().toUpperCase();
    return porAtendimento.filter((a) => {
      if (linhaSelecionadaKey && a.linhaKey !== linhaSelecionadaKey) return false;
      if (setorFiltro !== "TODOS" && a.setor !== setorFiltro) return false;
      if (filtroRapidoAtend === "PARCIAL" && a.classificacaoAtendimento !== "PARCIAL") return false;
      if (filtroRapidoAtend === "NAO_ATENDIDO" && a.classificacaoAtendimento !== "NAO_ATENDIDO") {
        return false;
      }
      if (filtroRapidoAtend === "PLENO_100" && a.classificacaoAtendimento !== "PLENO_100") {
        return false;
      }
      if (filtroRapidoAtend === "COM_RESERVA" && !a.houveTrocaReserva) return false;

      if (q) {
        const hay = `${a.linhaNome} ${a.ordemServico} ${a.placaAtendimento} ${a.placaTitular} ${
          a.placaReserva || ""
        } ${a.operador} ${a.frenteServico} ${a.resumoOcorrencia}`.toUpperCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [porAtendimento, linhaSelecionadaKey, setorFiltro, filtroRapidoAtend, busca]);

  const handleInspecionarLinha = (linhaKey: string) => {
    setLinhaSelecionadaKey(linhaKey);
    setFiltroRapidoAtend("TODOS");
    setLimiteAtendimentos(40);
    setModoVisao("ATENDIMENTOS");
  };

  const corAderGlobal =
    resumo.aderenciaHorasGlobalPct >= 95
      ? "#16a34a"
      : resumo.aderenciaHorasGlobalPct >= 88
      ? "#d97706"
      : "#e11d48";

  return (
    <div className="panel-card" style={{ marginBottom: 14 }}>
      {/* Cabeçalho do Card */}
      <div className="panel-header">
        <div>
          <div className="panel-title">
            🎯 Aderência do Atendimento — Por Linha de Atendimento &amp; Por Atendimento
          </div>
          <div className="panel-subtitle">
            Consolida a aderência real da <strong>Linha de Atendimento contratual (QQP)</strong>{" "}
            independente de rodízio de placas ou cobertura por reserva, com auditoria individual de
            cada <strong>Atendimento (Turno / O.S.)</strong>
          </div>
        </div>

        {/* Seletor de Visão: Por Linha de Atendimento vs Por Atendimento */}
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          <button
            type="button"
            className={`btn ${modoVisao === "LINHAS" ? "btn-primary" : "btn-outline"}`}
            onClick={() => setModoVisao("LINHAS")}
          >
            📋 Por Linha de Atendimento ({porLinhaAtendimento.length})
          </button>
          <button
            type="button"
            className={`btn ${modoVisao === "ATENDIMENTOS" ? "btn-primary" : "btn-outline"}`}
            onClick={() => {
              setModoVisao("ATENDIMENTOS");
              setLimiteAtendimentos(40);
            }}
          >
            🎫 Por Atendimento Individual ({porAtendimento.length})
          </button>
        </div>
      </div>

      {/* Mini Placar de Indicadores de Atendimento (4 Cards) */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
          gap: 10,
          marginBottom: 12,
        }}
      >
        <div
          style={{
            border: "1px solid var(--border-subtle)",
            borderLeft: `4px solid ${corAderGlobal}`,
            borderRadius: 10,
            padding: "10px 12px",
            background: "var(--bg-surface)",
          }}
        >
          <div
            style={{
              fontSize: 10.5,
              fontWeight: 800,
              textTransform: "uppercase",
              color: "var(--text-muted)",
            }}
          >
            Aderência Horária do Atendimento
          </div>
          <div style={{ fontSize: 21, fontWeight: 900, color: corAderGlobal, marginTop: 2 }}>
            {formatNumber(resumo.aderenciaHorasGlobalPct, 2)}%
          </div>
          <div style={{ fontSize: 11, color: "var(--text-secondary)", marginTop: 2 }}>
            <strong>{formatNumber(kpis.horasDisponiveis, 1)}h</strong> atendidas de{" "}
            {formatNumber(kpis.horasProgramadas, 1)}h
          </div>
        </div>

        <div
          style={{
            border: "1px solid var(--border-subtle)",
            borderLeft: "4px solid #0891b2",
            borderRadius: 10,
            padding: "10px 12px",
            background: "var(--bg-surface)",
          }}
        >
          <div
            style={{
              fontSize: 10.5,
              fontWeight: 800,
              textTransform: "uppercase",
              color: "var(--text-muted)",
            }}
          >
            Atendimentos Cumpridos (Turnos)
          </div>
          <div style={{ fontSize: 21, fontWeight: 900, color: "#0891b2", marginTop: 2 }}>
            {resumo.atendimentosRealizados} / {resumo.totalAtendimentos}{" "}
            <span style={{ fontSize: 12, fontWeight: 700 }}>
              ({formatNumber(resumo.taxaCumprimentoGlobalPct, 1)}%)
            </span>
          </div>
          <div style={{ fontSize: 11, color: "var(--text-secondary)", marginTop: 2 }}>
            {resumo.atendimentosNaoAtendidos > 0 ? (
              <span style={{ color: "#e11d48", fontWeight: 700 }}>
                🚫 {resumo.atendimentosNaoAtendidos} atendimento(s) não realizado(s)
              </span>
            ) : (
              <span style={{ color: "#16a34a", fontWeight: 700 }}>
                ✅ 100% dos atendimentos compareceram
              </span>
            )}
          </div>
        </div>

        <div
          style={{
            border: "1px solid var(--border-subtle)",
            borderLeft: "4px solid #d97706",
            borderRadius: 10,
            padding: "10px 12px",
            background: "var(--bg-surface)",
          }}
        >
          <div
            style={{
              fontSize: 10.5,
              fontWeight: 800,
              textTransform: "uppercase",
              color: "var(--text-muted)",
            }}
          >
            Qualidade por Atendimento
          </div>
          <div style={{ fontSize: 21, fontWeight: 900, color: "var(--text-primary)", marginTop: 2 }}>
            {formatNumber(resumo.taxaPlenosGlobalPct, 1)}%{" "}
            <span style={{ fontSize: 12, fontWeight: 700, color: "#16a34a" }}>100% Plenos</span>
          </div>
          <div
            style={{
              fontSize: 11,
              color: "var(--text-secondary)",
              marginTop: 2,
              display: "flex",
              gap: 8,
              flexWrap: "wrap",
            }}
          >
            <span style={{ color: "#16a34a", fontWeight: 700 }}>
              🟢 {resumo.atendimentosPlenos} plenos
            </span>
            <span style={{ color: "#d97706", fontWeight: 700 }}>
              ⚠️ {resumo.atendimentosParciais} parciais
            </span>
            <span style={{ color: "#e11d48", fontWeight: 700 }}>
              🚫 {resumo.atendimentosNaoAtendidos} faltas
            </span>
          </div>
        </div>

        <div
          style={{
            border: "1px solid var(--border-subtle)",
            borderLeft: "4px solid #7c3aed",
            borderRadius: 10,
            padding: "10px 12px",
            background: "var(--bg-surface)",
          }}
        >
          <div
            style={{
              fontSize: 10.5,
              fontWeight: 800,
              textTransform: "uppercase",
              color: "var(--text-muted)",
            }}
          >
            Linhas de Atendimento na Meta (≥ 95%)
          </div>
          <div style={{ fontSize: 21, fontWeight: 900, color: "#7c3aed", marginTop: 2 }}>
            {resumo.linhasDentroMeta} / {resumo.totalLinhasAtivas}{" "}
            <span style={{ fontSize: 12, fontWeight: 700 }}>linhas</span>
          </div>
          <div style={{ fontSize: 11, color: "var(--text-secondary)", marginTop: 2 }}>
            <span
              style={{
                color: resumo.linhasAbaixoMeta > 0 ? "#e11d48" : "#16a34a",
                fontWeight: 700,
              }}
            >
              {resumo.linhasAbaixoMeta} abaixo de 95%
            </span>{" "}
            • 🔄 {resumo.linhasMultiplasPlacas} c/ rodízio/reserva
          </div>
        </div>
      </div>

      {/* Chip quando filtrando os atendimentos de uma linha específica */}
      {modoVisao === "ATENDIMENTOS" && linhaSelecionadaObj && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 10,
            flexWrap: "wrap",
            padding: "8px 12px",
            marginBottom: 10,
            borderRadius: 8,
            background: "rgba(37, 99, 235, 0.08)",
            border: "1px solid rgba(37, 99, 235, 0.3)",
          }}
        >
          <div style={{ fontSize: 12 }}>
            📌 Exibindo os <strong>{linhaSelecionadaObj.totalAtendimentos}</strong> atendimentos da
            linha: <strong>{linhaSelecionadaObj.linhaNome}</strong> • Aderência da Linha:{" "}
            <strong>{formatNumber(linhaSelecionadaObj.aderenciaHorasPct, 2)}%</strong>
          </div>
          <div style={{ display: "flex", gap: 6 }}>
            <button
              type="button"
              className="btn btn-outline btn-xs"
              onClick={() => setLinhaSelecionadaKey(null)}
            >
              ✕ Mostrar Todas as Linhas
            </button>
            <button
              type="button"
              className="btn btn-primary btn-xs"
              onClick={() => setModoVisao("LINHAS")}
            >
              ← Voltar p/ Linhas
            </button>
          </div>
        </div>
      )}

      {/* Barra de Filtros Rápidos + Busca + Ordenação */}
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
        {modoVisao === "LINHAS" ? (
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
            <button
              type="button"
              className={`btn btn-xs ${
                filtroRapidoLinha === "TODAS" ? "btn-primary" : "btn-outline"
              }`}
              onClick={() => setFiltroRapidoLinha("TODAS")}
            >
              Todas ({porLinhaAtendimento.length})
            </button>
            <button
              type="button"
              className={`btn btn-xs ${
                filtroRapidoLinha === "ABAIXO_META" ? "btn-rose" : "btn-outline"
              }`}
              onClick={() => setFiltroRapidoLinha("ABAIXO_META")}
            >
              🔴 Abaixo da Meta &lt; 95% ({resumo.linhasAbaixoMeta})
            </button>
            <button
              type="button"
              className={`btn btn-xs ${
                filtroRapidoLinha === "NA_META" ? "btn-emerald" : "btn-outline"
              }`}
              onClick={() => setFiltroRapidoLinha("NA_META")}
            >
              🟢 Na Meta ≥ 95% ({resumo.linhasDentroMeta})
            </button>
            <button
              type="button"
              className={`btn btn-xs ${
                filtroRapidoLinha === "MULTI_PLACAS" ? "btn-amber" : "btn-outline"
              }`}
              onClick={() => setFiltroRapidoLinha("MULTI_PLACAS")}
              title="Linhas que foram atendidas por mais de uma placa ou tiveram cobertura de placa reserva"
            >
              🔄 Rodízio / Reserva ({resumo.linhasMultiplasPlacas})
            </button>
            <button
              type="button"
              className={`btn btn-xs ${
                filtroRapidoLinha === "EVENTUAIS" ? "btn-primary" : "btn-outline"
              }`}
              onClick={() => setFiltroRapidoLinha("EVENTUAIS")}
            >
              ⚡ Eventuais
            </button>
          </div>
        ) : (
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
            <button
              type="button"
              className={`btn btn-xs ${
                filtroRapidoAtend === "TODOS" ? "btn-primary" : "btn-outline"
              }`}
              onClick={() => setFiltroRapidoAtend("TODOS")}
            >
              Todos
            </button>
            <button
              type="button"
              className={`btn btn-xs ${
                filtroRapidoAtend === "PARCIAL" ? "btn-amber" : "btn-outline"
              }`}
              onClick={() => setFiltroRapidoAtend("PARCIAL")}
            >
              ⚠️ Parciais (c/ Perda)
            </button>
            <button
              type="button"
              className={`btn btn-xs ${
                filtroRapidoAtend === "NAO_ATENDIDO" ? "btn-rose" : "btn-outline"
              }`}
              onClick={() => setFiltroRapidoAtend("NAO_ATENDIDO")}
            >
              🚫 Não Atendidos
            </button>
            <button
              type="button"
              className={`btn btn-xs ${
                filtroRapidoAtend === "PLENO_100" ? "btn-emerald" : "btn-outline"
              }`}
              onClick={() => setFiltroRapidoAtend("PLENO_100")}
            >
              🟢 100% Plenos
            </button>
            <button
              type="button"
              className={`btn btn-xs ${
                filtroRapidoAtend === "COM_RESERVA" ? "btn-primary" : "btn-outline"
              }`}
              onClick={() => setFiltroRapidoAtend("COM_RESERVA")}
            >
              🔄 Atendido c/ Reserva
            </button>
          </div>
        )}

        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
          <select
            className="form-control"
            style={{ width: 125, padding: "4px 8px", fontSize: 11.5 }}
            value={setorFiltro}
            onChange={(e) => setSetorFiltro(e.target.value)}
          >
            <option value="TODOS">Todos Setores</option>
            <option value="MFE">MFE / Porto</option>
            <option value="TPM">TPM / Píer</option>
            <option value="EXTRA">Extra / Eventual</option>
          </select>

          {modoVisao === "LINHAS" && (
            <select
              className="form-control"
              style={{ width: 175, padding: "4px 8px", fontSize: 11.5 }}
              value={ordenacaoLinha}
              onChange={(e) => setOrdenacaoLinha(e.target.value as any)}
            >
              <option value="ADERENCIA_ASC">Menor Aderência (%)</option>
              <option value="PERDA_DESC">Maior Horas Perdidas</option>
              <option value="ATEND_DESC">Mais Atendimentos</option>
              <option value="ORDEM_CONTRATO">Ordem Contratual (QQP)</option>
            </select>
          )}

          <input
            type="text"
            className="form-control"
            style={{ width: 230, padding: "4px 10px", fontSize: 11.5 }}
            placeholder="🔍 Buscar linha, O.S., placa, frente..."
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
          />
        </div>
      </div>

      {/* VISÃO 1: CONSOLIDADO POR LINHA DE ATENDIMENTO */}
      {modoVisao === "LINHAS" ? (
        <div className="table-responsive">
          <table className="data-table">
            <thead>
              <tr>
                <th>Linha de Atendimento (Contrato / Demanda)</th>
                <th>Setor</th>
                <th>Placas no Atendimento</th>
                <th>Atendimentos (Cumprimento &amp; Qualidade)</th>
                <th>H. Contratadas</th>
                <th>H. Perdidas</th>
                <th>H. Atendidas</th>
                <th style={{ minWidth: 165 }}>Aderência do Atendimento</th>
                <th>Ações</th>
              </tr>
            </thead>
            <tbody>
              {linhasFiltradas.length === 0 ? (
                <tr>
                  <td
                    colSpan={9}
                    style={{ textAlign: "center", padding: 26, color: "var(--text-secondary)" }}
                  >
                    Nenhuma linha de atendimento encontrada para os filtros selecionados.
                  </td>
                </tr>
              ) : (
                linhasFiltradas.map((l) => {
                  const barColor =
                    l.aderenciaHorasPct >= 95
                      ? "#10b981"
                      : l.aderenciaHorasPct >= 88
                      ? "#f59e0b"
                      : "#f43f5e";
                  const idAlvo = l.ultimoIdComParada || l.ultimoIdRegistro;

                  return (
                    <tr
                      key={l.linhaKey}
                      style={{
                        cursor: "pointer",
                        ...(l.paradasAbertas > 0
                          ? { background: "rgba(244, 63, 94, 0.06)" }
                          : {}),
                      }}
                      onClick={() => handleInspecionarLinha(l.linhaKey)}
                      title="Clique para abrir todos os atendimentos individuais desta linha"
                    >
                      <td>
                        <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                          <strong style={{ color: "var(--text-primary)", fontSize: 12.5 }}>
                            {l.linhaNome}
                          </strong>
                          <span
                            className={`badge ${
                              l.modalidade === "EVENTUAL"
                                ? "badge-warning"
                                : l.regimeHoras >= 24
                                ? "badge-purple"
                                : "badge-info"
                            }`}
                            style={{ fontSize: 10 }}
                          >
                            {l.modalidade === "EVENTUAL" ? "EVENTUAL" : `${l.regimeHoras}H`}
                          </span>
                          {l.paradasAbertas > 0 && (
                            <span className="badge badge-danger" style={{ fontSize: 10 }}>
                              <span className="pulse-dot" style={{ marginRight: 4 }} />
                              EM PARADA
                            </span>
                          )}
                        </div>
                        <div
                          style={{
                            fontSize: 11,
                            color: "var(--text-muted)",
                            marginTop: 2,
                          }}
                        >
                          {l.tipoEquipamento}
                          {l.frentesAtendidas?.length > 0
                            ? ` • 📍 ${l.frentesAtendidas.slice(0, 2).join(", ")}${
                                l.frentesAtendidas.length > 2
                                  ? ` +${l.frentesAtendidas.length - 2}`
                                  : ""
                              }`
                            : ""}
                        </div>
                      </td>

                      <td>
                        <span
                          className={`badge ${
                            l.setor === "TPM"
                              ? "badge-success"
                              : l.setor === "EXTRA"
                              ? "badge-warning"
                              : "badge-info"
                          }`}
                        >
                          {l.setor}
                        </span>
                      </td>

                      <td>
                        <div style={{ display: "flex", gap: 4, flexWrap: "wrap", maxWidth: 230 }}>
                          {(l.placasDistintas || []).length === 0 ? (
                            <span style={{ fontSize: 11, color: "var(--text-muted)" }}>
                              A definir
                            </span>
                          ) : (
                            l.placasDistintas.slice(0, 3).map((p: any) => (
                              <span
                                key={p.placa}
                                className={p.comoReserva ? "badge badge-warning" : "badge-plate"}
                                style={{ fontSize: 10.5 }}
                                title={
                                  p.comoReserva
                                    ? `Placa reserva atuou em ${p.atendimentos} atendimento(s) desta linha`
                                    : `${p.atendimentos} atendimento(s) nesta linha`
                                }
                              >
                                {p.comoReserva ? "🔄 " : ""}
                                {p.placa} ({p.atendimentos}x)
                              </span>
                            ))
                          )}
                          {(l.placasDistintas || []).length > 3 && (
                            <span className="badge badge-info" style={{ fontSize: 10 }}>
                              +{l.placasDistintas.length - 3}
                            </span>
                          )}
                        </div>
                      </td>

                      <td>
                        <div style={{ fontWeight: 800, fontSize: 12 }}>
                          {l.atendimentosRealizados} / {l.totalAtendimentos}{" "}
                          <span style={{ fontSize: 11, color: "var(--text-secondary)", fontWeight: 600 }}>
                            atend. ({formatNumber(l.taxaCumprimentoPct, 0)}%)
                          </span>
                        </div>
                        <div
                          style={{
                            display: "flex",
                            gap: 6,
                            flexWrap: "wrap",
                            fontSize: 10.5,
                            marginTop: 2,
                          }}
                        >
                          <span style={{ color: "#16a34a", fontWeight: 700 }}>
                            🟢 {l.atendimentosPlenos} plenos
                          </span>
                          {l.atendimentosParciais > 0 && (
                            <span style={{ color: "#d97706", fontWeight: 700 }}>
                              ⚠️ {l.atendimentosParciais} parciais
                            </span>
                          )}
                          {l.atendimentosNaoAtendidos > 0 && (
                            <span style={{ color: "#e11d48", fontWeight: 700 }}>
                              🚫 {l.atendimentosNaoAtendidos} faltas
                            </span>
                          )}
                          {l.atendimentosNoite > 0 && (
                            <span style={{ color: "#7c3aed" }}>
                              ☀️{l.atendimentosDia} 🌙{l.atendimentosNoite}
                            </span>
                          )}
                        </div>
                      </td>

                      <td style={{ fontWeight: 600 }}>{formatNumber(l.horasProgramadas, 1)}h</td>

                      <td
                        style={{
                          color: l.horasPerdidas > 0 ? "#e11d48" : "var(--text-secondary)",
                          fontWeight: 700,
                        }}
                      >
                        {formatNumber(l.horasPerdidas, 1)}h
                        {l.falhas > 0 && (
                          <span style={{ fontSize: 10.5, marginLeft: 4 }}>({l.falhas}x)</span>
                        )}
                      </td>

                      <td style={{ fontWeight: 700 }}>{formatNumber(l.horasAtendidas, 1)}h</td>

                      <td>
                        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                          <DfBadge df={l.aderenciaHorasPct} />
                          <div style={{ flex: 1, minWidth: 65 }}>
                            <div className="progress-bar" style={{ marginTop: 0, height: 6 }}>
                              <div
                                className="progress-fill"
                                style={{
                                  width: `${Math.min(100, l.aderenciaHorasPct)}%`,
                                  background: barColor,
                                }}
                              />
                            </div>
                          </div>
                        </div>
                      </td>

                      <td
                        style={{ whiteSpace: "nowrap" }}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div style={{ display: "flex", gap: 4 }}>
                          <button
                            type="button"
                            className="btn btn-outline btn-xs"
                            onClick={() => handleInspecionarLinha(l.linhaKey)}
                            title="Ver todos os atendimentos individuais desta linha"
                          >
                            🎫 Atend. ({l.totalAtendimentos})
                          </button>
                          {l.paradasAbertas > 0 && idAlvo ? (
                            <button
                              type="button"
                              className="btn btn-emerald btn-xs"
                              onClick={() => openCloseStopModal(idAlvo)}
                            >
                              ✅ Liberar
                            </button>
                          ) : (
                            idAlvo && (
                              <button
                                type="button"
                                className="btn btn-outline btn-xs"
                                onClick={() => openFichaAtendimento(idAlvo)}
                              >
                                📝 Ficha
                              </button>
                            )
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      ) : (
        /* VISÃO 2: AUDITORIA POR ATENDIMENTO INDIVIDUAL (TURNO / O.S.) */
        <div>
          <div className="table-responsive">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Data &amp; Turno</th>
                  <th>Linha de Atendimento &amp; O.S.</th>
                  <th>Frente / Local</th>
                  <th>Placa no Atendimento &amp; Operador</th>
                  <th>Apresentação</th>
                  <th>H. Prog.</th>
                  <th>H. Perdida</th>
                  <th>H. Atendida</th>
                  <th style={{ minWidth: 165 }}>Aderência do Atendimento</th>
                  <th>Ocorrência / Ação</th>
                </tr>
              </thead>
              <tbody>
                {atendimentosFiltrados.length === 0 ? (
                  <tr>
                    <td
                      colSpan={10}
                      style={{ textAlign: "center", padding: 26, color: "var(--text-secondary)" }}
                    >
                      Nenhum atendimento encontrado para o filtro atual.
                    </td>
                  </tr>
                ) : (
                  atendimentosFiltrados.slice(0, limiteAtendimentos).map((a) => {
                    const barColor =
                      a.aderenciaPct >= 95
                        ? "#10b981"
                        : a.aderenciaPct >= 88
                        ? "#f59e0b"
                        : "#f43f5e";

                    return (
                      <tr
                        key={a.id}
                        style={{
                          cursor: "pointer",
                          ...(a.temParadaAberta
                            ? { background: "rgba(244, 63, 94, 0.08)" }
                            : a.classificacaoAtendimento === "NAO_ATENDIDO"
                            ? { background: "rgba(244, 63, 94, 0.04)" }
                            : {}),
                        }}
                        onClick={() => openFichaAtendimento(a.id)}
                        title="Clique para abrir a ficha completa deste atendimento"
                      >
                        <td style={{ whiteSpace: "nowrap" }}>
                          <div style={{ fontWeight: 700 }}>{formatBrDate(a.data)}</div>
                          <div style={{ fontSize: 10.5, color: "var(--text-muted)" }}>
                            {a.periodoTurno === "NOITE" ? "🌙 Noite" : "☀️ Dia"} • Letra {a.letra}
                          </div>
                        </td>

                        <td>
                          <div style={{ fontWeight: 700, fontSize: 12 }}>{a.linhaNome}</div>
                          <div style={{ fontSize: 10.5, color: "var(--text-muted)" }}>
                            <span className="badge badge-info" style={{ fontSize: 9.5, marginRight: 5 }}>
                              {a.setor}
                            </span>
                            OS: {a.ordemServico}
                          </div>
                        </td>

                        <td style={{ fontSize: 11.5, fontWeight: 600 }}>📍 {a.frenteServico}</td>

                        <td>
                          <div style={{ display: "flex", alignItems: "center", gap: 5, flexWrap: "wrap" }}>
                            <span className="badge-plate">{a.placaAtendimento}</span>
                            {a.houveTrocaReserva && (
                              <span className="badge badge-warning" style={{ fontSize: 10 }}>
                                🔄 Titular: {a.placaTitular}
                              </span>
                            )}
                          </div>
                          <div style={{ fontSize: 11, color: "var(--text-secondary)", marginTop: 2 }}>
                            👷 {a.operador}
                          </div>
                        </td>

                        <td style={{ whiteSpace: "nowrap" }}>
                          {a.statusApresentacao === "NAO_APRESENTOU" ? (
                            <span className="badge badge-danger">🚫 Não Apresentou</span>
                          ) : a.statusApresentacao === "ATRASADO" ? (
                            <span className="badge badge-warning">
                              ⏰ {a.horarioApresentacao} (+{a.atrasoMinutos}m)
                            </span>
                          ) : a.statusApresentacao === "AGUARDANDO" ? (
                            <span className="badge badge-info">
                              ⏳ Aguard. ({a.horarioProgramado})
                            </span>
                          ) : (
                            <span className="badge badge-success">
                              🟢 Pontual ({a.horarioApresentacao})
                            </span>
                          )}
                        </td>

                        <td>{formatNumber(a.horasProgramadas, 1)}h</td>

                        <td
                          style={{
                            color: a.horasPerdidas > 0 ? "#e11d48" : "var(--text-secondary)",
                            fontWeight: 700,
                          }}
                        >
                          {formatNumber(a.horasPerdidas, 1)}h
                        </td>

                        <td style={{ fontWeight: 700 }}>{formatNumber(a.horasAtendidas, 1)}h</td>

                        <td>
                          <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
                            <DfBadge df={a.aderenciaPct} />
                            <div style={{ flex: 1, minWidth: 55 }}>
                              <div className="progress-bar" style={{ marginTop: 0, height: 6 }}>
                                <div
                                  className="progress-fill"
                                  style={{
                                    width: `${Math.min(100, a.aderenciaPct)}%`,
                                    background: barColor,
                                  }}
                                />
                              </div>
                            </div>
                          </div>
                        </td>

                        <td onClick={(e) => e.stopPropagation()}>
                          <div
                            style={{
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "space-between",
                              gap: 6,
                            }}
                          >
                            <span
                              style={{
                                fontSize: 11,
                                color:
                                  a.classificacaoAtendimento === "PLENO_100"
                                    ? "#16a34a"
                                    : a.classificacaoAtendimento === "NAO_ATENDIDO"
                                    ? "#e11d48"
                                    : "#d97706",
                                fontWeight: 600,
                                maxWidth: 210,
                                overflow: "hidden",
                                textOverflow: "ellipsis",
                                whiteSpace: "nowrap",
                              }}
                              title={a.resumoOcorrencia}
                            >
                              {a.resumoOcorrencia}
                            </span>
                            <button
                              type="button"
                              className="btn btn-outline btn-xs"
                              onClick={() => openFichaAtendimento(a.id)}
                            >
                              📝 Ficha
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

          {atendimentosFiltrados.length > limiteAtendimentos && (
            <div style={{ textAlign: "center", marginTop: 10 }}>
              <button
                type="button"
                className="btn btn-outline btn-xs"
                onClick={() => setLimiteAtendimentos((prev) => prev + 60)}
              >
                Mostrar mais atendimentos ({limiteAtendimentos} de {atendimentosFiltrados.length}{" "}
                exibidos)
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
