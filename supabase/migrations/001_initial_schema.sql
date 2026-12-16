-- RaspberryPay initial database schema
-- PostgreSQL 17 / Supabase

CREATE TYPE public.operation_type AS ENUM ('Purchase', 'Sale');
CREATE TYPE public.container_owner AS ENUM ('mine', 'client');
CREATE TYPE public.container_direction AS ENUM ('in', 'out');

CREATE TABLE public.clients (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    phone TEXT,
    category TEXT,
    location TEXT,
    notes TEXT,
    archived BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE public.products (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    archived BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE public.container_types (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    weight NUMERIC(10,3) NOT NULL,
    archived BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE public.operations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    type public.operation_type NOT NULL,
    client_id UUID,
    comment TEXT,
    total_net_weight NUMERIC(10,3) NOT NULL,
    total_amount NUMERIC(10,2) NOT NULL,
    paid_amount NUMERIC(10,2) NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL,
    CONSTRAINT operations_client_id_fkey
        FOREIGN KEY (client_id) REFERENCES public.clients (id)
);

CREATE TABLE public.operation_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    operation_id UUID NOT NULL,
    product_id UUID NOT NULL,
    variety TEXT,
    price NUMERIC(10,2) NOT NULL,
    CONSTRAINT operation_items_operation_id_fkey
        FOREIGN KEY (operation_id) REFERENCES public.operations (id),
    CONSTRAINT operation_items_product_id_fkey
        FOREIGN KEY (product_id) REFERENCES public.products (id)
);

CREATE TABLE public.measurements (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    operation_item_id UUID NOT NULL,
    container_type_id UUID,
    custom_container_weight NUMERIC(10,3),
    container_count INTEGER NOT NULL,
    gross_weight NUMERIC(10,3) NOT NULL,
    CONSTRAINT measurements_operation_item_id_fkey
        FOREIGN KEY (operation_item_id) REFERENCES public.operation_items (id),
    CONSTRAINT measurements_container_type_id_fkey
        FOREIGN KEY (container_type_id) REFERENCES public.container_types (id)
);

CREATE TABLE public.container_movements (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    client_id UUID NOT NULL,
    operation_id UUID,
    container_type_id UUID NOT NULL,
    owner public.container_owner NOT NULL,
    direction public.container_direction NOT NULL,
    quantity INTEGER NOT NULL,
    comment TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT container_movements_client_id_fkey
        FOREIGN KEY (client_id) REFERENCES public.clients (id),
    CONSTRAINT container_movements_operation_id_fkey
        FOREIGN KEY (operation_id) REFERENCES public.operations (id),
    CONSTRAINT container_movements_container_type_id_fkey
        FOREIGN KEY (container_type_id) REFERENCES public.container_types (id)
);

CREATE INDEX idx_operations_client_id
    ON public.operations (client_id);

CREATE INDEX idx_operation_items_operation_id
    ON public.operation_items (operation_id);

CREATE INDEX idx_operation_items_product_id
    ON public.operation_items (product_id);

CREATE INDEX idx_measurements_operation_item_id
    ON public.measurements (operation_item_id);

CREATE INDEX idx_measurements_container_type_id
    ON public.measurements (container_type_id);

CREATE INDEX idx_container_movements_client_id
    ON public.container_movements (client_id);

CREATE INDEX idx_container_movements_operation_id
    ON public.container_movements (operation_id);

CREATE INDEX idx_container_movements_container_type_id
    ON public.container_movements (container_type_id);
