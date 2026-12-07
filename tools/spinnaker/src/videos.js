// Video wallpapers: free Pexels clips (Pexels License: free to use, no
// attribution required; we credit them anyway). Files are downloaded once
// in 1080p into the app's data folder and played on a loop behind the
// desktop icons. Each clip lists the weather it suits.
import { api, isTauri, fileSrc } from './api.js';

const px = (id, fps) => `https://videos.pexels.com/video-files/${id}/${id}-hd_1920_1080_${fps}fps.mp4`;
const page = (id) => `https://www.pexels.com/video/${id}/`;
// Pexels has a still frame for some clips; the others show a plain tile.
const HAS_STILL = new Set([1484703, 6527468, 6527469, 5700949, 852435, 4991088, 5865887, 5609205, 6057656,
  4885676, 5659509, 6193979, 6734893, 5104863, 4010511, 856164, 4361417]);
const still = (id) => (HAS_STILL.has(id) ? `https://images.pexels.com/videos/${id}/pictures/preview-0.jpg` : null);
const V = (key, id, fps, title, author, weather) => ({ key, id, url: px(id, fps), page: page(id), thumb: still(id), title, author, weather });

export const VIDEOS = [
  V('rain-night', 1484703, 25, 'A Rainy Night', 'Jake Heinemann', ['rain', 'drizzle']),
  V('rain-street', 12570193, 24, 'Street During Rain at Night', 'Ricky Esquivel', ['rain']),
  V('snow-night', 6527468, 25, 'Snow Falling at Night', 'gusat silviu', ['snow']),
  V('snow-street', 6527469, 25, 'A Snow Falling at Night', 'gusat silviu', ['snow']),
  V('aurora-1', 5700949, 25, 'Northern Lights Time Lapse', 'Pexels', []),
  V('aurora-2', 852435, 30, 'Time Lapse Video of Aurora Borealis', 'Pexels', []),
  V('ocean', 9209847, 24, 'Aerial Footage of Calm Water on a Sea', 'Pexels', []),
  V('earth', 10925862, 30, 'View on Earth from Space', 'Crime Lab', []),
  V('milkyway', 13382270, 24, 'Time Lapse of Milky Way in Night Sky', 'Dmitry Varennikov', ['clear-night']),
  V('stars-mountain', 4991088, 30, 'Time Lapse Footage of a Starry Night', 'Dmitry Varennikov', ['clear-night']),
  V('sky-blue', 11868811, 30, 'Clouds in Blue Sky', 'Pexels', ['clear']),
  V('clouds', 5865887, 30, 'Moving Clouds Time Lapse', 'Pexels', ['cloudy']),
  V('clouds-forming', 5609205, 30, 'Clouds Formation Beneath the Blue Sky', 'Pexels', ['cloudy', 'clear']),
  V('storm', 11025478, 24, 'Thunderstorm at Night with Lightning Strikes', 'Guidance Pillar Production', ['storm']),
  V('storm-2', 9711025, 24, 'Lightning Strikes at Night', 'Jose Gabriel Ortega Castro', ['storm']),
  V('fog', 6057656, 24, 'A Footage of a Foggy Morning', 'Pexels', ['fog']),
  // Sea and coast
  V('sea-beach', 4885676, 30, 'Sea Waves Crashing on Beach Shore', 'Milan', ['clear']),
  V('sea-waves', 5659509, 30, 'Ocean Waves Crashing on the Seashore', 'Itai Perelman Nasich', ['cloudy']),
  V('sea-storm', 6193979, 30, 'Crashing Waves on a Stormy Seashore', 'Engin Akyurt', ['storm']),
  // Sand and sun
  V('desert-dunes', 8774553, 30, 'Drone Footage of Sand Dunes', 'Michał Polak', ['clear']),
  V('desert-sunrise', 4361417, 25, 'Sunrise in the Desert, Time Lapse', 'Pexels', []),
  V('desert-dusk', 19745259, 60, 'Desert Dunes at Dusk, Saudi Arabia', 'Pexels', []),
  // Seasons
  V('spring', 856164, 30, 'Spring Flowers Swaying in the Wind', 'Pexels', []),
  V('summer', 5104863, 25, 'Sunflower Field in Summer', 'ArtHouse Studio', ['clear']),
  V('summer-grass', 15570069, 50, 'Sun Shining through Tall Grass', 'Pexels', []),
  V('autumn', 10132396, 24, 'Autumn Leaves Falling From a Tree', 'Ray Notes', []),
  V('winter', 6734893, 24, 'Snow Covered Forest', 'Sven Förter', ['snow']),
  V('winter-road', 10852390, 30, 'Road through a Snowy Winter Forest', 'I Am Sorin', ['snow']),
  // Tropical islands (Hawaii style)
  V('tropic-resort', 4010511, 25, 'Tropical Beach Resort from Above', 'Shiyaz', []),
  V('tropic-island', 13330454, 60, 'Small Tropical Island from Above', 'Hiurich G.', []),
  V('tropic-beach', 16451463, 30, 'Beach with Turquoise Water', 'Nino Souza', []),
];

/** Clip groups shown together on the wallpaper page. */
export const VIDEO_GROUPS = [
  ['weather', ['rain-night', 'rain-street', 'snow-night', 'snow-street', 'storm', 'storm-2', 'fog', 'clouds', 'clouds-forming', 'sky-blue']],
  ['sea', ['sea-beach', 'sea-waves', 'sea-storm', 'ocean']],
  ['tropic', ['tropic-resort', 'tropic-island', 'tropic-beach']],
  ['desert', ['desert-dunes', 'desert-sunrise', 'desert-dusk']],
  ['seasons', ['spring', 'summer', 'summer-grass', 'autumn', 'winter', 'winter-road']],
  ['space', ['earth', 'milkyway', 'stars-mountain', 'aurora-1', 'aurora-2']],
];

const SEASON = ['winter', 'winter', 'spring', 'spring', 'spring', 'summer', 'summer', 'summer', 'autumn', 'autumn', 'autumn', 'winter'];

/** The clip for the season right now (northern hemisphere calendar). */
export function videoForSeason(date = new Date()) {
  return VIDEOS.find((v) => v.key === SEASON[date.getMonth()]);
}

export const videoByKey = (k) => (k === 'season' ? videoForSeason() : VIDEOS.find((v) => v.key === k));

/** Clips offered for each live theme, best first. */
export const THEME_VIDEOS = {
  'live-rain': ['rain-night', 'rain-street'],
  'live-snow': ['snow-night', 'snow-street'],
  'live-aurora': ['aurora-1', 'aurora-2'],
  'live-ocean': ['ocean', 'sea-beach', 'sea-waves', 'tropic-island'],
  'live-space': ['earth', 'milkyway', 'stars-mountain'],
  'live-warp': ['milkyway'],
};

/** The clip that matches the weather right now (kind from weather.js). */
export function videoForWeather(wx) {
  if (!wx) return videoByKey('clouds');
  const kind = wx.kind === 'clear' && !wx.isDay ? 'clear-night' : wx.kind;
  const list = VIDEOS.filter((v) => v.weather.includes(kind));
  if (!list.length) return videoByKey(wx.isDay ? 'clouds' : 'milkyway');
  // Same clip all day, a different one on the next day.
  return list[Math.floor(Date.now() / 864e5) % list.length];
}

/** Local file URL for a clip, downloading it the first time. */
export async function videoSrc(v) {
  if (!isTauri) return v.url;
  const path = await api.downloadVideo(v.url, v.id);
  return fileSrc(path);
}
