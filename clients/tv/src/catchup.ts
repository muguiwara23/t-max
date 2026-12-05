// Ahora vive en la parte compartida (también la usa el celular). Aquí se conecta la opción de la TV
// de apagar los programas pasados por lista.
import { setCatchupOff } from '@shared/data/catchup';

import { catchupOff } from './listPrefs';

export * from '@shared/data/catchup';

setCatchupOff(catchupOff);
