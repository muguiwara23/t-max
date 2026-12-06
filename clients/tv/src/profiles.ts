// Ahora vive en la parte compartida (también la usa el celular). Aquí solo se conecta lo de la TV:
// al cambiar de perfil se vuelven a leer los ajustes de la TV (idioma, etc.).
import { setProfileReload } from '@shared/data/profiles';

import { applySubStyle } from './subStyle';
import { reloadTvPrefs } from './tvPrefs';

export * from '@shared/data/profiles';

setProfileReload(() => Promise.all([reloadTvPrefs(), applySubStyle()]));
