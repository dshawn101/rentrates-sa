// Legacy browser Gemini helpers are unused. Provider keys stay in the encrypted
// vault and are sent only through the authenticated /api/ai relay.
export const getGeminiClient = () => {
  throw new Error('Use Settings → AI Providers. PubléStudio does not load platform Gemini keys in the browser.');
};

export async function estimateCost(inputText: string, expectedOutputTokens: number = 500): Promise<{ tokens: number, costZAR: number }> {
  const inputTokens = Math.ceil(inputText.length / 4);
  return { tokens: inputTokens + expectedOutputTokens, costZAR: 0 };
}

export async function generateBookOutline() {
  throw new Error('Use the outline tools in your book workspace.');
}

export async function generateChapterContent() {
  throw new Error('Use the chapter editor AI tools in your book workspace.');
}
