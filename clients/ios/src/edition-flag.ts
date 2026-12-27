// ¿Es T-MaxPro? (aparte de edition.ts para que los datos lo puedan leer sin importarse en círculo)
import { readEdition, readProPlugins } from './edition-model';
import editionJson from './edition.json';

export const PRO = readEdition(editionJson);
export const IS_PRO = PRO !== null;
/** T-MaxPro: manifiestos de los plugins que vienen integrados (vacío en T-Max normal). */
export const PRO_PLUGINS: string[] = readProPlugins(editionJson);
