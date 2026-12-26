// Metro config for the pnpm monorepo: lets Metro see the shared @atp/* workspace packages
// (they live outside apps/mobile) and resolve hoisted dependencies from the repo root.
const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

const projectRoot = __dirname;
const workspaceRoot = path.resolve(projectRoot, '../..');

const config = getDefaultConfig(projectRoot);
config.watchFolders = [workspaceRoot];
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, 'node_modules'),
  path.resolve(workspaceRoot, 'node_modules'),
];
// Point the workspace packages at their real folders (Windows junctions are not followed by Metro).
config.resolver.extraNodeModules = {
  '@atp/ui-tokens': path.resolve(workspaceRoot, 'packages/ui-tokens'),
  '@atp/types': path.resolve(workspaceRoot, 'packages/types'),
  '@atp/api-client': path.resolve(workspaceRoot, 'packages/api-client'),
};

module.exports = config;
