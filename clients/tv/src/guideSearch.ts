// La búsqueda vive en la parte compartida; en la TV se quitan los canales bloqueados del perfil.
import { searchGuide as search, type GuideHit } from '@shared/data/guideSearch';

import { visibleChannels } from './parental';

export type { GuideHit };
export const searchGuide = (text: string, limit = 30) => search(text, limit, visibleChannels);
