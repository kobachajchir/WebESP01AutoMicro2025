# AGENTS.md

## Buenas prácticas web

- Para cambios en HTML, CSS, JSX o lógica del navegador, usar `modern-web-guidance` antes de editar. Buscar cada tema y leer la guía recuperada antes de elegir la implementación.
- Para una auditoría, usar `modern-web-audit` junto a `modern-web-guidance`. Confirmar las señales del escaneo en contexto, citar la guía y proponer una corrección con archivo y línea. Aplicar correcciones solo si el usuario las pide.
- Revisar semántica, navegación con teclado y foco, nombres accesibles, prioridad de carga y compatibilidad con la Web servida por el ESP01 en HTTP. Mantener la distribución en un único HTML comprimido hasta que se apruebe otro formato.
- Usar las skills instaladas bajo `~/.agents/skills/` si el agente no las encuentra por nombre. Ante falta de red, leer las guías locales disponibles y declarar la limitación.
- Compilar, ejecutar tests o hacer comprobaciones en navegador solo con pedido expreso. Una revisión estática no acredita resultados en la placa ni métricas de navegación.

## AutoMicro API Integrity

La central de mensajes del contrato compartido está en `../../AutoMicroContracts/CHANGELOG.md` (ruta relativa a la raíz de este repositorio). La única skill está en `../../AutoMicroContracts/.agents/skills/automicro-api-integrity/SKILL.md`. Abarca FirmwareF4, Firmware ESP01, Web ESP01 y AutoMicroQtDesktop.

- Cuando una tarea consulte o modifique comandos, eventos, screen codes, API WebSocket/UNER/USB, rutas, payloads, formatos, permisos, estados, respuestas o el flujo de un comando, leer la skill y el registro maestro antes de trabajar. Consultar las fichas enlazadas que afecten a este repositorio.
- Si cambia el contrato, crear en la central una ficha fechada y breve según la skill y agregarla al registro maestro en el mismo turno. Hacer commit y publicar ese registro en el remoto privado. Documentar comportamiento anterior y nuevo, identificadores, formato, respuesta o evento, consumidores afectados y pendientes. Una consulta sin cambios no crea ficha.
- El pedido del usuario autoriza escribir y publicar en `AutoMicroContracts` solo para mantener este registro y sus fichas. No autoriza modificar código de otro repositorio por implicación ni afirmar que está sincronizado sin evidencia.
- Si la central o su remoto no están disponibles, informar que el registro quedó pendiente de publicación. No presentar el cambio como comunicado.
- No ejecutar tests, compilaciones ni validaciones salvo pedido expreso del usuario.

## AutoMicro Screen System

Para pantallas, OLED, teclado, navegación o reportes de UI, leer la skill central `AutoMicroContracts/.agents/skills/automicro-screen-system/SKILL.md` en el repositorio hermano. Documentar payloads, transiciones y limitaciones remotas en Contracts. No ejecutar tests, compilaciones ni validaciones salvo pedido expreso.

## Reforma AFR2 (AMI-20261124-01/02)

Las pantallas OLED de `src/screens/` copian las de FirmwareF4 con las mismas coordenadas (skill `automicro-screen-authoring`). Componentes compartidos en `src/screens/quickCardScreens.ts`. Versión de producto única en `package.json` (`AutoMicroContracts/docs/VERSIONADO.md`).
