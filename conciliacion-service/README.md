# Sistema de Conciliación SIGEP

Sistema maestro-detalle para la conciliación de C-21 y facturas extraídas de SIGEP. Permite comparar los montos facturados y pagados provenientes de un archivo Excel contra los datos oficiales de devengados en la base de datos del SIGEP, gestionando además la visualización de documentos de respaldo (PDFs).

## 🏗️ Arquitectura y Stack Tecnológico

El proyecto está dividido en dos aplicaciones principales, orquestadas con Docker para su despliegue:

### Backend (`conciliacion-service`)
- **Framework:** NestJS (Node.js + TypeScript)
- **ORM / Base de Datos:** TypeORM + PostgreSQL (v17)
- **Validación:** `class-validator` y `class-transformer`
- **Características:** Paginación desde base de datos, consultas SQL crudas optimizadas para reportes.

### Frontend (`frontend-web`)
- **Framework:** React 18 + Vite + TypeScript
- **Estilos:** TailwindCSS
- **Estado y Fetching:** TanStack Query (React Query)
- **Iconografía:** Lucide React
- **Características:** Interfaz maestro-detalle, paginación, formateo de fechas (`DD/MM/YYYY`) con selector de calendario nativo, enrutamiento SPA.

### Infraestructura
- **Docker & Docker Compose:** Contenerización de ambos servicios.
- **Nginx:** Servidor de archivos estáticos para el frontend y proxy inverso para el backend.
- **Servidor de Aplicaciones:** AlmaLinux 9 (Firewalld).

---

## 📁 Estructura del Proyecto

```text
conciliacion/
├── docker-compose.yml
├── .env                           # Variables de entorno (no subir a Git)
├── conciliacion-service/          # Backend NestJS
│   ├── src/
│   │   ├── sigep/
│   │   │   ├── dto/
│   │   │   ├── sigep.controller.ts
│   │   │   ├── sigep.service.ts
│   │   │   └── sigep.module.ts
│   │   ├── app.module.ts
│   │   └── main.ts
│   ├── Dockerfile
│   └── package.json
└── frontend-web/                  # Frontend React
    ├── src/
    │   ├── pages/
    │   │   └── ConciliacionSigepPage.tsx
    │   ├── services/
    │   │   └── sigepService.ts
    │   └── App.tsx
    ├── Dockerfile
    ├── nginx.conf
    └── package.json
```

---

## 🗄️ Base de Datos (Esquema `sigep_rep`)

El sistema consulta las siguientes tablas existentes en la base de datos de PostgreSQL:

- `facturas_excel`: Datos extraídos del archivo Excel.
- `transacciones`: Datos de C-21 en SIGEP.
- `documentos`: Documentos de respaldo (PDFs).

---

## ⚙️ Variables de Entorno

Crea un archivo `.env` en la raíz del proyecto (junto al `docker-compose.yml`) con las credenciales de la base de datos PostgreSQL remota:

```env
# PostgreSQL Remoto
DB_HOST=192.168.238.61
DB_PORT=5432
DB_USER=sigep_user
DB_PASSWORD=tu_password_real
DB_NAME=gestion
```

Para el frontend en desarrollo, crea el archivo `frontend-web/.env.development`:

```env
VITE_CONCILIACION_API=http://192.168.238.60:3001
```

---

## 🚀 Despliegue con Docker (Recomendado)

1. Asegúrate de tener Docker y Docker Compose instalados.
2. Abre los puertos necesarios en el firewall del servidor (AlmaLinux):

```bash
sudo firewall-cmd --permanent --zone=public --add-port=3001/tcp
sudo firewall-cmd --permanent --zone=public --add-port=8080/tcp
sudo firewall-cmd --reload
```

3. Construye y levanta los contenedores:

```bash
docker compose up -d --build
```

4. Verifica que ambos servicios estén corriendo:

```bash
docker compose ps
```

- **Backend:** Corriendo internamente y expuesto en el puerto `3001`.
- **Frontend:** Corriendo en el puerto `8080`. Accede a través de `http://<IP-DEL-SERVIDOR>:8080/conciliacion-sigep`.

---

## 💻 Desarrollo Local (Sin Docker)

### Backend
```bash
cd conciliacion-service
npm install
# Asegúrate de tener el archivo .env o las variables configuradas
npm run start:dev
```

### Frontend
```bash
cd frontend-web
npm install
npm run dev -- --host 0.0.0.0
```

---

## 🔌 API Endpoints

### 1. Obtener listado maestro de C-21
Devuelve los C-21 agrupados con sus sumatorias de facturas y pagos.

- **URL:** `GET /sigep/conciliacion/c21`
- **Query Params:**
  - `fechaInicial` (YYYY-MM-DD) - Requerido
  - `fechaFinal` (YYYY-MM-DD) - Requerido
  - `page` (number) - Opcional (default: 1)
  - `limit` (number) - Opcional (default: 20)
- **Respuesta:**
  ```json
  {
    "data": [
      {
        "nro_c21_raw": "5.1.0",
        "nro_c21_devengado": "510",
        "monto_facturado": "1500.00",
        "monto_pagado": "1500.00",
        "monto_c21": "1500.00"
      }
    ],
    "total": 100,
    "page": 1,
    "limit": 20
  }
  ```

### 2. Obtener detalle de facturas de un C-21
Devuelve las facturas asociadas a un C-21 específico.

- **URL:** `GET /sigep/conciliacion/c21/:raw/:dev/facturas`
- **Params:**
  - `raw` - Ej: `5.1.0` (nro_c21_raw)
  - `dev` - Ej: `510` (nro_c21_devengado)
- **Query Params:**
  - `fechaInicial` (YYYY-MM-DD)
  - `fechaFinal` (YYYY-MM-DD)
- **Respuesta:** Array de objetos `FacturaDetalle` con los montos, estado de descarga y rutas de PDFs.

---

## 🛠️ Solución de Problemas Comunes

### El puerto 8080 ya está en uso
Si al levantar el frontend en Docker sale `bind: address already in use`, cambia el puerto en el `docker-compose.yml`:
```yaml
ports:
  - "8081:80"
```
Y vuelve a ejecutar `docker compose up -d`.

### Error de CORS en desarrollo
Asegúrate de que el backend (`main.ts`) tenga `app.enableCors({ origin: true, credentials: true });` y que la URL `VITE_CONCILIACION_API` en el frontend apunte a la IP correcta del servidor, no a `localhost`.

### TypeScript estricto en Docker (fechas)
Vite compila con `verbatimModuleSyntax`. Al importar interfaces (como `C21Master`), usa siempre `import type { C21Master }` para evitar errores en el build de producción.