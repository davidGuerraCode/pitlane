# PRD — Pitlane: línea de producción de video con agente IA

> Fuente: `PRD — Pitlane línea de producción de video con agente IA.pdf` · Dec 9, 2026 · David Vasquez Guerra

## Resumen y visión

Pitlane (nombre provisional, pendiente de verificar marca) es una app que convierte una idea o un video en crudo en un reel/TikTok listo para publicar, mediante una línea de producción automatizada que dirige un agente de IA configurado con skills. El usuario trabaja dentro de un espacio de trabajo por proyecto: sube el material, conversa con el agente, revisa cada etapa y obtiene el video final en la carpeta del proyecto, listo para publicarlo manualmente donde quiera. La publicación directa en redes y el soporte de YouTube quedan para fases posteriores.

La diferencia frente a las herramientas existentes: el pipeline es **declarativo, reproducible y con identidad visual fija** (LUT, plantillas de subtítulos, paleta de gráficos y sonidos propios), y el agente orquesta etapas en lugar de ser un editor de timeline con un chat pegado.

Uso inicial previsto: contenido de motos para el canal propio del autor; diseño pensado para servir a cualquier creador con una línea editorial estable.

**Principio de coste cero.** El producto debe funcionar con 0 $ de coste de operación siempre que sea posible: procesamiento en la máquina del usuario, herramientas gratuitas u open source, sin servidores ni almacenamiento en la nube. Un servicio de pago solo entra si no hay alternativa gratuita razonable, y siempre como opción sustituible.

**Evolución a SaaS.** Empieza como producto personal (un usuario, un Mac), pero se diseña para poder ofrecerse como SaaS más adelante: el pipeline y las skills viven en paquetes independientes de la interfaz y de Tauri, y los datos se organizan por espacio de trabajo.

## Problema, objetivos y no-objetivos

Editar un reel de 30–60 s a partir de material crudo toma horas de tareas repetitivas: cortar silencios, subtitular, aplicar color, poner música, exportar en 9:16 y subir a cada red por separado. Las herramientas actuales resuelven partes sueltas y obligan a saltar entre 3–4 apps.

**Objetivos del MVP**

- Pasar de video crudo a reel exportado en `05_final/` con mínima intervención manual, con un punto de revisión humana antes del render final.
- Garantizar consistencia visual: mismo LUT, misma tipografía de subtítulos, mismos gráficos y sonidos de marca en todos los videos.
- Que cada etapa sea reproducible y re-ejecutable por separado (si cambio el LUT, no rehago los cortes).
- Coste de operación de 0 $: todo el procesamiento corre en local con herramientas gratuitas u open source.

**No-objetivos (por ahora)**

- Publicar directamente en redes: en el MVP el usuario publica manualmente desde `05_final/` (fase posterior).
- Ser un editor de timeline profesional tipo Premiere/DaVinci.
- Generar video sintético con IA (avatares, text-to-video).
- Edición colaborativa multiusuario en tiempo real.
- Analíticas de rendimiento en redes.

## Usuarios y casos de uso

Usuario principal: creador individual (inicialmente el propio autor) que graba con cámara de acción, móvil o cámara mirrorless y publica varias veces por semana. Usuario secundario futuro: pequeñas marcas o negocios que quieren delegar la producción.

1. **Video crudo → reel**: subo una toma de 5 min hablando a cámara; el agente corta silencios y muletillas, subtitula, aplica LUT, añade música y entrega un reel de 45 s.
2. **Larga duración → varios clips**: subo una rodada de 20 min; el agente propone 3–5 momentos destacados y genera un clip por cada uno.
3. **Idea → guion → lista de tomas**: escribo una idea; el agente genera gancho, guion y shot list para grabar; luego el material grabado entra al pipeline.
4. **Ajuste conversacional**: "el subtítulo del segundo 12 está mal", "pon la música más baja", "usa otro gancho"; el agente re-ejecuta solo la etapa afectada.
5. **Entrega**: reviso el resultado y el video final queda en `05_final/` junto con un borrador de copy y hashtags; yo lo publico manualmente donde quiera.

## Línea de producción

El pipeline tiene cuatro fases (entrada, análisis, edición y salida) y un único punto obligatorio de aprobación humana antes del render final, que se guarda en `05_final/` para publicarlo manualmente.

```
Entrada            Análisis            Edición              Salida
─────────          ─────────           ─────────            ─────────
Idea y guion       Ingesta y proxy     Quitar silencios     Preview
Video crudo        Transcripción       Reencuadre 9:16      Revisión humana ◄─┐
                   Momentos clave      Color con LUT          │ aprobado      │ ajustes por chat
                                       Subtítulos           Render final      │ (vuelve a Edición)
                                       Gráficos             Guardar en 05_final
                                       Audio y música
                                            ▲
                                       Brand Kit (LUT, fuentes, música, SFX)
```

4 fases, 15 etapas, 1 aprobación. Cada etapa escribe su resultado en `02_work/` y puede re-ejecutarse sola.

Las etapas de edición leen siempre del Brand Kit para mantener la misma línea visual; si la revisión pide cambios, el agente re-ejecuta solo las etapas afectadas. La entrada "Idea y guion" es opcional: produce un guion y una lista de tomas para grabar, y el material grabado entra luego como video crudo.

Orden de ejecución: `ingest` → `transcribe` → `highlights` → `cut-silences` → `reframe` → `color` → `captions` → `graphics` → `audio` → preview → revisión humana → `render` → `05_final/`.

## Estructura de carpetas

Se separan dos niveles: un **Brand Kit global** (la identidad que no cambia entre videos) y una **carpeta por proyecto** (un video o una pieza). El material crudo es inmutable; cada etapa escribe sus resultados en `02_work/` como archivos JSON o medios intermedios, de modo que cualquier etapa se puede re-ejecutar sin rehacer las anteriores.

```
workspace/
├── brand-kit/                 # global, compartido por todos los proyectos
│   ├── brand.yaml             # colores, tipografías, estilo de subtítulos, loudness objetivo
│   ├── luts/                  # .cube (ej. apple-log-to-rec709.cube, dji-action4-dlogm-to-rec709.cube, look-principal.cube)
│   ├── fonts/
│   ├── caption-styles/        # presets de subtítulos (JSON)
│   ├── music/                 # música libre de derechos (opcional) + fuente/licencia
│   ├── sfx/                   # whoosh, pop, click…
│   ├── overlays/              # logos, marcos, lower-thirds, stickers
│   └── intro-outro/
└── projects/
    └── 2026-12-09-ruta-ejemplo/
        ├── project.yaml       # título, redes destino, preset de pipeline, estado
        ├── 00_idea/           # brief.md, guion.md, shotlist.md
        ├── 01_raw/            # video y audio originales (solo lectura)
        ├── 02_work/           # proxies, transcript.json, cuts.json, captions.json, overlays.json
        ├── 03_assets/         # b-roll, imágenes y audio propios del proyecto
        ├── 04_review/         # renders de revisión v1, v2… (baja calidad)
        ├── 05_final/          # video final + copy por red + miniatura
        └── logs/              # registro de cada ejecución del pipeline
```

El archivo `project.yaml` guarda el estado de cada etapa (pendiente, en curso, aprobada, fallida) y el hash de sus entradas, para saber qué etapas quedan invalidadas cuando algo cambia.

**Cámaras y LUT técnicos.** Todo el material llega en log desde dos cámaras: iPhone 15 Pro (Apple Log, que solo se graba en ProRes) y DJI Osmo Action 4 (D-Log M, 10 bits). La skill `ingest` identifica la cámara por los metadatos del archivo y asigna su LUT técnico: el Apple Log → Rec.709 que Apple publica en su web de desarrolladores, o el D-Log M → Rec.709 vivid que DJI publica para la Action 4. Después se aplica el mismo LUT creativo a ambas para que los planos encajen. `ingest` también convierte el video del iPhone a frame rate constante y genera proxies, porque los ProRes ocupan mucho.

## Agente y skills

El agente es un orquestador: entiende la petición, decide qué etapas ejecutar, invoca skills deterministas y explica los resultados. **Las skills hacen el trabajo pesado con herramientas reproducibles (ffmpeg, Whisper, Remotion); el LLM decide, no renderiza.** Cada skill tiene entrada y salida tipadas (JSON Schema) y es invocable también sin el agente, desde la UI o la CLI.

| Skill | Qué hace | Herramienta base | Salida |
|---|---|---|---|
| ingest | Valida formato, genera proxy y miniaturas, lee metadatos | ffmpeg / ffprobe | media.json, proxy.mp4 |
| transcribe | Transcripción con marcas de tiempo por palabra | WhisperX o whisper.cpp | transcript.json |
| cut-silences | Quita silencios, muletillas ("eh", "este", "o sea") y tomas repetidas | auto-editor + reglas sobre transcript | cuts.json |
| highlights | Propone los mejores momentos y el gancho de los primeros 3 s | LLM sobre transcript + detección de escenas | highlights.json |
| reframe | Convierte a 9:16 siguiendo al sujeto | Detección de rostro/objeto (p. ej. MediaPipe) | reframe.json |
| color | Convierte el material log con el LUT técnico de la cámara y aplica el LUT creativo del Brand Kit | ffmpeg `lut3d` | grade.json |
| captions | Subtítulos animados con el estilo de marca, palabras clave resaltadas | Remotion (componente de captions) | captions.json |
| graphics | Gráficos de apoyo: títulos, flechas, mapas de ruta, datos | Remotion | overlays.json |
| audio | Música libre de derechos solo si hace falta, ducking bajo la voz, SFX, normalización de volumen | ffmpeg `loudnorm`, `sidechaincompress` | audio.json |
| render | Compone todo y exporta 1080×1920, H.264/AAC | Remotion render / ffmpeg | final.mp4 |
| qa | Revisa duración, zonas seguras, volumen, subtítulos legibles | Reglas + LLM con visión sobre fotogramas | qa-report.json |
| copy | Texto, hashtags y título adaptados a cada red | LLM | copy.json |
| publish | Fase posterior: subir y programar en cada red | APIs oficiales o un agregador | publish-log.json |

Las skills se describen en formato `SKILL.md` para que cualquier agente compatible (Claude Agent SDK u otro) las cargue. Remotion ya publica skills oficiales para agentes, entre ellas una de captions y otra de render (Remotion Agent Skills), que conviene reutilizar.

**Principio clave: edición no destructiva.** Ninguna skill modifica el video original. Todas escriben decisiones (cortes, estilos, posiciones) en JSON, y solo `render` produce el archivo final. Esto permite deshacer, comparar versiones y que el usuario corrija una etapa en lenguaje natural.

## Publicación multi-red (fase posterior)

Fuera del MVP: el video final se guarda en `05_final/` y la publicación es manual. Cuando se retome, publicar directo desde la app es viable, pero **cada red exige una revisión o auditoría antes de permitir publicaciones públicas**. Mientras la app no esté aprobada, los videos quedan privados en TikTok y YouTube. Esto condiciona el roadmap.

| Red | Requisito de cuenta | Límite / restricción | Sin aprobación |
|---|---|---|---|
| Instagram Reels | Cuenta profesional (Business o Creator) | 100 publicaciones por API cada 24 h (Meta) | Standard Access basta para cuentas propias o administradas (Meta) |
| Facebook Reels | Página de Facebook | 30 reels por API cada 24 h (Meta) | Igual que Instagram |
| TikTok | Cuenta de TikTok + app registrada | ~15 publicaciones al día por creador, compartido entre apps (TikTok) | Solo privado, máx. 5 usuarios en 24 h, cuenta en privado (TikTok) |
| YouTube / Shorts (fase 2) | Canal de YouTube + proyecto en Google Cloud | Cuota por defecto de 10.000 unidades/día; más requiere auditoría (Google) | Videos de proyectos no verificados quedan privados (Google) |

**Detalles técnicos a respetar**

- Instagram descarga el video desde una URL pública en el momento de publicar, así que el render final debe subirse antes a un almacenamiento accesible (p. ej. S3/R2 con URL firmada) (Meta).
- TikTok exige mostrar en la UI las opciones de privacidad devueltas por la API y marcar contenido de marca; la auditoría revisa esa UX.
- Guardar tokens OAuth cifrados y refrescarlos automáticamente; nunca pedir contraseñas de las redes.

**Dos caminos posibles**

1. **Integración directa** con cada API: control total, pero hay que pasar las auditorías de TikTok y YouTube.
2. **Usar un agregador** como Postiz (open source, AGPL-3.0, autoalojable, con API, CLI y servidor MCP para agentes). Su modelo "los agentes proponen, las personas aprueban" coincide con este producto. Ojo: autoalojado sigue necesitando apps propias aprobadas en cada red, y la licencia AGPL afecta si la app se comercializa como servicio.

Recomendación cuando se retome: Instagram directo (no necesita auditoría para uso propio) y TikTok mediante el modo de borrador o un agregador ya auditado, mientras se tramita la auditoría propia.

## Requisitos funcionales y no funcionales

**Funcionales (MVP)**

- RF1. Crear proyecto con la estructura de carpetas estándar y un preset de pipeline (p. ej. "Reel hablado", "Rodada con música").
- RF2. Importar video crudo (hasta 4K, varios GB) copiándolo o enlazándolo en `01_raw/`, sin subirlo a ningún servidor.
- RF3. Ejecutar el pipeline completo o una etapa concreta, con progreso en tiempo real.
- RF4. Chat con el agente dentro del proyecto; el agente puede invocar skills y explicar qué cambió.
- RF5. Vista de revisión por etapa: transcript editable (borrar texto = cortar video), lista de cortes, subtítulos editables, antes/después del LUT.
- RF6. Previsualización rápida en baja resolución antes del render final.
- RF7. Historial de versiones del proyecto y posibilidad de volver a una anterior.
- RF8. Gestor del Brand Kit: añadir LUTs, fuentes, música, SFX, overlays y presets de subtítulos.
- RF9. Guardar en `05_final/` el video final, una miniatura y un archivo de copy con texto y hashtags sugeridos por red.
- RF10. Abrir la carpeta del resultado desde la app con un clic.
- RF11. (Fase posterior) Conectar cuentas por OAuth y publicar o programar, con aprobación humana obligatoria.

**No funcionales**

- RNF1. Un reel de 60 s a partir de 5 min de crudo debe estar listo para revisión en menos de 5 min en un portátil moderno.
- RNF2. Determinismo: mismas entradas y mismo preset producen el mismo video.
- RNF3. Procesamiento en cola con reintentos; un fallo en una etapa no pierde las anteriores.
- RNF4. Coste 0 $: ninguna dependencia de pago obligatoria; todo gratuito u open source con licencia compatible; cualquier servicio de pago es opcional y sustituible.
- RNF5. Privacidad: los archivos nunca salen de la máquina salvo que el usuario lo pida.
- RNF6. Idioma principal español (transcripción, muletillas y copy), con soporte de inglés.
- RNF7. Exportación lista para redes: 1080×1920, H.264 + AAC, MP4 con el índice al inicio (faststart), volumen integrado alrededor de −14 LUFS.

## Arquitectura y stack técnico propuesto

Stack en TypeScript de punta a punta salvo los workers de IA en Python, con render programático en React mediante Remotion. Todo corre en local (local-first) para mantener el coste en 0 $: sin servidores, almacenamiento en la nube ni GPU de pago. El MVP es una app web servida en localhost; después se empaqueta como app de escritorio con Tauri (decidido por su bajo consumo de memoria y tamaño reducido) reutilizando el mismo frontend.

| Capa | Tecnología propuesta | Coste | Responsabilidad |
|---|---|---|---|
| Frontend | React + TypeScript (Vite o Next.js), Tailwind; servido en localhost, luego envuelto en Tauri | 0 $ | Workspace, chat, transcript editable, preview con Remotion Player, Brand Kit |
| Backend local | Node.js (Hono o Fastify) en la misma máquina | 0 $ | Proyectos, acceso al sistema de archivos, orquestación de etapas |
| Agente | Claude Code operando sobre la carpeta del proyecto con las skills, usando la suscripción de Claude del usuario (decidido) | 0 $ adicional | Interpretar peticiones, planificar etapas, invocar skills, explicar cambios |
| Cola de trabajos | Cola en proceso (p. ej. p-queue) con estado persistido | 0 $ | Ejecutar etapas con reintentos y progreso |
| Workers de media | Python: whisper.cpp con Metal o mlx-whisper (optimizados para Apple Silicon), auto-editor, PySceneDetect, MediaPipe; ffmpeg con codificación por hardware (VideoToolbox) | 0 $ (open source) | Transcripción, cortes, análisis, color, audio |
| Render | Remotion en local (gratis para personas y equipos pequeños; revisar licencia si se comercializa) | 0 $ | Componer video + subtítulos + gráficos y exportar |
| Datos | SQLite (Drizzle) + JSON dentro de cada proyecto | 0 $ | Proyectos, etapas, versiones |
| Archivos | Disco local con la estructura `workspace/` | 0 $ | Crudos, proxies, renders, resultado final |
| Publicación | Fase posterior | — | — |

**Contrato entre etapas.** Cada etapa lee y escribe archivos en `02_work/` validados con JSON Schema (o Zod). La composición final de Remotion recibe como props `cuts.json`, `captions.json`, `overlays.json`, `grade.json` y `audio.json`. Así el agente, la UI y la CLI operan sobre el mismo modelo de datos.

## Análisis competitivo y features de inspiración

Ninguna herramienta actual cubre la cadena completa con identidad de marca fija y agente orquestador: los editores con IA no publican, y los programadores de redes no editan. El hueco está en unir ambos con un pipeline reproducible.

| Herramienta | Enfoque | Feature a tomar como inspiración |
|---|---|---|
| Descript (Underlord) | Editor basado en texto con agente co-editor | Editar el video borrando texto del transcript; cada cambio del agente se puede revisar y deshacer; expone un MCP para que agentes externos lo operen |
| OpusClip | Video largo → clips cortos | Detección de momentos virales; subtítulos generados durante el procesamiento con vocabulario de marca para nombres y términos |
| Submagic | Pulido de shorts | Auto Cut de silencios, auto zoom, B-roll y emojis animados con sonido en un clic; biblioteca de unos 50 estilos de subtítulos |
| Captions | App móvil vertical | Flujo completo grabar → subtitular → recortar → exportar en una sola app |
| CapCut / Kapwing | Editores con auto-cut | Edición por prompt, Smart Cut de silencios y detección de escenas; música que se atenúa sola bajo la voz |
| Postiz | Programador "agéntico" open source | Calendario visual donde todo lo que propone el agente espera aprobación; API, CLI y MCP |

**Features prioritarias para inspirarse**

1. Transcript como superficie de edición (Descript).
2. Vocabulario de marca para la transcripción: modelos de moto, marcas, lugares (OpusClip).
3. Presets de subtítulos y "Magic tools" de un clic además del chat (Submagic).
4. Revisión y deshacer por cada acción del agente (Descript).
5. Bandeja de aprobación y calendario antes de publicar (Postiz).

**Quejas frecuentes a evitar**: usuarios de Underlord señalan que el agente no accede a fuentes personalizadas y no encadena varias tareas; Descript cobra el razonamiento del agente y cada herramienta por separado, con coste variable por prompt. Este producto debe tener el Brand Kit siempre disponible para el agente, pipelines encadenados por diseño y coste previsible.

## Consideraciones y riesgos

El mayor riesgo no es técnico sino de acceso: sin las aprobaciones de TikTok y YouTube la publicación directa solo sirve para pruebas privadas.

| Área | Consideración | Mitigación |
|---|---|---|
| APIs de redes | Auditorías de TikTok y YouTube; límites diarios; cambios de API sin aviso | Capa de adaptadores por red; empezar con Instagram; agregador como plan B |
| Coste de cómputo | Render y transcripción consumen CPU/GPU; videos 4K pesan mucho | Trabajar sobre proxies; render final solo tras aprobación; cola de trabajos |
| Coste de LLM | Un agente que razona en cada paso encarece cada video | LLM solo para decisiones (highlights, copy, QA); lo mecánico en skills deterministas; usar la suscripción de Claude existente o un modelo local |
| Calidad de corte | Cortes a mitad de palabra o respiraciones bruscas | Cortar en límites de palabra del transcript, con margen antes y después |
| Material de motos | Ruido de viento y motor; cámaras de acción con ojo de pez; poca voz | Limpieza de audio, detección de escenas por movimiento además de voz, preset "Rodada con música" |
| Color | Un LUT pensado para perfil log arruina material grabado en estándar | Todo se graba en log: cadena fija de LUT técnico (log → Rec.709 según el perfil de la cámara) + LUT creativo de marca, con el perfil registrado por clip |
| Derechos de música | Música sin licencia puede silenciar o bloquear el video | Solo música libre de derechos y solo cuando el video la necesite; la música en tendencia se añade a mano desde la app de cada red al publicar |
| Seguridad | Tokens de cuentas sociales y videos privados | Cifrado, permisos mínimos, URLs firmadas, borrado de temporales |
| Licencias de software | Componentes con licencias que afectan si se vende como SaaS (Remotion requiere licencia de empresa para compañías de cierto tamaño; Postiz es AGPL) | Revisar licencias antes de comercializar |
| Dependencia del agente | Resultados no deterministas si el LLM decide todo | El agente produce JSON validado; las skills son deterministas y versionadas |

Decisiones tomadas: procesamiento 100 % local en un Mac con Apple Silicon (macOS como plataforma objetivo del MVP) y agente sobre la suscripción de Claude del usuario. Riesgo asociado: el rendimiento depende del equipo del usuario (transcripción y render son lentos sin aceleración por GPU o Apple Silicon).

**Paso a SaaS.** Al tener clientes cambian tres cosas: el agente ya no puede usar la suscripción personal de Claude y pasa a la API de pago (coste por uso que hay que incluir en el precio); hay que revisar la licencia de Remotion para empresas; y hay que decidir si el procesamiento sigue en el equipo de cada cliente (sin coste de infraestructura) o se ofrece en la nube.

## Roadmap por fases y métricas de éxito

Cada fase termina con un criterio verificable antes de pasar a la siguiente.

1. **Fase 0 — Pipeline CLI (2–3 semanas).** Skills ingest, transcribe, cut-silences, color, captions, audio y render funcionando por línea de comandos sobre la estructura de carpetas. *Criterio: un video crudo real produce un reel aceptable en `05_final/` sin tocar un editor.*
2. **Fase 1 — Workspace local + agente (3–4 semanas).** UI web en localhost con proyectos, Brand Kit, chat con el agente, transcript editable y previsualización. *Criterio: ajustar subtítulos o cortes por chat re-ejecuta solo la etapa afectada.*
3. **Fase 2 — Clips desde video largo e ideas.** Skill highlights (varios clips por video), reframe 9:16, flujo idea → guion → shot list, copy y miniatura en `05_final/`. *Criterio: una rodada de 20 min genera 3 clips listos para publicar.*
4. **Fase 3 — App de escritorio.** Empaquetar con Tauri para macOS (Apple Silicon): el backend Node, los workers de Python y ffmpeg se incluyen como sidecars; instalador y actualizaciones. *Criterio: instalar y usar sin abrir una terminal.*
5. **Fase 4 — Publicación y YouTube.** OAuth, publicación en Instagram, TikTok y YouTube (Shorts y largo), auditorías de cada red.

**Métricas de éxito**

| Métrica | Objetivo |
|---|---|
| Tiempo de crudo a reel listo para revisar | < 5 min de proceso, < 10 min de intervención humana |
| Reels terminados sin abrir otro editor | ≥ 80 % |
| Precisión de subtítulos en español | ≥ 95 % de palabras correctas tras vocabulario de marca |
| Coste por reel (cómputo + LLM) | 0 $ de infraestructura y servicios |
| Frecuencia de publicación del usuario | Sube respecto a la línea base actual |

## Preguntas abiertas

- [ ] ¿Integración directa con las APIs o agregador (Postiz autoalojado, servicio ya auditado)?
- [ ] Nombre preferido: Pitlane. Falta verificar la marca (clases 9 y 42) y el dominio, y decidir si se usa un nombre compuesto (p. ej. Pitlane Studio).

## Fuentes

- Remotion Agent Skills
- auto-editor
- Postiz (GitHub)
- TikTok Content Sharing Guidelines
- Instagram Content Publishing
- YouTube videos.insert
- Descript Underlord
