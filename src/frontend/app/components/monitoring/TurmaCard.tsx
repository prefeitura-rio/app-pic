"use client";

import { Loader2, Map as MapIcon, Trash2 } from "lucide-react";
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
	AlertDialogTrigger,
} from "@/app/components/ui/alert-dialog";
import { Button } from "@/app/components/ui/button";
import { Card } from "@/app/components/ui/card";
import { cn } from "@/app/utils/utils";
import { dataBrasileira, mesAno } from "@/app/components/monitoring/format";
import { CAMADA_ROTULO } from "@/app/components/monitoring/turma-preset";
import { TurmaCardMapa } from "@/app/components/monitoring/TurmaCardMapa";
import type { RegiaoRegularidadeFeature, TurmaAcompanhamento } from "@/app/types";

const GRUPOS_LABELS: Record<string, string> = {
	Criança: "Crianças",
	Gestante: "Grávidas",
	Puérpera: "Puérperas",
};

interface TurmaCardProps {
	turma: TurmaAcompanhamento;
	ativo?: boolean;
	excluindo?: boolean;
	/** Se o usuário atual pode excluir (é o criador). */
	podeExcluir: boolean;
	/** Geometrias da camada da turma para a prévia SVG (vazias até carregar). */
	features: RegiaoRegularidadeFeature[];
	/** True enquanto as geometrias da camada ainda não carregaram. */
	carregando: boolean;
	onVerNoMapa?: (turma: TurmaAcompanhamento) => void;
	onExcluir: (turma: TurmaAcompanhamento) => void;
}

export function TurmaCard({
	turma,
	ativo = false,
	excluindo = false,
	podeExcluir,
	features,
	carregando,
	onVerNoMapa,
	onExcluir,
}: TurmaCardProps) {
	const nomes = turma.regioes.map((r) => r.nome);
	const nomesVisiveis =
		nomes.length === 0 ? "Sem regiões" : nomes.slice(0, 4).join(", ");
	const extras = nomes.length - 4;

	const gruposLabel =
		turma.grupos.length === 0
			? "Todos"
			: turma.grupos.map((g) => GRUPOS_LABELS[g] ?? g).join(", ");

	const inicio = mesAno(turma.cohortes[0]);
	const fim = mesAno(turma.cohortes[turma.cohortes.length - 1]);
	const periodo =
		inicio && fim ? (inicio === fim ? inicio : `${inicio} - ${fim}`) : "Todos";

	const statusLabel =
		turma.status.length === 0 ? "Todos" : turma.status.join(", ");

	const todasAusentes =
		turma.regioes.length > 0 &&
		turma.regioes_ausentes.length === turma.regioes.length;

	return (
		<Card
			aria-current={ativo ? "true" : undefined}
			className={cn(
				"h-full w-full gap-0 overflow-hidden rounded-2xl py-0",
				ativo ? "border-2 border-primary" : "border",
			)}
		>
			<TurmaCardMapa
				camada={turma.camada}
				features={features}
				selecionadas={turma.regioes.map((r) => r.id)}
				carregando={carregando}
			/>

			<div className="flex h-full flex-col gap-5 px-4 py-5">
				<div className="space-y-2">
					<h3 className="text-base font-semibold leading-tight">
						{turma.nome}
					</h3>
					<p className="text-xs text-muted-foreground">
						Criada por {turma.created_by_nome ?? "—"} em{" "}
						{dataBrasileira(turma.created_at)}
					</p>
				</div>

				<dl className="space-y-2 text-xs">
					<div className="flex gap-2">
						<dt className="shrink-0 text-muted-foreground">
							{CAMADA_ROTULO[turma.camada]}:
						</dt>
						<dd
							className="flex min-w-0 items-baseline gap-1 font-medium text-muted-foreground"
							title={nomes.length > 0 ? nomes.join(", ") : undefined}
						>
							<span className="truncate">{nomesVisiveis}</span>
							{extras > 0 && (
								<span className="shrink-0">+{extras}</span>
							)}
						</dd>
					</div>
					<div className="flex gap-2">
						<dt className="text-muted-foreground">Grupo(s):</dt>
						<dd className="font-medium text-muted-foreground">
							{gruposLabel}
						</dd>
					</div>
					<div className="flex gap-2">
						<dt className="text-muted-foreground">Período de ingresso:</dt>
						<dd className="font-medium text-muted-foreground">
							{periodo}
						</dd>
					</div>
					<div className="flex gap-2">
						<dt className="text-muted-foreground">Status:</dt>
						<dd className="font-medium text-muted-foreground">
							{statusLabel}
						</dd>
					</div>
				</dl>

				{turma.regioes_ausentes.length > 0 && (
					<p className="text-xs text-amber-600 dark:text-amber-400">
						{turma.regioes_ausentes.length} região(ões) desta turma não
						existem mais na camada atual
					</p>
				)}

				<div className="mt-auto flex flex-col gap-2 pt-1">
					<Button
						variant="outline"
						className="w-full rounded-full border-2 border-primary-light text-primary-light hover:bg-primary-light/10 hover:text-primary-light"
						disabled={todasAusentes}
						title={
							todasAusentes
								? "Todas as regiões desta turma deixaram de existir na camada atual"
								: undefined
						}
						onClick={() => onVerNoMapa?.(turma)}
					>
						<MapIcon className="h-4 w-4" />
						Ver no mapa
					</Button>

					{podeExcluir ? (
						<AlertDialog>
							<AlertDialogTrigger asChild>
								<Button
									variant="ghost"
									className="w-full rounded-full"
									aria-label="Apagar turma de acompanhamento"
								>
									<Trash2 className="h-4 w-4" />
									Excluir turma
								</Button>
							</AlertDialogTrigger>
							<AlertDialogContent>
								<AlertDialogHeader>
									<AlertDialogTitle>
										Apagar turma de acompanhamento?
									</AlertDialogTitle>
									<AlertDialogDescription>
										A turma &quot;{turma.nome}&quot; será excluída. Essa
										ação não pode ser desfeita.
									</AlertDialogDescription>
								</AlertDialogHeader>
								<AlertDialogFooter>
									<AlertDialogCancel>Cancelar</AlertDialogCancel>
									<AlertDialogAction
										disabled={excluindo}
										onClick={() => onExcluir(turma)}
									>
										{excluindo && (
											<Loader2 className="mr-1 h-4 w-4 animate-spin" />
										)}
										Excluir
									</AlertDialogAction>
								</AlertDialogFooter>
							</AlertDialogContent>
						</AlertDialog>
					) : (
						<Button
							variant="ghost"
							className="w-full rounded-full"
							disabled
							title="Apenas quem criou a turma pode excluí-la"
							aria-label="Excluir turma (somente o criador)"
						>
							<Trash2 className="h-4 w-4" />
							Excluir turma
						</Button>
					)}
				</div>
			</div>
		</Card>
	);
}
