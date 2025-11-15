// Use getter functions to read env vars at runtime, not at module load time
export const GITHUB_CONFIG = {
  get clientId() { return process.env.GITHUB_CLIENT_ID || ''; },
  get clientSecret() { return process.env.GITHUB_CLIENT_SECRET || ''; },
  get redirectUri() { return process.env.GITHUB_REDIRECT_URI || 'http://localhost:3000/auth/github/callback'; },
  scope: 'repo,user:email' // Access to repos and email
};

export function getGitHubAuthUrl(): string {
  const params = new URLSearchParams({
    client_id: GITHUB_CONFIG.clientId,
    redirect_uri: GITHUB_CONFIG.redirectUri,
    scope: GITHUB_CONFIG.scope,
    state: generateState() // CSRF protection
  });

  return `https://github.com/login/oauth/authorize?${params.toString()}`;
}

function generateState(): string {
  return Math.random().toString(36).substring(2, 15) +
         Math.random().toString(36).substring(2, 15);
}
