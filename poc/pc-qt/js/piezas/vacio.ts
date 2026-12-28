// Piezas del iPad que aquí no se usan (elegir y compartir archivos lo hacen las pantallas de Qt; la PC no tiene "Fotos").
const no = (): never => { throw new Error('Esto no aplica en la PC.'); };
export const shareAsync = no;
export const getDocumentAsync = no;
export const requestPermissionsAsync = (_soloGuardar?: boolean): Promise<{ granted: boolean }> => Promise.resolve({ granted: false });
export const saveToLibraryAsync = (_archivo: string): Promise<void> => no();
