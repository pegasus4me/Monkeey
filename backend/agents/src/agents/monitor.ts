import { DeploymentState } from '../types';
import axios from 'axios';

export async function monitorHealthAgent(state: DeploymentState): Promise<Partial<DeploymentState>> {
  console.log('👀 Monitoring deployment health...');

  if (!state.serviceUrl) {
    return {
      errors: [...state.errors, 'No service URL available'],
      status: 'failed'
    };
  }

  try {
    // Wait a bit for service to start
    await new Promise(resolve => setTimeout(resolve, 5000));

    // Check if service is responding
    const healthCheck = await checkServiceHealth(state.serviceUrl);

    if (healthCheck.healthy) {
      console.log('✅ Service is healthy');
      return {
        status: 'success'
      };
    }

    // Service has issues
    console.log('⚠️ Service health check failed');
    return {
      errors: [...state.errors, healthCheck.error || 'Health check failed'],
      status: 'monitoring'
    };
  } catch (error) {
    console.error('❌ Monitoring failed:', error);
    return {
      errors: [...state.errors, `Monitoring failed: ${error}`],
      status: 'monitoring'
    };
  }
}

async function checkServiceHealth(serviceUrl: string): Promise<{ healthy: boolean; error?: string }> {
  try {
    // Try health endpoint first
    try {
      const response = await axios.get(`${serviceUrl}/health`, { timeout: 5000 });
      if (response.status === 200) {
        return { healthy: true };
      }
    } catch {
      // Health endpoint might not exist, try root
    }

    // Try root endpoint
    const response = await axios.get(serviceUrl, { timeout: 5000 });

    if (response.status >= 200 && response.status < 500) {
      return { healthy: true };
    }

    return {
      healthy: false,
      error: `Service returned status ${response.status}`
    };
  } catch (error: any) {
    return {
      healthy: false,
      error: error.message || 'Service unreachable'
    };
  }
}
