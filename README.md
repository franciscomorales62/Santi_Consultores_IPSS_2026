# SantiApp

Plataforma de gestión documental y supervisión digital en terreno para **Santi Consultores**.
Proyecto del Taller de Integración (IPSS) · Grupo 5 · Joseph, Francisco y Gonzalo.

| Parte | Tecnología |
|---|---|
| `frontend/` | React 19 + TypeScript (Vite), estilo de santiconsultores.cl |
| `backend/` | Django 5.2 + Django REST Framework + SimpleJWT |
| Base de datos | PostgreSQL 17 |
| Publicación | Docker Compose (nginx sirve el frontend y reenvía `/api` a Django) |

Contrato entre frontend y backend: [`docs/CONTRATO_API.md`](docs/CONTRATO_API.md) (v2.0, implementado y verificado).

## Cómo levantar el proyecto

Requisitos: Docker Desktop. Copiar `.env.example` a `.env` y completar las claves.

```bash
docker compose up -d --build
docker compose exec backend python manage.py migrate
docker compose exec backend python manage.py cargar_demo
```

Abrir http://localhost:5173. Para publicar en un servidor, ver [Publicar](#publicar).

## Publicar

1. Copiar `.env.example` a `.env`, definir claves propias (las del ejemplo son públicas) y `SANTIAPP_DOMINIO`. El dominio debe apuntar al servidor, con los puertos 80 y 443 abiertos.
2. Levantar con certificado automático (Docker Compose 2.24 o posterior):
   `docker compose -f compose.produccion.yml -f compose.https.yml up -d --build`
3. Cargar los formatos, sin datos ficticios:
   `docker compose -f compose.produccion.yml -f compose.https.yml exec backend python manage.py cargar_formatos`
4. Crear la carpeta con `mkdir -p respaldos` y programar el respaldo diario con cron: `15 3 * * * cd /opt/santiapp && ./scripts/respaldo.sh >> respaldos/respaldo.log 2>&1`

**Si el servidor ya usa Traefik (por ejemplo, con Dokploy),** los puertos 80 y 443 están ocupados: usar `compose.traefik.yml` en vez de `compose.https.yml`. Con estas líneas en `.env` basta `docker compose up -d --build`:

```
COMPOSE_PROJECT_NAME=santiapp-demo
COMPOSE_FILE=compose.produccion.yml:compose.traefik.yml
```

**Demostración en un servidor:** definir `SANTIAPP_CLAVE_DEMO` en `.env` y ejecutar `docker compose exec backend python manage.py cargar_demo`. Carga solo datos ficticios.

Sin certificado (solo pruebas en una red interna): `docker compose -f compose.produccion.yml up -d --build`, en el puerto 80. No permite abrir la app sin señal.

Para restaurar: `./scripts/restaurar.sh respaldos/bd_….dump respaldos/documentos_….tgz`. Reemplaza los datos actuales y pide confirmación.

Sin backend, el frontend también funciona solo con datos de prueba: `cd frontend && npm install && npm run dev`.

## Cuentas de demostración (datos ficticios)

Contraseña en un equipo local: la de `CLAVE_DEMO` en `backend/usuarios/management/commands/cargar_demo.py`. En un servidor: la que se definió en `SANTIAPP_CLAVE_DEMO`.

Se ingresa solo con correo y contraseña.

| Rol (pauta SC-PAU-APP-01) | Correo |
|---|---|
| Super administrador | `admin@santi-demo.test` |
| Administrador del cliente (empresa A) | `gerente@montajes-demo.test` |
| Supervisor | `supervisor@montajes-demo.test` |
| Prevencionista (**en las dos empresas**: al entrar elige cuál) | `prevencion@montajes-demo.test` |
| Trabajador | `trabajador@montajes-demo.test` |
| Revisor / mandante | `revisor@montajes-demo.test` |
| Administrador del cliente (empresa B) | `gerente@norte-demo.test` |

**Varias empresas:** si una persona tiene cuenta en más de una empresa, al ingresar elige a cuál entrar y después puede cambiar desde el menú sin volver a escribir la contraseña.

**Usuarios nuevos:** si el administrador no indica contraseña, la cuenta parte con la clave `1234` y en su primer ingreso debe elegir una propia (mínimo 8 caracteres, con letras y números).

## Pruebas

```bash
cd backend && python manage.py test usuarios operacion     # 324 pruebas · cobertura 96 %
cd frontend && npm test                                    # 246 pruebas · 88 % de las líneas
```

Pruebas de punta a punta contra Django, en Edge, Firefox y WebKit: 38 de 38 en cada uno. [Cómo ejecutarlas](docs/pruebas/e2e/README.md). Las evidencias están en `docs/pruebas/evidencias/`.

**Estado del proyecto y pendientes:** [docs/CIERRE_EA3.md](docs/CIERRE_EA3.md).

## Cambios respecto del avance 2 (29-11-2026)

- **Roles de la pauta de Cintia:** Super administrador, Administrador del cliente, Supervisor, Prevencionista, Trabajador y Revisor. Gerente PYME y Encargado RRHH pasan a Administrador del cliente; Supervisor de faena a Supervisor; se crea Revisor; se eliminan Profesional y Usuario (migración 0011).
- **Clave inicial `1234`** con cambio obligatorio (`/api/auth/cambiar-clave/`).
- **Ingreso sin RUT:** correo y contraseña; después de autenticarse confirma la empresa en una pantalla aparte (si tiene varias, elige) y puede cambiarla desde el menú.
- **No conformidades con la EA1 corregidas** (antes documentadas como `expectedFailure`): clave con letras y números, 10 MB por archivo, 50 archivos por carga, prevencionista y revisor consultan documentos. También se corrigió el defecto d02 (los roles no existían en una base nueva).
- **App `operacion`:** servicios y nómina, carpetas base de la pauta, documentos con vencimiento y observaciones del revisor (RF_07), formatos configurables con versiones (RF_08), registros revalidados en el servidor con firma y fotos (RF_10, RF_12).
- **Frontend actual** (el que se presentó a la clienta el 23-11) reemplaza al anterior y queda conectado al backend.

## Estructura

```
backend/   config/ (ajustes y rutas) · usuarios/ (cuentas, empresas, estructura documental) · operacion/ (terreno)
frontend/  src/pages · src/components · src/api (mock y adaptador HTTP) · src/utils (reglas puras)
docs/      CIERRE_EA3.md · CONTRATO_API.md · pruebas/ · para_completar/ (fichas y usabilidad)
```
