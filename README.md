# StonEnd — La Última Piedra

[![Jugar en línea](https://img.shields.io/badge/%F0%9F%8E%AE_Jugar_en_l%C3%ADnea-GitHub_Pages-22c55e?style=for-the-badge)](https://yherrerar.github.io/StonEnd/)
[![Deploy to GitHub Pages](https://github.com/YherreraR/StonEnd/actions/workflows/deploy.yml/badge.svg)](https://github.com/YherreraR/StonEnd/actions/workflows/deploy.yml)

Juego de estrategia 3D para dos jugadores (local u online) construido con **React + Vite + TypeScript + Tailwind CSS**.

🌐 **Demo en vivo:** https://yherrerar.github.io/StonEnd/

![Captura de StonEnd en juego](docs/screenshot.jpg)

## 🎮 ¿De qué trata?

**StonEnd** es un juego abstracto de tablero donde dos jugadores construyen una pirámide de esferas.
Gana quien coloque la esfera superior (la cúspide) de la pirámide, o quien deje al rival sin jugadas.

- **Colocar**: añade una esfera en un hueco válido (sobre el tablero o sobre 4 esferas).
- **Mover**: sube una esfera propia a un nivel superior si queda libre por debajo.
- **Ganar**: corona la cima de la pirámide.

## ✨ Características

- 🎨 **Selección de color**: cada jugador elige Blanco (ámbar) o Negro (violeta) al iniciar.
- 🌐 **Multijugador online** (WebRTC con `trystero` / `peerjs`) mediante código de sala y QR.
- 🌍 **Bilingüe**: Español e Inglés.
- 🎬 **Efectos visuales**: partículas al colocar, esferas que **vuelan en arco** al mover, anillos, sacudida de cámara y **confeti de victoria** en varias oleadas.
- 🏆 **Clasificación** y marcador de victorias persistente (localStorage).
- 📱 **Responsive** y controles táctiles / teclado.

## 🛠️ Stack

- React 19 + TypeScript
- Vite 7 (build en archivo único con `vite-plugin-singlefile`)
- Tailwind CSS 4
- Lucide React (iconos)
- Trystero / PeerJS (P2P online)

## 🚀 Desarrollo

```bash
npm install      # instalar dependencias
npm run dev      # servidor de desarrollo (http://localhost:5173)
```

## 📦 Producción

```bash
npm run build    # genera dist/index.html (archivo único autocontenido)
npm run preview  # previsualiza el build
```

El resultado en `dist/index.html` es un solo archivo que puedes abrir directamente en el navegador o subir a cualquier hosting estático.

## 🕹️ Controles

| Acción | Tecla / Gesto |
|--------|----------------|
| Mover cursor | Flechas / WASD |
| Cambiar capa | Q / E |
| Confirmar (colocar/mover) | Enter / Espacio |
| Ciclar huecos válidos | Tab |
| Girar / inclinar cámara | Shift + flechas / arrastrar |
| Zoom | Rueda del ratón / pinza |
| Pausa | P |
| Reiniciar | R |
| Silenciar | M |
| Chat (online) | C |

## 📂 Estructura

```
src/
├── App.tsx            # UI principal, pantallas y HUD
├── components/
│   ├── Board.tsx      # Canvas 3D, interacción y efectos
│   ├── OnlineModal.tsx
│   └── RoomQr.tsx
└── game/
    ├── pylos.ts       # Reglas y estado del juego
    ├── render.ts      # Renderizado del tablero
    ├── fx.ts          # Partículas, vuelos, confeti
    ├── camera.ts      # Cámara orbital
    ├── online.ts      # Lógica P2P
    ├── useOnline.ts   # Hook de conexión
    ├── sound.ts       # Sonido
    ├── i18n.ts        # Traducciones ES/EN
    ├── highscores.ts  # Clasificación
    └── wins.ts        # Marcador de victorias
```

## 📄 Licencia

Distribuido bajo licencia **MIT**. Consulta [LICENSE](LICENSE).

Copyright © 2026 YherreraR.

## ⚖️ Aviso legal

StonEnd es un proyecto independiente **inspirado** en el juego de mesa *Pylos* de Gigamic.
No está afiliado, patrocinado ni respaldado por Gigamic. *Pylos* es una marca de su respectivo titular.
