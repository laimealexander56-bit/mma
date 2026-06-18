/**
 * Script de seed: sube los catálogos maestros (rangos y retos diarios) a
 * Firestore, en config/levels y config/challenges.
 *
 * NO se despliega como Cloud Function — es una herramienta de administración
 * que se corre a mano, una vez por entorno (dev/staging/prod), apuntando al
 * proyecto que indiques con --project. Al no ser un endpoint público, nadie
 * más que quien tenga tus credenciales de gcloud puede ejecutarlo.
 *
 * Uso:
 *   npx ts-node src/scripts/seedConfig.ts --project mi-proyecto-dev --dry-run
 *   npx ts-node src/scripts/seedConfig.ts --project mi-proyecto-dev
 *
 * Requisitos: estar autenticado contra el proyecto (gcloud auth
 * application-default login, o GOOGLE_APPLICATION_CREDENTIALS apuntando a un
 * service-account.json con permisos de Firestore).
 */

import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import ranksConfig from '../config/levels-config.json';
import challengesConfig from '../config/daily-challenges-catalog.json';
import { RankDefinition, ChallengeDefinition } from '../types';

interface SeedOptions {
  projectId?: string;
  dryRun: boolean;
}

function parseArgs(argv: string[]): SeedOptions {
  const options: SeedOptions = { dryRun: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--project') {
      options.projectId = argv[i + 1];
      i++;
    }
    if (argv[i] === '--dry-run') {
      options.dryRun = true;
    }
  }
  return options;
}

/**
 * Antes de escribir nada en Firestore, valida que el catálogo de rangos no
 * tenga huecos ni solapes de XP (ej. el rango 3 termina en 2499 pero el
 * rango 4 empieza en 2600). Un error así es silencioso y feo: un usuario con
 * 2550 XP no encajaría en ningún rango.
 */
function validateRanks(ranks: RankDefinition[]): string[] {
  const errors: string[] = [];
  const sorted = [...ranks].sort((a, b) => a.id - b.id);

  sorted.forEach((rank, index) => {
    if (rank.minXP < 0) {
      errors.push(`Rango "${rank.name}" (id ${rank.id}): minXP no puede ser negativo.`);
    }
    if (rank.maxXP !== null && rank.maxXP <= rank.minXP) {
      errors.push(`Rango "${rank.name}" (id ${rank.id}): maxXP debe ser mayor que minXP.`);
    }

    const isLast = index === sorted.length - 1;
    if (!isLast) {
      const next = sorted[index + 1];
      if (rank.maxXP === null) {
        errors.push(`Rango "${rank.name}" (id ${rank.id}): tiene maxXP nulo pero no es el último rango.`);
      } else if (next.minXP !== rank.maxXP + 1) {
        errors.push(
          `Hueco o solape entre "${rank.name}" (maxXP=${rank.maxXP}) y "${next.name}" (minXP=${next.minXP}).`
        );
      }
    } else if (rank.maxXP !== null) {
      errors.push(`El último rango ("${rank.name}") debería tener maxXP=null (sin techo, es Nivel Topuria).`);
    }
  });

  return errors;
}

function validateChallenges(challenges: ChallengeDefinition[]): string[] {
  const errors: string[] = [];
  const seenIds = new Set<string>();

  for (const challenge of challenges) {
    if (seenIds.has(challenge.id)) {
      errors.push(`ID de reto duplicado: "${challenge.id}".`);
    }
    seenIds.add(challenge.id);

    if (challenge.xpReward <= 0) {
      errors.push(`Reto "${challenge.id}": xpReward debe ser positivo.`);
    }
    if (challenge.target <= 0) {
      errors.push(`Reto "${challenge.id}": target debe ser positivo.`);
    }
  }

  return errors;
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  const ranks = (ranksConfig as { ranks: RankDefinition[] }).ranks;
  const challenges = (challengesConfig as { challenges: ChallengeDefinition[] }).challenges;

  console.log('Validando catálogos antes de escribir nada...');
  const errors = [...validateRanks(ranks), ...validateChallenges(challenges)];

  if (errors.length > 0) {
    console.error(`No se escribió nada. Se encontraron ${errors.length} problema(s):`);
    errors.forEach((e) => console.error('  -', e));
    process.exitCode = 1;
    return;
  }
  console.log(`OK: ${ranks.length} rangos y ${challenges.length} retos válidos (sin huecos ni IDs duplicados).`);

  if (options.dryRun) {
    console.log('Modo --dry-run: no se conecta a Firestore ni se escribe nada.');
    console.log('Se habría escrito en config/levels y config/challenges con estos datos.');
    return;
  }

  initializeApp(options.projectId ? { projectId: options.projectId } : undefined);
  const db = getFirestore();

  console.log(`Escribiendo en Firestore (proyecto: ${options.projectId ?? 'el de tus credenciales por defecto'})...`);
  const updatedAt = new Date().toISOString();

  await db.collection('config').doc('levels').set({ ranks, updatedAt });
  await db.collection('config').doc('challenges').set({ challenges, updatedAt });

  console.log('Listo: config/levels y config/challenges quedaron actualizados.');
}

main().catch((err) => {
  console.error('Error inesperado durante el seed:', err);
  process.exitCode = 1;
});
