# Git Profiles

Administra varias sesiones de Git/GitHub (trabajo, personal…) desde una interfaz web local.
Agrega tus credenciales, elige cuál usar **globalmente** o **solo en ciertas carpetas**.

## Uso

```bash
npm start            # o: node bin/gitprofiles.js serve [--port 7878]
```

Abre http://127.0.0.1:7878 y:

1. **Nuevo perfil**: nombre, `user.name`, `user.email`, usuario de GitHub, token (PAT) y, opcionalmente, una llave SSH.
2. **Usar como global**: ese perfil aplica en todo el equipo.
3. **Carpetas**: asigna un perfil a una carpeta; todos los repos dentro usan ese perfil en lugar del global.

Requiere Node ≥ 20, sin dependencias. Pruebas: `npm test`.

## Cómo funciona

Usa mecanismos nativos de git, así que no hace falta que la app esté abierta para que funcione:

- Cada perfil genera `~/.config/gitprofiles/profiles/<id>.gitconfig` (`user.name`, `user.email`, `core.sshCommand` si hay llave SSH y un *credential helper* si hay token).
- Un bloque marcado al final de `~/.gitconfig` agrega `[include]` (global) y `[includeIf "gitdir:<carpeta>/"]` (por carpeta). Va al final para ganar sobre lo anterior; con carpetas anidadas gana la más profunda. El resto de tu `.gitconfig` no se toca y se guarda una copia en `~/.gitconfig.gitprofiles.bak` la primera vez.
- Los **tokens** se guardan en el Llavero de macOS (en otros sistemas, en `~/.config/gitprofiles/secrets.json` con permisos 0600), nunca en `state.json`. El helper `bin/gitprofiles.js credential <id>` se los entrega a git al hacer push/pull por HTTPS.

## Seguridad

- El servidor escucha solo en `127.0.0.1` y rechaza `Host`/`Origin` ajenos (protege contra DNS rebinding y CSRF desde otras webs).
- "Probar token" llama a la API de GitHub pasando el token por stdin, no por argumentos.

## Para deshacer

Borra el bloque entre `# >>> gitprofiles` y `# <<< gitprofiles <<<` en `~/.gitconfig` (o restaura el `.bak`).

## Aplicación de macOS

```bash
./scripts/build-app.sh      # genera dist/Git Profiles.app y la instala en /Applications
```

Al abrir **Git Profiles** (Launchpad/Spotlight, o arrástrala al Dock) se abre su propia ventana (WebKit nativo, con icono en el Dock): arranca el servidor si no está corriendo y lo cierra al salir (⌘Q o cerrar la ventana). Requiere las Command Line Tools (`swiftc`) para compilarla. El log queda en `~/.config/gitprofiles/server.log`. La app apunta a esta carpeta del proyecto: si la mueves, vuelve a correr el script.
