import { DeploymentState } from '../types';
import axios from 'axios';

export async function deployServiceAgent(state: DeploymentState): Promise<Partial<DeploymentState>> {
  console.log('🚀 Deploying to Cloud Run...');

  if (!state.imageUrl || !state.serviceName) {
    return {
      errors: [...state.errors, 'Missing image URL or service name'],
      status: 'failed'
    };
  }

  try {
    // Deploy to Cloud Run
    const serviceUrl = await deployToCloudRun({
      projectId: state.projectId,
      region: state.region,
      serviceName: state.serviceName,
      imageUrl: state.imageUrl,
      accessToken: state.accessToken
    });

    // Make service public
    await makeServicePublic({
      projectId: state.projectId,
      region: state.region,
      serviceName: state.serviceName,
      accessToken: state.accessToken
    });

    console.log('✅ Deployment successful:', serviceUrl);

    return {
      serviceUrl,
      status: 'monitoring'
    };
  } catch (error) {
    console.error('❌ Deployment failed:', error);
    return {
      errors: [...state.errors, `Deployment failed: ${error}`],
      status: 'failed'
    };
  }
}

async function deployToCloudRun(params: {
  projectId: string;
  region: string;
  serviceName: string;
  imageUrl: string;
  accessToken: string;
}): Promise<string> {
  const { projectId, region, serviceName, imageUrl, accessToken } = params;

  const serviceConfig = {
    apiVersion: 'serving.knative.dev/v1',
    kind: 'Service',
    metadata: {
      name: serviceName,
      namespace: projectId
    },
    spec: {
      template: {
        spec: {
          containers: [
            {
              image: imageUrl,
              ports: [
                {
                  name: 'http1',
                  containerPort: 8080
                }
              ],
              resources: {
                limits: {
                  memory: '512Mi',
                  cpu: '1000m'
                }
              }
            }
          ],
          containerConcurrency: 80,
          timeoutSeconds: 300
        }
      },
      traffic: [
        {
          percent: 100,
          latestRevision: true
        }
      ]
    }
  };

  const response = await axios.post(
    `https://run.googleapis.com/v2/projects/${projectId}/locations/${region}/services`,
    serviceConfig,
    {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      }
    }
  );

  return response.data.status.url;
}

async function makeServicePublic(params: {
  projectId: string;
  region: string;
  serviceName: string;
  accessToken: string;
}): Promise<void> {
  const { projectId, region, serviceName, accessToken } = params;

  const policy = {
    policy: {
      bindings: [
        {
          role: 'roles/run.invoker',
          members: ['allUsers']
        }
      ]
    }
  };

  await axios.post(
    `https://run.googleapis.com/v2/projects/${projectId}/locations/${region}/services/${serviceName}:setIamPolicy`,
    policy,
    {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      }
    }
  );
}
