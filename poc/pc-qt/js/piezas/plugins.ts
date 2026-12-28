// Los plugins todavía no corren en esta versión: el resto de la parte de películas sí los menciona.
export const pluginResolve = (): Promise<never> => Promise.reject(new Error('Los plugins todavía no están en esta versión de T-Max.'));
