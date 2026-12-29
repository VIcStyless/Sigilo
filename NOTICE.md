# De otros / From others

Sigilo is released under the [AGPL-3.0](LICENSE). It includes or uses the following work, each under its own licence.

## Inside the app and the server

| What | Whose | Licence |
|---|---|---|
| Face, pose and person models for the 3D scan, their WebAssembly runtime and the canonical face mesh | [MediaPipe](https://github.com/google-ai-edge/mediapipe), Google | Apache-2.0 |
| EGM96 geoid, reduced to a 2° grid | U.S. National Geospatial-Intelligence Agency | Public domain |
| Map drawing | [MapLibre GL JS](https://github.com/maplibre/maplibre-gl-js) and [@mapbox/vector-tile](https://github.com/mapbox/vector-tile-js) | BSD-3-Clause |
| 3D | [three.js](https://github.com/mrdoob/three.js) | MIT |
| Interface | [React](https://github.com/facebook/react), [Zustand](https://github.com/pmndrs/zustand) | MIT |
| Phone bridge | [Capacitor](https://github.com/ionic-team/capacitor) | MIT |
| Reading and drawing QR codes | [jsQR](https://github.com/cozmo/jsQR), [uqr](https://github.com/unjs/uqr) | Apache-2.0, MIT |
| Icons | [Phosphor](https://phosphoricons.com) | MIT |
| Typefaces | Chakra Petch, Onest, Martian Mono | SIL OFL 1.1 |
| Server | [Fastify](https://github.com/fastify/fastify), [ws](https://github.com/websockets/ws), [Zod](https://github.com/colinhacks/zod) | MIT |

## Services that the app asks while it runs

| What | Whose | Terms |
|---|---|---|
| Map | [OpenFreeMap](https://openfreemap.org), with data from [OpenMapTiles](https://openmaptiles.org) and [OpenStreetMap](https://www.openstreetmap.org/copyright) | ODbL, attribution on the map |
| Aerial photo, Spain | PNOA © Instituto Geográfico Nacional, [scne.es](https://www.scne.es) | CC BY 4.0 |
| Aerial photo, rest of the world | [Sentinel-2 cloudless](https://s2maps.eu) by EOX, with modified Copernicus Sentinel data | CC BY-NC-SA 4.0 |
| Terrain | [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/), Mapzen and others | See its attribution |
| Weather | [Open-Meteo](https://open-meteo.com) | CC BY 4.0 |
| Language model and speech to text, optional | [Groq](https://groq.com) | Your own account |

The canonical face mesh and the EGM96 grid were converted to other formats and cut down for this project.
