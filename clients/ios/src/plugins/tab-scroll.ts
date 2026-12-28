// Un paso deja parte de la página anterior visible como referencia.
export function tabOffset(content: number, visible: number, offset: number, direction: -1 | 1): number {
  const end = Math.max(0, content - visible);
  return Math.max(0, Math.min(end, offset + direction * visible * 0.8));
}

export function centerTab(content: number, visible: number, x: number, width: number): number {
  const end = Math.max(0, content - visible);
  return Math.max(0, Math.min(end, x - Math.max(0, visible - width) / 2));
}
