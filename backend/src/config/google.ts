// Google Cloud configuration for deployments (your single account)
export const GCP_CONFIG = {
  projectId: process.env.GCP_PROJECT_ID || '',
  region: process.env.GCP_REGION || 'us-central1',
  credentialsPath: process.env.GOOGLE_APPLICATION_CREDENTIALS || ''
};

// Validate GCP configuration
export function validateGCPConfig(): boolean {
  if (!GCP_CONFIG.projectId) {
    console.error('❌ GCP_PROJECT_ID is not configured');
    return false;
  }

  if (!GCP_CONFIG.credentialsPath) {
    console.warn('⚠️  GOOGLE_APPLICATION_CREDENTIALS is not configured');
  }

  return true;
}
