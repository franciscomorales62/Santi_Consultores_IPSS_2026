# Búsqueda de claves expuestas (RNF_01)

Fecha: 22-12-2026. Se revisaron todos los archivos y todos los commits de todas las ramas.

| Qué se buscó | Resultado |
|---|---|
| Archivos `.env`, certificados, llaves y respaldos | Solo `.env.example`, que es una plantilla, y `santiapp.tgz`, que está vacío |
| Llaves privadas, y claves de AWS, GitHub y otros servicios | Ninguna |
| Tokens de sesión y claves de Django generadas | Ninguna |
| Valores del archivo `.env` local dentro del repositorio | Coinciden con los de `.env.example` |
| Contraseña de las cuentas de demostración | Está en el código y en documentos. Es intencional: solo abre cuentas ficticias |

**Dos precauciones al publicar:**

- El `.env` de este equipo conserva las claves de ejemplo, que son públicas. En el servidor hay que definir otras. Con HTTPS activo, la app ya no arranca con la `DJANGO_SECRET_KEY` de ejemplo; la de PostgreSQL debe revisarse a mano.
- No cargar `cargar_demo` en el servidor: crea cuentas con una contraseña conocida.

La búsqueda se hizo con patrones propios. La EA1 sugiere Gitleaks, que no está instalado aquí; conviene ejecutarlo una vez como segunda comprobación.
