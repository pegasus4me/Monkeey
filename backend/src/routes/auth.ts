import { Router, Request, Response } from 'express';
import { getGitHubAuthUrl, GITHUB_CONFIG } from '../config/github';
import { User } from '../types';
import jwt from 'jsonwebtoken';

const router = Router();

// Initiate GitHub OAuth flow
router.get('/github', (req: Request, res: Response) => {
  const authUrl = getGitHubAuthUrl();
  res.json({ authUrl });
});

// GitHub OAuth callback
router.get('/github/callback', async (req: Request, res: Response) => {
  const { code, state } = req.query;

  if (!code || typeof code !== 'string') {
    return res.status(400).json({ error: 'Authorization code required' });
  }

  try {
    // Exchange code for access token
    const tokenResponse = await fetch('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json'
      },
      body: JSON.stringify({
        client_id: GITHUB_CONFIG.clientId,
        client_secret: GITHUB_CONFIG.clientSecret,
        code,
        redirect_uri: GITHUB_CONFIG.redirectUri
      })
    });

    const tokenData = await tokenResponse.json() as any;

    if (tokenData.error) {
      throw new Error(tokenData.error_description || 'Failed to get access token');
    }

    const accessToken = tokenData.access_token;

    // Get user info from GitHub
    const userResponse = await fetch('https://api.github.com/user', {
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Accept': 'application/vnd.github.v3+json'
      }
    });

    const githubUser = await userResponse.json() as any;

    // Create user object
    const user: User = {
      id: githubUser.id.toString(),
      username: githubUser.login,
      email: githubUser.email,
      avatar: githubUser.avatar_url,
      githubToken: accessToken
    };

    // Create JWT token for our application (include githubToken for API calls)
    const jwtToken = jwt.sign(
      { userId: user.id, username: user.username, githubToken: accessToken },
      process.env.JWT_SECRET || 'your-secret-key',
      { expiresIn: '7d' }
    );

    // Redirect to frontend with success
    const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:3000';
    const userData = encodeURIComponent(JSON.stringify({
      user,
      token: jwtToken
    }));

    res.redirect(`${frontendUrl}/auth/success?data=${userData}`);
  } catch (error) {
    console.error('GitHub OAuth error:', error);
    const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:3000';
    res.redirect(`${frontendUrl}/auth/error?message=${encodeURIComponent('Authentication failed')}`);
  }
});

// Verify JWT token
router.get('/verify', (req: Request, res: Response) => {
  const token = req.headers.authorization?.replace('Bearer ', '');

  if (!token) {
    return res.status(401).json({ error: 'No token provided' });
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET || 'your-secret-key');
    res.json({ valid: true, user: decoded });
  } catch (error) {
    res.status(401).json({ valid: false, error: 'Invalid token' });
  }
});

export default router;
