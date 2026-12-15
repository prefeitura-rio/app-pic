"""Modelos de domínio das turmas de acompanhamento (CompStat Social).

Uma turma é um preset persistido do estado de filtros da aba Monitoramento.
Regiões são sempre identificadas por ``id`` (id oficial da camada); ``nome``
é rótulo (snapshot no write, resolvido pela geometria no read).
"""

from datetime import datetime

from pydantic import BaseModel, Field


class RegiaoTurma(BaseModel):
    id: str
    nome: str


class TurmaCreateRequest(BaseModel):
    nome: str
    camada: str = "bairro"
    # Obrigatório (1..300, ids únicos e não vazios).
    regioes: list[RegiaoTurma] = Field(min_length=1, max_length=300)
    grupos: list[str] = Field(default_factory=list)
    status: list[str] = Field(default_factory=list)
    # Meses de ingresso ("YYYY-MM-DD"), opcional (vazio = todos).
    cohortes: list[str] = Field(default_factory=list)


class TurmaAcompanhamento(BaseModel):
    id: int
    nome: str
    camada: str
    regioes: list[RegiaoTurma]
    # Ids que não existem mais na camada atual (deriva territorial).
    regioes_ausentes: list[RegiaoTurma] = Field(default_factory=list)
    grupos: list[str] = Field(default_factory=list)
    status: list[str] = Field(default_factory=list)
    cohortes: list[str] = Field(default_factory=list)
    created_by: str
    created_by_nome: str | None = None
    created_at: datetime
    updated_at: datetime


class TurmaListResponse(BaseModel):
    turmas: list[TurmaAcompanhamento]
