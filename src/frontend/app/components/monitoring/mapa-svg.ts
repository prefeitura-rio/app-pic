"use client";

import { regiaoKeyTurma } from "@/app/components/monitoring/turma-preset";
import type { RegiaoRegularidadeFeature } from "@/app/types";

/**
 * Geração de mini-mapas em SVG puro (sem WebGL/canvas) a partir das geometrias
 * da camada. As coordenadas são projetadas UMA vez por camada (Mercator, com X
 * e Y na mesma unidade — radianos × ESCALA — para não achatar) e o resultado é
 * reaproveitado por todos os cards/mini-mapas que usam a mesma array de
 * features (cache via WeakMap). Cada visualização renderiza no máximo 2
 * `<path>` (fundo + seleção), mantendo o DOM leve mesmo com muitas turmas.
 */

const ESCALA = 1_000_000;
const RAD = Math.PI / 180;

/** Cores compartilhadas (resolvidas por tema via CSS variables em globals.css). */
export const COR_BASE = "var(--mapa-base)";
export const COR_BASE_STROKE = "var(--mapa-base-stroke)";
export const COR_SELECAO = "var(--mapa-selecao)";
export const COR_SELECAO_STROKE = "var(--mapa-selecao-stroke)";

export interface BboxSvg {
	minX: number;
	minY: number;
	maxX: number;
	maxY: number;
}

export interface RegiaoSvg {
	path: string;
	bbox: BboxSvg;
}

export interface MapaSvgCamada {
	/** `d` único com TODAS as regiões (fundo). */
	basePath: string;
	extent: BboxSvg | null;
	porRegiao: Map<string, RegiaoSvg>;
}

function mercatorY(lat: number): number {
	return Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
}

/** Projeta lng/lat para coordenadas de SVG (y cresce para baixo). */
function project(lng: number, lat: number): [number, number] {
	return [lng * RAD * ESCALA, -mercatorY(lat) * ESCALA];
}

type Ponto = [number, number];

/** Coleta os anéis (array de pontos) de qualquer geometria GeoJSON. */
function collectRings(geometry: unknown, out: Ponto[][]): void {
	if (!geometry || typeof geometry !== "object") {
		return;
	}
	const g = geometry as {
		type?: string;
		coordinates?: unknown;
		geometries?: unknown;
	};
	if (g.type === "Polygon" && Array.isArray(g.coordinates)) {
		for (const ring of g.coordinates) {
			if (!Array.isArray(ring)) {
				continue;
			}
			const pts: Ponto[] = [];
			for (const pt of ring) {
				if (Array.isArray(pt) && pt.length >= 2) {
					pts.push(project(Number(pt[0]), Number(pt[1])));
				}
			}
			if (pts.length > 0) {
				out.push(pts);
			}
		}
	} else if (g.type === "MultiPolygon" && Array.isArray(g.coordinates)) {
		for (const poly of g.coordinates) {
			collectRings({ type: "Polygon", coordinates: poly }, out);
		}
	} else if (g.type === "GeometryCollection" && Array.isArray(g.geometries)) {
		for (const sub of g.geometries) {
			collectRings(sub, out);
		}
	}
}

function ringsToPath(rings: Ponto[][]): string {
	let d = "";
	for (const ring of rings) {
		ring.forEach(([x, y], i) => {
			d += `${i === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`;
		});
		d += "Z";
	}
	return d;
}

function ringsToBbox(rings: Ponto[][]): BboxSvg | null {
	let minX = Infinity;
	let minY = Infinity;
	let maxX = -Infinity;
	let maxY = -Infinity;
	for (const ring of rings) {
		for (const [x, y] of ring) {
			if (x < minX) minX = x;
			if (x > maxX) maxX = x;
			if (y < minY) minY = y;
			if (y > maxY) maxY = y;
		}
	}
	if (!Number.isFinite(minX)) {
		return null;
	}
	return { minX, minY, maxX, maxY };
}

/** União de bboxes (null se a lista estiver vazia ou sem geometria). */
export function bboxUniao(list: BboxSvg[]): BboxSvg | null {
	let minX = Infinity;
	let minY = Infinity;
	let maxX = -Infinity;
	let maxY = -Infinity;
	for (const b of list) {
		if (b.minX < minX) minX = b.minX;
		if (b.minY < minY) minY = b.minY;
		if (b.maxX > maxX) maxX = b.maxX;
		if (b.maxY > maxY) maxY = b.maxY;
	}
	if (!Number.isFinite(minX)) {
		return null;
	}
	return { minX, minY, maxX, maxY };
}

/** Aplica padding e expande o bbox para a proporção `aspect` (w/h). */
export function bboxComAspecto(
	b: BboxSvg,
	aspect: number,
	padding: number,
): BboxSvg {
	let { minX, minY, maxX, maxY } = b;
	let w = maxX - minX;
	let h = maxY - minY;
	if (w <= 0 || h <= 0) {
		return b;
	}
	const padX = w * padding;
	const padY = h * padding;
	minX -= padX;
	maxX += padX;
	minY -= padY;
	maxY += padY;
	w = maxX - minX;
	h = maxY - minY;
	if (w / h < aspect) {
		const nw = h * aspect;
		const dx = (nw - w) / 2;
		minX -= dx;
		maxX += dx;
	} else {
		const nh = w / aspect;
		const dy = (nh - h) / 2;
		minY -= dy;
		maxY += dy;
	}
	return { minX, minY, maxX, maxY };
}

const cache = new WeakMap<RegiaoRegularidadeFeature[], MapaSvgCamada>();

/**
 * Constrói (e memoiza por array de features) o mapa SVG de uma camada:
 * o `basePath` com todas as regiões e os paths/bboxes individuais por região.
 */
export function construirMapaSvg(
	features: RegiaoRegularidadeFeature[],
): MapaSvgCamada {
	const cached = cache.get(features);
	if (cached) {
		return cached;
	}

	const porRegiao = new Map<string, RegiaoSvg>();
	const todosAnéis: Ponto[][] = [];
	const extents: BboxSvg[] = [];

	for (const f of features) {
		const anéis: Ponto[][] = [];
		collectRings(f.geometry, anéis);
		if (anéis.length === 0) {
			continue;
		}
		const path = ringsToPath(anéis);
		const bbox = ringsToBbox(anéis);
		todosAnéis.push(...anéis);
		if (bbox) {
			extents.push(bbox);
		}
		const key = regiaoKeyTurma(f.properties);
		if (key && bbox) {
			porRegiao.set(key, { path, bbox });
		}
	}

	const resultado: MapaSvgCamada = {
		basePath: ringsToPath(todosAnéis),
		extent: bboxUniao(extents),
		porRegiao,
	};
	cache.set(features, resultado);
	return resultado;
}
