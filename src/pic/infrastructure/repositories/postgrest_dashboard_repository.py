"""PostgREST implementation of the dashboard repository.

Replaces the BigQuery/Polars pipeline for GET /api/v2/dashboard. No Polars
anywhere in this module.

Design notes:

- Six tables serve the eight dashboard sections. All share the same filter
  columns, so the same filter-building helper is applied to every query.
  WhatsApp disparos metrics (section 8) come from the raw
  `endpoint_whatsapp_disparo` table via five aggregate queries (GROUP BY done
  server-side — no pagination), accepting only the filter columns that exist
  on that table; failures degrade to `disparos=None`. Section 6B (tempo por
  protocolo) reads `endpoint_vg_tempo_irregular_protocolo`
  and also degrades gracefully (empty list) when the table is missing.
- The data-proxy enforces row-level security server-side when the request
  carries the end-user JWT (`with_user_token`). The *secretaria* query param
  does NOT filter rows — it only affects which secretaria bands appear in
  section 6 (tempo médio), exactly as V1 did.
- All fetches run concurrently with `asyncio.gather` to minimise latency.
- Results are cached in Redis keyed by a deterministic hash of (filters,
  secretaria, user_id). Entries are never shared across users; PostgREST RLS
  scopes each user's data at query time. `bypass_cache=True` skips reading the
  cache but still writes.
- `PGRST_DB_MAX_ROWS` caps each response at 1 000 rows. Sections 1/4/5 use
  PostgREST aggregates (one row back); sections 2/3/6/7 may return up to
  ~hundreds of rows but never approach the cap for this dataset. Disparos
  aggregates return one row per group (status/jornada), also far below the
  cap.  If that assumption changes, add pagination here.
"""

import asyncio
import hashlib
import json
import time
from datetime import date
from typing import Any

import httpx
from postgrest import AsyncSelectRequestBuilder
from postgrest.exceptions import APIError

from src.pic.application.ports.dashboard_repository import IDashboardRepository
from src.pic.domain.models.dashboard import Dashboard
from src.pic.domain.models.disparo import DISPARO_JANELA_DIAS
from src.pic.infrastructure.dashboard.compute_postgrest import (
    _calculate_dashboard_metrics,
)
from src.pic.infrastructure.dashboard.config import BUSCA_ATIVA_JANELA_MESES
from src.pic.infrastructure.postgrest_client.client import PostgrestClient
from src.pic.infrastructure.postgrest_client.errors import PostgrestError
from src.utils.log import logger

# ---------------------------------------------------------------------------
# Table names
# ---------------------------------------------------------------------------
_TABLE_CONSOLIDADO = "endpoint_vg_consolidado"
_TABLE_PROTOCOLOS = "endpoint_vg_protocolos"
_TABLE_SERIES = "endpoint_vg_series"
_TABLE_TEMPO = "endpoint_vg_tempo_irregular"
_TABLE_TEMPO_PROTOCOLO = "endpoint_vg_tempo_irregular_protocolo"
_TABLE_RESOLUCAO = "endpoint_vg_resolucao_alertas"
_TABLE_DISPAROS = "endpoint_whatsapp_disparo"
_TABLE_BUSCA_ATIVA = "endpoint_vg_busca_ativa"

# Filters of the dashboard screen that map to columns present on the raw
# disparos table. Keys are the filter names used by the other sections;
# values are the column names on `endpoint_whatsapp_disparo`. Anything else
# (pic_status, has_bolsa_familia, equipe_saude) is silently ignored by the
# disparos section — those columns do not exist there.
_DISPARO_FILTER_MAPPING: dict[str, str] = {
    "pic_grupo": "grupo",
    "pic_cohort": "cohort",
    "subprefeitura": "subprefeitura",
    "regiao_administrativa": "regiao_administrativa",
    "bairro": "bairro",
    "id_cre": "id_cre",
    "id_ap": "id_ap",
    "id_cas": "id_cas",
    "id_cras": "id_cras",
    "id_escola": "id_escola",
    "id_clinica_familia": "id_clinica_familia",
}

# ---------------------------------------------------------------------------
# Filter helpers (mirrors postgrest_participant_repository conventions)
# ---------------------------------------------------------------------------

# Columns that must match exactly (no ILIKE).  Date columns and unit IDs are
# compared with exact equality; everything else is case-insensitive text.
_EXACT_COLUMNS: frozenset[str] = frozenset(
    {
        "id_cre",
        "id_ap",
        "id_cas",
        "id_cras",
        "id_escola",
        "id_clinica_familia",
        "id_equipe_familia",
        "pic_cohort",
        "cohort",
        "janela_dias",
    }
)

_CACHE_TTL_SECONDS = 1800  # 30 minutes (session lifetime)


def _escape_ilike(value: str) -> str:
    """Escape ILIKE wildcards so the value matches literally."""
    return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def _busca_ativa_cutoff(today: date | None = None) -> str:
    """Primeiro dia do mês que inicia a janela da busca ativa (ISO date).

    Janela de ``BUSCA_ATIVA_JANELA_MESES`` meses inclusive, terminando no mês
    de *today* (por padrão, hoje). Ex.: today = 2026-10-19 com janela 12 →
    ``2025-11-01`` (nov/2025 … out/2026).
    """
    today = today or date.today()
    total_months = today.year * 12 + (today.month - 1) - (BUSCA_ATIVA_JANELA_MESES - 1)
    year, month_zero_based = divmod(total_months, 12)
    return date(year, month_zero_based + 1, 1).isoformat()


def _apply_filters(
    query: AsyncSelectRequestBuilder,
    filters: dict[str, object],
) -> AsyncSelectRequestBuilder:
    """Apply every filter from *filters* to *query*.

    Mirrors the V1 DataManager / postgrest_participant_repository semantics:
    - strings → ilike (case-insensitive exact match)
    - unit-ID / date columns → eq
    - lists → in(...)
    - booleans → is.true / is.false
    """
    for column, raw_value in filters.items():
        if raw_value is None:
            continue

        # Boolean
        if isinstance(raw_value, bool):
            query = query.filter(column, "is", "true" if raw_value else "false")
            continue

        # List (multi-select)
        values: list[Any] = raw_value if isinstance(raw_value, list) else [raw_value]
        values = [v for v in values if v is not None]
        if not values:
            continue

        if column == "has_bolsa_familia":
            bool_val = "true" if values[0] else "false"
            query = query.filter(column, "is", bool_val)
            continue

        if column in _EXACT_COLUMNS:
            if len(values) > 1:
                query = query.filter(
                    column, "in", f"({','.join(str(v) for v in values)})"
                )
            else:
                query = query.eq(column, str(values[0]))
        else:
            if len(values) > 1:
                query = query.filter(
                    column, "in", f"({','.join(str(v) for v in values)})"
                )
            else:
                query = query.ilike(column, _escape_ilike(str(values[0])))

    return query


def _make_cache_key(
    filters: dict[str, object],
    secretaria: str | None,
    user_id: str | None,
) -> str:
    """Deterministic cache key from filters + secretaria + user_id.

    ``user_id`` isolates the cache per user (each user's permission scope is
    enforced by PostgREST RLS at query time), so entries are never shared.
    """
    payload = json.dumps(
        {"filters": filters, "secretaria": secretaria, "user_id": user_id},
        sort_keys=True,
        default=str,
    )
    return "dashboard_v2:" + hashlib.sha256(payload.encode()).hexdigest()


# ---------------------------------------------------------------------------
# Repository
# ---------------------------------------------------------------------------


class PostgrestDashboardRepository(IDashboardRepository):
    """Dashboard metrics read from the data-proxy via PostgREST.

    All table fetches run concurrently; results are aggregated in pure
    Python (no Polars) by `_calculate_dashboard_metrics`.
    """

    def __init__(self, client: PostgrestClient, redis_client: Any = None) -> None:
        self._client = client
        self._redis = redis_client

    # ------------------------------------------------------------------
    # Public interface (IDashboardRepository)
    # ------------------------------------------------------------------

    async def get_dashboard_metrics(
        self,
        filters: dict[str, object],
        user_token: str | None = None,
        secretaria: str | None = None,
        user_id: str | None = None,
        bypass_cache: bool = False,
    ) -> Dashboard:
        """Fetch and compute all seven dashboard sections.

        Args:
            filters: Column-level filters, already mapped from query params.
            user_token: Raw JWT do usuário (access token do Keycloak) repassado
                ao PostgREST via ``with_user_token`` para que o RLS seja aplicado
                corretamente. Segue o mesmo padrão de ``PostgrestParticipantRepository``.
            secretaria: Optional secretaria filter (SMS | SME | SMAS). Does
                NOT filter rows — only controls which bands appear in section 6.
            user_id: Identificador do usuário (CPF) usado para isolar o cache
                por usuário. Sem ele, entradas de cache poderiam vazar entre
                usuários com permissões diferentes.
            bypass_cache: Skip Redis read but still write on cache miss.

        Returns:
            Fully populated `Dashboard` domain object.
        """
        start = time.perf_counter()

        # 1. Try cache -------------------------------------------------------
        cache_key = _make_cache_key(filters, secretaria, user_id)
        if not bypass_cache and self._redis is not None:
            cached = await self._get_from_cache(cache_key)
            if cached is not None:
                logger.info(
                    f"[dashboard] cache HIT ({time.perf_counter() - start:.3f}s)"
                )
                return cached

        # 2. Concurrent fetches -----------------------------------------------
        logger.info(
            "[dashboard] ── CACHE MISS — iniciando queries paralelas ──────────────"
        )
        fetch_start = time.perf_counter()
        async with self._client.with_user_token(user_token):
            (
                consolidado,
                protocolos,
                series,
                tempo,
                resolucao,
                tempo_protocolo,
                disparos,
                busca_ativa,
            ) = await asyncio.gather(
                self._fetch_consolidado(filters),
                self._fetch_protocolos(filters),
                self._fetch_series(filters),
                self._fetch_tempo(filters),
                self._fetch_resolucao(filters),
                self._fetch_tempo_protocolo(filters),
                self._fetch_disparos(filters),
                self._fetch_busca_ativa(filters),
            )
        _fetch_elapsed = (time.perf_counter() - fetch_start) * 1000
        logger.info(
            f"[dashboard] ⏱  TOTAL fetches (paralelo)      : {_fetch_elapsed:7.1f} ms  ← gargalo real = query mais lenta acima"
        )

        # 3. Compute metrics (agregações já feitas em SQL) --------------------
        calc_start = time.perf_counter()
        dashboard = _calculate_dashboard_metrics(
            consolidado=consolidado,
            protocolos=protocolos,
            series=series,
            tempo=tempo,
            resolucao=resolucao,
            tempo_protocolo=tempo_protocolo,
            disparos=disparos,
            busca_ativa=busca_ativa,
            filtro_secretaria=secretaria,
        )
        _calc_elapsed = (time.perf_counter() - calc_start) * 1000
        logger.info(
            f"[dashboard] ⏱  COMPUTE métricas Python       : {_calc_elapsed:7.1f} ms"
        )

        # 4. Write cache -------------------------------------------------------
        if self._redis is not None:
            await self._set_cache(cache_key, dashboard)

        _total_elapsed = (time.perf_counter() - start) * 1000
        logger.info(
            f"[dashboard] ══ TOTAL repositório               : {_total_elapsed:7.1f} ms ══════════════"
        )
        return dashboard

    # ------------------------------------------------------------------
    # Five private fetches (one per table) + consolidado subfetches
    # ------------------------------------------------------------------

    async def _fetch_consolidado_totals(
        self, filters: dict[str, object]
    ) -> dict[str, int]:
        """Aggregate totals: SUM(numerador/denominador/irregular).

        Returns 1 row with sums aggregated by PostgREST.
        """
        _t0 = time.perf_counter()
        try:
            result = await self._execute(
                _apply_filters(
                    self._client.table(_TABLE_CONSOLIDADO)
                    .select(
                        "regular_num:participante_regular_numerador.sum(), "
                        "regular_den:participante_regular_denominador.sum(), "
                        "irregular_num:participante_irregular_numerador.sum()"
                    )
                    .limit(1),
                    filters,
                )
            )
        except PostgrestError as exc:
            logger.error(
                f"[dashboard] consolidado_totals fetch failed: {exc}", exc_info=True
            )
            raise
        finally:
            _elapsed = time.perf_counter() - _t0
            logger.info(
                f"[dashboard] ⏱  QUERY consolidado_totals      : {_elapsed * 1000:7.1f} ms"
            )

        row = result.data[0] if result.data else {}
        return {
            "regular_num": row.get("regular_num") or 0,
            "regular_den": row.get("regular_den") or 0,
            "irregular_num": row.get("irregular_num") or 0,
        }

    async def _fetch_consolidado_safras(
        self, filters: dict[str, object]
    ) -> list[dict[str, Any]]:
        """Aggregate safras: GROUP BY pic_cohort, pic_status.

        Returns ~30 rows with SUM(participante_quantidade).
        """
        _t0 = time.perf_counter()
        try:
            result = await self._execute(
                _apply_filters(
                    self._client.table(_TABLE_CONSOLIDADO).select(
                        "pic_cohort, pic_status, qtd:participante_quantidade.sum()"
                    ),
                    filters,
                )
            )
        except PostgrestError as exc:
            logger.error(
                f"[dashboard] consolidado_safras fetch failed: {exc}", exc_info=True
            )
            raise
        finally:
            _elapsed = time.perf_counter() - _t0
            logger.info(
                f"[dashboard] ⏱  QUERY consolidado_safras      : {_elapsed * 1000:7.1f} ms"
            )

        return [
            {
                "cohort": str(row.get("pic_cohort", "")),
                "status": row.get("pic_status"),
                "qtd": row.get("qtd"),
            }
            for row in (result.data or [])
            if row.get("pic_cohort")
        ]

    async def _fetch_consolidado_motivos(
        self, filters: dict[str, object]
    ) -> list[dict[str, Any]]:
        """Aggregate motivos: GROUP BY pic_status_inativo_motivo (filtered to inativo).

        Returns ~50 rows with SUM(participante_quantidade).
        """
        _t0 = time.perf_counter()
        try:
            query = self._client.table(_TABLE_CONSOLIDADO).select(
                "pic_status_inativo_motivo, qtd:participante_quantidade.sum()"
            )
            query = query.ilike("pic_status", "inativo")
            result = await self._execute(_apply_filters(query, filters))
        except PostgrestError as exc:
            logger.error(
                f"[dashboard] consolidado_motivos fetch failed: {exc}", exc_info=True
            )
            raise
        finally:
            _elapsed = time.perf_counter() - _t0
            logger.info(
                f"[dashboard] ⏱  QUERY consolidado_motivos     : {_elapsed * 1000:7.1f} ms"
            )

        return [
            {
                "motivo": row.get("pic_status_inativo_motivo"),
                "qtd": row.get("qtd"),
            }
            for row in (result.data or [])
        ]

    async def _fetch_consolidado(self, filters: dict[str, object]) -> dict[str, Any]:
        """Orquestra 3 fetches paralelas com agregações SQL.

        Returns a dict with three top-level keys:
            totals:  {regular_num, regular_den, irregular_num}
            safras:  [{"cohort": str, "status": str, "qtd": int}]
            motivos: [{"motivo": str | None, "qtd": int}]
        """
        _t0 = time.perf_counter()
        totals, safras, motivos = await asyncio.gather(
            self._fetch_consolidado_totals(filters),
            self._fetch_consolidado_safras(filters),
            self._fetch_consolidado_motivos(filters),
        )
        logger.info(
            f"[dashboard] ⏱  GRUPO consolidado (3 paralelas)  : {(time.perf_counter() - _t0) * 1000:7.1f} ms"
        )
        return {
            "totals": totals,
            "safras": safras,
            "motivos": motivos,
        }

    async def _fetch_protocolos(
        self, filters: dict[str, object]
    ) -> list[dict[str, Any]]:
        """Section 2 — Protocolos agregados por ID.

        Aggregation: GROUP BY protocolo_id, protocolo_descricao, protocolo_secretaria.
        PostgREST retorna ~50 linhas agregadas (em vez de ~400 brutas).

        Returns:
            [{"protocolo_id", "protocolo_descricao", "protocolo_secretaria",
              "numerador", "denominador"}, ...]
        """
        _t0 = time.perf_counter()
        try:
            result = await self._execute(
                _apply_filters(
                    self._client.table(_TABLE_PROTOCOLOS)
                    .select(
                        "protocolo_id, "
                        "protocolo_descricao, "
                        "protocolo_secretaria, "
                        "numerador:protocolo_regular_numerador.sum(), "
                        "denominador:protocolo_regular_denominador.sum()"
                    )
                    .not_.is_("protocolo_id", "null"),
                    filters,
                )
            )
        except PostgrestError as exc:
            logger.error(f"[dashboard] protocolos fetch failed: {exc}", exc_info=True)
            raise
        finally:
            _elapsed = time.perf_counter() - _t0
            logger.info(
                f"[dashboard] ⏱  QUERY protocolos              : {_elapsed * 1000:7.1f} ms"
            )

        rows = []
        for row in result.data or []:
            pid = row.get("protocolo_id")
            if not pid:
                continue
            rows.append(
                {
                    "protocolo_id": pid,
                    "protocolo_descricao": row.get("protocolo_descricao") or "",
                    "protocolo_secretaria": row.get("protocolo_secretaria") or "",
                    "numerador": row.get("numerador") or 0,
                    "denominador": row.get("denominador") or 0,
                }
            )
        return rows

    async def _fetch_series(self, filters: dict[str, object]) -> list[dict[str, Any]]:
        """Section 3 — Série temporal agregada por tipo e mês.

        Aggregation: GROUP BY data_referencia_mensal, serie_tipo.
        PostgREST retorna ~24 linhas agregadas (em vez de ~200 brutas).
        Python trunca data para mes (YYYY-MM).

        Returns:
            [{"serie_tipo": str, "mes": str (YYYY-MM),
              "numerador": int, "denominador": int}, ...]
        """
        _t0 = time.perf_counter()
        try:
            result = await self._execute(
                _apply_filters(
                    self._client.table(_TABLE_SERIES).select(
                        "serie_tipo, "
                        "data_referencia_mensal, "
                        "numerador:participante_regular_quantidade.sum(), "
                        "denominador:participante_quantidade.sum()"
                    ),
                    filters,
                )
            )
        except PostgrestError as exc:
            logger.error(f"[dashboard] series fetch failed: {exc}", exc_info=True)
            raise
        finally:
            _elapsed = time.perf_counter() - _t0
            logger.info(
                f"[dashboard] ⏱  QUERY series                  : {_elapsed * 1000:7.1f} ms"
            )

        rows = []
        for row in result.data or []:
            serie_tipo = row.get("serie_tipo")
            data = row.get("data_referencia_mensal")
            if not serie_tipo or not data:
                continue
            mes = str(data)[:7]  # YYYY-MM
            if not mes:
                continue
            rows.append(
                {
                    "serie_tipo": serie_tipo,
                    "mes": mes,
                    "numerador": row.get("numerador") or 0,
                    "denominador": row.get("denominador") or 0,
                }
            )
        return rows

    async def _fetch_tempo(self, filters: dict[str, object]) -> dict[str, Any]:
        """Section 6 — Tempo irregular com faixas pré-agregadas por secretaria.

        As colunas de faixa (smas/sme/sms/geral_irregularidade_faixa_*) já vêm
        pré-calculadas no banco. PostgREST aplica SUM() de cada faixa em uma
        única linha retornada — sem aritmética em Python.

        Returns:
            {
                "smas":  {"media": float, "faixa_0_30": int, "faixa_31_60": int,
                          "faixa_61_90": int, "faixa_91_mais": int},
                "sme":   {…},
                "sms":   {…},
                "geral": {"faixa_0_30": int, "faixa_31_60": int,
                          "faixa_61_90": int, "faixa_91_mais": int},
            }
        """
        _t0 = time.perf_counter()
        try:
            result = await self._execute(
                _apply_filters(
                    self._client.table(_TABLE_TEMPO)
                    .select(
                        # SMAS
                        "smas_media:smas_duracao_media_valor.avg(), "
                        "smas_faixa_0_30:smas_irregularidade_faixa_0_30.sum(), "
                        "smas_faixa_31_60:smas_irregularidade_faixa_31_60.sum(), "
                        "smas_faixa_61_90:smas_irregularidade_faixa_61_90.sum(), "
                        "smas_faixa_91_mais:smas_irregularidade_faixa_91_mais.sum(), "
                        # SME
                        "sme_media:sme_duracao_media_valor.avg(), "
                        "sme_faixa_0_30:sme_irregularidade_faixa_0_30.sum(), "
                        "sme_faixa_31_60:sme_irregularidade_faixa_31_60.sum(), "
                        "sme_faixa_61_90:sme_irregularidade_faixa_61_90.sum(), "
                        "sme_faixa_91_mais:sme_irregularidade_faixa_91_mais.sum(), "
                        # SMS
                        "sms_media:sms_duracao_media_valor.avg(), "
                        "sms_faixa_0_30:sms_irregularidade_faixa_0_30.sum(), "
                        "sms_faixa_31_60:sms_irregularidade_faixa_31_60.sum(), "
                        "sms_faixa_61_90:sms_irregularidade_faixa_61_90.sum(), "
                        "sms_faixa_91_mais:sms_irregularidade_faixa_91_mais.sum(), "
                        # GERAL (já pré-agregado no banco)
                        "geral_faixa_0_30:geral_irregularidade_faixa_0_30.sum(), "
                        "geral_faixa_31_60:geral_irregularidade_faixa_31_60.sum(), "
                        "geral_faixa_61_90:geral_irregularidade_faixa_61_90.sum(), "
                        "geral_faixa_91_mais:geral_irregularidade_faixa_91_mais.sum()"
                    )
                    .limit(1),
                    filters,
                )
            )
        except PostgrestError as exc:
            logger.error(f"[dashboard] tempo fetch failed: {exc}", exc_info=True)
            raise
        finally:
            _elapsed = time.perf_counter() - _t0
            logger.info(
                f"[dashboard] ⏱  QUERY tempo                   : {_elapsed * 1000:7.1f} ms"
            )

        row = (result.data or [{}])[0]
        return {
            "smas": {
                "media": float(row.get("smas_media") or 0.0),
                "faixa_0_30": int(row.get("smas_faixa_0_30") or 0),
                "faixa_31_60": int(row.get("smas_faixa_31_60") or 0),
                "faixa_61_90": int(row.get("smas_faixa_61_90") or 0),
                "faixa_91_mais": int(row.get("smas_faixa_91_mais") or 0),
            },
            "sme": {
                "media": float(row.get("sme_media") or 0.0),
                "faixa_0_30": int(row.get("sme_faixa_0_30") or 0),
                "faixa_31_60": int(row.get("sme_faixa_31_60") or 0),
                "faixa_61_90": int(row.get("sme_faixa_61_90") or 0),
                "faixa_91_mais": int(row.get("sme_faixa_91_mais") or 0),
            },
            "sms": {
                "media": float(row.get("sms_media") or 0.0),
                "faixa_0_30": int(row.get("sms_faixa_0_30") or 0),
                "faixa_31_60": int(row.get("sms_faixa_31_60") or 0),
                "faixa_61_90": int(row.get("sms_faixa_61_90") or 0),
                "faixa_91_mais": int(row.get("sms_faixa_91_mais") or 0),
            },
            "geral": {
                "faixa_0_30": int(row.get("geral_faixa_0_30") or 0),
                "faixa_31_60": int(row.get("geral_faixa_31_60") or 0),
                "faixa_61_90": int(row.get("geral_faixa_61_90") or 0),
                "faixa_91_mais": int(row.get("geral_faixa_91_mais") or 0),
            },
        }

    async def _fetch_tempo_protocolo(
        self, filters: dict[str, object]
    ) -> list[dict[str, Any]]:
        """Section 6B — Tempo irregular pré-agregado por protocolo.

        PostgREST agrega SUM() por protocolo (1 linha por protocolo por
        combinação de filtros). A média ponderada
        ``total_dias / total_irregulares`` é calculada no compute — usar
        AVG() direto de ``duracao_media_episodio_dias`` seria uma média de
        médias (errada).

        Best-effort: falha ou tabela ausente degrada para lista vazia (a
        seção exibe "Sem dados" sem afetar o restante do dashboard).

        Returns:
            [{"protocolo_id", "protocolo_descricao", "protocolo_secretaria",
              "total_irregulares", "total_irregulares_abertos",
              "total_dias"}, ...]
        """
        _t0 = time.perf_counter()
        try:
            result = await self._execute(
                _apply_filters(
                    self._client.table(_TABLE_TEMPO_PROTOCOLO)
                    .select(
                        "protocolo_id, "
                        "protocolo_descricao, "
                        "protocolo_secretaria, "
                        "total_irregulares:irregularidade_quantidade.sum(), "
                        "total_irregulares_abertos:irregularidade_aberta_quantidade.sum(), "
                        "total_dias:duracao_total_dias.sum()"
                    )
                    .not_.is_("protocolo_id", "null"),
                    filters,
                )
            )
        except PostgrestError as exc:
            logger.warning(
                f"[dashboard] tempo_protocolo fetch failed (degrading to []): {exc}"
            )
            return []
        finally:
            _elapsed = time.perf_counter() - _t0
            logger.info(
                f"[dashboard] ⏱  QUERY tempo_protocolo        : {_elapsed * 1000:7.1f} ms"
            )

        rows = []
        for row in result.data or []:
            pid = row.get("protocolo_id")
            if not pid:
                continue
            rows.append(
                {
                    "protocolo_id": pid,
                    "protocolo_descricao": row.get("protocolo_descricao") or "",
                    "protocolo_secretaria": row.get("protocolo_secretaria") or "",
                    "total_irregulares": int(row.get("total_irregulares") or 0),
                    "total_irregulares_abertos": int(
                        row.get("total_irregulares_abertos") or 0
                    ),
                    "total_dias": float(row.get("total_dias") or 0.0),
                }
            )
        return rows

    async def _fetch_resolucao(
        self, filters: dict[str, object]
    ) -> list[dict[str, Any]]:
        """Section 7 — Taxa de resolução agregada por secretaria e mês.

        Aggregation: GROUP BY data_referencia_mensal, secretaria.
        PostgREST retorna ~24 linhas agregadas (em vez de ~100 brutas).
        Python trunca data para mes (YYYY-MM).

        Returns:
            [{"secretaria": str, "mes": str (YYYY-MM),
              "numerador": int, "denominador": int}, ...]
        """
        _t0 = time.perf_counter()
        try:
            result = await self._execute(
                _apply_filters(
                    self._client.table(_TABLE_RESOLUCAO)
                    .select(
                        "secretaria, "
                        "data_referencia_mensal, "
                        "numerador:alerta_resolvido_numerador.sum(), "
                        "denominador:alerta_numerador.sum()"
                    )
                    .not_.is_("secretaria", "null"),
                    filters,
                )
            )
        except PostgrestError as exc:
            logger.error(f"[dashboard] resolucao fetch failed: {exc}", exc_info=True)
            raise
        finally:
            _elapsed = time.perf_counter() - _t0
            logger.info(
                f"[dashboard] ⏱  QUERY resolucao               : {_elapsed * 1000:7.1f} ms"
            )

        rows = []
        for row in result.data or []:
            secretaria = row.get("secretaria")
            data = row.get("data_referencia_mensal")
            if not secretaria or not data:
                continue
            mes = str(data)[:7]
            if not mes:
                continue
            rows.append(
                {
                    "secretaria": secretaria,
                    "mes": mes,
                    "numerador": row.get("numerador") or 0,
                    "denominador": row.get("denominador") or 0,
                }
            )
        return rows

    # ------------------------------------------------------------------
    # WhatsApp disparos fetches (raw table, aggregate queries — no pagination)
    # ------------------------------------------------------------------

    @staticmethod
    def _disparo_filters(filters: dict[str, object]) -> dict[str, object]:
        """Subset of *filters* mapped to columns present on the disparos table."""
        return {
            target: filters[source]
            for source, target in _DISPARO_FILTER_MAPPING.items()
            if source in filters and filters[source] is not None
        }

    async def _fetch_disparos(
        self, filters: dict[str, object]
    ) -> dict[str, Any] | None:
        """WhatsApp disparos metrics (dashboard section 8).

        Six aggregate queries on `endpoint_whatsapp_disparo`, all executed
        concurrently: 240d totals, distinct participants reached, distinct
        participants engaged, status distribution, per-jornada breakdown and
        per-jornada status breakdown (segments of the stacked bar chart).
        GROUP BY/COUNT DISTINCT work is done by PostgREST — the distinct
        counts read only the `Content-Range` header of a grouped query, so no
        pagination is needed.

        Degrades to `None` on any PostgREST error (the dashboard keeps
        serving the other seven sections).
        """
        # O mart grava 5 janelas por disparo (30/60/120/180/240); sem o filtro
        # de janela cada disparo entraria 5x nas somas/contagens. A janela
        # canônica do produto é 240 dias; `disparo_na_janela_indicador=true`
        # descarta disparos com status que caem fora dessa janela.
        disparo_filters = {
            **self._disparo_filters(filters),
            "janela_dias": DISPARO_JANELA_DIAS,
            "disparo_na_janela_indicador": True,
        }
        _t0 = time.perf_counter()
        try:
            (
                totals,
                alcancados,
                engajados,
                status,
                jornadas,
                jornadas_statuses,
            ) = await asyncio.gather(
                self._fetch_disparos_totals(disparo_filters),
                self._fetch_disparos_distinct_count(disparo_filters, None),
                self._fetch_disparos_distinct_count(
                    disparo_filters, ("RESPONDIDO", "LIDO")
                ),
                self._fetch_disparos_status(disparo_filters),
                self._fetch_disparos_jornadas(disparo_filters),
                self._fetch_disparos_jornadas_statuses(disparo_filters),
            )
        except PostgrestError as exc:
            logger.warning(
                f"[dashboard] disparos fetch failed (degrading to None): {exc}"
            )
            return None
        finally:
            _elapsed = time.perf_counter() - _t0
            logger.info(
                f"[dashboard] ⏱  QUERY disparos (6 paralelas)   : {_elapsed * 1000:7.1f} ms"
            )

        return {
            "totals": totals,
            "alcancados": alcancados,
            "engajados": engajados,
            "status": status,
            "jornadas": jornadas,
            "jornadas_statuses": jornadas_statuses,
        }

    async def _fetch_disparos_totals(
        self, filters: dict[str, object]
    ) -> dict[str, int]:
        """240d totals: SUM over the whole filtered table (single row)."""
        result = await self._execute(
            _apply_filters(
                self._client.table(_TABLE_DISPAROS)
                .select(
                    "total:disparo_total_quantidade.sum(), "
                    "entregues:disparo_entregues_quantidade.sum(), "
                    "falhas:disparo_falhas_quantidade.sum()"
                )
                .limit(1),
                filters,
            )
        )
        row = result.data[0] if result.data else {}
        return {
            "total": row.get("total") or 0,
            "entregues": row.get("entregues") or 0,
            "falhas": row.get("falhas") or 0,
        }

    async def _fetch_disparos_distinct_count(
        self,
        filters: dict[str, object],
        statuses: tuple[str, ...] | None,
    ) -> int:
        """Distinct participants with at least one disparo (optionally
        restricted to *statuses*).

        GROUP BY `id_membro_familia` collapses the rows to one per
        participant; the exact count comes from the `Content-Range` header
        (`Prefer: count=exact`), so the response body (capped at 1000 rows)
        is irrelevant and dropped with `limit(1)`.

        The `limit(1)` is functional, not just cosmetic: with `count=exact`
        AND a `limit`, the data-proxy resolves the count in its own pushdown
        and answers `206` — which its cache does not store — so the header
        survives a later cache hit. Without the limit, a cached answer loses
        `Content-Range` and this method silently returns 0 (see the warning
        below).
        """
        query = (
            self._client.table(_TABLE_DISPAROS)
            .select("id_membro_familia,count()", count="exact")
            .limit(1)
        )
        query = query.not_.is_("disparo_status", "null")
        if statuses:
            query = query.filter("disparo_status", "in", f"({','.join(statuses)})")
        result = await self._execute(_apply_filters(query, filters))
        if result.count is None:
            logger.warning(
                "[dashboard] disparos distinct count missing: Content-Range "
                "ausente na resposta (count=exact não resolvido pelo "
                "data-proxy) — métrica de participantes será 0"
            )
        return result.count or 0

    async def _fetch_disparos_status(
        self, filters: dict[str, object]
    ) -> list[dict[str, Any]]:
        """Distribution of disparos by status (GROUP BY disparo_status)."""
        result = await self._execute(
            _apply_filters(
                self._client.table(_TABLE_DISPAROS)
                .select("disparo_status,total:count()")
                .not_.is_("disparo_status", "null"),
                filters,
            )
        )
        return [
            {"status": row.get("disparo_status"), "total": row.get("total") or 0}
            for row in (result.data or [])
            if row.get("disparo_status")
        ]

    async def _fetch_disparos_jornadas(
        self, filters: dict[str, object]
    ) -> list[dict[str, Any]]:
        """Per-jornada breakdown (GROUP BY disparo_jornada)."""
        result = await self._execute(
            _apply_filters(
                self._client.table(_TABLE_DISPAROS)
                .select(
                    "disparo_jornada, "
                    "participantes:count(), "
                    "entregues:disparo_entregues_quantidade.sum(), "
                    "falhas:disparo_falhas_quantidade.sum()"
                )
                .not_.is_("disparo_jornada", "null"),
                filters,
            )
        )
        return [
            {
                "jornada": row.get("disparo_jornada"),
                "participantes": row.get("participantes") or 0,
                "entregues": row.get("entregues") or 0,
                "falhas": row.get("falhas") or 0,
            }
            for row in (result.data or [])
            if row.get("disparo_jornada")
        ]

    async def _fetch_disparos_jornadas_statuses(
        self, filters: dict[str, object]
    ) -> list[dict[str, Any]]:
        """Per-jornada status breakdown (GROUP BY disparo_jornada, disparo_status).

        Feeds the stacked segments of the per-campaign bar chart.
        """
        result = await self._execute(
            _apply_filters(
                self._client.table(_TABLE_DISPAROS)
                .select("disparo_jornada,disparo_status,total:count()")
                .not_.is_("disparo_jornada", "null")
                .not_.is_("disparo_status", "null"),
                filters,
            )
        )
        return [
            {
                "jornada": row.get("disparo_jornada"),
                "status": row.get("disparo_status"),
                "total": row.get("total") or 0,
            }
            for row in (result.data or [])
            if row.get("disparo_jornada") and row.get("disparo_status")
        ]

    # ------------------------------------------------------------------
    # Busca Ativa (section 9)
    # ------------------------------------------------------------------

    async def _fetch_busca_ativa_totals(
        self, filters: dict[str, object], cutoff: str
    ) -> dict[str, int]:
        """Buscas acumuladas: SUM sobre o recorte filtrado (uma linha)."""
        result = await self._execute(
            _apply_filters(
                self._client.table(_TABLE_BUSCA_ATIVA)
                .select("buscas:busca_ativa_quantidade.sum()")
                .gte("data_referencia_mensal", cutoff)
                .limit(1),
                filters,
            )
        )
        row = result.data[0] if result.data else {}
        return {"buscas": int(row.get("buscas") or 0)}

    async def _fetch_busca_ativa_mensal(
        self, filters: dict[str, object], cutoff: str
    ) -> list[dict[str, Any]]:
        """Série mensal por fonte (GROUP BY data_referencia_mensal, fonte)."""
        result = await self._execute(
            _apply_filters(
                self._client.table(_TABLE_BUSCA_ATIVA)
                .select(
                    "data_referencia_mensal, fonte, "
                    "buscas:busca_ativa_quantidade.sum(), "
                    "participantes:participante_com_busca_ativa_quantidade.sum()"
                )
                .gte("data_referencia_mensal", cutoff)
                .not_.is_("fonte", "null"),
                filters,
            )
        )
        rows: list[dict[str, Any]] = []
        for row in result.data or []:
            data = row.get("data_referencia_mensal")
            fonte = row.get("fonte")
            if not data or not fonte:
                continue
            rows.append(
                {
                    "mes": str(data)[:7],
                    "fonte": str(fonte).upper(),
                    "buscas": int(row.get("buscas") or 0),
                    "participantes": int(row.get("participantes") or 0),
                }
            )
        return rows

    async def _fetch_busca_ativa_desfecho_mensal(
        self, filters: dict[str, object], cutoff: str, column: str
    ) -> list[dict[str, Any]]:
        """Resultado por mês e desfecho (GROUP BY data, `<column>`).

        Usado para SMAS (`smas_desfecho`) e SME (`sme_resultado`); retorna
        `[{mes, desfecho, buscas}]` com o código cru da categoria (a tradução
        para label é responsabilidade do frontend).
        """
        result = await self._execute(
            _apply_filters(
                self._client.table(_TABLE_BUSCA_ATIVA)
                .select(
                    f"data_referencia_mensal, {column}, "
                    "buscas:busca_ativa_quantidade.sum()"
                )
                .gte("data_referencia_mensal", cutoff)
                .not_.is_(column, "null"),
                filters,
            )
        )
        rows: list[dict[str, Any]] = []
        for row in result.data or []:
            data = row.get("data_referencia_mensal")
            desfecho = row.get(column)
            if not data or not desfecho:
                continue
            rows.append(
                {
                    "mes": str(data)[:7],
                    "desfecho": str(desfecho),
                    "buscas": int(row.get("buscas") or 0),
                }
            )
        return rows

    async def _fetch_busca_ativa_smas_tipo(
        self, filters: dict[str, object], cutoff: str
    ) -> list[dict[str, Any]]:
        """Distribuição SMAS por tipo (GROUP BY smas_tipo)."""
        result = await self._execute(
            _apply_filters(
                self._client.table(_TABLE_BUSCA_ATIVA)
                .select("smas_tipo, buscas:busca_ativa_quantidade.sum()")
                .gte("data_referencia_mensal", cutoff)
                .not_.is_("smas_tipo", "null"),
                filters,
            )
        )
        return [
            {
                "categoria": str(row.get("smas_tipo")),
                "total": int(row.get("buscas") or 0),
            }
            for row in (result.data or [])
            if row.get("smas_tipo")
        ]

    async def _fetch_busca_ativa_sms_publico(
        self, filters: dict[str, object], cutoff: str
    ) -> list[dict[str, Any]]:
        """Distribuição SMS por público (GROUP BY sms_tipo_publico)."""
        result = await self._execute(
            _apply_filters(
                self._client.table(_TABLE_BUSCA_ATIVA)
                .select("sms_tipo_publico, buscas:busca_ativa_quantidade.sum()")
                .gte("data_referencia_mensal", cutoff)
                .not_.is_("sms_tipo_publico", "null"),
                filters,
            )
        )
        return [
            {
                "categoria": str(row.get("sms_tipo_publico")),
                "total": int(row.get("buscas") or 0),
            }
            for row in (result.data or [])
            if row.get("sms_tipo_publico")
        ]

    async def _fetch_busca_ativa_dimensao(
        self, filters: dict[str, object], cutoff: str, column: str
    ) -> list[dict[str, Any]]:
        """SME dimension ranking: GROUP BY `<column>` com SUM de buscas.

        A dimensão é uma coluna wide da `endpoint_vg_busca_ativa` (ex.:
        `sme_resultado`); retorna `[{categoria, total}]` com o código cru (a
        tradução para label é do frontend).
        """
        result = await self._execute(
            _apply_filters(
                self._client.table(_TABLE_BUSCA_ATIVA)
                .select(f"{column}, buscas:busca_ativa_quantidade.sum()")
                .gte("data_referencia_mensal", cutoff)
                .not_.is_(column, "null"),
                filters,
            )
        )
        return [
            {
                "categoria": str(row.get(column)),
                "total": int(row.get("buscas") or 0),
            }
            for row in (result.data or [])
            if row.get(column)
        ]

    async def _fetch_busca_ativa(
        self, filters: dict[str, object]
    ) -> dict[str, Any] | None:
        """Busca Ativa metrics (Visão Geral) from
        `endpoint_vg_busca_ativa`.

        Five aggregate queries (SUM + GROUP BY server-side — never raw rows),
        all limited to the last ``BUSCA_ATIVA_JANELA_MESES`` months, run
        concurrently: totals, monthly series by fonte, SMAS desfecho by month,
        SMAS tipo and SMS público. Degrades to `None` on any PostgREST error
        (the dashboard keeps serving the other sections).
        """
        _t0 = time.perf_counter()
        cutoff = _busca_ativa_cutoff()
        try:
            totais, mensal, desfecho, tipo, publico = await asyncio.gather(
                self._fetch_busca_ativa_totals(filters, cutoff),
                self._fetch_busca_ativa_mensal(filters, cutoff),
                self._fetch_busca_ativa_desfecho_mensal(
                    filters, cutoff, "smas_desfecho"
                ),
                self._fetch_busca_ativa_smas_tipo(filters, cutoff),
                self._fetch_busca_ativa_sms_publico(filters, cutoff),
            )
        except PostgrestError as exc:
            logger.warning(
                f"[dashboard] busca ativa fetch failed (degrading to None): {exc}"
            )
            return None
        finally:
            _elapsed = time.perf_counter() - _t0
            logger.info(
                f"[dashboard] ⏱  QUERY busca ativa (5 paralelas): {_elapsed * 1000:7.1f} ms"
            )

        # SME dimension queries are isolated: a failure (e.g. columns not yet
        # published) empties only the SME block, never the SMS/SMAS section.
        sme_resultado = sme_canal = sme_contato_resultado = sme_desfecho = None
        try:
            (
                sme_resultado,
                sme_canal,
                sme_contato_resultado,
                sme_desfecho,
            ) = await asyncio.gather(
                self._fetch_busca_ativa_dimensao(filters, cutoff, "sme_resultado"),
                self._fetch_busca_ativa_dimensao(filters, cutoff, "sme_canal"),
                self._fetch_busca_ativa_dimensao(
                    filters, cutoff, "sme_contato_resultado"
                ),
                self._fetch_busca_ativa_desfecho_mensal(
                    filters, cutoff, "sme_resultado"
                ),
            )
        except PostgrestError as exc:
            logger.warning(
                f"[dashboard] busca ativa SME fetch failed (degrading SME block): {exc}"
            )

        return {
            "totais": totais,
            "mensal": mensal,
            "smas_desfecho": desfecho,
            "smas_tipo": tipo,
            "sms_publico": publico,
            "sme_resultado": sme_resultado,
            "sme_canal": sme_canal,
            "sme_contato_resultado": sme_contato_resultado,
            "sme_desfecho": sme_desfecho,
        }

    # ------------------------------------------------------------------
    # Execution helper
    # ------------------------------------------------------------------

    async def _execute(self, query: AsyncSelectRequestBuilder):  # type: ignore[return]
        """Execute a PostgREST query, translating errors to PostgrestError."""
        try:
            return await query.execute()
        except APIError as exc:
            raise PostgrestError.from_api_error(exc) from exc
        except httpx.HTTPError as exc:
            raise PostgrestError.from_transport_error(exc) from exc

    # ------------------------------------------------------------------
    # Redis cache helpers
    # ------------------------------------------------------------------

    async def _get_from_cache(self, key: str) -> Dashboard | None:
        _t0 = time.perf_counter()
        try:
            raw = await self._redis.get(key)
            if raw is None:
                logger.info(
                    f"[dashboard] ⏱  CACHE redis GET (miss)      : {(time.perf_counter() - _t0) * 1000:7.1f} ms"
                )
                return None
            _t_deserialize = time.perf_counter()
            data = json.loads(raw)
            result = Dashboard.model_validate(data)
            logger.info(
                f"[dashboard] ⏱  CACHE redis GET            : {(time.perf_counter() - _t0) * 1000:7.1f} ms"
                f"  (network {(_t_deserialize - _t0) * 1000:.1f} ms"
                f" + deserialize {(time.perf_counter() - _t_deserialize) * 1000:.1f} ms)"
                f"  payload {len(raw)} bytes"
            )
            return result
        except Exception as exc:
            logger.warning(f"[dashboard] cache read error (ignoring): {exc}")
            return None

    async def _set_cache(self, key: str, dashboard: Dashboard) -> None:
        _t0 = time.perf_counter()
        try:
            _t_serialize = time.perf_counter()
            raw = dashboard.model_dump_json()
            _t_write = time.perf_counter()
            await self._redis.set(key, raw, ex=_CACHE_TTL_SECONDS)
            logger.info(
                f"[dashboard] ⏱  CACHE redis SET            : {(time.perf_counter() - _t0) * 1000:7.1f} ms"
                f"  (serialize {(_t_write - _t_serialize) * 1000:.1f} ms"
                f" + network {(time.perf_counter() - _t_write) * 1000:.1f} ms)"
                f"  payload {len(raw)} bytes"
            )
        except Exception as exc:
            logger.warning(f"[dashboard] cache write error (ignoring): {exc}")
