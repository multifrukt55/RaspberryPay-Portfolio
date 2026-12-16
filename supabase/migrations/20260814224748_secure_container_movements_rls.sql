-- Container movements are not used by the current runtime.
-- Enable deny-by-default RLS until authenticated ownership policies exist.
ALTER TABLE public.container_movements ENABLE ROW LEVEL SECURITY;
