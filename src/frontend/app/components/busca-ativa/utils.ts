import type { BuscaAtivaEvento } from "@/app/types";

/** Siglas das secretarias de origem do evento (SMS/SMAS/SME). */
export const FONTE_LABELS: Record<string, string> = {
	SMS: "SMS",
	SMAS: "SMAS",
	SME: "SME",
};

// Labels (código → texto) dos campos da busca ativa SME. Mantidos em sincronia
// com src/pic/infrastructure/export/busca_ativa_columns.py.
export const SME_CANAL_LABELS: Record<string, string> = {
	ligacao: "Ligação",
	outra_fonte: "Outra fonte",
};

export const SME_RESULTADO_LABELS: Record<string, string> = {
	nao_localizado: "Não localizado",
	localizado_rede_municipal: "Localizado — rede municipal",
	localizado_outra_rede: "Localizado — outra rede",
	localizado_outro_municipio: "Localizado — outro município",
	em_acompanhamento: "Em acompanhamento",
};

export const SME_CONTATO_RESULTADO_LABELS: Record<string, string> = {
	atendeu: "Atendeu",
	ninguem_atendeu: "Ninguém atendeu",
	numero_invalido: "Número inválido",
	informacao_obtida: "Informação obtida",
};

export const SME_QUEM_ATENDEU_LABELS: Record<string, string> = {
	mae: "Mãe",
	pai: "Pai",
	responsavel_legal: "Responsável legal",
	outra_pessoa: "Outra pessoa",
};

export const SME_PROTOCOLO_STATUS_LABELS: Record<string, string> = {
	regular: "Regular",
	atencao: "Atenção",
	irregular: "Irregular",
};

// Descrições dos protocolos da SME (mesmos textos de PROTOCOLO_DESCRICOES do
// backend), para exibir um label legível no lugar do id cru na timeline.
export const SME_PROTOCOLO_LABELS: Record<string, string> = {
	sme_frequencia_escolar: "Criança frequentando creche ou pré-escola",
	sme_matriculado_creche:
		"Criança de 6m a 3a11m inscrita para vaga de creche",
	sme_matriculado_pre_escola:
		"Criança de 4 a 5a11m matriculada na pré-escola",
};

/** Traduz um código SME para o label (fallback: o próprio código). */
export function smeLabel(
	mapping: Record<string, string>,
	value?: string | null,
): string | null {
	if (!value) return null;
	return mapping[value.trim()] ?? value;
}

/** Data ISO (YYYY-MM-DD) em pt-BR (dd/mm/aaaa). */
export function formatBuscaAtivaData(data?: string | null): string | null {
	if (!data) return null;
	const parsed = new Date(`${data}T12:00:00`);
	if (Number.isNaN(parsed.getTime())) return null;
	return parsed.toLocaleDateString("pt-BR");
}

/** Nome da visita usado como título no card/timeline. */
export function buscaAtivaTitulo(evento: BuscaAtivaEvento): string {
	if (evento.fonte === "SMAS") {
		const tipos = (evento.smas_tipo ?? [])
			.map((tipo) => tipo.trim().toLowerCase())
			.filter(Boolean);
		if (tipos.some((tipo) => tipo.includes("telefone"))) {
			return "Busca Ativa por Telefone";
		}
		if (tipos.some((tipo) => tipo.includes("domic"))) {
			return "Busca Ativa em Domicílio";
		}
		return "Busca ativa SMAS";
	}
	if (evento.fonte === "SME") {
		return "Busca ativa SME";
	}
	return "Busca ativa";
}
