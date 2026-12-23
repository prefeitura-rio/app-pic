"use client";

import { useQuery } from "@tanstack/react-query";
import { useCurrentUserCache } from "@/app/hooks/useCurrentUserCache";
import { apiService } from "@/app/services/api";

/**
 * Query compartilhada da lista de turmas. O TanStack Query deduplica por chave,
 * então `TurmasSection` e `MonitoramentoTab` (reidratação da turma ativa)
 * compartilham o MESMO fetch/cache.
 */
export function useTurmas() {
	const currentUser = useCurrentUserCache();
	const userId = currentUser?.cpf;
	return useQuery({
		queryKey: ["turmas", userId],
		queryFn: ({ signal }) => apiService.listTurmas(signal),
		enabled: !!userId,
		staleTime: 30 * 60 * 1000,
		refetchOnWindowFocus: false,
	});
}
