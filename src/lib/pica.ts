export const coverPrompts = {
  minimalist: `Minimalist book cover for [genre] book titled "[title]", clean design, modern typography, award-winning graphic design, negative space`,
  bold: `Bold, eye-catching book cover for [genre] book "[title]", vibrant colors, dramatic lighting, cinematic composition`,
  fantasy: `Epic fantasy book cover for "[title]", magical atmosphere, detailed illustration, dark background, ethereal glow`,
  business: `Professional business book cover for "[title]", clean vector art, corporate trust, minimalistic typography, abstract geometric shapes`,
  romance: `Romantic book cover for "[title]", warm sunset lighting, soft focus, elegant script font, emotional connection`,
  vintage: `Vintage retro book cover for "[title]", worn texture, 70s typography, muted palette, nostalgic feel`
};

export const getPicaClient = () => {
  throw new Error('Use Settings → Design tools. PubléStudio does not load platform image keys in the browser.');
};

export async function estimateCoverCost(): Promise<{ credits: number, costZAR: number }> {
  return { credits: 0, costZAR: 0 };
}

export async function generateCoverVariations() {
  throw new Error('Import a finished cover image from the Cover step.');
}
