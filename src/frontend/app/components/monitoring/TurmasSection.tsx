"use client";

import {
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
	type KeyboardEvent,
} from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
	ChevronLeft,
	ChevronRight,
	Plus,
	Search,
	Settings2,
	Users,
} from "lucide-react";
import { toast } from "sonner";
import { apiService } from "@/app/services/api";
import { Button } from "@/app/components/ui/button";
import { Card, CardContent } from "@/app/components/ui/card";
import { Input } from "@/app/components/ui/input";
import { Skeleton } from "@/app/components/ui/skeleton";
import { GerenciarTurmasDialog } from "@/app/components/monitoring/GerenciarTurmasDialog";
import { MapaSvgDefs } from "@/app/components/monitoring/MapaSvgDefs";
import { TurmaCard } from "@/app/components/monitoring/TurmaCard";
import { TurmaFormDialog } from "@/app/components/monitoring/TurmaFormDialog";
import { CAMADA_ROTULO } from "@/app/components/monitoring/turma-preset";
import { useDebouncedValue } from "@/app/components/monitoring/useDebouncedValue";
import { useTurmaGeometrias } from "@/app/components/monitoring/useTurmaGeometrias";
import { useTurmas } from "@/app/components/monitoring/useTurmas";
import { useCurrentUserCache } from "@/app/hooks/useCurrentUserCache";
import type { TurmaAcompanhamento } from "@/app/types";

/** Normaliza texto (minúsculas, sem acentos) para busca. */
function normalizar(texto: string): string {
	return texto
		.normalize("NFD")
		.replace(/[\u0300-\u036f]/g, "")
		.toLowerCase();
}

/** Skeleton com a mesma estrutura/altura do `TurmaCard` (prévia + corpo + botões). */
function TurmaCardSkeleton() {
	return (
		<Card className="h-full w-full gap-0 overflow-hidden rounded-2xl border py-0">
			<Skeleton className="aspect-[264/115] w-full rounded-none" />
			<div className="flex h-full flex-col gap-5 px-4 py-5">
				<div className="space-y-2">
					<Skeleton className="h-5 w-3/4" />
					<Skeleton className="h-4 w-full" />
				</div>
				<div className="space-y-2">
					<Skeleton className="h-4 w-full" />
					<Skeleton className="h-4 w-3/4" />
					<Skeleton className="h-4 w-5/6" />
					<Skeleton className="h-4 w-2/3" />
				</div>
				<div className="mt-auto flex flex-col gap-2 pt-1">
					<Skeleton className="h-9 w-full rounded-full" />
					<Skeleton className="h-9 w-full rounded-full" />
				</div>
			</div>
		</Card>
	);
}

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
	const currentUser = useCurrentUserCache();
	const currentUserCpf = currentUser?.cpf;

	const [criarAberto, setCriarAberto] = useState(false);
	const [gerenciarAberto, setGerenciarAberto] = useState(false);
	const [deletingId, setDeletingId] = useState<number | null>(null);
	const [busca, setBusca] = useState("");
	const buscaDebounced = useDebouncedValue(busca, 250);

	// Carrossel horizontal dos cards: setas habilitadas conforme o overflow.
	const scrollRef = useRef<HTMLDivElement | null>(null);
	const [podeEsquerda, setPodeEsquerda] = useState(false);
	const [podeDireita, setPodeDireita] = useState(false);

	// Um card por passo: 288px (card) + 28px (gap).
	const PASSO_CARROSSEL = 316;

	// Lazy: só busca as geometrias quando a seção entra em tela.
	const secaoRef = useRef<HTMLDivElement | null>(null);
	const [naTela, setNaTela] = useState(
		() => typeof IntersectionObserver === "undefined",
	);
	useEffect(() => {
		const el = secaoRef.current;
		if (!el || naTela) {
			return;
		}
		const observer = new IntersectionObserver(
			(entries) => {
				if (entries.some((entry) => entry.isIntersecting)) {
					setNaTela(true);
					observer.disconnect();
				}
			},
			{ rootMargin: "200px" },
		);
		observer.observe(el);
		return () => observer.disconnect();
	}, [naTela]);

	const { data, isPending, isError } = useTurmas();

	const turmas = useMemo(() => data?.turmas ?? [], [data]);

	// Geometrias por camada para as prévias SVG dos cards (mesma cache do modal).
	const { featuresPorCamada, erroPorCamada } = useTurmaGeometrias(turmas, naTela);

	const turmasFiltradas = useMemo(() => {
		const q = normalizar(buscaDebounced.trim());
		if (!q) {
			return turmas;
		}
		return turmas.filter(
			(t) =>
				normalizar(t.nome).includes(q) ||
				normalizar(CAMADA_ROTULO[t.camada]).includes(q),
		);
	}, [turmas, buscaDebounced]);

	const deleteMutation = useMutation({
		mutationFn: (id: number) => apiService.deleteTurma(id),
		onSuccess: (_data, id) => {
			queryClient.invalidateQueries({ queryKey: ["turmas"] });
			toast.success("Turma excluída", { id: "turma-delete" });
			if (id === turmaAtivaId) {
				onTurmaExcluida?.(id);
			}
		},
		onError: (error: Error) => {
			const mensagem =
				error?.message && error.message !== "Error"
					? error.message
					: "Não foi possível excluir a turma";
			toast.error(mensagem, { id: "turma-delete" });
			// Se a exclusão falhou por permissão/estado desatualizado, recarrega
			// a lista para refletir a realidade do backend.
			queryClient.invalidateQueries({ queryKey: ["turmas"] });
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
	}, [atualizarScroll, turmasFiltradas]);

	const rolar = (delta: number) => {
		scrollRef.current?.scrollBy({ left: delta, behavior: "smooth" });
	};

	// Centraliza horizontalmente o card ativo (sem mexer no scroll vertical).
	useEffect(() => {
		if (turmaAtivaId == null) {
			return;
		}
		const container = scrollRef.current;
		if (!container) {
			return;
		}
		const card = container.querySelector<HTMLElement>(
			`[data-turma-id="${turmaAtivaId}"]`,
		);
		if (!card) {
			return;
		}
		const contRect = container.getBoundingClientRect();
		const cardRect = card.getBoundingClientRect();
		const left =
			container.scrollLeft +
			(cardRect.left - contRect.left) -
			(contRect.width - cardRect.width) / 2;
		container.scrollTo({ left, behavior: "smooth" });
	}, [turmaAtivaId, turmasFiltradas]);

	const handleScrollKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
		if (event.key === "ArrowRight") {
			event.preventDefault();
			rolar(PASSO_CARROSSEL);
		} else if (event.key === "ArrowLeft") {
			event.preventDefault();
			rolar(-PASSO_CARROSSEL);
		} else if (event.key === "Home") {
			event.preventDefault();
			scrollRef.current?.scrollTo({ left: 0, behavior: "smooth" });
		} else if (event.key === "End") {
			event.preventDefault();
			const el = scrollRef.current;
			if (el) {
				el.scrollTo({ left: el.scrollWidth, behavior: "smooth" });
			}
		}
	};

	// Falha ao listar (ex.: 403 fora do gate central) → a seção some e a aba
	// continua funcionando (degradação graciosa).
	if (isError) {
		return null;
	}

	const handleExcluir = (turma: TurmaAcompanhamento) => {
		setDeletingId(turma.id);
		deleteMutation.mutate(turma.id);
	};

	return (
		<div ref={secaoRef}>
			<Card className="border-2">
				<MapaSvgDefs featuresPorCamada={featuresPorCamada} />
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

					{!isPending && turmas.length > 0 && (
						<div className="flex flex-wrap items-center justify-between gap-2">
							<div className="relative w-full max-w-xs">
								<Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
								<Input
									value={busca}
									onChange={(e) => setBusca(e.target.value)}
									placeholder="Buscar turma…"
									className="pl-8"
								/>
							</div>
							<span className="text-xs text-muted-foreground">
								{turmasFiltradas.length} de {turmas.length} turmas
							</span>
						</div>
					)}

					{isPending ? (
						<div className="flex items-center gap-2">
							<Skeleton className="size-8 shrink-0 rounded-md" />
							<div className="flex min-w-0 flex-1 gap-7 overflow-hidden pb-3">
								{Array.from({ length: 4 }).map((_, i) => (
									<div
										key={i}
										className="flex w-[288px] max-w-[85vw] shrink-0"
									>
										<TurmaCardSkeleton />
									</div>
								))}
							</div>
							<Skeleton className="size-8 shrink-0 rounded-md" />
						</div>
					) : turmasFiltradas.length === 0 ? (
						<p className="py-8 text-center text-sm text-muted-foreground">
							{turmas.length === 0
								? "Nenhuma turma foi criada até o momento"
								: "Nenhuma turma encontrada para a busca"}
						</p>
					) : (
						<div className="flex items-center gap-2">
							<Button
								variant="outline"
								size="icon"
								onClick={() => rolar(-PASSO_CARROSSEL)}
								disabled={!podeEsquerda}
								aria-label="Rolar turmas para a esquerda"
								className="shrink-0 rounded-full border-2 bg-background/95 shadow-sm transition-all hover:border-primary hover:text-primary disabled:opacity-40 disabled:shadow-none"
							>
								<ChevronLeft className="h-5 w-5" />
							</Button>
							<div
								ref={scrollRef}
								onScroll={atualizarScroll}
								onKeyDown={handleScrollKeyDown}
								tabIndex={0}
								role="region"
								aria-label="Turmas de acompanhamento"
								className="flex min-w-0 flex-1 snap-x snap-mandatory gap-7 overflow-x-auto rounded-md pb-3 outline-none scrollbar-turmas focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
							>
								{turmasFiltradas.map((turma) => (
									<div
										key={turma.id}
										data-turma-id={turma.id}
										className="flex w-[288px] max-w-[85vw] shrink-0 snap-start"
									>
										<TurmaCard
											turma={turma}
											ativo={turma.id === turmaAtivaId}
											excluindo={deletingId === turma.id}
											podeExcluir={turma.created_by === currentUserCpf}
											features={featuresPorCamada.get(turma.camada) ?? []}
											carregando={
												!featuresPorCamada.has(turma.camada) &&
												!erroPorCamada.has(turma.camada)
											}
											onVerNoMapa={onVerNoMapa}
											onExcluir={handleExcluir}
										/>
									</div>
								))}
							</div>
							<Button
								variant="outline"
								size="icon"
								onClick={() => rolar(PASSO_CARROSSEL)}
								disabled={!podeDireita}
								aria-label="Rolar turmas para a direita"
								className="shrink-0 rounded-full border-2 bg-background/95 shadow-sm transition-all hover:border-primary hover:text-primary disabled:opacity-40 disabled:shadow-none"
							>
								<ChevronRight className="h-5 w-5" />
							</Button>
						</div>
					)}
				</CardContent>

				<GerenciarTurmasDialog
					open={gerenciarAberto}
					onOpenChange={setGerenciarAberto}
					turmas={turmas}
					deletingId={deletingId}
					currentUserCpf={currentUserCpf}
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
		</div>
	);
}
