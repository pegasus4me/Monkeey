import dotenv from 'dotenv';
import { executeDeployment } from './orchestrator/workflow';

dotenv.config({ path: '../.env' });

// Export main deployment function
export { executeDeployment };

// Example usage
async function main() {
  const result = await executeDeployment({
    githubUrl: 'https://github.com/user/repo',
    projectId: 'my-project',
    accessToken: 'token',
    region: 'us-central1'
  });

  console.log('Deployment result:', result);
}

// Only run if executed directly
if (require.main === module) {
  main().catch(console.error);
}
