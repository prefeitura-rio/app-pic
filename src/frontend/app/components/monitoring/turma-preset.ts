"use client";

import type {
	CamadaTerritorial,
	RegiaoRegularidadeFeature,
} from "@/app/types";

/** Rótulo plural da camada territorial (usado em cards/resumos de turma). */
export const CAMADA_ROTULO: Record<CamadaTerritorial, string> = {
	bairro: "Bairros",
	ra: "RAs",
	cas: "CAS",
	cre: "CRE",
	ap: "APs",
};

/** Chave da região (id oficial, fallback nome) — espelha o `regiaoKey` do MonitoramentoTab. */
export function regiaoKeyTurma(
	properties: { id?: string | null; nome: string } | null | undefined,
): string | null {
	if (!properties) {
		return null;
	}
	return properties.id ?? properties.nome;
}

function coordenadas(geometry: unknown): number[][] {
	const pontos: number[][] = [];
	const visita = (valor: unknown): void => {
		if (!valor) {
			return;
		}
		if (Array.isArray(valor)) {
			if (
				valor.length >= 2 &&
				typeof valor[0] === "number" &&
				typeof valor[1] === "number"
			) {
				pontos.push([valor[0], valor[1]]);
				return;
			}
			for (const item of valor) {
				visita(item);
			}
			return;
		}
		// Geometria GeoJSON: { type: "...", coordinates: [...] }.
		if (
			typeof valor === "object" &&
			"coordinates" in valor
		) {
			visita((valor as { coordinates?: unknown }).coordinates);
		}
	};
	visita(geometry);
	return pontos;
}

/** bbox das features cuja chave está em `keys`; null se nenhuma casar. */
export function bboxFromFeatures(
	features: RegiaoRegularidadeFeature[],
	keys: string[],
): [[number, number], [number, number]] | null {
	const selecionadas = new Set(keys);
	let minLng = Infinity;
	let minLat = Infinity;
	let maxLng = -Infinity;
	let maxLat = -Infinity;
	for (const f of features) {
		const key = regiaoKeyTurma(f.properties);
		if (key === null || !selecionadas.has(key)) {
			continue;
		}
		for (const [lng, lat] of coordenadas(f.geometry)) {
			minLng = Math.min(minLng, lng);
			minLat = Math.min(minLat, lat);
			maxLng = Math.max(maxLng, lng);
			maxLat = Math.max(maxLat, lat);
		}
	}
	if (!Number.isFinite(minLng)) {
		return null;
	}
	return [
		[minLng, minLat],
		[maxLng, maxLat],
	];
}
