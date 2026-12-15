"""Use case da regularidade por camada territorial (fase 3 da visualização geográfica).

Orquestra duas fontes:
- agregados por região via PostgREST (RLS aplicada pelo data-proxy) — mesma
  métrica do dashboard: participantes regulares (Regular + Atenção) sobre o
  total de participantes;
- geometrias oficiais da camada: GeoJSONs estáticos commitados
  (``geometrias_estaticas_repository``) para as 5 camadas — bairros/RAs são
  snapshot do datario e CAS/CRE/APs vêm do data.rio (fases 3d/3g).

Faz o join pela chave normalizada da camada e calcula a taxa de
regularidade. Regiões sem dados ficam com ``taxa_regularidade=None``
(renderizadas em cinza no frontend); agregados sem geometria correspondente
(ex.: "NÃO IDENTIFICADO" em bairro, "Sem Vínculo" em RA, 12ª CRE) são
reportados no meta.

Camadas suportadas: ``bairro``, ``ra``, ``cas``, ``cre``, ``ap``.
"""

import asyncio
from typing import Any

from src.pic.application.ports.geospatial_repository import IGeospatialRepository
from src.pic.domain.models.territorio import (
    CAMADAS_SUPORTADAS,
    GEOMETRIA_SOURCES,
    NORMALIZERS,
)
from src.pic.infrastructure.repositories.geometrias_estaticas_repository import (
    fetch_geometria_estatica,
)
from src.utils.log import logger

# Fonte de geometria e campos por camada — movida para `territorio.py`
# (compartilhada com o use case de turmas, que valida regiões por id).
_GEOMETRIA_SOURCES = GEOMETRIA_SOURCES


async def _fetch_geometria(camada: str) -> list[dict[str, Any]]:
    """Geometria da camada — todas vêm dos GeoJSONs estáticos commitados (fase 3g)."""
    return fetch_geometria_estatica(camada)


class RegularidadePorCamadaOutput:
    def __init__(self, features: list[dict[str, Any]], meta: dict[str, Any]):
        self.features = features
        self.meta = meta


class GetRegularidadePorCamadaUseCase:
    def __init__(self, repository: IGeospatialRepository):
        self._repository = repository

    async def execute(
        self,
        camada: str,
        user_token: str | None = None,
        user_id: str | None = None,
        bypass_cache: bool = False,
        status: list[str] | None = None,
        cohortes: list[str] | None = None,
        protocolo_id: str | None = None,
        grupo: list[str] | None = None,
        has_bolsa_familia: bool | None = None,
        recorte_camada: str | None = None,
        recorte_regiao: list[str] | None = None,
    ) -> RegularidadePorCamadaOutput:
        if camada not in CAMADAS_SUPORTADAS:
            raise ValueError(
                f"Camada {camada!r} não suportada (esperado: {CAMADAS_SUPORTADAS})"
            )

        # Recorte territorial de uma turma: ids oficiais da camada de origem
        # → valores RAW da coluna no consolidado (antes do GROUP BY da camada
        # exibida). Vazio (sem recorte ou sem ids resolvidos) = sem restrição.
        recorte_ids = set(recorte_regiao) if recorte_regiao else None
        recorte_raw: list[str] | None = None
        if recorte_camada is not None and recorte_regiao:
            recorte_raw = await self._repository.resolve_regiao_ids(
                recorte_camada, recorte_regiao, user_token
            )

        normalize = NORMALIZERS[camada]
        id_field = _GEOMETRIA_SOURCES[camada]["id_field"]
        nome_field = _GEOMETRIA_SOURCES[camada]["nome_field"]

        aggregates, geometrias = await asyncio.gather(
            self._repository.fetch_regularidade_por_camada(
                camada=camada,
                user_token=user_token,
                user_id=user_id,
                bypass_cache=bypass_cache,
                status=status,
                cohortes=cohortes,
                protocolo_id=protocolo_id,
                grupo=grupo,
                has_bolsa_familia=has_bolsa_familia,
                recorte_camada=recorte_camada,
                recorte_regiao=recorte_raw,
            ),
            _fetch_geometria(camada),
        )

        agg_by_nome = {normalize(agg.regiao): agg for agg in aggregates}

        features: list[dict[str, Any]] = []
        regioes_com_dados = 0
        regioes_sem_dados = 0
        regioes_na_turma = 0

        # Há recorte? E a camada exibida é a MESMA da origem (aí o pertencimento
        # vem dos ids persistidos, preservando "sem dados" dentro da turma)?
        mesma_camada = recorte_camada is not None and recorte_camada == camada

        for feature in geometrias:
            props = feature["properties"]
            agg = agg_by_nome.get(normalize(props[nome_field]))
            total = agg.total_participantes if agg else 0
            regulares = agg.total_regulares if agg else 0
            irregulares = agg.total_irregulares if agg else 0
            taxa = round(regulares / total * 100, 1) if total > 0 else None

            raw_id = props.get(id_field)
            id_str = str(raw_id) if raw_id is not None else None

            # Pertencimento à turma (recorte ativo):
            # - mesma camada de origem → região está na turma se o id está nos ids;
            # - camada diferente → região está na turma se o agregado (já
            #   restrito pelo recorte) devolveu participantes para ela.
            # - sem recorte → None (frontend não destaca "fora da turma").
            if recorte_camada is None:
                in_turma: bool | None = None
            elif mesma_camada:
                in_turma = id_str is not None and recorte_ids is not None and id_str in recorte_ids
            else:
                in_turma = agg is not None

            if in_turma is not False:
                # Na turma (ou sem recorte): conta dados/não-dados normalmente.
                if taxa is None:
                    regioes_sem_dados += 1
                else:
                    regioes_com_dados += 1
                regioes_na_turma += 1 if in_turma is True else 0

            properties: dict[str, Any] = {
                "id": id_str,
                "nome": props[nome_field],
                "total_participantes": total,
                "total_regulares": regulares,
                "total_irregulares": irregulares,
                "taxa_regularidade": taxa,
                "in_turma": in_turma,
            }
            if camada == "bairro":
                properties["nome_regiao_administrativa"] = props.get(
                    "nome_regiao_administrativa"
                )

            features.append(
                {
                    "type": "Feature",
                    "properties": properties,
                    "geometry": feature["geometry"],
                }
            )

        # Agregados sem geometria correspondente na camada
        nomes_geometria = {normalize(f["properties"][nome_field]) for f in geometrias}
        agregados_sem_geometria = sorted(
            agg.regiao
            for agg in aggregates
            if normalize(agg.regiao) not in nomes_geometria
        )

        # Com recorte, o total exibido ("no mapa") passa a ser o número de
        # regiões da turma (na camada exibida), não a camada inteira.
        total_regioes = regioes_na_turma if recorte_camada is not None else len(geometrias)

        meta = {
            "camada": camada,
            "total_regioes": total_regioes,
            "regioes_com_dados": regioes_com_dados,
            "regioes_sem_dados": regioes_sem_dados,
            "agregados_sem_geometria": agregados_sem_geometria,
        }
        logger.info(
            f"[geospatial] regularidade camada={camada!r} merged: "
            f"{regioes_com_dados} com dados, {regioes_sem_dados} sem dados, "
            f"{len(agregados_sem_geometria)} agregados sem geometria"
        )
        return RegularidadePorCamadaOutput(features=features, meta=meta)
