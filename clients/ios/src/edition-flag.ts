// ¿Es T-MaxPro? (aparte de edition.ts para que los datos lo puedan leer sin importarse en círculo)
import { readEdition } from './edition-model';
import editionJson from './edition.json';

export const PRO = readEdition(editionJson);
export const IS_PRO = PRO !== null;
