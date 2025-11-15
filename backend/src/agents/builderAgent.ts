import { CloudBuildClient } from '@google-cloud/cloudbuild';
import { Storage } from '@google-cloud/storage';
import { exec } from 'child_process';
import { promisify } from 'util';
import path from 'path';
import * as tar from 'tar';
import fs from 'fs/promises';
import dotenv from 'dotenv'
dotenv.config()
const execAsync = promisify(exec);

interface BuildConfig {
  repoPath: string;
  repoName: string;
  deploymentId: string;
}

interface BuildResult {
  imageName: string;
  imageTag: string;
  fullImageName: string;
  buildLogs: string[];
}

const GCP_PROJECT = process.env.GCP_PROJECT_ID || '';
console.log("dee---", process.env.GCP_PROJECT_ID)

export async function buildAndPushImage(config: BuildConfig): Promise<BuildResult> {
  console.log('🔨 Builder Agent: Starting Cloud Build...');

  const buildLogs: string[] = [];

  try {
    // Generate image name and tag
    const sanitizedRepoName = config.repoName.toLowerCase().replace(/[^a-z0-9-]/g, '-');
    const imageTag = config.deploymentId.split('_')[1] || Date.now().toString();
    const imageName = `${sanitizedRepoName}`;
    const fullImageName = `gcr.io/${GCP_PROJECT}/${imageName}:${imageTag}`;

    buildLogs.push(`📦 Image: ${fullImageName}`);
    buildLogs.push('☁️  Using Google Cloud Build (no local Docker needed)');

    // Initialize Cloud Build client
    const cloudBuild = new CloudBuildClient({
      keyFilename: process.env.GOOGLE_APPLICATION_CREDENTIALS
    });

    // Create tarball of source code
    buildLogs.push('📦 Compressing source code...');
    const tarballPath = path.join('/tmp', `${config.deploymentId}.tar.gz`);

    await tar.create(
      {
        gzip: true,
        file: tarballPath,
        cwd: config.repoPath
      },
      ['.']
    );

    const tarballSize = (await fs.stat(tarballPath)).size;
    buildLogs.push(`✅ Tarball created (${(tarballSize / 1024 / 1024).toFixed(2)} MB)`);

    // Upload tarball to Google Cloud Storage
    buildLogs.push('☁️  Uploading source to Google Cloud Storage...');

    const bucketName = `${GCP_PROJECT}_cloudbuild`;
    const objectName = `source/${config.deploymentId}.tar.gz`;

    // Initialize Google Cloud Storage client with service account
    const storage = new Storage({
      keyFilename: process.env.GOOGLE_APPLICATION_CREDENTIALS,
      projectId: GCP_PROJECT
    });

    // Create bucket if it doesn't exist
    buildLogs.push(`📦 Ensuring bucket exists: gs://${bucketName}`);
    try {
      const bucket = storage.bucket(bucketName);
      const [exists] = await bucket.exists();

      if (!exists) {
        // Bucket doesn't exist, create it
        buildLogs.push('📦 Creating Cloud Storage bucket...');
        await storage.createBucket(bucketName, {
          location: 'US',
          storageClass: 'STANDARD'
        });
        buildLogs.push('✅ Bucket created successfully');
      } else {
        buildLogs.push('✅ Bucket already exists');
      }
    } catch (error: any) {
      buildLogs.push(`⚠️  Bucket creation: ${error.message}`);
      throw new Error(`Failed to create storage bucket: ${error.message}`);
    }

    // Upload tarball to GCS
    try {
      buildLogs.push('📤 Uploading source code...');
      const bucket = storage.bucket(bucketName);
      await bucket.upload(tarballPath, {
        destination: objectName,
        gzip: false // Already gzipped by tar
      });
      buildLogs.push('✅ Source uploaded to GCS');
    } catch (error: any) {
      buildLogs.push(`⚠️  Upload error: ${error.message}`);
      throw new Error(`Failed to upload source: ${error.message}`);
    }

    // Trigger Cloud Build
    buildLogs.push('🔨 Starting Cloud Build...');

    const buildConfig = {
      source: {
        storageSource: {
          bucket: bucketName,
          object: objectName
        }
      },
      steps: [
        {
          name: 'gcr.io/cloud-builders/docker',
          args: ['build', '-t', fullImageName, '.']
        },
        {
          name: 'gcr.io/cloud-builders/docker',
          args: ['push', fullImageName]
        }
      ],
      images: [fullImageName],
      options: {
        logging: 'CLOUD_LOGGING_ONLY' as const
      }
    };

    const response = await cloudBuild.createBuild({
      projectId: GCP_PROJECT,
      build: buildConfig
    });

    const operation = response[0];
    const buildId = (operation.metadata as any)?.build?.id || '';
    buildLogs.push(`✅ Build started: ${buildId}`);
    let buildStatus = 'WORKING';
    let attempts = 0;
    const maxAttempts = 60; // 10 minutes max

    while (buildStatus === 'WORKING' || buildStatus === 'QUEUED') {
      if (attempts >= maxAttempts) {
        throw new Error('Build timeout after 10 minutes');
      }

      await new Promise(resolve => setTimeout(resolve, 10000)); // Wait 10 seconds

      const buildResponse = await cloudBuild.getBuild({
        projectId: GCP_PROJECT,
        id: buildId
      });

      const build = buildResponse[0];
      buildStatus = String(build.status || 'UNKNOWN');
      attempts++;

      buildLogs.push(`⏳ Build status: ${buildStatus} (${attempts * 10}s elapsed)`);
    }

    if (buildStatus === 'SUCCESS') {
      buildLogs.push('✅ Cloud Build completed successfully');
      buildLogs.push(`📤 Image pushed to GCR: ${fullImageName}`);
    } else {
      // Fetch detailed error logs
      const buildResponse = await cloudBuild.getBuild({
        projectId: GCP_PROJECT,
        id: buildId
      });
      const build = buildResponse[0];

      // Get build logs URL
      const logsUrl = `https://console.cloud.google.com/cloud-build/builds/${buildId}?project=${GCP_PROJECT}`;
      buildLogs.push(`❌ Build failed with status: ${buildStatus}`);
      buildLogs.push(`📋 View logs: ${logsUrl}`);

      // Try to get the actual error from build steps
      if (build.steps) {
        for (const step of build.steps) {
          if (step.status === 'FAILURE') {
            buildLogs.push(`❌ Failed step: ${step.name} ${step.args?.join(' ')}`);
          }
        }
      }

      // Get status detail if available
      if (build.statusDetail) {
        buildLogs.push(`💬 Error detail: ${build.statusDetail}`);
      }

      // Get failure info
      if (build.failureInfo) {
        buildLogs.push(`💬 Failure type: ${build.failureInfo.type}`);
        if (build.failureInfo.detail) {
          buildLogs.push(`💬 Details: ${build.failureInfo.detail}`);
        }
      }

      throw new Error(`Build failed with status: ${buildStatus}. View logs at: ${logsUrl}`);
    }

    // Clean up tarball
    await fs.unlink(tarballPath).catch(() => {});

    console.log('✅ Builder Agent: Complete');

    return {
      imageName,
      imageTag,
      fullImageName,
      buildLogs
    };

  } catch (error: any) {
    console.error('❌ Builder Agent error:', error);
    console.error('Error details:', {
      message: error.message,
      code: error.code,
      details: error.details,
      metadata: error.metadata,
      stack: error.stack?.split('\n').slice(0, 5)
    });
    buildLogs.push(`❌ Build failed: ${error.message}`);

    // Better error messages
    if (error.message?.includes('INVALID_ARGUMENT')) {
      throw new Error(`Cloud Build configuration error: ${error.message}. Check GCP_PROJECT_ID and credentials.`);
    }

    throw error;
  }
}

// Helper: Check if gcloud is configured
export async function checkGCloudConfigured(): Promise<boolean> {
  try {
    const { stdout } = await execAsync('gcloud config get-value project', { timeout: 5000 });
    return stdout.trim().length > 0;
  } catch {
    return false;
  }
}

// Helper: Check if gsutil is available
export async function checkGsutilAvailable(): Promise<boolean> {
  try {
    await execAsync('gsutil --version', { timeout: 5000 });
    return true;
  } catch {
    return false;
  }
}
