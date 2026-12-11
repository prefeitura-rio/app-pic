"""
compute_postgrest.py — Cálculo das métricas do dashboard com dados do PostgREST.

Dados já vêm agregados em SQL pelo PostgREST; Python apenas acumula quando
houver mais de uma linha por chave e constrói os objetos de domínio.
"""

from collections import defaultdict
from typing import Any

from src.pic.domain.models.dashboard import (
    BuscaAtivaCategoria,
    BuscaAtivaDashboard,
    BuscaAtivaDesfechoMensal,
    BuscaAtivaPontoMensal,
    BuscaAtivaTotais,
    Dashboard,
    DisparoJornadaResumo,
    DisparosDashboard,
    DisparoStatusDistribuicao,
    DistribuicaoMotivoSaida,
    DistribuicaoSafra,
    DistribuicaoTempoIrregularidade,
    ProtocoloIndicador,
    ResultadoProgramaPoint,
    TaxaResolucaoMensalPoint,
    TempoMedioIrregularidade,
    TempoMedioIrregularidadeProtocolo,
)
from src.pic.infrastructure.dashboard.formatting import _format_mes_label
from src.utils.log import logger

# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

_MAPA_SECRETARIA_LABEL: dict[str, str] = {
    "geral": "Geral",
    "smas": "Assistência Social",
    "sme": "Educação",
    "sms": "Saúde",
}

_FAIXAS_TEMPO: list[tuple[str, str, float, float]] = [
    ("0-30", "0-30 dias", 0.0, 30.0),
    ("31-60", "31-60 dias", 31.0, 60.0),
    ("61-90", "61-90 dias", 61.0, 90.0),
    ("90+", "90+ dias", 91.0, float("inf")),
]


def _percentual(num: int | float, den: int | float) -> float:
    """round(num/den*100, 1) when den > 0, else 0.0."""
    if not den or den <= 0:
        return 0.0
    return round(num / den * 100, 1)


def _percentual_raw(num: int | float, den: int | float) -> float:
    """Raw percentage (sem rounding) — usado para calcular complemento."""
    if not den or den <= 0:
        return 0.0
    return num / den * 100


# ---------------------------------------------------------------------------
# PostgREST compute path (dados pré-agregados)
# ---------------------------------------------------------------------------


def _calculate_disparos_metrics(
    disparos: dict[str, Any] | None,
    total_participantes: int,
) -> DisparosDashboard | None:
    """Section 8 — WhatsApp disparos metrics from PostgREST aggregates.

    ``disparos`` is the output of ``_fetch_disparos`` (already aggregated by
    PostgREST); Python only derives percentages and builds the domain object.

    Delivery/failure rates come from the status distribution (read implies
    delivery): ``taxa_entrega`` = ENTREGUE + RESPONDIDO + LIDO over all rows
    with a status, ``taxa_falha`` = FALHOU over the same base. The status-based
    counts (``entregues_status``/``falhas_status``/``sem_confirmacao``) feed
    the KPI descriptions so numerator and percentage always agree; the 240d
    quantities stay available for the participant detail card.

    Returns ``None`` when the fetch degraded or the scope has no disparos.
    """
    if not disparos:
        return None

    totals = disparos.get("totals") or {}
    total = int(totals.get("total") or 0)
    entregues = int(totals.get("entregues") or 0)
    falhas = int(totals.get("falhas") or 0)
    alcancados = int(disparos.get("alcancados") or 0)
    engajados = int(disparos.get("engajados") or 0)

    status_distribuicao = [
        DisparoStatusDistribuicao(
            status=row.get("status"),
            total=int(row.get("total") or 0),
        )
        for row in (disparos.get("status") or [])
    ]
    _STATUSES_ENTREGA_EFETIVA = {"ENTREGUE", "RESPONDIDO", "LIDO"}
    status_total = sum(s.total for s in status_distribuicao)
    entregues_efetivos = sum(
        s.total for s in status_distribuicao if s.status in _STATUSES_ENTREGA_EFETIVA
    )
    falhas_status = sum(s.total for s in status_distribuicao if s.status == "FALHOU")

    statuses_por_jornada: dict[str, list[DisparoStatusDistribuicao]] = {}
    for row in disparos.get("jornadas_statuses") or []:
        statuses_por_jornada.setdefault(row.get("jornada"), []).append(
            DisparoStatusDistribuicao(
                status=row.get("status"),
                total=int(row.get("total") or 0),
            )
        )

    por_jornada = [
        DisparoJornadaResumo(
            jornada=row.get("jornada"),
            participantes=int(row.get("participantes") or 0),
            entregues_240d=int(row.get("entregues") or 0),
            falhas_240d=int(row.get("falhas") or 0),
            taxa_falha=_percentual(
                int(row.get("falhas") or 0), int(row.get("participantes") or 0)
            ),
            status_distribuicao=statuses_por_jornada.get(row.get("jornada"), []),
        )
        for row in (disparos.get("jornadas") or [])
    ]
    por_jornada.sort(key=lambda j: j.participantes, reverse=True)

    return DisparosDashboard(
        alcancados=alcancados,
        cobertura_percentual=_percentual(alcancados, total_participantes),
        total_240d=total,
        entregues_240d=entregues,
        falhas_240d=falhas,
        taxa_entrega=_percentual(entregues_efetivos, status_total),
        taxa_falha=_percentual(falhas_status, status_total),
        engajados=engajados,
        taxa_engajamento=_percentual(engajados, alcancados),
        entregues_status=entregues_efetivos,
        falhas_status=falhas_status,
        sem_confirmacao=status_total - entregues_efetivos - falhas_status,
        status_total=status_total,
        status_distribuicao=status_distribuicao,
        por_jornada=por_jornada,
    )


def _calculate_busca_ativa_metrics(
    busca_ativa: dict[str, Any] | None,
) -> BuscaAtivaDashboard | None:
    """Section 9 — Busca Ativa metrics from PostgREST aggregates.

    ``busca_ativa`` is the output of ``_fetch_busca_ativa`` (already aggregated
    by PostgREST); Python only accumulates repeated rows per key and builds the
    domain object. Returns ``None`` when the fetch degraded.
    """
    if not busca_ativa:
        return None

    totals = busca_ativa.get("totais") or {}

    evolucao: dict[str, dict[str, int]] = defaultdict(
        lambda: {"smas": 0, "sms": 0, "sme": 0}
    )
    for row in busca_ativa.get("mensal") or []:
        fonte = (row.get("fonte") or "").upper()
        mes = row.get("mes")
        if not mes:
            continue
        if fonte == "SMAS":
            evolucao[mes]["smas"] += int(row.get("buscas") or 0)
        elif fonte == "SMS":
            evolucao[mes]["sms"] += int(row.get("buscas") or 0)
        elif fonte == "SME":
            evolucao[mes]["sme"] += int(row.get("buscas") or 0)

    evolucao_mensal = [
        BuscaAtivaPontoMensal(
            mes=mes,
            mes_label=_format_mes_label(mes),
            smas=d["smas"],
            sms=d["sms"],
            sme=d["sme"],
            total=d["smas"] + d["sms"] + d["sme"],
        )
        for mes, d in sorted(evolucao.items())
    ]

    # Card "Participantes com busca ativa": sempre o mês mais recente
    # (max data_referencia_mensal) do recorte — soma dos `participantes` das
    # linhas mensais desse mês (em vez de acumular todos os meses).
    mensal_rows = busca_ativa.get("mensal") or []
    meses_validos = [row.get("mes") for row in mensal_rows if row.get("mes")]
    mes_max = max(meses_validos) if meses_validos else None
    participantes_mes_max = (
        sum(
            int(row.get("participantes") or 0)
            for row in mensal_rows
            if row.get("mes") == mes_max
        )
        if mes_max
        else 0
    )

    def _desfecho_mensal(key: str) -> list[BuscaAtivaDesfechoMensal]:
        agg: dict[tuple[str, str], int] = defaultdict(int)
        for row in busca_ativa.get(key) or []:
            mes = row.get("mes")
            desfecho = row.get("desfecho")
            if not mes or not desfecho:
                continue
            agg[(mes, str(desfecho))] += int(row.get("buscas") or 0)
        return [
            BuscaAtivaDesfechoMensal(
                mes=mes,
                mes_label=_format_mes_label(mes),
                desfecho=desfecho,
                total=total,
            )
            for (mes, desfecho), total in sorted(agg.items())
        ]

    smas_desfecho_mensal = _desfecho_mensal("smas_desfecho")
    sme_desfecho_mensal = _desfecho_mensal("sme_desfecho")

    def _categorias(rows: list[dict[str, Any]]) -> list[BuscaAtivaCategoria]:
        agg: dict[str, int] = defaultdict(int)
        for row in rows:
            categoria = row.get("categoria")
            if not categoria:
                continue
            agg[str(categoria)] += int(row.get("total") or 0)
        return [
            BuscaAtivaCategoria(categoria=categoria, total=total)
            for categoria, total in sorted(agg.items(), key=lambda x: -x[1])
        ]

    return BuscaAtivaDashboard(
        totais=BuscaAtivaTotais(
            buscas=int(totals.get("buscas") or 0),
            participantes=participantes_mes_max,
        ),
        evolucao_mensal=evolucao_mensal,
        smas_desfecho_mensal=smas_desfecho_mensal,
        sme_desfecho_mensal=sme_desfecho_mensal,
        smas_tipos=_categorias(busca_ativa.get("smas_tipo") or []),
        sms_publicos=_categorias(busca_ativa.get("sms_publico") or []),
        sme_resultados=_categorias(busca_ativa.get("sme_resultado") or []),
        sme_canais=_categorias(busca_ativa.get("sme_canal") or []),
        sme_contato_resultados=_categorias(
            busca_ativa.get("sme_contato_resultado") or []
        ),
    )


def _calculate_dashboard_metrics(
    consolidado: dict[str, Any],
    protocolos: list[dict[str, Any]],
    series: list[dict[str, Any]],
    tempo: dict[str, Any],
    resolucao: list[dict[str, Any]],
    tempo_protocolo: list[dict[str, Any]] | None = None,
    disparos: dict[str, Any] | None = None,
    busca_ativa: dict[str, Any] | None = None,
    filtro_secretaria: str | None = None,
) -> Dashboard:
    """Compute all dashboard sections from PostgREST data.

    Os dados já vêm agregados do banco; quando houver mais de uma linha por
    chave (ex.: protocolos repetidos entre dimensões), as linhas são somadas.

    Args:
        consolidado: Output of ``_fetch_consolidado``:
            {"totals": {regular_num, regular_den, irregular_num},
             "safras": [{cohort, status, qtd}],
             "motivos": [{motivo, qtd}]}
        protocolos: linhas por protocolo_id
        series: linhas por (mes, serie_tipo)
        tempo: {smas, sme, sms} com somas ponderadas pré-calculadas
        resolucao: linhas por (mes, secretaria)
        tempo_protocolo: linhas por protocolo_id (section 6B); None/[] quando
            a fonte degradou
        disparos: output of ``_fetch_disparos`` (None on graceful degradation)
        busca_ativa: output of ``_fetch_busca_ativa`` (None on graceful degradation)
        filtro_secretaria: Optional secretaria param (SMS|SME|SMAS)

    Returns:
        Fully populated ``Dashboard`` domain object.
    """
    import time as perf_time

    t0 = perf_time.perf_counter()

    # =========================================================================
    # SECTION 1 — Indicadores principais
    # =========================================================================
    totals = consolidado.get("totals", {})
    total_participantes: int = totals.get("regular_den", 0) or 0  # QUIRK 1
    total_regulares: int = totals.get("regular_num", 0) or 0
    total_irregulares: int = totals.get("irregular_num", 0) or 0
    percentual_regular = _percentual(total_regulares, total_participantes)
    percentual_irregular = _percentual(total_irregulares, total_participantes)

    logger.info(f"⚡ [postgrest_v2] Seção 1: {perf_time.perf_counter() - t0:.3f}s")

    # =========================================================================
    # SECTION 2 — Protocolos (agrega linhas repetidas por protocolo_id)
    # =========================================================================
    t1 = perf_time.perf_counter()

    proto_agg: dict[str, dict[str, Any]] = {}
    for row in protocolos:
        pid = row.get("protocolo_id")
        if not pid:
            continue
        if pid not in proto_agg:
            proto_agg[pid] = {
                "descricao": row.get("protocolo_descricao") or "",
                "secretaria": row.get("protocolo_secretaria") or "",
                "num": 0,
                "den": 0,
            }
        else:
            # First non-null wins for labels
            if not proto_agg[pid]["descricao"] and row.get("protocolo_descricao"):
                proto_agg[pid]["descricao"] = row["protocolo_descricao"]
            if not proto_agg[pid]["secretaria"] and row.get("protocolo_secretaria"):
                proto_agg[pid]["secretaria"] = row["protocolo_secretaria"]
        proto_agg[pid]["num"] += row.get("numerador") or 0
        proto_agg[pid]["den"] += row.get("denominador") or 0

    protocolos_lista: list[ProtocoloIndicador] = []
    for pid, dados in proto_agg.items():
        num, den = dados["num"], dados["den"]
        perc_reg_raw = _percentual_raw(num, den)
        protocolos_lista.append(
            ProtocoloIndicador(
                protocolo_id=pid,
                protocolo_descricao=dados["descricao"],
                protocolo_secretaria=dados["secretaria"],
                numerador=num,
                denominador=den,
                percentual_regular=round(perc_reg_raw, 1),
                percentual_irregular=round(100 - perc_reg_raw, 1) if den > 0 else 0.0,
            )
        )

    protocolos_lista.sort(key=lambda p: (p.protocolo_secretaria, p.protocolo_descricao))

    logger.info(f"⚡ [postgrest_v2] Seção 2: {perf_time.perf_counter() - t1:.3f}s")

    # =========================================================================
    # SECTION 3 — Resultado do programa (dados já agregados)
    # =========================================================================
    t1 = perf_time.perf_counter()

    _MAPA_SERIE: dict[str, str] = {
        "geral": "TODOS",
        "smas": "SMAS",
        "sme": "SME",
        "sms": "SMS",
    }

    evolucao: dict[str, dict[str, dict[str, int]]] = defaultdict(
        lambda: defaultdict(lambda: {"num": 0, "den": 0})
    )
    for row in series:
        tipo = (row.get("serie_tipo") or "").lower()
        nome_sec = _MAPA_SERIE.get(tipo)
        mes = row.get("mes")
        if not nome_sec or not mes:
            continue
        evolucao[mes][nome_sec]["num"] += row.get("numerador") or 0
        evolucao[mes][nome_sec]["den"] += row.get("denominador") or 0

    resultado_programa: list[ResultadoProgramaPoint] = []
    for mes in sorted(evolucao.keys()):
        d = evolucao[mes]
        resultado_programa.append(
            ResultadoProgramaPoint(
                mes=mes,
                mes_label=_format_mes_label(mes),
                todos=_percentual(d["TODOS"]["num"], d["TODOS"]["den"]),
                saude=_percentual(d["SMS"]["num"], d["SMS"]["den"]),
                educacao=_percentual(d["SME"]["num"], d["SME"]["den"]),
                assistencia=_percentual(d["SMAS"]["num"], d["SMAS"]["den"]),
            )
        )

    logger.info(f"⚡ [postgrest_v2] Seção 3: {perf_time.perf_counter() - t1:.3f}s")

    # =========================================================================
    # SECTION 4 — Distribuição por safra (dados já agregados)
    # =========================================================================
    t1 = perf_time.perf_counter()

    safras_agg: dict[str, dict[str, int]] = defaultdict(
        lambda: {"ativos": 0, "inativos": 0}
    )
    for row in consolidado.get("safras", []):
        cohort = row.get("cohort")
        if not cohort:
            continue
        cohort_str = str(cohort)[:7]  # YYYY-MM
        if not cohort_str:
            continue
        status = (row.get("status") or "").lower()
        # QUIRK 3: qtd NULL → 1
        qtd: int = int(row.get("qtd") or 0) or 1
        if status == "ativo":
            safras_agg[cohort_str]["ativos"] += qtd
        else:
            safras_agg[cohort_str]["inativos"] += qtd

    distribuicao_safra: list[DistribuicaoSafra] = []
    for safra in sorted(safras_agg.keys()):
        d = safras_agg[safra]
        distribuicao_safra.append(
            DistribuicaoSafra(
                safra=_format_mes_label(safra),
                total_participantes=d["ativos"] + d["inativos"],
                total_ativos=d["ativos"],
                total_inativos=d["inativos"],
            )
        )

    logger.info(f"⚡ [postgrest_v2] Seção 4: {perf_time.perf_counter() - t1:.3f}s")

    # =========================================================================
    # SECTION 5 — Distribuição por motivo de saída (dados já agregados)
    # =========================================================================
    t1 = perf_time.perf_counter()

    motivos_agg: dict[str, int] = defaultdict(int)
    for row in consolidado.get("motivos", []):
        motivo = row.get("motivo")
        # QUIRK 4: NULL or blank → "Não informado"
        if not motivo or not str(motivo).strip():
            motivo = "Não informado"
        else:
            motivo = str(motivo).strip()
        # QUIRK 3: qtd NULL → 1
        qtd = int(row.get("qtd") or 0) or 1
        motivos_agg[motivo] += qtd

    distribuicao_motivos: list[DistribuicaoMotivoSaida] = [
        DistribuicaoMotivoSaida(motivo=m, total=t)
        for m, t in sorted(motivos_agg.items(), key=lambda x: -x[1])
    ]

    logger.info(f"⚡ [postgrest_v2] Seção 5: {perf_time.perf_counter() - t1:.3f}s")

    # =========================================================================
    # SECTION 6 — Tempo de irregularidade (faixas pré-agregadas no banco)
    # =========================================================================
    t1 = perf_time.perf_counter()

    # QUIRK 6: filtro_secretaria restricts which bands appear in tempo_medio
    if filtro_secretaria:
        secretarias_incluir = ["geral", filtro_secretaria.lower()]
    else:
        secretarias_incluir = ["geral", "smas", "sme", "sms"]

    # --- Tempo médio por secretaria (média já vem do banco via AVG()) ---------
    # QUIRK 5: "geral" total = soma dos totais das 3 secretarias
    def _total_sec(sec: str) -> int:
        d = tempo.get(sec, {})
        return (
            int(d.get("faixa_0_30") or 0)
            + int(d.get("faixa_31_60") or 0)
            + int(d.get("faixa_61_90") or 0)
            + int(d.get("faixa_91_mais") or 0)
        )

    total_por_sec = {sec: _total_sec(sec) for sec in ("smas", "sme", "sms")}
    total_geral_calc = sum(total_por_sec.values())

    tempo_medio_lista: list[TempoMedioIrregularidade] = []
    for sec in secretarias_incluir:
        if sec == "geral":
            # Média ponderada: soma(media_sec * total_sec) / total_geral
            soma_pond = sum(
                float(tempo.get(s, {}).get("media") or 0.0) * total_por_sec[s]
                for s in ("smas", "sme", "sms")
            )
            media = (
                round(soma_pond / total_geral_calc, 1) if total_geral_calc > 0 else 0.0
            )
            total = total_geral_calc
        else:
            media = round(float(tempo.get(sec, {}).get("media") or 0.0), 1)
            total = total_por_sec.get(sec, 0)
        tempo_medio_lista.append(
            TempoMedioIrregularidade(
                secretaria=sec,
                secretaria_label=_MAPA_SECRETARIA_LABEL.get(sec, sec.upper()),
                tempo_medio_dias=media,
                total_irregulares=total,
            )
        )

    # --- Histograma de faixas (SUM vindo direto do banco) --------------------
    # Usa as colunas geral_irregularidade_faixa_* que já agregam smas+sme+sms
    geral = tempo.get("geral", {})
    faixa_counts: dict[str, int] = {
        "0-30": int(geral.get("faixa_0_30") or 0),
        "31-60": int(geral.get("faixa_31_60") or 0),
        "61-90": int(geral.get("faixa_61_90") or 0),
        "90+": int(geral.get("faixa_91_mais") or 0),
    }
    total_geral = sum(faixa_counts.values())

    distribuicao_tempo: list[DistribuicaoTempoIrregularidade] = []
    for faixa_key, faixa_label, _, _ in _FAIXAS_TEMPO:
        count = faixa_counts[faixa_key]
        distribuicao_tempo.append(
            DistribuicaoTempoIrregularidade(
                faixa=faixa_key,
                faixa_label=faixa_label,
                count=count,
                percentual=round(count / total_geral * 100, 1)
                if total_geral > 0
                else 0.0,
            )
        )

    logger.info(f"⚡ [postgrest_v2] Seção 6: {perf_time.perf_counter() - t1:.3f}s")

    # =========================================================================
    # SECTION 6B — Tempo médio de irregularidade por protocolo (ranking)
    # =========================================================================
    t1 = perf_time.perf_counter()

    # QUIRK 6B: filtro_secretaria restringe os protocolos exibidos no ranking
    filtro_sec_upper = (filtro_secretaria or "").strip().upper()

    tempo_protocolo_lista: list[TempoMedioIrregularidadeProtocolo] = []
    for row in tempo_protocolo or []:
        pid = row.get("protocolo_id")
        qtd = int(row.get("total_irregulares") or 0)
        if not pid or qtd <= 0:
            continue
        sec = (row.get("protocolo_secretaria") or "").strip().upper()
        if filtro_sec_upper and sec != filtro_sec_upper:
            continue
        total_dias = float(row.get("total_dias") or 0.0)
        tempo_protocolo_lista.append(
            TempoMedioIrregularidadeProtocolo(
                protocolo_id=pid,
                protocolo_descricao=row.get("protocolo_descricao") or pid,
                protocolo_secretaria=sec,
                tempo_medio_dias=round(total_dias / qtd, 1) if qtd > 0 else 0.0,
                total_irregulares=qtd,
                total_irregulares_abertos=int(
                    row.get("total_irregulares_abertos") or 0
                ),
            )
        )

    # Ranking: maior → menor tempo médio (topo = pior protocolo)
    tempo_protocolo_lista.sort(key=lambda p: p.tempo_medio_dias, reverse=True)

    logger.info(f"⚡ [postgrest_v2] Seção 6B: {perf_time.perf_counter() - t1:.3f}s")

    # =========================================================================
    # SECTION 7 — Taxa de resolução mensal (dados pré-agregados)
    # =========================================================================
    t1 = perf_time.perf_counter()

    _MAPA_RESOLUCAO: dict[str, str] = {"smas": "SMAS", "sme": "SME", "sms": "SMS"}

    resolucao_agg: dict[str, dict[str, dict[str, int]]] = defaultdict(
        lambda: defaultdict(lambda: {"num": 0, "den": 0})
    )
    for row in resolucao:
        sec_raw = (row.get("secretaria") or "").lower()
        mes = row.get("mes")
        if not sec_raw or not mes:
            continue
        nome_sec = _MAPA_RESOLUCAO.get(sec_raw, sec_raw.upper())
        num = row.get("numerador") or 0
        den = row.get("denominador") or 0
        # Dados já agregados — acumular caso haja linhas repetidas
        resolucao_agg[mes][nome_sec]["num"] += num
        resolucao_agg[mes][nome_sec]["den"] += den
        # QUIRK 7: TODOS accumulates every secretaria
        resolucao_agg[mes]["TODOS"]["num"] += num
        resolucao_agg[mes]["TODOS"]["den"] += den

    taxa_resolucao: list[TaxaResolucaoMensalPoint] = []
    for mes in sorted(resolucao_agg.keys()):
        d = resolucao_agg[mes]
        taxa_resolucao.append(
            TaxaResolucaoMensalPoint(
                mes=mes,
                mes_label=_format_mes_label(mes),
                todos=_percentual(d["TODOS"]["num"], d["TODOS"]["den"]),
                saude=_percentual(d["SMS"]["num"], d["SMS"]["den"]),
                educacao=_percentual(d["SME"]["num"], d["SME"]["den"]),
                assistencia=_percentual(d["SMAS"]["num"], d["SMAS"]["den"]),
            )
        )

    logger.info(f"⚡ [postgrest_v2] Seção 7: {perf_time.perf_counter() - t1:.3f}s")

    # =========================================================================
    # SECTION 8 — Disparos WhatsApp (agregados no PostgREST)
    # =========================================================================
    t1 = perf_time.perf_counter()
    disparos_dashboard = _calculate_disparos_metrics(disparos, total_participantes)
    logger.info(
        f"⚡ [postgrest_v2] Seção 8 (disparos): {perf_time.perf_counter() - t1:.3f}s"
    )

    # =========================================================================
    # SECTION 9 — Busca Ativa (agregados no PostgREST)
    # =========================================================================
    t1 = perf_time.perf_counter()
    busca_ativa_dashboard = _calculate_busca_ativa_metrics(busca_ativa)
    logger.info(
        f"⚡ [postgrest_v2] Seção 9 (busca ativa): {perf_time.perf_counter() - t1:.3f}s"
    )
    logger.info(
        f"⚡ [postgrest_v2] total compute: {perf_time.perf_counter() - t0:.3f}s"
    )

    return Dashboard(
        total_participantes=total_participantes,
        total_regulares=total_regulares,
        total_irregulares=total_irregulares,
        percentual_regular=percentual_regular,
        percentual_irregular=percentual_irregular,
        protocolos=protocolos_lista,
        resultado_programa=resultado_programa,
        distribuicao_por_safra=distribuicao_safra,
        distribuicao_motivo_saida=distribuicao_motivos,
        tempo_medio_irregularidade=tempo_medio_lista,
        distribuicao_tempo_irregularidade=distribuicao_tempo,
        tempo_medio_irregularidade_protocolo=tempo_protocolo_lista,
        taxa_resolucao_mensal=taxa_resolucao,
        disparos=disparos_dashboard,
        busca_ativa=busca_ativa_dashboard,
        data_atualizacao=None,
    )
