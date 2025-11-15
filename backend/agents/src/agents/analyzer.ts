import { DeploymentState, RepoAnalysis } from '../types';
import simpleGit from 'simple-git';
import fs from 'fs/promises';
import path from 'path';
import os from 'os';

export async function analyzeRepoAgent(state: DeploymentState): Promise<Partial<DeploymentState>> {
  console.log('🔍 Analyzing repository:', state.githubUrl);

  try {
    // Clone repo to temporary directory
    const tmpDir = path.join(os.tmpdir(), `monkee-${Date.now()}`);
    const git = simpleGit();

    await git.clone(state.githubUrl, tmpDir);

    // Analyze project structure
    const files = await fs.readdir(tmpDir);
    const analysis: RepoAnalysis = await detectTechStack(tmpDir, files);

    console.log('✅ Analysis complete:', analysis);

    return {
      techStack: analysis,
      status: 'generating'
    };
  } catch (error) {
    console.error('❌ Analysis failed:', error);
    return {
      errors: [...state.errors, `Analysis failed: ${error}`],
      status: 'failed'
    };
  }
}

async function detectTechStack(dir: string, files: string[]): Promise<RepoAnalysis> {
  // Detect Node.js
  if (files.includes('package.json')) {
    const packageJson = JSON.parse(
      await fs.readFile(path.join(dir, 'package.json'), 'utf-8')
    );

    return {
      framework: detectFramework(packageJson.dependencies),
      language: 'javascript',
      runtime: 'node',
      dependencies: packageJson.dependencies || {},
      entryPoint: packageJson.main || 'index.js',
      buildCommand: packageJson.scripts?.build,
      startCommand: packageJson.scripts?.start || 'node index.js'
    };
  }

  // Detect Python
  if (files.includes('requirements.txt') || files.includes('pyproject.toml')) {
    return {
      framework: 'python',
      language: 'python',
      runtime: 'python',
      dependencies: {},
      startCommand: 'python main.py'
    };
  }

  // Detect Go
  if (files.includes('go.mod')) {
    return {
      framework: 'go',
      language: 'go',
      runtime: 'go',
      dependencies: {},
      buildCommand: 'go build',
      startCommand: './main'
    };
  }

  // Default fallback
  return {
    framework: 'unknown',
    language: 'unknown',
    runtime: 'node',
    dependencies: {}
  };
}

function detectFramework(dependencies: Record<string, string> = {}): string {
  if (dependencies['next']) return 'next';
  if (dependencies['react']) return 'react';
  if (dependencies['express']) return 'express';
  if (dependencies['fastify']) return 'fastify';
  if (dependencies['nestjs']) return 'nestjs';
  return 'node';
}
