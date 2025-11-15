import fs from 'fs/promises';
import path from 'path';
import { Mistral } from '@mistralai/mistralai';
import { searchSimilarDeployments } from '../services/qdrantService';

const mistral = new Mistral({
  apiKey: process.env.MISTRAL_API || ''
});

interface AnalysisResult {
  framework: string;
  language: string;
  hasDockerfile: boolean;
  hasPackageJson: boolean;
  dependencies: string[];
  scripts: Record<string, string>;
  buildCommand?: string;
  startCommand?: string;
  port?: number;
  recommendations: string[];
  similarRepos: any[];
  issues: string[];
}

export async function analyzeRepository(repoPath: string): Promise<AnalysisResult> {
  console.log('🔍 Analyzer Agent: Starting repository analysis...');

  const analysis: AnalysisResult = {
    framework: 'unknown',
    language: 'unknown',
    hasDockerfile: false,
    hasPackageJson: false,
    dependencies: [],
    scripts: {},
    recommendations: [],
    similarRepos: [],
    issues: []
  };

  try {
    // Check for Dockerfile
    const dockerfilePath = path.join(repoPath, 'Dockerfile');
    analysis.hasDockerfile = await fileExists(dockerfilePath);

    // Check for package.json (Node.js)
    const packageJsonPath = path.join(repoPath, 'package.json');
    analysis.hasPackageJson = await fileExists(packageJsonPath);

    if (analysis.hasPackageJson) {
      const packageJson = await readPackageJson(packageJsonPath);
      analysis.language = 'javascript/typescript';
      analysis.dependencies = Object.keys(packageJson.dependencies || {});
      analysis.scripts = packageJson.scripts || {};

      // Detect framework
      analysis.framework = detectFramework(analysis.dependencies);

      // Extract build/start commands
      analysis.buildCommand = packageJson.scripts?.build || 'npm run build';
      analysis.startCommand = packageJson.scripts?.start || 'npm start';

      // Detect port (common patterns)
      analysis.port = await detectPort(repoPath);
    }

    // Generate recommendations
    analysis.recommendations = generateRecommendations(analysis);

    // Search Qdrant for similar repos
    analysis.similarRepos = await searchSimilarRepos(analysis);

    // Use Mistral AI to analyze for potential issues
    const aiAnalysis = await analyzeWithMistral(analysis, repoPath);
    if (aiAnalysis.issues) {
      analysis.issues = aiAnalysis.issues;
    }

    console.log('✅ Analyzer Agent: Analysis complete');
    return analysis;

  } catch (error: any) {
    console.error('❌ Analyzer Agent error:', error);
    analysis.issues.push(`Analysis failed: ${error.message}`);
    return analysis;
  }
}

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function readPackageJson(filePath: string): Promise<any> {
  const content = await fs.readFile(filePath, 'utf-8');
  return JSON.parse(content);
}

function detectFramework(dependencies: string[]): string {
  if (dependencies.includes('next')) return 'Next.js';
  if (dependencies.includes('react')) return 'React';
  if (dependencies.includes('vue')) return 'Vue.js';
  if (dependencies.includes('express')) return 'Express';
  if (dependencies.includes('fastify')) return 'Fastify';
  if (dependencies.includes('@nestjs/core')) return 'NestJS';
  if (dependencies.includes('nuxt')) return 'Nuxt.js';
  return 'unknown';
}

async function detectPort(repoPath: string): Promise<number | undefined> {
  try {
    // Try to find PORT in .env or config files
    const envPath = path.join(repoPath, '.env');
    if (await fileExists(envPath)) {
      const envContent = await fs.readFile(envPath, 'utf-8');
      const portMatch = envContent.match(/PORT=(\d+)/);
      if (portMatch) return parseInt(portMatch[1]);
    }

    // Check common files for port configuration
    const files = ['src/index.ts', 'src/index.js', 'index.js', 'server.js'];
    for (const file of files) {
      const filePath = path.join(repoPath, file);
      if (await fileExists(filePath)) {
        const content = await fs.readFile(filePath, 'utf-8');
        const portMatch = content.match(/(?:PORT|port).*?(\d{4})/);
        if (portMatch) return parseInt(portMatch[1]);
      }
    }

    // Default ports by framework
    return 3000;
  } catch {
    return 3000;
  }
}

function generateRecommendations(analysis: AnalysisResult): string[] {
  const recommendations: string[] = [];

  if (!analysis.hasDockerfile) {
    recommendations.push('Missing Dockerfile - will generate one');
  }

  if (!analysis.buildCommand) {
    recommendations.push('No build command found in package.json');
  }

  if (!analysis.startCommand) {
    recommendations.push('No start command found in package.json');
  }

  if (analysis.dependencies.length === 0) {
    recommendations.push('No dependencies found');
  }

  return recommendations;
}

async function searchSimilarRepos(analysis: AnalysisResult): Promise<any[]> {
  try {
    console.log('🔍 Searching Qdrant for similar repos...');

    // Search Qdrant for similar deployments
    const similarDeployments = await searchSimilarDeployments(analysis, 5);

    if (similarDeployments.length > 0) {
      console.log(`✅ Found ${similarDeployments.length} similar deployments (scores: ${similarDeployments.map(d => d.score?.toFixed(2)).join(', ')})`);
    }

    return similarDeployments;
  } catch (error) {
    console.error('Qdrant search error:', error);
    return [];
  }
}

async function analyzeWithMistral(analysis: AnalysisResult, repoPath: string): Promise<{ issues: string[] }> {
  try {
    console.log('🤖 Using Mistral AI to analyze potential issues...');

    const prompt = `Analyze this repository for deployment:
Framework: ${analysis.framework}
Language: ${analysis.language}
Has Dockerfile: ${analysis.hasDockerfile}
Dependencies: ${analysis.dependencies.slice(0, 10).join(', ')}
Build command: ${analysis.buildCommand || 'none'}
Start command: ${analysis.startCommand || 'none'}

List potential deployment issues and recommendations (max 5 points):`;

    const chatResponse = await mistral.chat.complete({
      model: 'mistral-small-latest',
      messages: [
        { role: 'user', content: prompt }
      ]
    });

    const content = chatResponse.choices?.[0]?.message?.content || '';

    // Parse AI response into issues array
    const issues = content
      .split('\n')
      .filter((line: any) => line.trim().match(/^[\d\-\*]/))
      .map((line: any) => line.replace(/^[\d\-\*\.\s]+/, '').trim())
      .filter(Boolean);

    return { issues: issues.slice(0, 5) };

  } catch (error) {
    console.error('Mistral AI error:', error);
    return { issues: [] };
  }
}

