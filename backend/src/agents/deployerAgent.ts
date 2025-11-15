import { google } from 'googleapis';

const GCP_PROJECT = process.env.GCP_PROJECT_ID || '';
const GCP_REGION = process.env.GCP_REGION || 'us-central1';

interface DeployConfig {
  serviceName: string;
  imageName: string; // Full GCR image name
  port: number;
  envVars?: Record<string, string>;
}

interface DeployResult {
  serviceName: string;
  serviceUrl: string;
  region: string;
  status: string;
  logs: string[];
}

export async function deployToCloudRun(config: DeployConfig): Promise<DeployResult> {
  console.log('☁️  Deployer Agent: Starting Cloud Run deployment...');

  const logs: string[] = [];

  try {
    logs.push(`🚀 Deploying service: ${config.serviceName}`);
    logs.push(`📦 Image: ${config.imageName}`);
    logs.push(`🔌 Port: ${config.port}`);

    // Initialize Google Cloud Run API
    const auth = new google.auth.GoogleAuth({
      keyFilename: process.env.GOOGLE_APPLICATION_CREDENTIALS,
      scopes: ['https://www.googleapis.com/auth/cloud-platform']
    });

    const run = google.run({
      version: 'v2',
      auth
    });

    // Sanitize service name (Cloud Run requirements: lowercase, alphanumeric, hyphens)
    const sanitizedServiceName = config.serviceName
      .toLowerCase()
      .replace(/[^a-z0-9-]/g, '-')
      .substring(0, 63); // Max 63 characters

    logs.push(`📝 Service name: ${sanitizedServiceName}`);

    const parent = `projects/${GCP_PROJECT}/locations/${GCP_REGION}`;
    const servicePath = `${parent}/services/${sanitizedServiceName}`;

    // Prepare service configuration (Cloud Run v2 format)
    const serviceConfig = {
      template: {
        containers: [
          {
            image: config.imageName,
            ports: [
              {
                name: 'http1',
                containerPort: config.port
              }
            ],
            env: Object.entries(config.envVars || {}).map(([name, value]) => ({
              name,
              value
            })),
            resources: {
              limits: {
                cpu: '1',
                memory: '512Mi'
              }
            }
          }
        ],
        scaling: {
          minInstanceCount: 0,
          maxInstanceCount: 10
        },
        timeout: '300s',
        // Use the service account that has all permissions
        serviceAccount: `monkeey@${GCP_PROJECT}.iam.gserviceaccount.com`
      },
      traffic: [
        {
          type: 'TRAFFIC_TARGET_ALLOCATION_TYPE_LATEST',
          percent: 100
        }
      ],
      ingress: 'INGRESS_TRAFFIC_ALL',
      labels: {
        'deployed-by': 'monkee'
      }
    };

    logs.push('⏳ Creating/updating Cloud Run service...');

    try {
      // Try to update existing service
      await run.projects.locations.services.patch({
        name: servicePath,
        requestBody: serviceConfig
      });

      logs.push('✅ Service updated successfully');

    } catch (error: any) {
      if (error.code === 404) {
        // Service doesn't exist, create it
        logs.push('📝 Service not found, creating new...');

        await run.projects.locations.services.create({
          parent,
          serviceId: sanitizedServiceName,
          requestBody: serviceConfig
        });

        logs.push('✅ Service created successfully');
      } else {
        throw error;
      }
    }

    // Make service publicly accessible
    logs.push('🌐 Configuring public access...');

    await run.projects.locations.services.setIamPolicy({
      resource: servicePath,
      requestBody: {
        policy: {
          bindings: [
            {
              role: 'roles/run.invoker',
              members: ['allUsers']
            }
          ]
        }
      }
    });

    logs.push('✅ Service is publicly accessible');

    // Get service details
    const serviceDetails = await run.projects.locations.services.get({
      name: servicePath
    });

    // Debug: Log the response structure
    console.log('Service details response:', JSON.stringify(serviceDetails.data, null, 2));

    // Cloud Run v2 API uses 'urls' array
    let serviceUrl = '';
    if (serviceDetails.data.urls && serviceDetails.data.urls.length > 0) {
      serviceUrl = serviceDetails.data.urls[0];
    } else if (serviceDetails.data.uri) {
      serviceUrl = serviceDetails.data.uri;
    } else if (serviceDetails.data.url) {
      serviceUrl = serviceDetails.data.url;
    }

    logs.push(`🌐 Service URL: ${serviceUrl}`);

    // Wait for service to be ready
    if (serviceDetails.data.reconciling || serviceDetails.data.terminalCondition?.state === 'CONDITION_RECONCILING') {
      logs.push('⏳ Service is still deploying, waiting for it to be ready...');

      let attempts = 0;
      const maxAttempts = 30; // 5 minutes max

      while (attempts < maxAttempts) {
        await new Promise(resolve => setTimeout(resolve, 10000)); // Wait 10 seconds

        const statusCheck = await run.projects.locations.services.get({
          name: servicePath
        });

        const isReady = statusCheck.data.terminalCondition?.state === 'CONDITION_SUCCEEDED';
        const reconciling = statusCheck.data.reconciling;

        attempts++;
        logs.push(`⏳ Status check (${attempts * 10}s): ${reconciling ? 'Reconciling...' : isReady ? 'Ready!' : 'Not ready yet'}`);

        if (isReady && !reconciling) {
          logs.push('✅ Service is ready and serving traffic!');
          break;
        }

        if (statusCheck.data.terminalCondition?.state === 'CONDITION_FAILED') {
          logs.push(`❌ Service deployment failed: ${statusCheck.data.terminalCondition.message}`);
          throw new Error(`Service failed to deploy: ${statusCheck.data.terminalCondition.message}`);
        }
      }

      if (attempts >= maxAttempts) {
        logs.push('⚠️  Timeout waiting for service to be ready, but URL should still work');
      }
    } else {
      logs.push('✅ Service is ready!');
    }

    logs.push(`🎉 Deployment complete!`);

    console.log('✅ Deployer Agent: Complete');

    return {
      serviceName: sanitizedServiceName,
      serviceUrl,
      region: GCP_REGION,
      status: 'deployed',
      logs
    };

  } catch (error: any) {
    console.error('❌ Deployer Agent error:', error);
    logs.push(`❌ Deployment failed: ${error.message}`);

    throw new Error(`Cloud Run deployment failed: ${error.message}`);
  }
}

// Helper: Check if service exists
export async function checkServiceExists(serviceName: string): Promise<boolean> {
  try {
    const auth = new google.auth.GoogleAuth({
      keyFilename: process.env.GOOGLE_APPLICATION_CREDENTIALS,
      scopes: ['https://www.googleapis.com/auth/cloud-platform']
    });

    const run = google.run({
      version: 'v2',
      auth
    });

    const parent = `projects/${GCP_PROJECT}/locations/${GCP_REGION}`;
    const servicePath = `${parent}/services/${serviceName}`;

    await run.projects.locations.services.get({
      name: servicePath
    });

    return true;
  } catch {
    return false;
  }
}

// Helper: Delete service
export async function deleteService(serviceName: string): Promise<void> {
  try {
    const auth = new google.auth.GoogleAuth({
      keyFilename: process.env.GOOGLE_APPLICATION_CREDENTIALS,
      scopes: ['https://www.googleapis.com/auth/cloud-platform']
    });

    const run = google.run({
      version: 'v2',
      auth
    });

    const parent = `projects/${GCP_PROJECT}/locations/${GCP_REGION}`;
    const servicePath = `${parent}/services/${serviceName}`;

    await run.projects.locations.services.delete({
      name: servicePath
    });

    console.log(`✅ Service ${serviceName} deleted`);
  } catch (error) {
    console.error('Failed to delete service:', error);
    throw error;
  }
}
