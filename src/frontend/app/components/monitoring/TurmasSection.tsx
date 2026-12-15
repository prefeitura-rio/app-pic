"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Plus, Settings2, Users } from "lucide-react";
import { toast } from "sonner";
import { apiService } from "@/app/services/api";
import { Button } from "@/app/components/ui/button";
import { Card, CardContent } from "@/app/components/ui/card";
import { Skeleton } from "@/app/components/ui/skeleton";
import { GerenciarTurmasDialog } from "@/app/components/monitoring/GerenciarTurmasDialog";
import { TurmaCard } from "@/app/components/monitoring/TurmaCard";
import { TurmaFormDialog } from "@/app/components/monitoring/TurmaFormDialog";
import { useTurmas } from "@/app/components/monitoring/useTurmas";
import type { TurmaAcompanhamento } from "@/app/types";

interface TurmasSectionProps {
	/** id da turma aplicada no mapa (destaque do card). */
	turmaAtivaId?: number | null;
	/** Aplica a turma no mapa. */
	onVerNoMapa?: (turma: TurmaAcompanhamento) => void;
	/** Avisa que a turma ativa foi excluída (mantém a seleção do mapa). */
	onTurmaExcluida?: (id: number) => void;
}

export function TurmasSection({
	turmaAtivaId,
	onVerNoMapa,
	onTurmaExcluida,
}: TurmasSectionProps) {
	const queryClient = useQueryClient();

	const [criarAberto, setCriarAberto] = useState(false);
	const [gerenciarAberto, setGerenciarAberto] = useState(false);
	const [deletingId, setDeletingId] = useState<number | null>(null);

	// Carrossel horizontal dos cards: setas habilitadas conforme o overflow.
	const scrollRef = useRef<HTMLDivElement | null>(null);
	const [podeEsquerda, setPodeEsquerda] = useState(false);
	const [podeDireita, setPodeDireita] = useState(false);

	const { data, isPending, isError } = useTurmas();

	const deleteMutation = useMutation({
		mutationFn: (id: number) => apiService.deleteTurma(id),
		onSuccess: (_data, id) => {
			queryClient.invalidateQueries({ queryKey: ["turmas"] });
			toast.success("Turma excluída", { id: "turma-delete" });
			if (id === turmaAtivaId) {
				onTurmaExcluida?.(id);
			}
		},
		onError: () => {
			toast.error("Não foi possível excluir a turma", { id: "turma-delete" });
		},
		onSettled: () => setDeletingId(null),
	});

	const atualizarScroll = useCallback(() => {
		const el = scrollRef.current;
		if (!el) {
			return;
		}
		setPodeEsquerda(el.scrollLeft > 0);
		setPodeDireita(el.scrollLeft + el.clientWidth < el.scrollWidth - 1);
	}, []);

	useEffect(() => {
		atualizarScroll();
	}, [atualizarScroll, data]);

	const rolar = (delta: number) => {
		scrollRef.current?.scrollBy({ left: delta, behavior: "smooth" });
	};

	// Falha ao listar (ex.: 403 fora do gate central) → a seção some e a aba
	// continua funcionando (degradação graciosa).
	if (isError) {
		return null;
	}

	const turmas = data?.turmas ?? [];

	const handleExcluir = (turma: TurmaAcompanhamento) => {
		setDeletingId(turma.id);
		deleteMutation.mutate(turma.id);
	};

	return (
		<Card className="border-2">
			<CardContent className="space-y-4 p-4">
				<div className="flex flex-wrap items-start justify-between gap-3">
					<div>
						<h2 className="flex items-center gap-2 text-2xl font-bold">
							<Users className="h-6 w-6" />
							Turmas de acompanhamento
						</h2>
						<p className="text-sm text-muted-foreground">
							Salve recortes do Monitoramento para acompanhar o mesmo
							grupo nas próximas reuniões.
						</p>
					</div>
					<div className="flex gap-2">
						<Button onClick={() => setCriarAberto(true)}>
							<Plus className="mr-1 h-4 w-4" />
							Criar turma de acompanhamento
						</Button>
						<Button
							variant="outline"
							onClick={() => setGerenciarAberto(true)}
						>
							<Settings2 className="mr-1 h-4 w-4" />
							Gerenciar turmas
						</Button>
					</div>
				</div>

				{isPending ? (
					<div className="space-y-3">
						<Skeleton className="h-24 w-full" />
						<Skeleton className="h-24 w-full" />
					</div>
				) : turmas.length === 0 ? (
					<p className="py-8 text-center text-sm text-muted-foreground">
						Nenhuma turma foi criada até o momento
					</p>
				) : (
					<div className="flex items-center gap-2">
						<Button
							variant="outline"
							size="icon-sm"
							onClick={() => rolar(-320)}
							disabled={!podeEsquerda}
							aria-label="Rolar turmas para a esquerda"
							className="shrink-0"
						>
							<ChevronLeft className="h-4 w-4" />
						</Button>
						<div
							ref={scrollRef}
							onScroll={atualizarScroll}
							className="flex min-w-0 flex-1 snap-x snap-mandatory gap-3 overflow-x-auto pb-2"
						>
							{turmas.map((turma) => (
								<div
									key={turma.id}
									className="flex w-[320px] max-w-[85vw] shrink-0 snap-start"
								>
									<TurmaCard
										turma={turma}
										ativo={turma.id === turmaAtivaId}
										excluindo={deletingId === turma.id}
										onVerNoMapa={onVerNoMapa}
										onExcluir={handleExcluir}
									/>
								</div>
							))}
						</div>
						<Button
							variant="outline"
							size="icon-sm"
							onClick={() => rolar(320)}
							disabled={!podeDireita}
							aria-label="Rolar turmas para a direita"
							className="shrink-0"
						>
							<ChevronRight className="h-4 w-4" />
						</Button>
					</div>
				)}
			</CardContent>

			<GerenciarTurmasDialog
				open={gerenciarAberto}
				onOpenChange={setGerenciarAberto}
				turmas={turmas}
				deletingId={deletingId}
				onExcluir={handleExcluir}
			/>

			<TurmaFormDialog
				open={criarAberto}
				onOpenChange={setCriarAberto}
				onCreated={() =>
					queryClient.invalidateQueries({ queryKey: ["turmas"] })
				}
			/>
		</Card>
	);
}
