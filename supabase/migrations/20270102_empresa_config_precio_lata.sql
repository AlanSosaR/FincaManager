-- Persistir el valor por lata (precio_lata) por empresa en empresa_config
ALTER TABLE public.empresa_config
  ADD COLUMN IF NOT EXISTS precio_lata numeric;

-- Backfill inicial con el último precio_lata registrado en cosechas [COSECHA_JSON]
INSERT INTO public.empresa_config (empresa_id, precio_lata)
SELECT DISTINCT ON (la.empresa_id)
  la.empresa_id,
  ((substring(la.observaciones FROM 15))::jsonb ->> 'precio_lata')::numeric AS precio_lata
FROM public.lote_aplicaciones la
WHERE la.empresa_id IS NOT NULL
  AND la.observaciones LIKE '[COSECHA_JSON]%'
  AND ((substring(la.observaciones FROM 15))::jsonb ->> 'precio_lata') IS NOT NULL
ORDER BY la.empresa_id, la.fecha DESC, la.created_at DESC
ON CONFLICT (empresa_id)
DO UPDATE SET precio_lata = COALESCE(public.empresa_config.precio_lata, EXCLUDED.precio_lata);
