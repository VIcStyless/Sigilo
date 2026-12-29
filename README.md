# Sigilo

[English](README.en.md)

Escondite en la vida real, con tu barrio entero de tablero. Unos se esconden, otros cazan, y el móvil dice de vez en cuando dónde está cada uno. Gratis, sin anuncios y de código abierto, para Android, iPhone y navegador.

<p>
  <img src="docs/img/inicio.webp" width="19%" alt="Portada: una persecución por un parque en 3D">
  <img src="docs/img/partida.webp" width="19%" alt="Una partida sobre el mapa 3D">
  <img src="docs/img/rayosx.webp" width="19%" alt="Rayos X: la ciudad de cristal y los rivales con su esqueleto">
  <img src="docs/img/repeticion.webp" width="19%" alt="Repetición con el punto de vista de un jugador">
  <img src="docs/img/personaje.webp" width="19%" alt="El armario del personaje">
</p>

## Jugar

- **Navegador:** [sigilo.fly.dev](https://sigilo.fly.dev). Deja la pantalla encendida: ningún navegador da el GPS con el móvil bloqueado.
- **Android:** descarga [Sigilo.apk](https://github.com/VIcStyless/Sigilo/releases/latest/download/Sigilo.apk) y ábrelo. Android 8 o posterior. Sigue funcionando en el bolsillo.
- **iPhone:** no está en la App Store. En [Releases](https://github.com/VIcStyless/Sigilo/releases/latest) hay un `Sigilo.ipa` sin firmar que se instala con AltStore o Sideloadly y tu propia cuenta de Apple. iOS 16 o posterior.

Hace falta tener 14 años. Se entra como invitado, solo con un nombre y el año de nacimiento, o con correo y contraseña. El correo no se guarda, solo una huella cifrada que sirve para reconocerlo.

## Qué trae

**22 modos**

| Modo | |
|---|---|
| Clásico | El escondite de siempre, con toda la ciudad de tablero |
| Infección | Uno está infectado. Pronto serán todos |
| Polis y cacos | Te pillan, pero tus amigos pueden sacarte |
| Congelados | Si te tocan, quieto hasta que alguien te rescate |
| Captura la bandera | Dos equipos, dos banderas, una línea que cruzar |
| Asesinos | Todos tienen un objetivo. Tú eres el de alguien |
| Bomba | Pásala antes de que explote |
| Mr. X | Él os ve a todos. Vosotros, solo de vez en cuando |
| Sardinas | El escondite al revés: si lo encuentras, te metes con él |
| Misterio | Uno de vosotros es el asesino |
| Meteoritos | Nadie te persigue. Solo cae el cielo |
| Frío, caliente | Sin pings. Solo la temperatura |
| Extracción | Roba los datos y sal antes de que te encierren |
| Testigo | El ping no es un punto: es una foto de lo que ves |
| El topo | Uno de los cazadores trabaja para los otros |
| Escolta | Lleva al VIP de parada en parada sin que lo toquen |
| Fiebre del oro | El mapa está lleno de monedas. Y de ladrones |
| Rey de la altura | Cuanto más alto estés, más puntos ganas |
| Operador | Uno ve el mapa. Los demás solo oyen su voz |
| Luz roja | Cuando suene, ni respires |
| Silencio | Tu móvil escucha. Si haces ruido, te delata |
| Todos contra todos | Todos cazan. Todos huyen |

**La partida**

- Zona redonda o dibujada a mano, que se encoge y se mueve. Casi todo se puede ajustar, y un asistente monta la partida a partir de una frase.
- 30 ventajas: dron, señuelos, minas, humo, apagón, segunda vida, rayos X que vuelven la ciudad de cristal…
- Varias formas de capturar: por cercanía, PIN, QR, chocando los móviles o con foto. Quien es capturado puede reclamar.
- Altura real: se sabe en qué planta está cada uno, con el barómetro y el GPS.
- Pings con foto de la cámara trasera, la delantera o las dos, si cada jugador acepta.
- Modo de cámara: los rivales aparecen en 3D sobre la calle de verdad.
- Rivales del juego para practicar a solas.

**Después**

- Repetición en 3D, con los puntos de vista de quienes quisieron grabar, a la vez o eligiendo el mejor.
- Personaje en 3D con 150 cosméticos, o tú mismo: la app te escanea la cara o el cuerpo entero sin que las fotos salgan del móvil.
- Créditos de la partida y Núcleos que se quedan contigo. Se pueden regalar, usar en sobornos y ganar con retos. No se compran con dinero.
- Chats con notas de voz, fotos, encuestas y respuestas. Comunidades con canales, funciones, permisos y quedadas.

## Por qué el GPS no se pierde

Casi todas las quejas de los juegos de este tipo van de lo mismo, así que Sigilo se construyó alrededor de eso:

- En Android y iPhone, un servicio propio manda la posición con la pantalla apagada, sin depender de la parte web de la app. Si el GPS se queda mudo, lo vuelve a despertar.
- Sin cobertura, guarda el recorrido y lo entrega después, en orden.
- El servidor filtra los saltos imposibles y nota cuándo el móvil está quieto, para que nadie se mueva 100 metros sentado en un banco.
- Cada marcador dice de cuándo es y con cuánto margen. En la duda, nadie queda capturado ni fuera de la zona.
- La partida vive en el servidor: si a alguien se le cierra la app o se va quien la creó, sigue.

Todo esto se prueba con el simulador del juego, que recorre los 22 modos, y en un Android y un iPhone virtuales con la pantalla apagada, sin cobertura y con la app cerrada a la fuerza (`e2e/`).

## Privacidad y seguridad

- El GPS solo funciona durante una partida o cuando pulsas el botón de situarte. Cada móvil recibe solo lo que su jugador puede ver.
- Los recorridos, las fotos de los pings y las grabaciones se borran a los 7 días.
- Partidas privadas por código, mensajes directos solo entre amigos, bloqueos, denuncias y un botón de emergencia que para la partida.
- Tu cuenta se borra al momento desde Ajustes. [Política de privacidad](https://sigilo.fly.dev/privacidad.html).

## Desarrollo

Monorepo en TypeScript con [pnpm](https://pnpm.io). Hace falta Node 24.7 o posterior.

```sh
pnpm install
(cd apps/mobile && npm run models)   # modelos del escaneo 3D, una vez
pnpm dev                             # servidor en :8787 y app en :5173
pnpm check                           # tipos y pruebas
```

| Carpeta | Qué hay |
|---|---|
| `packages/core` | Reglas, geometría, filtro del GPS, modos y protocolo. Sin dependencias |
| `apps/server` | Servidor: Fastify, WebSocket y SQLite. Decide todo lo que pasa en la partida |
| `apps/mobile` | La app: React, MapLibre, three.js y Capacitor |
| `packages/tracker` | La parte propia de cada móvil, en Kotlin y Swift |
| `e2e` | Pruebas de punta a punta: navegador, Android y iPhone |

- **Android:** `sh scripts/droid.sh` (JDK 21 y Android SDK). La versión de prueba habla con el servidor de tu ordenador: `adb reverse tcp:8787 tcp:8787`.
- **iPhone:** `sh scripts/apple.sh` (un Mac con Xcode 26).

Los errores y las ideas, en [Issues](https://github.com/VIcStyless/Sigilo/issues). Los fallos de seguridad, en privado, desde la pestaña Security.

## Tu propio servidor

```sh
docker build -t sigilo .
docker run -p 8080:8080 -v sigilo:/data -e PUBLIC_URL=https://tu-dominio sigilo
```

También hay un `fly.toml` para [Fly.io](https://fly.io). La app busca el servidor en la dirección de `apps/mobile/src/lib/net.ts`.

| Variable | Para qué |
|---|---|
| `PUBLIC_URL` | Dirección del servidor, para los enlaces |
| `GROQ_API_KEY` | Opcional. Árbitro que responde dudas, partidas a partir de una frase, crónicas y ayuda para ordenar denuncias. Sin ella todo funciona con respuestas propias |
| `SMTP_USER`, `SMTP_PASS` | Opcionales. Cuenta desde la que se envía un código a quien olvida la contraseña. Con Gmail, `SMTP_PASS` es una [contraseña de aplicación](https://support.google.com/accounts/answer/185833). Sin ellas se vuelve a entrar con la clave de recuperación |
| `SMTP_HOST`, `SMTP_PORT`, `MAIL_FROM` | Opcionales. Otro servidor de correo y otro remitente. Por defecto, `smtp.gmail.com`, `465` y la propia cuenta |
| `MEDIA_MAX_MB` | Espacio para fotos y grabaciones. Al llenarse se van las más antiguas |
| `ANDROID_CERTS` | Huella del certificado con el que firmas tu versión de Android |
| `IP_HEADER` | Si hay un proxy delante, cabecera donde escribe la dirección de quien llama (`x-real-ip`, `x-forwarded-for`…). En Fly.io se pone sola |

Para administrar: `node server.js grant admin "Nombre#ABCD"` y reiniciar.

## Licencia

[AGPL-3.0](LICENSE), con [permiso para tiendas de apps](LICENSE-EXCEPTION.md). Lo que viene de otros está en [NOTICE.md](NOTICE.md).
