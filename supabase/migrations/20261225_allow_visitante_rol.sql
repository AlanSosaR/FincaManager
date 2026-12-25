-- Permitir el rol 'visitante' (además de 'visor' por compatibilidad) en invitaciones y usuario_empresas
ALTER TABLE public.invitaciones
  DROP CONSTRAINT IF EXISTS invitaciones_rol_check;

ALTER TABLE public.invitaciones
  ADD CONSTRAINT invitaciones_rol_check
  CHECK (rol IN ('admin', 'visor', 'visitante'));

ALTER TABLE public.usuario_empresas
  DROP CONSTRAINT IF EXISTS usuario_empresas_rol_check;

ALTER TABLE public.usuario_empresas
  ADD CONSTRAINT usuario_empresas_rol_check
  CHECK (rol IN ('propietario', 'admin', 'visor', 'visitante'));
