// Theme photos: credits from photos.json, 640 px thumbnails in /thumbs,
// 2560 px copies shipped with the app, full resolution (up to 8K) in the repo.
import PHOTOS from './photos.json';
import { api } from './api.js';
import { THEME_VIDEOS } from './videos.js';

export const REPO_RAW = 'https://raw.githubusercontent.com/smyrna-pergamum/SPINNAKER-windows-themes/main/wallpapers';

export const photosFor = (id) => PHOTOS[id] || [];
export const thumbUrl = (id, n) => `./thumbs/${id}-${n + 1}.jpg`;
export const allPhotos = () => PHOTOS;

/** The wallpaper source picked for a theme: photo:n, art, file:<path>,
 *  live:<scene> (drawn) or video:<clip> (looping Pexels video). */
export function sourceFor(cfg, th) {
  const s = cfg?.wallSource?.[th.id];
  if (s) return s;
  if (THEME_VIDEOS[th.id]) return `video:${THEME_VIDEOS[th.id][0]}`;
  if (th.live) return `live:${th.live}`;
  return photosFor(th.id).length ? 'photo:0' : 'art';
}

/** Local file for photo n of a theme, as sharp as the screen needs. */
export async function photoPath(id, n, screenW) {
  const name = `${id}-${n + 1}`;
  if (screenW > 2560) {
    try { return await api.downloadPhoto(`${REPO_RAW}/${name}.jpg`); } catch { /* fall through */ }
    const p = photosFor(id)[n];
    if (p) try { return await api.downloadPhoto(p.url, Math.min(7680, screenW)); } catch { /* fall through */ }
  }
  const local = await api.bundledWallpaper(name).catch(() => null);
  if (local) return local;
  const p = photosFor(id)[n];
  return api.downloadPhoto(p.url, Math.max(1920, screenW));
}
