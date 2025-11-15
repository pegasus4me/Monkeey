import { QdrantClient } from '@qdrant/js-client-rest';
import { Mistral } from '@mistralai/mistralai';

const qdrant = new QdrantClient({
  url: process.env.QDRANT_URL || '',
  apiKey: process.env.QDRANT_API_KEY || ''
});

const mistral = new Mistral({
  apiKey: process.env.MISTRAL_API || ''
});

const COLLECTION_NAME = 'monkee_deployments';
const VECTOR_SIZE = 1024; // Mistral embedding size

// Initialize Qdrant collection
export async function initializeQdrantCollection(): Promise<void> {
  try {
    // Check if collection exists
    const collections = await qdrant.getCollections();
    const exists = collections.collections.some(c => c.name === COLLECTION_NAME);

    if (!exists) {
      console.log('📦 Creating Qdrant collection:', COLLECTION_NAME);

      await qdrant.createCollection(COLLECTION_NAME, {
        vectors: {
          size: VECTOR_SIZE,
          distance: 'Cosine'
        }
      });

      console.log('✅ Qdrant collection created');
    } else {
      console.log('✅ Qdrant collection already exists');
    }
  } catch (error) {
    console.error('❌ Failed to initialize Qdrant collection:', error);
    throw error;
  }
}

// Generate embedding from text using Mistral
export async function generateEmbedding(text: string): Promise<number[]> {
  try {
    const response = await mistral.embeddings.create({
      model: 'mistral-embed',
      inputs: [text]
    });

    return response.data[0].embedding as number[];
  } catch (error) {
    console.error('❌ Failed to generate embedding:', error);
    throw error;
  }
}

// Create searchable text from deployment analysis
function createDeploymentText(deployment: any): string {
  return `
Framework: ${deployment.framework}
Language: ${deployment.language}
Dependencies: ${deployment.dependencies?.join(', ') || 'none'}
Build: ${deployment.buildCommand}
Start: ${deployment.startCommand}
Port: ${deployment.port}
Has Dockerfile: ${deployment.hasDockerfile}
`.trim();
}

// Search for similar deployments
export async function searchSimilarDeployments(analysis: any, limit: number = 5): Promise<any[]> {
  try {
    console.log('🔍 Searching Qdrant for similar deployments...');

    // Create search text from analysis
    const searchText = createDeploymentText(analysis);

    // Generate embedding
    const embedding = await generateEmbedding(searchText);

    // Search Qdrant
    const searchResults = await qdrant.search(COLLECTION_NAME, {
      vector: embedding,
      limit,
      with_payload: true,
      score_threshold: 0.7 // Only return results with >70% similarity
    });

    console.log(`✅ Found ${searchResults.length} similar deployments`);

    return searchResults.map(result => ({
      score: result.score,
      ...result.payload
    }));

  } catch (error) {
    console.error('❌ Qdrant search error:', error);
    return [];
  }
}

// Store successful deployment
export async function storeDeployment(deployment: {
  id: string;
  repoFullName: string;
  framework: string;
  language: string;
  dependencies?: string[];
  buildCommand?: string;
  startCommand?: string;
  port?: number;
  hasDockerfile: boolean;
  dockerfile?: string;
  deploymentUrl?: string;
  timestamp: string;
}): Promise<void> {
  try {
    console.log('💾 Storing deployment in Qdrant...');

    // Create searchable text
    const deploymentText = createDeploymentText(deployment);

    // Generate embedding
    const embedding = await generateEmbedding(deploymentText);

    // Store in Qdrant
    await qdrant.upsert(COLLECTION_NAME, {
      points: [
        {
          id: deployment.id,
          vector: embedding,
          payload: {
            repoFullName: deployment.repoFullName,
            framework: deployment.framework,
            language: deployment.language,
            dependencies: deployment.dependencies || [],
            buildCommand: deployment.buildCommand,
            startCommand: deployment.startCommand,
            port: deployment.port,
            hasDockerfile: deployment.hasDockerfile,
            dockerfile: deployment.dockerfile,
            deploymentUrl: deployment.deploymentUrl,
            timestamp: deployment.timestamp,
            success: true
          }
        }
      ]
    });

    console.log('✅ Deployment stored in Qdrant');

  } catch (error) {
    console.error('❌ Failed to store deployment:', error);
    // Don't throw - storage failure shouldn't break deployment
  }
}

// Store error solution
export async function storeErrorSolution(error: {
  errorMessage: string;
  errorType: string;
  framework: string;
  solution: string;
  timestamp: string;
}): Promise<void> {
  try {
    console.log('💾 Storing error solution in Qdrant...');

    const errorText = `
Error: ${error.errorMessage}
Type: ${error.errorType}
Framework: ${error.framework}
Solution: ${error.solution}
`.trim();

    const embedding = await generateEmbedding(errorText);

    await qdrant.upsert(COLLECTION_NAME, {
      points: [
        {
          id: `error_${Date.now()}_${Math.random().toString(36).substring(7)}`,
          vector: embedding,
          payload: {
            type: 'error_solution',
            errorMessage: error.errorMessage,
            errorType: error.errorType,
            framework: error.framework,
            solution: error.solution,
            timestamp: error.timestamp
          }
        }
      ]
    });

    console.log('✅ Error solution stored in Qdrant');

  } catch (error) {
    console.error('❌ Failed to store error solution:', error);
  }
}

// Search for similar errors
export async function searchSimilarErrors(errorMessage: string, framework: string): Promise<any[]> {
  try {
    console.log('🔍 Searching for similar errors...');

    const errorText = `Error: ${errorMessage}\nFramework: ${framework}`;
    const embedding = await generateEmbedding(errorText);

    const searchResults = await qdrant.search(COLLECTION_NAME, {
      vector: embedding,
      limit: 3,
      with_payload: true,
      filter: {
        must: [
          {
            key: 'type',
            match: { value: 'error_solution' }
          }
        ]
      },
      score_threshold: 0.75
    });

    console.log(`✅ Found ${searchResults.length} similar errors`);

    return searchResults.map(result => ({
      score: result.score,
      ...result.payload
    }));

  } catch (error) {
    console.error('❌ Error search failed:', error);
    return [];
  }
}

// Get deployment statistics
export async function getDeploymentStats(): Promise<{
  totalDeployments: number;
  totalErrors: number;
}> {
  try {
    const result = await qdrant.count(COLLECTION_NAME);

    return {
      totalDeployments: result.count,
      totalErrors: 0 // TODO: Count error solutions
    };
  } catch (error) {
    console.error('❌ Failed to get stats:', error);
    return { totalDeployments: 0, totalErrors: 0 };
  }
}
