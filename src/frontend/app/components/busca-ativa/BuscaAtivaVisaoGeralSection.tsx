"use client";

import { useMemo, type ReactNode } from "react";
import { Search, UserCheck } from "lucide-react";
import {
	Bar,
	BarChart,
	CartesianGrid,
	Cell,
	Legend,
	Line,
	LineChart,
	Pie,
	PieChart,
	ResponsiveContainer,
	Tooltip,
	XAxis,
	YAxis,
} from "recharts";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@/app/components/ui/card";
import { StatCard } from "@/app/components/StatCard";
import type {
	BuscaAtivaCategoria,
	BuscaAtivaDashboard,
	BuscaAtivaDesfechoMensal,
} from "@/app/types";
import {
	SME_CANAL_LABELS,
	SME_CONTATO_RESULTADO_LABELS,
	SME_RESULTADO_LABELS,
	smeLabel,
} from "./utils";

// Paleta de categorias (tons do WhatsApp disparos).
const PALETA_CATEGORIAS = [
	"#1BB6AFFF",
	"#172869FF",
	"#088BBEFF",
	"#F8CD9CFF",
	"#F6A1A5FF",
	"#EA7580FF",
];

const COR_SMAS = "#3b82f6";
const COR_SME = "#10b981";
const COR_SMS = "#f59e0b";

// Cores fixas (mesma paleta dos donuts) com significado semântico por
// resultado, para os donuts de SME.
const CORES_SME_RESULTADO: Record<string, string> = {
	[SME_RESULTADO_LABELS.nao_localizado]: PALETA_CATEGORIAS[5], // vermelho
	[SME_RESULTADO_LABELS.em_acompanhamento]: PALETA_CATEGORIAS[3], // amarelo
	[SME_RESULTADO_LABELS.localizado_rede_municipal]: PALETA_CATEGORIAS[0], // verde
	[SME_RESULTADO_LABELS.localizado_outra_rede]: PALETA_CATEGORIAS[2], // azul claro
	[SME_RESULTADO_LABELS.localizado_outro_municipio]: PALETA_CATEGORIAS[1], // azul escuro
};

// Cores fixas do "Resultado do Contato — SME" (mesma escala; cor igual a do
// resultado quando o significado coincide).
const CORES_SME_CONTATO: Record<string, string> = {
	[SME_CONTATO_RESULTADO_LABELS.ninguem_atendeu]: PALETA_CATEGORIAS[5], // vermelho
	[SME_CONTATO_RESULTADO_LABELS.atendeu]: PALETA_CATEGORIAS[2], // azul claro
	[SME_CONTATO_RESULTADO_LABELS.numero_invalido]: PALETA_CATEGORIAS[3], // amarelo
	[SME_CONTATO_RESULTADO_LABELS.informacao_obtida]: PALETA_CATEGORIAS[0], // verde
};

// A busca ativa da SMAS começa a ser acompanhada em mar/2026.
const SMAS_MES_INICIAL = "2026-03";

// A busca ativa da SME começa a ser acompanhada em jun/2026.
const SME_MES_INICIAL = "2026-06";

/** Traduz o `categoria` (código SME) para o label, mantendo o total. */
function traduzCategorias(
	data: BuscaAtivaCategoria[],
	mapping: Record<string, string>,
): BuscaAtivaCategoria[] {
	return data.map((d) => ({
		categoria: smeLabel(mapping, d.categoria) ?? d.categoria,
		total: d.total,
	}));
}

const paletaPorQuantidade = (total: number, paleta: string[]): string[] => {
	if (total === 2) {
		return [paleta[0], paleta[paleta.length - 1]];
	}
	if (total === 3) {
		return [
			paleta[0],
			paleta[Math.floor(paleta.length / 2)],
			paleta[paleta.length - 1],
		];
	}
	return paleta;
};

// Cor do desfecho no gráfico "Resultado SMAS por Mês": "não localizada"
// (qualquer grafia) em vermelho; os demais seguem a paleta por índice.
function corDesfecho(desfecho: string, index: number): string {
	const norm = desfecho
		.normalize("NFD")
		.replace(/[\u0300-\u036f]/g, "")
		.toLowerCase();
	if (norm.includes("nao") && norm.includes("localizad")) {
		return "#EA7580";
	}
	return PALETA_CATEGORIAS[index % PALETA_CATEGORIAS.length];
}

interface BuscaAtivaVisaoGeralSectionProps {
	data?: BuscaAtivaDashboard | null;
	showSMAS?: boolean;
	showSME?: boolean;
	showSMS?: boolean;
	loading?: boolean;
}

/** Pivota a série de desfecho (mes × desfecho) para o gráfico empilhado. */
function pivotDesfecho(
	rows: BuscaAtivaDesfechoMensal[],
): { data: Record<string, string | number>[]; desfechos: string[] } {
	const labelPorMes = new Map<string, string>();
	const porMes = new Map<string, Map<string, number>>();
	for (const row of rows) {
		labelPorMes.set(row.mes, row.mes_label);
		if (!porMes.has(row.mes)) {
			porMes.set(row.mes, new Map());
		}
		porMes.get(row.mes)!.set(row.desfecho, row.total);
	}

	const desfechos = Array.from(
		new Set(rows.map((r) => r.desfecho)),
	).sort();

	// Ordena por mês (YYYY-MM) para manter a ordem cronológica no eixo X.
	const data = Array.from(porMes.entries())
		.sort((a, b) => a[0].localeCompare(b[0]))
		.map(([mes, porDesfecho]) => {
			const ponto: Record<string, string | number> = {
				mes_label: labelPorMes.get(mes) ?? mes,
			};
			for (const desfecho of desfechos) {
				ponto[desfecho] = porDesfecho.get(desfecho) ?? 0;
			}
			return ponto;
		});

	return { data, desfechos };
}

function EmptyChart({ height = 260 }: { height?: number }) {
	return (
		<div
			className="flex items-center justify-center text-muted-foreground"
			style={{ height }}
		>
			<p className="text-sm">Sem dados no período selecionado</p>
		</div>
	);
}

/** Donut de distribuição por categoria (tática da aba de acordo de resultados:
 * `sqrt(total)` amplia as fatias pequenas, com legenda customizada abaixo). */
function CategoriaDonut({
	title,
	description,
	data,
	height = 320,
	cor,
}: {
	title: string;
	description?: string;
	data: BuscaAtivaCategoria[];
	height?: number;
	cor?: (categoria: string, index: number) => string;
}) {
	const cores = paletaPorQuantidade(data.length, PALETA_CATEGORIAS);
	const total = data.reduce((acc, i) => acc + (i.total ?? 0), 0);
	const corDe = (categoria: string, index: number): string =>
		cor ? cor(categoria, index) : cores[index % cores.length];

	return (
		<Card className="relative">
			<CardHeader>
				<CardTitle className="text-lg">{title}</CardTitle>
				{description && <CardDescription>{description}</CardDescription>}
			</CardHeader>
			<CardContent>
				{data.length === 0 ? (
					<EmptyChart height={height} />
				) : (
					<>
						<ResponsiveContainer width="100%" height={height}>
							<PieChart>
								<Pie
									data={data}
									dataKey={(entry: { total?: number }) =>
										Math.sqrt(entry.total ?? 0)
									}
									nameKey="categoria"
									cx="50%"
									cy="50%"
									outerRadius={120}
									innerRadius={60}
								>
									{data.map((entry, index) => (
										<Cell
											key={`cell-${index}`}
											fill={corDe(entry.categoria, index)}
										/>
									))}
								</Pie>
								<Tooltip
									formatter={(value, name, item) => [
										item?.payload?.total ?? value,
										name,
									]}
								/>
							</PieChart>
						</ResponsiveContainer>
						<div className="space-y-2 px-4">
							{data.map((entry, index) => {
								const color = corDe(entry.categoria, index);
								const percent =
									total > 0
										? (((entry.total ?? 0) / total) * 100).toFixed(1)
										: 0;
								return (
									<div
										key={index}
										className="flex items-center justify-between text-sm"
									>
										<div className="flex items-center gap-2">
											<div
												className="w-3 h-3 rounded-full flex-shrink-0"
												style={{ backgroundColor: color }}
											/>
											<span className="text-card-foreground">
												{entry.categoria}
											</span>
										</div>
										<span className="font-medium text-card-foreground">
											{(entry.total ?? 0).toLocaleString("pt-BR")} ({percent}%)
										</span>
									</div>
								);
							})}
						</div>
					</>
				)}
			</CardContent>
		</Card>
	);
}

function SubtituloSecretaria({ children }: { children: ReactNode }) {
	return (
		<h3 className="text-lg font-semibold text-foreground">{children}</h3>
	);
}

export function BuscaAtivaVisaoGeralSection({
	data,
	showSMAS = true,
	showSME = true,
	showSMS = true,
	loading = false,
}: BuscaAtivaVisaoGeralSectionProps) {
	const desfecho = useMemo(
		() =>
			pivotDesfecho(
				(data?.smas_desfecho_mensal ?? []).filter(
					(r) => r.mes >= SMAS_MES_INICIAL,
				),
			),
		[data?.smas_desfecho_mensal],
	);

	const evolucaoSMAS = useMemo(
		() =>
			(data?.evolucao_mensal ?? []).filter((p) => p.mes >= SMAS_MES_INICIAL),
		[data?.evolucao_mensal],
	);

	const evolucaoSME = useMemo(
		() =>
			(data?.evolucao_mensal ?? []).filter((p) => p.mes >= SME_MES_INICIAL),
		[data?.evolucao_mensal],
	);

	const smeResultados = useMemo(
		() => traduzCategorias(data?.sme_resultados ?? [], SME_RESULTADO_LABELS),
		[data?.sme_resultados],
	);
	const smeCanais = useMemo(
		() => traduzCategorias(data?.sme_canais ?? [], SME_CANAL_LABELS),
		[data?.sme_canais],
	);
	const smeContatoResultados = useMemo(
		() =>
			traduzCategorias(
				data?.sme_contato_resultados ?? [],
				SME_CONTATO_RESULTADO_LABELS,
			),
		[data?.sme_contato_resultados],
	);

	if (!data) return null;

	const { totais } = data;
	const temEvolucaoSMAS = evolucaoSMAS.some((p) => p.smas > 0);
	const temEvolucaoSME = evolucaoSME.some((p) => p.sme > 0);
	const temEvolucaoSMS = data.evolucao_mensal.some((p) => p.sms > 0);
	const temDesfecho = desfecho.data.length > 0;
	const temResultadoSME = smeResultados.length >= 2;
	const temCanalSME = smeCanais.length >= 2;

	return (
		<div className="space-y-4">
			<div className="space-y-2">
				<h2 className="text-2xl font-bold text-foreground">Busca Ativa</h2>
				<p className="text-sm text-muted-foreground">
					Visão consolidada dos eventos de busca ativa (Saúde, Assistência
					Social e Educação) no recorte filtrado
				</p>
			</div>

			{/* Cards de totais */}
			<div className="grid grid-cols-1 md:grid-cols-2 gap-4">
				<StatCard
					title="Buscas ativas"
					value={totais.buscas}
					description="Total de buscas ativas realizadas"
					icon={<Search className="h-6 w-6" />}
					variant="default"
					isLoading={loading}
				/>
				<StatCard
					title="Participantes com busca ativa"
					value={totais.participantes}
					description="Membros distintos com busca ativa no mês mais recente da tabela"
					icon={<UserCheck className="h-6 w-6" />}
					variant="success"
					isLoading={loading}
				/>
			</div>

			{/* ===================== Assistência Social (SMAS) ===================== */}
			{showSMAS && (
				<>
					<SubtituloSecretaria>Assistência Social (SMAS)</SubtituloSecretaria>

					<div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
						<Card className="relative">
							<CardHeader>
								<CardTitle className="text-lg">
									Evolução Mensal — SMAS
								</CardTitle>
								<CardDescription>
									Buscas ativas da Assistência Social (desde Mar/26)
								</CardDescription>
							</CardHeader>
							<CardContent>
								{temEvolucaoSMAS ? (
									<ResponsiveContainer width="100%" height={320}>
										<LineChart data={evolucaoSMAS}>
											<CartesianGrid strokeDasharray="3 3" />
											<XAxis dataKey="mes_label" interval={1} />
											<YAxis allowDecimals={false} />
											<Tooltip />
											<Line
												type="monotone"
												dataKey="smas"
												name="SMAS"
												stroke={COR_SMAS}
												strokeWidth={2}
												dot={false}
											/>
										</LineChart>
									</ResponsiveContainer>
								) : (
									<EmptyChart height={320} />
								)}
							</CardContent>
						</Card>

						<CategoriaDonut
							title="Tipos de Busca — SMAS"
							description="Buscas da Assistência por tipo"
							data={data.smas_tipos}
						/>
					</div>

					<Card className="relative">
						<CardHeader>
							<CardTitle className="text-lg">
								Resultado SMAS por Mês
							</CardTitle>
							<CardDescription>
								Buscas ativas da Assistência Social por desfecho (desde
								Mar/26)
							</CardDescription>
						</CardHeader>
						<CardContent>
							{temDesfecho ? (
								<ResponsiveContainer width="100%" height={320}>
									<BarChart data={desfecho.data}>
										<CartesianGrid strokeDasharray="3 3" />
										<XAxis dataKey="mes_label" />
										<YAxis allowDecimals={false} />
										<Tooltip />
										<Legend />
										{desfecho.desfechos.map((d, index) => (
											<Bar
												key={d}
												dataKey={d}
												stackId="a"
												fill={corDesfecho(d, index)}
											/>
										))}
									</BarChart>
								</ResponsiveContainer>
							) : (
								<EmptyChart height={320} />
							)}
						</CardContent>
					</Card>
				</>
			)}

			{/* ===================== Saúde (SMS) ===================== */}
			{showSMS && (
				<>
					<SubtituloSecretaria>Saúde (SMS)</SubtituloSecretaria>

					<div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
						<Card className="relative">
							<CardHeader>
								<CardTitle className="text-lg">
									Evolução Mensal — SMS
								</CardTitle>
								<CardDescription>
									Buscas ativas da Saúde ao longo do tempo
								</CardDescription>
							</CardHeader>
							<CardContent>
								{temEvolucaoSMS ? (
									<ResponsiveContainer width="100%" height={320}>
										<LineChart data={data.evolucao_mensal}>
											<CartesianGrid strokeDasharray="3 3" />
											<XAxis dataKey="mes_label" interval={1} />
											<YAxis allowDecimals={false} />
											<Tooltip />
											<Line
												type="monotone"
												dataKey="sms"
												name="SMS"
												stroke={COR_SMS}
												strokeWidth={2}
												dot={false}
											/>
										</LineChart>
									</ResponsiveContainer>
								) : (
									<EmptyChart height={320} />
								)}
							</CardContent>
						</Card>

						<CategoriaDonut
							title="Público da Visita — SMS"
							description="Buscas da Saúde por público"
							data={data.sms_publicos}
						/>
					</div>
				</>
			)}

			{/* ===================== Educação (SME) ===================== */}
			{showSME && (
				<>
					<SubtituloSecretaria>Educação (SME)</SubtituloSecretaria>

					<div
						className={
							temCanalSME
								? "grid grid-cols-1 lg:grid-cols-2 gap-4"
								: undefined
						}
					>
						<Card className="relative">
							<CardHeader>
								<CardTitle className="text-lg">
									Evolução Mensal — SME
								</CardTitle>
								<CardDescription>
									Buscas ativas da Educação (desde Jun/26)
								</CardDescription>
							</CardHeader>
							<CardContent>
								{temEvolucaoSME ? (
									<ResponsiveContainer width="100%" height={320}>
										<LineChart data={evolucaoSME}>
											<CartesianGrid strokeDasharray="3 3" />
											<XAxis dataKey="mes_label" interval={1} />
											<YAxis allowDecimals={false} />
											<Tooltip />
											<Line
												type="monotone"
												dataKey="sme"
												name="SME"
												stroke={COR_SME}
												strokeWidth={2}
												dot={false}
											/>
										</LineChart>
									</ResponsiveContainer>
								) : (
									<EmptyChart height={320} />
								)}
							</CardContent>
						</Card>

						{temCanalSME && (
							<CategoriaDonut
								title="Canal de Contato — SME"
								description="Como a Educação entra em contato"
								data={smeCanais}
							/>
						)}
					</div>

					{(temResultadoSME ||
						smeContatoResultados.length >= 2) && (
						<div className="grid grid-cols-1 md:grid-cols-2 gap-4">
							{temResultadoSME && (
								<CategoriaDonut
									title="Resultado — SME"
									description="Buscas da Educação por resultado"
									data={smeResultados}
									cor={(categoria) =>
										CORES_SME_RESULTADO[categoria] ?? PALETA_CATEGORIAS[5]
									}
								/>
							)}

							{smeContatoResultados.length >= 2 && (
								<CategoriaDonut
									title="Resultado do Contato — SME"
									description="Desfecho das tentativas de contato"
									data={smeContatoResultados}
									cor={(categoria) =>
										CORES_SME_CONTATO[categoria] ?? PALETA_CATEGORIAS[5]
									}
								/>
							)}
						</div>
					)}
				</>
			)}
		</div>
	);
}
