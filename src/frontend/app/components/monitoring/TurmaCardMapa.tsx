"use client";

import { useMemo } from "react";
import {
	bboxComAspecto,
	bboxUniao,
	COR_SELECAO,
	COR_SELECAO_STROKE,
	construirMapaSvg,
} from "@/app/components/monitoring/mapa-svg";
import { turmaMapaBaseId } from "@/app/components/monitoring/MapaSvgDefs";
import type { RegiaoRegularidadeFeature } from "@/app/types";

const ASPECT = 264 / 115;

interface TurmaCardMapaProps {
	camada: string;
	features: RegiaoRegularidadeFeature[];
	selecionadas: string[];
	carregando: boolean;
}

/**
 * Prévia do mapa no topo do card de turma (como no Figma). SVG puro, com o
 * enquadramento nas regiões da turma; o restante da camada aparece em cinza
 * claro como contexto. O mapa base vem de um `<defs>` compartilhado (via
 * `<use>`), evitando duplicar o path em cada card.
 */
export function TurmaCardMapa({
	camada,
	features,
	selecionadas,
	carregando,
}: TurmaCardMapaProps) {
	const mapa = useMemo(
		() => (features.length > 0 ? construirMapaSvg(features) : null),
		[features],
	);

	if (carregando) {
		return <div className="aspect-[264/115] w-full animate-pulse bg-muted" />;
	}

	if (!mapa || !mapa.extent) {
		return (
			<div className="flex aspect-[264/115] w-full items-center justify-center bg-muted text-[11px] text-muted-foreground">
				—
			</div>
		);
	}

	const selecaoPaths: string[] = [];
	const bboxes = [];
	for (const key of selecionadas) {
		const regiao = mapa.porRegiao.get(key);
		if (regiao) {
			selecaoPaths.push(regiao.path);
			bboxes.push(regiao.bbox);
		}
	}

	const alvo = bboxUniao(bboxes) ?? mapa.extent;
	const view = bboxComAspecto(alvo, ASPECT, 0.12);
	const vw = view.maxX - view.minX;
	const vh = view.maxY - view.minY;

	return (
		<div className="aspect-[264/115] w-full overflow-hidden bg-muted">
			<svg
				viewBox={`${view.minX} ${view.minY} ${vw} ${vh}`}
				preserveAspectRatio="xMidYMid slice"
				className="h-full w-full"
				role="img"
				aria-label="Prévia do mapa da turma"
			>
				<use href={`#${turmaMapaBaseId(camada)}`} />
				{selecaoPaths.length > 0 && (
					<path
						d={selecaoPaths.join(" ")}
						style={{ fill: COR_SELECAO, stroke: COR_SELECAO_STROKE }}
						strokeWidth={0.5}
						vectorEffect="non-scaling-stroke"
						fillRule="evenodd"
					/>
				)}
			</svg>
		</div>
	);
}
