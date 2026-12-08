"""Vínculo familiar (mãe/filhos) no detalhe do participante.

A `endpoint_participante_protocolos_wide` traz, para cada linha, os campos
`id_membro_familia_mae` (id da mãe, apenas para crianças) e
`data_inicio_grupo_mae`/`data_final_grupo_mae` (período no grupo de gestante/
puérpera, apenas para mulheres). Os nomes dos parentes não vêm na linha —
precisam ser resolvidos com uma consulta extra à própria wide table, sob a
mesma RLS do detalhe.

Regras de exposição:
- criança: exibir a mãe quando `id_membro_familia_mae` existir E a linha da
  mãe for visível (RLS + secretaria) E o grupo dela for de adulto;
- gestante/puérpera: exibir os filhos (linhas com `id_membro_familia_mae`
  igual ao seu `id_membro_familia`) visíveis e com grupo de criança.

Qualquer vínculo irresolvível é simplesmente omitido (campo fica `None`) —
nunca vira link morto para um detalhe que daria 404.
"""

from typing import Any, Literal

# Colunas selecionadas para resolver os parentes. Além da identidade/nome,
# os totais por secretaria alimentam `compute_resumo_view` — a mesma regra
# que esconde uma linha do detalhe quando o usuário não enxerga protocolos
# dela (sem isso, um usuário só-SME veria o link da gestante e cairia em 404).
FAMILY_SELECT = (
    "id_membro_familia,nome,grupo,"
    "assistencia_protocolos_total,assistencia_protocolos_regular,"
    "assistencia_protocolos_irregular,"
    "educacao_protocolos_total,educacao_protocolos_regular,"
    "educacao_protocolos_irregular,"
    "saude_protocolos_total,saude_protocolos_regular,"
    "saude_protocolos_irregular"
)

GrupoFamiliar = Literal["crianca", "gestante", "puerpera"]


def classify_group(grupo: Any | None) -> GrupoFamiliar | None:
    """Classifica o `grupo` da wide table para o vínculo familiar.

    Tolerante a caixa e a sufixos de programa (ex.: "Criança BF", "GRÁVIDAS
    COM BOLSA FAMÍLIA"): procura substrings na ordem puérpera → gestante →
    criança. Grupos irreconhecíveis retornam `None` (nenhum vínculo exposto).
    """
    if not grupo:
        return None
    lower = str(grupo).strip().lower()
    if "puérper" in lower or "puerper" in lower:
        return "puerpera"
    if "gestante" in lower or "grávid" in lower or "gravida" in lower:
        return "gestante"
    if "crian" in lower:
        return "crianca"
    return None
