-- Required reference data for a functional RaspberryPay installation.
-- Existing rows are preserved; matching names are not duplicated.

INSERT INTO public.products (name, archived)
SELECT seed.name, FALSE
FROM (
    VALUES
        ('Малина'),
        ('Клубника'),
        ('Черника'),
        ('Голубика')
) AS seed(name)
WHERE NOT EXISTS (
    SELECT 1
    FROM public.products AS existing
    WHERE lower(trim(existing.name)) = lower(trim(seed.name))
);

INSERT INTO public.container_types (name, weight, archived)
SELECT seed.name, seed.weight, FALSE
FROM (
    VALUES
        ('Шпилька', 0.200::numeric),
        ('Чешка', 1.100::numeric)
) AS seed(name, weight)
WHERE NOT EXISTS (
    SELECT 1
    FROM public.container_types AS existing
    WHERE lower(trim(existing.name)) = lower(trim(seed.name))
);
