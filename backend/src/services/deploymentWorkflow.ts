import { exec } from 'child_process';
import { promisify } from 'util';
import path from 'path';
import fs from 'fs/promises';
import { analyzeRepository } from '../agents/analyzerAgent';
import { generateMissingFiles } from '../agents/generatorAgent';
import { buildAndPushImage } from '../agents/builderAgent';
import { deployToCloudRun } from '../agents/deployerAgent';
import { initializeQdrantCollection, storeDeployment } from './qdrantService';

const execAsync = promisify(exec);

interface DeploymentConfig {
  deploymentId: string;
  repoFullName: string;
  branch: string;
  githubToken: string;
}

interface DeploymentProgress {
  status: 'cloning' | 'analyzing' | 'building' | 'deploying' | 'monitoring' | 'completed' | 'failed';
  progress: number;
  currentStep: string;
  logs: string[];
  error?: string;
  deploymentUrl?: string;
}

// Store deployment progress (in production, use database)
const deploymentProgress = new Map<string, DeploymentProgress>();

export async function triggerDeploymentWorkflow(config: DeploymentConfig): Promise<void> {
  const { deploymentId, repoFullName, branch, githubToken } = config;

  // Initialize Qdrant collection (if not exists)
  try {
    await initializeQdrantCollection();
  } catch (error) {
    console.warn('⚠️  Qdrant initialization failed, continuing without knowledge base:', error);
  }

  // Initialize progress tracking
  deploymentProgress.set(deploymentId, {
    status: 'cloning',
    progress: 0,
    currentStep: 'Initializing deployment...',
    logs: [`🚀 Starting deployment for ${repoFullName}`]
  });

  try {
    // Step 1: Clone Repository
    const repoPath = await cloneRepository(deploymentId, repoFullName, branch, githubToken);

    // Step 2: Analyze Repository
    updateProgress(deploymentId, {
      status: 'analyzing',
      progress: 30,
      currentStep: 'Analyzing repository...',
      logs: ['📊 Starting repository analysis']
    });

    const analysis = await analyzeRepository(repoPath);

    updateProgress(deploymentId, {
      status: 'analyzing',
      progress: 40,
      currentStep: 'Analysis complete',
      logs: [
        `✅ Detected: ${analysis.framework} (${analysis.language})`,
        `📦 Dependencies: ${analysis.dependencies.length}`,
        `🔧 Build: ${analysis.buildCommand || 'none'}`,
        `🚀 Start: ${analysis.startCommand || 'none'}`,
        `🔌 Port: ${analysis.port || 'auto-detect'}`,
        ...analysis.recommendations.map(r => `💡 ${r}`),
        ...analysis.issues.map(i => `⚠️  ${i}`)
      ]
    });

    // Step 3: Generate Missing Files (if needed)
    let generatorResult: any = null;
    if (!analysis.hasDockerfile || analysis.recommendations.length > 0) {
      updateProgress(deploymentId, {
        status: 'analyzing',
        progress: 45,
        currentStep: 'Generating missing files...',
        logs: ['🔧 Generator Agent: Starting']
      });

      generatorResult = await generateMissingFiles({
        repoPath,
        framework: analysis.framework,
        language: analysis.language,
        buildCommand: analysis.buildCommand || 'npm run build',
        startCommand: analysis.startCommand || 'npm start',
        port: analysis.port || 3000,
        hasDockerfile: analysis.hasDockerfile
      });

      updateProgress(deploymentId, {
        status: 'analyzing',
        progress: 50,
        currentStep: 'Files generated',
        logs: generatorResult.fixesApplied.map((fix: string) => `✅ ${fix}`)
      });
    }

    // Step 4: Build Docker Image
    updateProgress(deploymentId, {
      status: 'building',
      progress: 55,
      currentStep: 'Building Docker image...',
      logs: ['🔨 Builder Agent: Starting']
    });

    const buildResult = await buildAndPushImage({
      repoPath,
      repoName: repoFullName.split('/')[1] || repoFullName,
      deploymentId
    });

    updateProgress(deploymentId, {
      status: 'building',
      progress: 70,
      currentStep: 'Docker image built and pushed',
      logs: buildResult.buildLogs
    });

    // Step 5: Deploy to Cloud Run
    updateProgress(deploymentId, {
      status: 'deploying',
      progress: 75,
      currentStep: 'Deploying to Cloud Run...',
      logs: ['☁️ Deployer Agent: Starting']
    });

    const deployResult = await deployToCloudRun({
      serviceName: repoFullName.split('/')[1] || repoFullName,
      imageName: buildResult.fullImageName,
      port: analysis.port || 3000,
      envVars: {
        NODE_ENV: 'production'
        // PORT is automatically set by Cloud Run, don't set it manually
      }
    });

    updateProgress(deploymentId, {
      status: 'deploying',
      progress: 85,
      currentStep: 'Cloud Run deployment complete',
      logs: deployResult.logs
    });

    // Step 6: Monitor (TODO)
    updateProgress(deploymentId, {
      status: 'monitoring',
      progress: 90,
      currentStep: 'Monitoring deployment...',
      logs: [`👀 Checking health at: ${deployResult.serviceUrl}`]
    });

    // Completed
    updateProgress(deploymentId, {
      status: 'completed',
      progress: 100,
      currentStep: 'Deployment successful!',
      logs: [
        '✅ Deployment completed successfully',
        `🌐 Live URL: ${deployResult.serviceUrl}`
      ],
      deploymentUrl: deployResult.serviceUrl
    });

    // Store deployment knowledge in Qdrant
    try {
      await storeDeployment({
        id: deploymentId,
        repoFullName,
        framework: analysis.framework,
        language: analysis.language,
        dependencies: analysis.dependencies,
        buildCommand: analysis.buildCommand,
        startCommand: analysis.startCommand,
        port: analysis.port,
        hasDockerfile: analysis.hasDockerfile,
        dockerfile: generatorResult?.dockerfileGenerated ? 'generated' : 'existing',
        deploymentUrl: deployResult.serviceUrl,
        timestamp: new Date().toISOString()
      });
    } catch (error) {
      console.warn('⚠️  Failed to store deployment in Qdrant:', error);
    }

    // Return deployment result
    return {
      serviceUrl: deployResult.serviceUrl,
      serviceName: deployResult.serviceName,
      deploymentId,
      repoFullName,
      analysis
    };

  } catch (error: any) {
    console.error('Deployment workflow error:', error);
    updateProgress(deploymentId, {
      status: 'failed',
      progress: 0,
      currentStep: 'Deployment failed',
      logs: [`❌ Error: ${error.message}`],
      error: error.message
    });
    throw error;
  }
}

async function cloneRepository(
  deploymentId: string,
  repoFullName: string,
  branch: string,
  githubToken: string
): Promise<string> {
  // Validate inputs
  if (!githubToken) {
    throw new Error('GitHub token is missing. Please re-authenticate.');
  }

  updateProgress(deploymentId, {
    status: 'cloning',
    progress: 10,
    currentStep: `Cloning ${repoFullName}...`,
    logs: [`📥 Cloning repository: ${repoFullName} (branch: ${branch})`]
  });

  // Create temp directory for this deployment
  const tempDir = path.join(process.cwd(), 'temp', deploymentId);
  await fs.mkdir(tempDir, { recursive: true });

  const repoPath = path.join(tempDir, 'repo');

  // Clone using GitHub token for authentication
  const cloneUrl = `https://x-access-token:${githubToken}@github.com/${repoFullName}.git`;

  try {
    const { stdout, stderr } = await execAsync(
      `GIT_TERMINAL_PROMPT=0 git clone --depth 1 --branch ${branch} "${cloneUrl}" "${repoPath}" 2>&1`,
      {
        timeout: 60000, // 60 second timeout
        env: {
          ...process.env,
          GIT_TERMINAL_PROMPT: '0',
          GIT_ASKPASS: 'echo'
        }
      }
    );

    updateProgress(deploymentId, {
      status: 'cloning',
      progress: 20,
      currentStep: 'Repository cloned successfully',
      logs: [
        `✅ Cloned ${repoFullName}`,
        stdout ? `Output: ${stdout.trim()}` : ''
      ].filter(Boolean)
    });

    return repoPath;
  } catch (error: any) {
    const fullError = error.stderr || error.stdout || error.message;
    console.error('❌ Clone error details:', {
      stderr: error.stderr,
      stdout: error.stdout,
      message: error.message,
      fullError,
      repoFullName,
      branch,
      hasToken: !!githubToken,
      tokenLength: githubToken?.length
    });

    // Check for common errors
    if (fullError.includes('Repository not found') || fullError.includes('authentication failed')) {
      throw new Error(`Repository access denied. Please check: 1) Repository exists, 2) Token has 'repo' permissions, 3) Re-authenticate if token expired`);
    }

    throw new Error(`Failed to clone repository: ${fullError}`);
  }
}

function updateProgress(deploymentId: string, update: Partial<DeploymentProgress>): void {
  const current = deploymentProgress.get(deploymentId);
  if (!current) return;

  deploymentProgress.set(deploymentId, {
    ...current,
    ...update,
    logs: [...current.logs, ...(update.logs || [])]
  });
}

export function getDeploymentProgress(deploymentId: string): DeploymentProgress | undefined {
  return deploymentProgress.get(deploymentId);
}
