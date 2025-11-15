export interface DeploymentState {
  githubUrl: string;
  projectId: string;
  region: string;
  accessToken: string;

  // Analysis results
  techStack?: {
    framework: string;
    language: string;
    runtime: string;
    dependencies: Record<string, string>;
    entryPoint?: string;
    buildCommand?: string;
    startCommand?: string;
  };

  // Build artifacts
  dockerfile?: string;
  buildId?: string;
  imageUrl?: string;

  // Deployment info
  serviceName?: string;
  serviceUrl?: string;

  // Error handling
  errors: string[];
  fixAttempts: number;

  // Status
  status: 'analyzing' | 'generating' | 'building' | 'deploying' | 'monitoring' | 'fixing' | 'success' | 'failed';
}

export interface RepoAnalysis {
  framework: string;
  language: string;
  runtime: string;
  dependencies: Record<string, string>;
  entryPoint?: string;
  buildCommand?: string;
  startCommand?: string;
}

export interface CloudBuildConfig {
  steps: Array<{
    name: string;
    args: string[];
  }>;
  images: string[];
}
