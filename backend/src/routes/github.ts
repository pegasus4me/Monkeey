import { Router, Request, Response } from 'express';
import { GitHubRepo } from '../types';
import { authMiddleware } from '../middleware/auth';

const router = Router();

// Get user's repositories
router.get('/repos', authMiddleware, async (req: Request, res: Response) => {
  const githubToken = (req as any).user.githubToken;

  if (!githubToken) {
    return res.status(401).json({ error: 'GitHub token not found' });
  }

  try {
    // Fetch user's repos from GitHub API
    const response = await fetch('https://api.github.com/user/repos?sort=updated&per_page=100', {
      headers: {
        'Authorization': `Bearer ${githubToken}`,
        'Accept': 'application/vnd.github.v3+json'
      }
    });

    if (!response.ok) {
      throw new Error('Failed to fetch repositories');
    }

    const repos: GitHubRepo[] = await response.json();

    // Return formatted repo list
    res.json({
      repos: repos.map(repo => ({
        id: repo.id,
        name: repo.name,
        full_name: repo.full_name,
        description: repo.description,
        private: repo.private,
        html_url: repo.html_url,
        clone_url: repo.clone_url,
        default_branch: repo.default_branch,
        updated_at: repo.updated_at
      }))
    });
  } catch (error) {
    console.error('Error fetching repos:', error);
    res.status(500).json({ error: 'Failed to fetch repositories' });
  }
});

// Get specific repository details
router.get('/repos/:owner/:repo', authMiddleware, async (req: Request, res: Response) => {
  const { owner, repo } = req.params;
  const githubToken = (req as any).user.githubToken;

  try {
    const response = await fetch(`https://api.github.com/repos/${owner}/${repo}`, {
      headers: {
        'Authorization': `Bearer ${githubToken}`,
        'Accept': 'application/vnd.github.v3+json'
      }
    });

    if (!response.ok) {
      throw new Error('Repository not found');
    }

    const repoData = await response.json();
    res.json(repoData);
  } catch (error) {
    console.error('Error fetching repo:', error);
    res.status(404).json({ error: 'Repository not found' });
  }
});

// Get repository branches
router.get('/repos/:owner/:repo/branches', authMiddleware, async (req: Request, res: Response) => {
  const { owner, repo } = req.params;
  const githubToken = (req as any).user.githubToken;

  try {
    const response = await fetch(`https://api.github.com/repos/${owner}/${repo}/branches`, {
      headers: {
        'Authorization': `Bearer ${githubToken}`,
        'Accept': 'application/vnd.github.v3+json'
      }
    });

    if (!response.ok) {
      throw new Error('Failed to fetch branches');
    }

    const branches = await response.json();
    res.json({ branches });
  } catch (error) {
    console.error('Error fetching branches:', error);
    res.status(500).json({ error: 'Failed to fetch branches' });
  }
});

export default router;
