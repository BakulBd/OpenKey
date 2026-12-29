import { renderGallery } from '@openkey/tft';
import type { AnimationFrame, GalleryAnimation } from '@openkey/tft';
import type { Pick, ScreenSize, pictureRequests } from './choice.js';
import type { PublicGif } from './public-gifs.js';

const ownChoice = (a: GalleryAnimation) => ({ id: a.id, name: a.name, about: a.description });

export function gallerySelection(
  requests: ReturnType<typeof pictureRequests>,
  size: ScreenSize,
  onPick: Pick,
  loadGif: (gif: PublicGif) => Promise<AnimationFrame[]>,
  setLoading: (id: string | null) => void,
  setFailed: (id: string | null) => void,
) {
  const pickMade = (a: GalleryAnimation) => {
    requests.cancel();
    setLoading(null);
    onPick(ownChoice(a), renderGallery(a.id, size.width, size.height));
  };
  const pickGif = async (g: PublicGif) => {
    const current = requests.start();
    setLoading(g.id);
    setFailed(null);
    try {
      const frames = await loadGif(g);
      if (!current()) return;
      onPick(
        {
          id: `gif:${g.id}`,
          name: g.name,
          credit: { text: `${g.author} · ${g.license}`, href: g.source },
        },
        frames,
      );
    } catch {
      if (current()) setFailed(g.id);
    } finally {
      if (current()) setLoading(null);
    }
  };
  return { pickMade, pickGif, cancel: requests.cancel };
}
