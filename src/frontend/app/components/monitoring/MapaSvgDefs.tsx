"use client";

import { COR_BASE, COR_BASE_STROKE, construirMapaSvg } from "@/app/components/monitoring/mapa-svg";
import type {
	CamadaTerritorial,
	RegiaoRegularidadeFeature,
} from "@/app/types";

/** Id do `<path>` de fundo (mapa base) compartilhado entre cards/tabela. */
export function turmaMapaBaseId(camada: string): string {
	return `turmas-mapa-base-${camada}`;
}

interface MapaSvgDefsProps {
	featuresPorCamada: Map<CamadaTerritorial, RegiaoRegularidadeFeature[]>;
}

/**
 * Renderiza, uma única vez por camada, o `<path>` do mapa base dentro de um
 * `<defs>` oculto. Os mini-mapas referenciam esse path via `<use href="#…">`,
 * evitando duplicar o `d` (de centenas de KB) em cada card/linha.
 */
export function MapaSvgDefs({ featuresPorCamada }: MapaSvgDefsProps) {
	const camadas = Array.from(featuresPorCamada.entries());

	return (
		<svg
			width={0}
			height={0}
			style={{ position: "absolute" }}
			aria-hidden="true"
			focusable="false"
		>
			<defs>
				{camadas.map(([camada, features]) => {
					const mapa = construirMapaSvg(features);
					if (!mapa.basePath) {
						return null;
					}
					return (
						<path
							key={camada}
							id={turmaMapaBaseId(camada)}
							d={mapa.basePath}
							style={{ fill: COR_BASE, stroke: COR_BASE_STROKE }}
							strokeWidth={0.5}
							vectorEffect="non-scaling-stroke"
							fillRule="evenodd"
						/>
					);
				})}
			</defs>
		</svg>
	);
}
