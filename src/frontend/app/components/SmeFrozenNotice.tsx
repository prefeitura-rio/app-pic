"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, Info, X } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/app/components/ui/alert";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@/app/components/ui/tooltip";
import { cn } from "@/app/utils/utils";

// Congelamento dos dados da SME por fim do período letivo.
export const SME_FROZEN_SINCE = "2026-11-30";
// Deixe null enquanto a data de retorno não estiver definida.
export const SME_FROZEN_UNTIL: string | null = null;

export const SME_FROZEN_MESSAGE =
	"Desde 30/11/2026, os dados da SME não são atualizados devido ao fim do período letivo.";

// Chave do sessionStorage do fechamento, versionada pela data de início do
// congelamento (um novo período de congelamento volta a exibir o aviso).
const SME_FROZEN_DISMISS_KEY = `sme-frozen-dismissed:${SME_FROZEN_SINCE}`;

/** Data de hoje (YYYY-MM-DD) no fuso de Brasília — comparável como string. */
function todayInSaoPaulo(): string {
	return new Intl.DateTimeFormat("sv-SE", {
		timeZone: "America/Sao_Paulo",
	}).format(new Date());
}

export function isSmeFrozen(today = todayInSaoPaulo()): boolean {
	return (
		today >= SME_FROZEN_SINCE &&
		(SME_FROZEN_UNTIL === null || today <= SME_FROZEN_UNTIL)
	);
}

export function SmeFrozenTooltipIcon() {
	if (!isSmeFrozen()) return null;
	return (
		<Tooltip>
			<TooltipTrigger asChild>
				<button
					type="button"
					aria-label="Detalhes sobre os dados da SME"
					className="inline-flex cursor-help text-muted-foreground hover:text-foreground"
				>
					<Info className="h-3.5 w-3.5" />
				</button>
			</TooltipTrigger>
			<TooltipContent className="max-w-xs text-left">
				{SME_FROZEN_MESSAGE}
			</TooltipContent>
		</Tooltip>
	);
}

export function SmeFrozenNotice({ className }: { className?: string }) {
	// null = ainda não leu o sessionStorage (não renderiza — evita mismatch de
	// hidratação); false = exibe; true = fechado pelo usuário.
	const [dismissed, setDismissed] = useState<boolean | null>(null);

	useEffect(() => {
		try {
			const stored =
				sessionStorage.getItem(SME_FROZEN_DISMISS_KEY) === "1";
			// setState deferido para depois do efeito (padrão do
			// AtualizacoesPainel; evita cascata de renders).
			queueMicrotask(() => setDismissed(stored));
		} catch {
			queueMicrotask(() => setDismissed(false));
		}
	}, []);

	if (!isSmeFrozen() || dismissed !== false) return null;

	const handleDismiss = () => {
		try {
			sessionStorage.setItem(SME_FROZEN_DISMISS_KEY, "1");
		} catch {
			// storage indisponível: fecha apenas nesta montagem
		}
		setDismissed(true);
	};

	return (
		<Alert className={cn("relative pr-12", className)}>
			<AlertTriangle className="h-4 w-4 text-amber-600" />
			<AlertTitle>Dados da Educação (SME) congelados</AlertTitle>
			<AlertDescription>{SME_FROZEN_MESSAGE}</AlertDescription>
			<button
				type="button"
				onClick={handleDismiss}
				aria-label="Fechar aviso"
				className="absolute right-2 top-2 rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
			>
				<X className="h-4 w-4" />
			</button>
		</Alert>
	);
}
