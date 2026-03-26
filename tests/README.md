# Tests — GreedyDecisivo playtest

Cómo ejecutar el playtest localmente o en GitHub Actions.

Requisitos locales
- Node.js (v14+ recomendado). Si no está instalado, instala desde https://nodejs.org/

Ejecutar localmente
```bash
node tests/greedyDecisivo_playtest.js
```

El script ejecutará un escenario táctico y mostrará la jugada elegida por `greedyDecisivo` bajo tres configuraciones (por defecto, agresiva, defensiva).

Ejecutar en GitHub Actions (nube)
1. Asegúrate de tener este repositorio en GitHub.
2. Haz commit y push de los cambios (incluyendo `.github/workflows/playtest.yml`).
3. Ve a la pestaña **Actions** → selecciona **GreedyDecisivo Playtest** → **Run workflow**.

O simplemente push a la rama y el workflow se ejecutará si los archivos modificados están bajo `ai/**` o `tests/**`.

Salida
- El workflow registra la salida del script en los logs del job (Actions UI).
