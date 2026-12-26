// Legacy n8n helpers are unused. Manuscript generation stays on the authenticated AI relay.
export async function triggerOutlineGeneration() {
  throw new Error('Use the outline tools in your book workspace.');
}

export async function triggerChapterGeneration() {
  throw new Error('Use the chapter editor AI tools in your book workspace.');
}

export async function trackUsage() {
  // Usage is recorded locally after a successful relay response.
}
