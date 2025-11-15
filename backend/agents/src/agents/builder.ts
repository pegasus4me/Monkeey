import { DeploymentState } from '../types';
import axios from 'axios';

export async function buildContainerAgent(state: DeploymentState): Promise<Partial<DeploymentState>> {
  console.log('🔨 Building container...');

  if (!state.dockerfile) {
    return {
      errors: [...state.errors, 'No Dockerfile available'],
      status: 'failed'
    };
  }

  try {
    const serviceName = generateServiceName(state.githubUrl);
    const imageUrl = `${state.region}-docker.pkg.dev/${state.projectId}/monkee-deployments/${serviceName}:latest`;

    // Trigger Cloud Build
    const buildResponse = await triggerCloudBuild({
      projectId: state.projectId,
      githubUrl: state.githubUrl,
      dockerfile: state.dockerfile,
      imageUrl,
      accessToken: state.accessToken
    });

    console.log('✅ Build initiated:', buildResponse.id);

    // Wait for build to complete
    await waitForBuild(buildResponse.id, state.projectId, state.accessToken);

    console.log('✅ Build completed');

    return {
      buildId: buildResponse.id,
      imageUrl,
      serviceName,
      status: 'deploying'
    };
  } catch (error) {
    console.error('❌ Build failed:', error);
    return {
      errors: [...state.errors, `Build failed: ${error}`],
      status: 'failed'
    };
  }
}

async function triggerCloudBuild(params: {
  projectId: string;
  githubUrl: string;
  dockerfile: string;
  imageUrl: string;
  accessToken: string;
}): Promise<any> {
  const { projectId, dockerfile, imageUrl, accessToken } = params;

  const buildConfig = {
    steps: [
      {
        name: 'gcr.io/cloud-builders/docker',
        args: ['build', '-t', imageUrl, '-f', '-', '.'],
        dir: '.'
      },
      {
        name: 'gcr.io/cloud-builders/docker',
        args: ['push', imageUrl]
      }
    ],
    images: [imageUrl],
    source: {
      storageSource: {
        bucket: `${projectId}_cloudbuild`,
        object: 'source.tar.gz'
      }
    }
  };

  const response = await axios.post(
    `https://cloudbuild.googleapis.com/v1/projects/${projectId}/builds`,
    buildConfig,
    {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      }
    }
  );

  return response.data;
}

async function waitForBuild(buildId: string, projectId: string, accessToken: string): Promise<void> {
  const maxAttempts = 60; // 10 minutes max
  let attempts = 0;

  while (attempts < maxAttempts) {
    const response = await axios.get(
      `https://cloudbuild.googleapis.com/v1/projects/${projectId}/builds/${buildId}`,
      {
        headers: {
          Authorization: `Bearer ${accessToken}`
        }
      }
    );

    const status = response.data.status;

    if (status === 'SUCCESS') {
      return;
    }

    if (status === 'FAILURE' || status === 'CANCELLED' || status === 'TIMEOUT') {
      throw new Error(`Build ${status.toLowerCase()}: ${response.data.statusDetail || 'Unknown error'}`);
    }

    // Wait 10 seconds before checking again
    await new Promise(resolve => setTimeout(resolve, 10000));
    attempts++;
  }

  throw new Error('Build timeout: exceeded maximum wait time');
}

function generateServiceName(githubUrl: string): string {
  const match = githubUrl.match(/github\.com\/[^/]+\/([^/]+)/);
  const repoName = match ? match[1].replace('.git', '') : 'app';
  return repoName.toLowerCase().replace(/[^a-z0-9-]/g, '-');
}
