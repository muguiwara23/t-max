// Insignias de calidad: SD / HD / Full HD / 4K, cuadros por segundo y códec, a partir de lo que informa
// ExoPlayer del video que está sonando.
import type { VideoPlayer } from 'expo-video';

export function qualityBadges(p: VideoPlayer | null | undefined): string[] {
  try {
    const v = p?.videoTrack;
    if (!v) return [];
    const out: string[] = [];
    const h = v.size?.height ?? 0;
    const w = v.size?.width ?? 0;
    const lines = Math.min(h, w > 0 ? Math.round((w * 9) / 16) : h) || h;
    if (lines >= 2000) out.push('4K');
    else if (lines >= 1000) out.push('Full HD');
    else if (lines >= 700) out.push('HD');
    else if (h > 0) out.push('SD');
    if (v.frameRate && v.frameRate > 1) out.push(`${Math.round(v.frameRate)} fps`);
    const m = (v.mimeType ?? '').toLowerCase();
    if (m.includes('hevc') || m.includes('h265')) out.push('H.265');
    else if (m.includes('avc') || m.includes('h264')) out.push('H.264');
    else if (m.includes('av01')) out.push('AV1');
    else if (m.includes('mpeg2') || m.includes('mp2')) out.push('MPEG-2');
    return out;
  } catch {
    return [];
  }
}
