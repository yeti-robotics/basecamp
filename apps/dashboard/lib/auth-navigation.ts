export function navigateAfterAuth(url: string, history: 'assign' | 'replace' = 'assign') {
  window.location[history](url);
}
