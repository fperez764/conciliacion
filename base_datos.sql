--
-- PostgreSQL database dump
--

\restrict 2vO038T9G90prS34t7cD7N8yap3m5Kj5tUcLK2rYG12wIP8Y55AkiRf7MwqKpfM

-- Dumped from database version 17.11
-- Dumped by pg_dump version 17.11

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: sigep_rep; Type: SCHEMA; Schema: -; Owner: gestion_user
--

CREATE SCHEMA sigep_rep;


ALTER SCHEMA sigep_rep OWNER TO gestion_user;

SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: documentos; Type: TABLE; Schema: sigep_rep; Owner: postgres
--

CREATE TABLE sigep_rep.documentos (
    id bigint NOT NULL,
    transaccion_id bigint,
    tipo text NOT NULL,
    ruta_local text NOT NULL,
    hash_sha256 character(64) NOT NULL,
    tamano_bytes integer,
    equipo_origen text NOT NULL,
    texto_ocr text,
    confianza_ocr numeric(5,2),
    datos_extraidos jsonb DEFAULT '{}'::jsonb,
    creado_en timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT documentos_tipo_check CHECK ((tipo = ANY (ARRAY['general'::text, 'individual'::text])))
);


ALTER TABLE sigep_rep.documentos OWNER TO postgres;

--
-- Name: documentos_id_seq; Type: SEQUENCE; Schema: sigep_rep; Owner: postgres
--

CREATE SEQUENCE sigep_rep.documentos_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE sigep_rep.documentos_id_seq OWNER TO postgres;

--
-- Name: documentos_id_seq; Type: SEQUENCE OWNED BY; Schema: sigep_rep; Owner: postgres
--

ALTER SEQUENCE sigep_rep.documentos_id_seq OWNED BY sigep_rep.documentos.id;


--
-- Name: ejecuciones; Type: TABLE; Schema: sigep_rep; Owner: postgres
--

CREATE TABLE sigep_rep.ejecuciones (
    id bigint NOT NULL,
    equipo_origen text NOT NULL,
    fecha_proceso date NOT NULL,
    devengado_filtro text,
    inicio timestamp with time zone DEFAULT now() NOT NULL,
    fin timestamp with time zone,
    estado text NOT NULL,
    total_transacciones integer DEFAULT 0,
    total_documentos integer DEFAULT 0,
    detalle jsonb DEFAULT '{}'::jsonb,
    CONSTRAINT ejecuciones_estado_check CHECK ((estado = ANY (ARRAY['en_curso'::text, 'exitoso'::text, 'fallido'::text, 'parcial'::text])))
);


ALTER TABLE sigep_rep.ejecuciones OWNER TO postgres;

--
-- Name: ejecuciones_id_seq; Type: SEQUENCE; Schema: sigep_rep; Owner: postgres
--

CREATE SEQUENCE sigep_rep.ejecuciones_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE sigep_rep.ejecuciones_id_seq OWNER TO postgres;

--
-- Name: ejecuciones_id_seq; Type: SEQUENCE OWNED BY; Schema: sigep_rep; Owner: postgres
--

ALTER SEQUENCE sigep_rep.ejecuciones_id_seq OWNED BY sigep_rep.ejecuciones.id;


--
-- Name: facturas_excel; Type: TABLE; Schema: sigep_rep; Owner: postgres
--

CREATE TABLE sigep_rep.facturas_excel (
    id bigint NOT NULL,
    fecha_excel date NOT NULL,
    nro_factura text NOT NULL,
    razon_social text,
    importe_facturado numeric(18,2),
    importe_pagado numeric(18,2),
    nro_c21_raw text,
    nro_c21_devengado text,
    nro_c21_percibido text,
    nro_c21_sec text,
    mes_excel integer,
    url_pdf text,
    archivo_local text,
    hash_sha256 character(64),
    tamano_bytes integer,
    estado_descarga text NOT NULL,
    motivo_fallo text,
    fila_excel integer,
    archivo_excel text,
    equipo_origen text NOT NULL,
    procesado_en timestamp with time zone DEFAULT now() NOT NULL,
    actualizado_en timestamp with time zone DEFAULT now() NOT NULL
);


ALTER TABLE sigep_rep.facturas_excel OWNER TO postgres;

--
-- Name: facturas_excel_id_seq; Type: SEQUENCE; Schema: sigep_rep; Owner: postgres
--

CREATE SEQUENCE sigep_rep.facturas_excel_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE sigep_rep.facturas_excel_id_seq OWNER TO postgres;

--
-- Name: facturas_excel_id_seq; Type: SEQUENCE OWNED BY; Schema: sigep_rep; Owner: postgres
--

ALTER SEQUENCE sigep_rep.facturas_excel_id_seq OWNED BY sigep_rep.facturas_excel.id;


--
-- Name: transacciones; Type: TABLE; Schema: sigep_rep; Owner: postgres
--

CREATE TABLE sigep_rep.transacciones (
    id bigint NOT NULL,
    id_transaccion text NOT NULL,
    ejecucion_id bigint,
    entidad text NOT NULL,
    dir_adm text,
    nro_devengado text,
    nro_percibido text,
    sec text,
    estado_doc text,
    tipo_doc text,
    sistema text,
    medio_percepcion text,
    total_bs numeric(18,2),
    fecha_elaboracion date,
    resumen text,
    tipo_documento text,
    tipo_registro text,
    documento_respaldo text,
    fecha_documento_respaldo date,
    devengado_check boolean,
    percibido_check boolean,
    medio_percepcion_det text,
    numero text,
    fecha_elaboracion_det date,
    otros_financiadores text,
    sisin text,
    sigade text,
    moneda text,
    compra_venta text,
    tipo_cambio numeric(12,5),
    fecha_tipo_cambio date,
    total_monto numeric(18,2),
    fecha_verificacion date,
    fecha_desverificacion date,
    fecha_aprobacion date,
    presupuestario text,
    extra_listado jsonb DEFAULT '{}'::jsonb,
    equipo_origen text NOT NULL,
    devengado_filtro text,
    creado_en timestamp with time zone DEFAULT now() NOT NULL,
    actualizado_en timestamp with time zone DEFAULT now() NOT NULL
);


ALTER TABLE sigep_rep.transacciones OWNER TO postgres;

--
-- Name: transacciones_id_seq; Type: SEQUENCE; Schema: sigep_rep; Owner: postgres
--

CREATE SEQUENCE sigep_rep.transacciones_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE sigep_rep.transacciones_id_seq OWNER TO postgres;

--
-- Name: transacciones_id_seq; Type: SEQUENCE OWNED BY; Schema: sigep_rep; Owner: postgres
--

ALTER SEQUENCE sigep_rep.transacciones_id_seq OWNED BY sigep_rep.transacciones.id;


--
-- Name: documentos id; Type: DEFAULT; Schema: sigep_rep; Owner: postgres
--

ALTER TABLE ONLY sigep_rep.documentos ALTER COLUMN id SET DEFAULT nextval('sigep_rep.documentos_id_seq'::regclass);


--
-- Name: ejecuciones id; Type: DEFAULT; Schema: sigep_rep; Owner: postgres
--

ALTER TABLE ONLY sigep_rep.ejecuciones ALTER COLUMN id SET DEFAULT nextval('sigep_rep.ejecuciones_id_seq'::regclass);


--
-- Name: facturas_excel id; Type: DEFAULT; Schema: sigep_rep; Owner: postgres
--

ALTER TABLE ONLY sigep_rep.facturas_excel ALTER COLUMN id SET DEFAULT nextval('sigep_rep.facturas_excel_id_seq'::regclass);


--
-- Name: transacciones id; Type: DEFAULT; Schema: sigep_rep; Owner: postgres
--

ALTER TABLE ONLY sigep_rep.transacciones ALTER COLUMN id SET DEFAULT nextval('sigep_rep.transacciones_id_seq'::regclass);


--
-- Name: documentos documentos_pkey; Type: CONSTRAINT; Schema: sigep_rep; Owner: postgres
--

ALTER TABLE ONLY sigep_rep.documentos
    ADD CONSTRAINT documentos_pkey PRIMARY KEY (id);


--
-- Name: documentos documentos_transaccion_id_tipo_hash_sha256_key; Type: CONSTRAINT; Schema: sigep_rep; Owner: postgres
--

ALTER TABLE ONLY sigep_rep.documentos
    ADD CONSTRAINT documentos_transaccion_id_tipo_hash_sha256_key UNIQUE (transaccion_id, tipo, hash_sha256);


--
-- Name: ejecuciones ejecuciones_pkey; Type: CONSTRAINT; Schema: sigep_rep; Owner: postgres
--

ALTER TABLE ONLY sigep_rep.ejecuciones
    ADD CONSTRAINT ejecuciones_pkey PRIMARY KEY (id);


--
-- Name: facturas_excel facturas_excel_pkey; Type: CONSTRAINT; Schema: sigep_rep; Owner: postgres
--

ALTER TABLE ONLY sigep_rep.facturas_excel
    ADD CONSTRAINT facturas_excel_pkey PRIMARY KEY (id);


--
-- Name: transacciones transacciones_id_transaccion_key; Type: CONSTRAINT; Schema: sigep_rep; Owner: postgres
--

ALTER TABLE ONLY sigep_rep.transacciones
    ADD CONSTRAINT transacciones_id_transaccion_key UNIQUE (id_transaccion);


--
-- Name: transacciones transacciones_pkey; Type: CONSTRAINT; Schema: sigep_rep; Owner: postgres
--

ALTER TABLE ONLY sigep_rep.transacciones
    ADD CONSTRAINT transacciones_pkey PRIMARY KEY (id);


--
-- Name: facturas_excel_uq; Type: INDEX; Schema: sigep_rep; Owner: postgres
--

CREATE UNIQUE INDEX facturas_excel_uq ON sigep_rep.facturas_excel USING btree (nro_factura, fecha_excel, COALESCE(nro_c21_raw, ''::text));


--
-- Name: idx_doc_confianza; Type: INDEX; Schema: sigep_rep; Owner: postgres
--

CREATE INDEX idx_doc_confianza ON sigep_rep.documentos USING btree (confianza_ocr) WHERE (confianza_ocr < (70)::numeric);


--
-- Name: idx_doc_tx; Type: INDEX; Schema: sigep_rep; Owner: postgres
--

CREATE INDEX idx_doc_tx ON sigep_rep.documentos USING btree (transaccion_id);


--
-- Name: idx_fac_excel_equipo; Type: INDEX; Schema: sigep_rep; Owner: postgres
--

CREATE INDEX idx_fac_excel_equipo ON sigep_rep.facturas_excel USING btree (equipo_origen);


--
-- Name: idx_fac_excel_estado; Type: INDEX; Schema: sigep_rep; Owner: postgres
--

CREATE INDEX idx_fac_excel_estado ON sigep_rep.facturas_excel USING btree (estado_descarga);


--
-- Name: idx_fac_excel_fecha; Type: INDEX; Schema: sigep_rep; Owner: postgres
--

CREATE INDEX idx_fac_excel_fecha ON sigep_rep.facturas_excel USING btree (fecha_excel);


--
-- Name: idx_fac_excel_nro_c21; Type: INDEX; Schema: sigep_rep; Owner: postgres
--

CREATE INDEX idx_fac_excel_nro_c21 ON sigep_rep.facturas_excel USING btree (nro_c21_devengado);


--
-- Name: idx_fac_excel_nro_factura; Type: INDEX; Schema: sigep_rep; Owner: postgres
--

CREATE INDEX idx_fac_excel_nro_factura ON sigep_rep.facturas_excel USING btree (nro_factura);


--
-- Name: idx_tx_devengado; Type: INDEX; Schema: sigep_rep; Owner: postgres
--

CREATE INDEX idx_tx_devengado ON sigep_rep.transacciones USING btree (nro_devengado);


--
-- Name: idx_tx_equipo; Type: INDEX; Schema: sigep_rep; Owner: postgres
--

CREATE INDEX idx_tx_equipo ON sigep_rep.transacciones USING btree (equipo_origen);


--
-- Name: idx_tx_fecha; Type: INDEX; Schema: sigep_rep; Owner: postgres
--

CREATE INDEX idx_tx_fecha ON sigep_rep.transacciones USING btree (fecha_elaboracion);


--
-- Name: documentos documentos_transaccion_id_fkey; Type: FK CONSTRAINT; Schema: sigep_rep; Owner: postgres
--

ALTER TABLE ONLY sigep_rep.documentos
    ADD CONSTRAINT documentos_transaccion_id_fkey FOREIGN KEY (transaccion_id) REFERENCES sigep_rep.transacciones(id) ON DELETE CASCADE;


--
-- Name: transacciones transacciones_ejecucion_id_fkey; Type: FK CONSTRAINT; Schema: sigep_rep; Owner: postgres
--

ALTER TABLE ONLY sigep_rep.transacciones
    ADD CONSTRAINT transacciones_ejecucion_id_fkey FOREIGN KEY (ejecucion_id) REFERENCES sigep_rep.ejecuciones(id);


--
-- Name: SCHEMA sigep_rep; Type: ACL; Schema: -; Owner: gestion_user
--

GRANT ALL ON SCHEMA sigep_rep TO sigep_user;


--
-- Name: TABLE documentos; Type: ACL; Schema: sigep_rep; Owner: postgres
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE sigep_rep.documentos TO sigep_user;


--
-- Name: SEQUENCE documentos_id_seq; Type: ACL; Schema: sigep_rep; Owner: postgres
--

GRANT SELECT,USAGE ON SEQUENCE sigep_rep.documentos_id_seq TO sigep_user;


--
-- Name: TABLE ejecuciones; Type: ACL; Schema: sigep_rep; Owner: postgres
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE sigep_rep.ejecuciones TO sigep_user;


--
-- Name: SEQUENCE ejecuciones_id_seq; Type: ACL; Schema: sigep_rep; Owner: postgres
--

GRANT SELECT,USAGE ON SEQUENCE sigep_rep.ejecuciones_id_seq TO sigep_user;


--
-- Name: TABLE facturas_excel; Type: ACL; Schema: sigep_rep; Owner: postgres
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE sigep_rep.facturas_excel TO sigep_user;


--
-- Name: SEQUENCE facturas_excel_id_seq; Type: ACL; Schema: sigep_rep; Owner: postgres
--

GRANT SELECT,USAGE ON SEQUENCE sigep_rep.facturas_excel_id_seq TO sigep_user;


--
-- Name: TABLE transacciones; Type: ACL; Schema: sigep_rep; Owner: postgres
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE sigep_rep.transacciones TO sigep_user;


--
-- Name: SEQUENCE transacciones_id_seq; Type: ACL; Schema: sigep_rep; Owner: postgres
--

GRANT SELECT,USAGE ON SEQUENCE sigep_rep.transacciones_id_seq TO sigep_user;


--
-- Name: DEFAULT PRIVILEGES FOR SEQUENCES; Type: DEFAULT ACL; Schema: sigep_rep; Owner: postgres
--

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA sigep_rep GRANT SELECT,USAGE ON SEQUENCES TO sigep_user;


--
-- Name: DEFAULT PRIVILEGES FOR TABLES; Type: DEFAULT ACL; Schema: sigep_rep; Owner: postgres
--

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA sigep_rep GRANT SELECT,INSERT,DELETE,UPDATE ON TABLES TO sigep_user;


--
-- PostgreSQL database dump complete
--

\unrestrict 2vO038T9G90prS34t7cD7N8yap3m5Kj5tUcLK2rYG12wIP8Y55AkiRf7MwqKpfM

