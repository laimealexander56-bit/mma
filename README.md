# MVP Backend — App de Entrenamiento (Combate + Acondicionamiento + Gamificación)

Primer paso del MVP: estructura de datos en Firestore y la lógica de gamificación
(XP, rangos, niveles por pilar, rachas y retos diarios) que sostiene el Pilar 3.

## Por qué TypeScript + Cloud Functions para Firebase (en lugar de otro lenguaje)

Ya elegiste Firebase como backend-as-a-service, y eso prácticamente decide el
lenguaje: Cloud Functions corre sobre Node.js, así que TypeScript es la opción
natural por tres razones concretas para este proyecto:

1. **Mismo lenguaje en todo el stack si usas React Native.** Si terminas usando
   RN, comparte tipos (`types.ts`) entre cliente y servidor sin traducir nada.
   Si usas Flutter, igual conviene TS en el backend porque es lo que mejor
   soportan las Cloud Functions, y el cliente Dart solo necesita conocer la
   forma del JSON (no el lenguaje del backend).
2. **Tipado fuerte para la matemática del juego.** Los cálculos de XP, rangos
   y rachas son justo el tipo de lógica donde un error de signo o de unidad
   (días vs. milisegundos) se nota recién en producción. TypeScript lo atrapa
   en el editor.
3. **Las funciones críticas (sumar XP, asignar reto diario) corren con el
   Admin SDK**, que ignora las reglas de seguridad de Firestore. Eso es clave:
   nadie puede escribir su propio XP desde el celular editando el documento
   directamente; todo pasa por una transacción del servidor.

## Estructura del proyecto

```
mvp-backend/
├── data-model/
│   └── user-document-example.json   # cómo se ve un documento real en users/{userId}
├── functions/
│   ├── package.json
│   ├── tsconfig.json
│   └── src/
│       ├── config/
│       │   ├── levels-config.json          # catálogo de rangos (Pilar 3)
│       │   └── daily-challenges-catalog.json
│       ├── types.ts          # contrato de datos compartido
│       ├── levelSystem.ts    # XP, rangos, nivel por pilar (lógica pura, testeable)
│       ├── streakSystem.ts   # rachas diarias con "freezes" (lógica pura, testeable)
│       ├── scripts/
│       │   └── seedConfig.ts # sube rangos y retos a Firestore (no se despliega)
│       └── index.ts          # Cloud Functions que exponen todo lo anterior
└── firestore.rules
```

## El modelo de datos

Un usuario es un documento en `users/{userId}` con esta forma (ver
`data-model/user-document-example.json` para un ejemplo completo):

- **`profile`**: datos de identidad y físicos (peso, altura, categoría de peso
  — guiño a que esto es una app de combate, no un gimnasio genérico).
- **`progression.totalXP`** y **`currentRankId`**: el XP total decide el rango
  visible (Novato de Calle → … → Nivel Topuria), definido en
  `config/levels-config.json`. Subí ese JSON una sola vez a Firestore
  (`config/levels`) para que el cliente lo lea y cachee, en vez de pedirlo en
  cada pantalla.
- **`progression.stats`**: cada pilar (`combat`, `conditioning`,
  `mindRecovery`) tiene su propio XP y nivel, con una curva más rápida que el
  rango global (`getPillarLevel`). Esto le da al usuario dos sensaciones de
  progreso en paralelo: el "rango de peleador" que se mueve lento y se siente
  importante, y el "nivel de habilidad" por módulo que sube rápido y motiva
  sesión a sesión.
- **`progression.streak`**: racha de días consecutivos, con un sistema de
  "freezes" (perdones) para no castigar un día de descanso real.
- **`dailyChallenge`**: el reto del día, asignado por una función programada
  desde el catálogo en `config/daily-challenges-catalog.json`.
- **`achievements`**: lista simple de IDs de insignias para el MVP; en una
  v2 conviene moverlo a subcolección si crece mucho.

## Las Cloud Functions (`functions/src/index.ts`)

| Función | Tipo | Qué hace |
|---|---|---|
| `registerWorkoutCompletion` | callable | El cliente la llama al terminar shadowboxing/HIIT/reflejos. Suma XP al pilar correspondiente, recalcula rango y racha, todo en una transacción. |
| `getProfileSummary` | callable | Devuelve rango actual, % de avance al siguiente rango, racha y reto del día — listo para la pantalla de perfil. |
| `completeDailyChallenge` | callable | Marca el reto del día como hecho y entrega su XP. |
| `assignDailyChallenges` | programada (cron 5am Chile) | Asigna un reto aleatorio del catálogo a cada usuario. |

Nota de escala: `assignDailyChallenges` hoy recorre toda la colección
`users` con un solo `batch()`. Firestore limita los batches a 500
operaciones, así que apenas la base de usuarios crezca conviene paginar
(`limit()` + cursor) o mover esto a una cola de tareas (Cloud Tasks).

## Cómo subir los catálogos a Firestore (script de seed)

`functions/src/scripts/seedConfig.ts` sube `levels-config.json` y
`daily-challenges-catalog.json` a `config/levels` y `config/challenges`.
Antes de escribir nada, valida que los rangos no tengan huecos ni solapes de
XP y que no haya IDs de reto duplicados — si algo está mal, no escribe nada y
te dice exactamente qué línea revisar.

No se despliega como Cloud Function: es una herramienta de administración que
corrés a mano, una vez por entorno, con tus propias credenciales de gcloud.
Así nadie más puede pisar el catálogo de producción por accidente.

```bash
cd functions
npm install

# 1) Primero en modo seguro: valida y muestra qué escribiría, sin tocar Firestore
npm run seed:dry-run

# 2) Si todo se ve bien, contra tu proyecto real (necesitas estar autenticado:
#    gcloud auth application-default login, o GOOGLE_APPLICATION_CREDENTIALS
#    apuntando a un service-account.json)
npx ts-node src/scripts/seedConfig.ts --project tu-proyecto-firebase
```

Es idempotente: podés correrlo de nuevo cada vez que cambies un valor en los
JSON (por ejemplo, ajustar el XP de un rango) y vuelve a dejar Firestore
sincronizado con el código fuente.

## Cómo correrlo

```bash
cd functions
npm install
npm run build
firebase emulators:start --only functions,firestore
```

Para subir los catálogos a Firestore por primera vez (rangos y retos), lo
más simple para el MVP es un script de seed con el Admin SDK que lea esos
mismos JSON y haga `set()` en `config/levels` y `config/challenges` — lo
puedo armar como siguiente paso si quieres.

## Cómo se llama desde el cliente

**React Native / JS:**
```javascript
import { getFunctions, httpsCallable } from 'firebase/functions';

const registerWorkout = httpsCallable(getFunctions(), 'registerWorkoutCompletion');
const { data } = await registerWorkout({ pillar: 'combat', xpGained: 120 });
// data.rankedUp, data.newRankId, data.streak...
```

**Flutter / Dart:**
```dart
final callable = FirebaseFunctions.instance.httpsCallable('registerWorkoutCompletion');
final result = await callable.call({'pillar': 'combat', 'xpGained': 120});
print(result.data['rankedUp']);
```

## Seguridad: por qué nadie puede "tramposear" su nivel

`firestore.rules` deja leer y crear el documento propio, pero bloquea que el
cliente escriba directamente los campos `progression` o `achievements`. Esos
campos solo se mueven a través de las Cloud Functions (Admin SDK), que no
están sujetas a estas reglas. Es la diferencia entre una app de hábitos
"de honor" y una con gamificación que de verdad importa.

## Próximos pasos sugeridos (en orden)

1. Modelar el **Módulo de Combate**: colección `lessons` (microlearning de
   head movement / combinaciones) con campo `videoUrl`, `xpReward`,
   `requiredRankId` para ir desbloqueando contenido por rango.
2. Modelar el **Módulo de Acondicionamiento**: colección `workouts` (HIIT /
   calistenia / kettlebells) con estructura de circuito (ejercicios, series,
   descansos) para alimentar un temporizador en el cliente.
3. Sistema de **insignias/achievements** con reglas (ej. "10 días de racha",
   "primer Nivel Topuria de un amigo invitado") evaluadas en
   `registerWorkoutCompletion`.
4. Cuando llegue la visión por computadora (detección de jab/cross/slip vía
   cámara), esa pieza corre en el cliente (MediaPipe/TensorFlow Lite) y solo
   reporta el resultado (golpes detectados, score de esquive) a
   `registerWorkoutCompletion` — el backend no necesita cambiar.
