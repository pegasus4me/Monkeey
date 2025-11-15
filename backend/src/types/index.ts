export interface DeploymentRequest {
  repoFullName: string; // e.g., "username/repo-name"
  branch?: string;
}

export interface DeploymentResponse {
  deploymentId: string;
  status: 'pending' | 'analyzing' | 'building' | 'deploying' | 'success' | 'failed';
  serviceUrl?: string;
  error?: string;
  progress?: number;
}

export interface GitHubTokens {
  access_token: string;
  token_type: string;
  scope: string;
}

export interface User {
  id: string;
  username: string;
  email?: string;
  avatar?: string;
  githubToken?: string;
}

export interface GitHubRepo {
  id: number;
  name: string;
  full_name: string;
  description?: string;
  private: boolean;
  html_url: string;
  clone_url: string;
  default_branch: string;
  updated_at: string;
}
