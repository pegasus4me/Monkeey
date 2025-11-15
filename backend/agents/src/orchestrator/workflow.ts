import { StateGraph, END } from '@langchain/langgraph';
import { DeploymentState } from '../types';
import { analyzeRepoAgent } from '../agents/analyzer';
import { generateDockerfileAgent } from '../agents/dockerfile';
import { buildContainerAgent } from '../agents/builder';
import { deployServiceAgent } from '../agents/deployer';
import { monitorHealthAgent } from '../agents/monitor';
import { autoFixAgent } from '../agents/fixer';

// Define the workflow graph
export function createDeploymentWorkflow() {
  const workflow = new StateGraph<DeploymentState>({
    channels: {
      githubUrl: null,
      projectId: null,
      region: null,
      accessToken: null,
      techStack: null,
      dockerfile: null,
      buildId: null,
      imageUrl: null,
      serviceName: null,
      serviceUrl: null,
      errors: null,
      fixAttempts: null,
      status: null
    }
  });

  // Add nodes (agents)
  workflow.addNode('analyze', analyzeRepoAgent);
  workflow.addNode('generate', generateDockerfileAgent);
  workflow.addNode('build', buildContainerAgent);
  workflow.addNode('deploy', deployServiceAgent);
  workflow.addNode('monitor', monitorHealthAgent);
  workflow.addNode('fix', autoFixAgent);

  // Define the flow
  workflow.addEdge('analyze', 'generate');
  workflow.addEdge('generate', 'build');
  workflow.addEdge('build', 'deploy');
  workflow.addEdge('deploy', 'monitor');

  // Conditional routing for auto-fix
  workflow.addConditionalEdges(
    'monitor',
    (state: DeploymentState) => {
      if (state.errors.length > 0 && state.fixAttempts < 3) {
        return 'fix';
      }
      return END;
    }
  );

  // Loop back to build after fixes
  workflow.addEdge('fix', 'build');

  // Set entry point
  workflow.setEntryPoint('analyze');

  return workflow.compile();
}

// Execute deployment workflow
export async function executeDeployment(input: {
  githubUrl: string;
  projectId: string;
  accessToken: string;
  region?: string;
}): Promise<DeploymentState> {
  const workflow = createDeploymentWorkflow();

  const initialState: DeploymentState = {
    githubUrl: input.githubUrl,
    projectId: input.projectId,
    region: input.region || 'us-central1',
    accessToken: input.accessToken,
    errors: [],
    fixAttempts: 0,
    status: 'analyzing'
  };

  try {
    const result = await workflow.invoke(initialState);
    return result as DeploymentState;
  } catch (error) {
    console.error('Workflow execution error:', error);
    throw error;
  }
}
