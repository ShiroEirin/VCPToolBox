const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ToolApprovalManager = require('./toolApprovalManager');

function createConfigFile(config) {
	const configPath = path.join(
		os.tmpdir(),
		`tool-approval-selftest-${process.pid}-${Date.now()}-${Math.random()
			.toString(36)
			.slice(2)}.json`,
	);
	fs.writeFileSync(configPath, JSON.stringify(config, null, 2), 'utf8');
	return configPath;
}

function createDescriptor() {
	return {
		toolName: 'PowerShellExecutor',
		pluginName: 'PowerShellExecutor',
		displayName: 'PowerShell Executor',
		publicName: 'PowerShell Executor',
		commandName: 'ExecuteScript',
		commandIdentifier: 'ExecuteScript',
		exactToolName: 'vcp-powershellexecutor-executescript',
		approvalAliases: [
			'PowerShellExecutor:ExecuteScript',
			'PowerShellExecutor/ExecuteScript',
			'PowerShellExecutor.ExecuteScript',
			'PowerShellExecutor',
		],
	};
}

async function withApprovalManager(config, callback) {
	const configPath = createConfigFile(config);
	const manager = new ToolApprovalManager(configPath);

	try {
		await callback(manager);
	} finally {
		manager.shutdown();
		if (fs.existsSync(configPath)) {
			fs.unlinkSync(configPath);
		}
	}
}

async function main() {
	const descriptor = createDescriptor();

	await withApprovalManager(
		{
			enabled: true,
			timeoutMinutes: 5,
			approveAll: false,
			approvalList: ['PowerShell Executor', 'PowerShell Executor Tool'],
		},
		manager => {
			const metadata = manager.getApprovalMetadata(descriptor);
			assert.strictEqual(
				metadata.requiresApproval,
				false,
				'displayName/publicName must not match approval entries',
			);
		},
	);

	await withApprovalManager(
		{
			enabled: true,
			timeoutMinutes: 5,
			approveAll: false,
			approvalList: ['vcp-powershellexecutor-executescript'],
		},
		manager => {
			const metadata = manager.getApprovalMetadata(descriptor);
			assert.strictEqual(metadata.requiresApproval, true);
			assert.strictEqual(
				metadata.matchedApprovalName,
				'vcp-powershellexecutor-executescript',
			);
		},
	);

	await withApprovalManager(
		{
			enabled: true,
			timeoutMinutes: 5,
			approveAll: false,
			approvalList: ['ExecuteScript'],
		},
		manager => {
			const metadata = manager.getApprovalMetadata(descriptor);
			assert.strictEqual(metadata.requiresApproval, true);
			assert.strictEqual(metadata.matchedApprovalName, 'ExecuteScript');
		},
	);

	await withApprovalManager(
		{
			enabled: true,
			timeoutMinutes: 5,
			approveAll: false,
			approvalList: ['PowerShellExecutor'],
		},
		manager => {
			const metadata = manager.getApprovalMetadata(descriptor);
			assert.strictEqual(metadata.requiresApproval, true);
			assert.strictEqual(metadata.matchedApprovalName, 'PowerShellExecutor');
		},
	);

	await withApprovalManager(
		{
			enabled: true,
			timeoutMinutes: 5,
			approveAll: false,
			approvalList: ['PowerShellExecutor:ExecuteScript'],
		},
		manager => {
			const metadata = manager.getApprovalMetadata(descriptor);
			assert.strictEqual(metadata.requiresApproval, true);
			assert.strictEqual(
				metadata.matchedApprovalName,
				'PowerShellExecutor:ExecuteScript',
			);
		},
	);

	console.log('ToolApprovalManager self-test passed.');
}

main().catch(error => {
	console.error(error);
	process.exit(1);
});
