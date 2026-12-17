"""Validações e helpers territoriais do domínio de turmas."""

from src.pic.domain.errors import ForbiddenError, ValidationError
from src.pic.domain.models.filters import FilterCriteria
from src.pic.domain.models.territorio import CAMADAS_SUPORTADAS, GEOMETRIA_SOURCES
from src.pic.domain.models.turma import RegiaoTurma
from src.pic.infrastructure.repositories.geometrias_estaticas_repository import (
    fetch_geometria_estatica,
)

GRUPOS_VALIDOS = {"Criança", "Gestante", "Puérpera"}
STATUS_VALIDOS = {"Ativo", "Inativo"}
MAX_REGIOES = 300
MAX_COHORTES = 36


class TurmaValidationError(ValidationError):
    """Erro de validação com detalhe estruturado por campo (422 na rota)."""

    def __init__(self, fields: dict, message: str = "Dados inválidos"):
        super().__init__(message)
        self.fields = fields


def ensure_central(permissions) -> None:
    """403 para quem não tem acesso central (super admin ou as 3 secretarias)."""
    if permissions is None or not permissions.has_central_access():
        raise ForbiddenError(
            "Acesso restrito a usuários centrais com acesso a todos os protocolos"
        )


def validate_nome(nome: str) -> str:
    trimmed = (nome or "").strip()
    if not 3 <= len(trimmed) <= 120:
        raise TurmaValidationError({"nome": "Nome deve ter entre 3 e 120 caracteres"})
    return trimmed


def validate_camada(camada: str) -> str:
    if camada not in CAMADAS_SUPORTADAS:
        raise TurmaValidationError({"camada": f"Camada inválida: {camada}"})
    return camada


def validate_regioes(regioes: list[RegiaoTurma]) -> list[RegiaoTurma]:
    if not regioes:
        raise TurmaValidationError({"regioes": "Selecione ao menos uma região"})
    if len(regioes) > MAX_REGIOES:
        raise TurmaValidationError(
            {"regioes": f"Máximo de {MAX_REGIOES} regiões por turma"}
        )
    seen: set[str] = set()
    for regiao in regioes:
        rid = (regiao.id or "").strip()
        if not rid:
            raise TurmaValidationError({"regioes": "Região com id vazio"})
        if rid in seen:
            raise TurmaValidationError({"regioes": f"Região duplicada: {rid}"})
        seen.add(rid)
    return regioes


def validate_grupos_status(grupos: list[str], status: list[str]) -> None:
    grupos_invalidos = sorted(set(grupos) - GRUPOS_VALIDOS)
    if grupos_invalidos:
        raise TurmaValidationError(
            {"grupos": f"Grupo(s) inválido(s): {grupos_invalidos}"}
        )
    status_invalidos = sorted(set(status) - STATUS_VALIDOS)
    if status_invalidos:
        raise TurmaValidationError(
            {"status": f"Status inválido(s): {status_invalidos}"}
        )


def regioes_por_camada(camada: str) -> dict[str, str]:
    """id oficial → nome atual, a partir da geometria estática (em memória)."""
    id_field = GEOMETRIA_SOURCES[camada]["id_field"]
    nome_field = GEOMETRIA_SOURCES[camada]["nome_field"]
    por_id: dict[str, str] = {}
    for feature in fetch_geometria_estatica(camada):
        props = feature.get("properties", {})
        raw_id = props.get(id_field)
        if raw_id is None:
            continue
        por_id[str(raw_id)] = props.get(nome_field) or str(raw_id)
    return por_id


def validar_regioes_por_id(
    camada: str, regioes: list[RegiaoTurma]
) -> list[RegiaoTurma]:
    """Valida os ids contra a geometria e regrava o nome atual. 422 se houver id desconhecido."""
    por_id = regioes_por_camada(camada)
    desconhecidas = [r.id for r in regioes if r.id not in por_id]
    if desconhecidas:
        raise TurmaValidationError({"regioes_desconhecidas": desconhecidas})
    return [RegiaoTurma(id=r.id, nome=por_id[r.id]) for r in regioes]


def resolve_regioes(
    camada: str, regioes: list[RegiaoTurma]
) -> tuple[list[RegiaoTurma], list[RegiaoTurma]]:
    """Separa regiões (atuais, com nome resolvido) de (ausentes, snapshot)."""
    por_id = regioes_por_camada(camada)
    atuais: list[RegiaoTurma] = []
    ausentes: list[RegiaoTurma] = []
    for regiao in regioes:
        nome = por_id.get(regiao.id)
        if nome is None:
            ausentes.append(regiao)
        else:
            atuais.append(RegiaoTurma(id=regiao.id, nome=nome))
    return atuais, ausentes


async def validate_cohortes(
    cohortes: list[str],
    filter_options,
    permissions,
    user_token: str | None,
) -> None:
    """Meses de ingresso: lista opcional (vazio = todos), máx. 36, e cada mês
    dentro do vocabulário de safras (única dependência de rede).

    ``filter_options`` é um `GetFilterOptionsUseCase`; `PostgrestError` dele
    propaga para a rota → 502.
    """
    if not cohortes:
        return
    if len(cohortes) > MAX_COHORTES:
        raise TurmaValidationError(
            {"cohortes": f"Máximo de {MAX_COHORTES} meses de ingresso"}
        )
    opcoes = await filter_options.execute(
        field="cohorts",
        filters=FilterCriteria(),
        permissions=permissions,
        user_token=user_token,
    )
    validos = {o.id for o in opcoes}
    fora = sorted(set(cohortes) - validos)
    if fora:
        raise TurmaValidationError(
            {"cohortes": f"Meses de ingresso fora do vocabulário de safras: {fora}"}
        )
