"use client";

import { useEffect, useState } from "react";

/**
 * Valor com atraso (debounce) — usado para busca local e filtros que disparam
 * consultas, evitando processamento a cada tecla.
 */
export function useDebouncedValue<T>(value: T, delay = 250): T {
	const [debounced, setDebounced] = useState(value);
	useEffect(() => {
		const timer = setTimeout(() => setDebounced(value), delay);
		return () => clearTimeout(timer);
	}, [value, delay]);
	return debounced;
}
