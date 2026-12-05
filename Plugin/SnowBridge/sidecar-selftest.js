const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const snowBridge = require('./index');
const pluginManager = require('../../Plugin.js');
const ToolApprovalManager = require('../../modules/toolApprovalManager');
const {
	normalizeBridgeExecuteEnvelope,
} = require('./bridgeCompat');

async function main() {
	const tempConfigPath = path.join(
		os.tmpdir(),
		`snowbridge-approval-selftest-${process.pid}-${Date.now()}.json`,
	);
	const tempResultPath = path.join(
		os.tmpdir(),
		`snowbridge-callback-selftest-${process.pid}-${Date.now()}.json`,
	);
	const toolConfigsDir = path.join(__dirname, '..', '..', 'ToolConfigs');
	const tempProfileName = `snowbridge-profile-selftest-${process.pid}-${Date.now()}`;
	const tempProfilePath = path.join(toolConfigsDir, `${tempProfileName}.json`);
	fs.writeFileSync(
		tempConfigPath,
		JSON.stringify(
			{
				enabled: true,
				timeoutMinutes: 5,
				approveAll: false,
				approvalList: ['vcp-powershellexecutor-executescript'],
			},
			null,
			2,
		),
		'utf8',
	);

	const approvalManager = new ToolApprovalManager(tempConfigPath);

	try {
		const approvalMetadata = approvalManager.getApprovalMetadata({
			toolName: 'PowerShellExecutor',
			pluginName: 'PowerShellExecutor',
			displayName: 'PowerShell Executor',
			commandName: 'ExecuteScript',
			exactToolName: 'vcp-powershellexecutor-executescript',
			commandIdentifier: 'ExecuteScript',
			approvalAliases: [
				'PowerShellExecutor:ExecuteScript',
				'PowerShellExecutor/ExecuteScript',
				'PowerShellExecutor.ExecuteScript',
				'PowerShellExecutor',
			],
		});
		assert.strictEqual(approvalMetadata.requiresApproval, true);
		assert.strictEqual(approvalMetadata.approvalTimeoutMs, 300000);

		const exportablePlugin = snowBridge.buildExportablePlugin(
			{
				name: 'PowerShellExecutor',
				displayName: 'PowerShell Executor',
				description: 'Execute PowerShell commands.',
				pluginType: 'synchronous',
				capabilities: {
					invocationCommands: [
						{
							commandIdentifier: 'ExecuteScript',
							description: 'Run a PowerShell script.',
							example: '{"command":"ExecuteScript"}',
						},
					],
				},
			},
			'PowerShellExecutor',
			{
				getToolApprovalMetadata(toolName, toolArgs, options) {
					return approvalManager.getApprovalMetadata({
						toolName,
						pluginName: toolName,
						commandName: options.commandName,
						commandIdentifier: options.commandIdentifier,
						exactToolName: options.exactToolName,
					});
				},
				getPluginReloadMetadata() {
					return {
						revision: 7,
						reloadedAt: '2026-04-04T00:00:00.000Z',
					};
				},
			},
		);

		assert.ok(exportablePlugin);
		assert.strictEqual(exportablePlugin.requiresApproval, true);
		assert.strictEqual(exportablePlugin.approvalTimeoutMs, 300000);
		assert.strictEqual(exportablePlugin.revision, 7);
		assert.strictEqual(
			exportablePlugin.metadata.requiresApproval,
			true,
		);
		assert.strictEqual(exportablePlugin.metadata.revision, 7);
		assert.strictEqual(
			exportablePlugin.sidecar.approval.requiresApproval,
			true,
		);
		assert.strictEqual(
			exportablePlugin.bridgeCommands[0].requiresApproval,
			true,
		);
		assert.strictEqual(
			exportablePlugin.bridgeCommands[0].approvalTimeoutMs,
			300000,
		);
		assert.strictEqual(
			exportablePlugin.bridgeCommands[0].metadata.requiresApproval,
			true,
		);
		assert.strictEqual(
			exportablePlugin.bridgeCommands[0].sidecar.approval.requiresApproval,
			true,
		);
		assert.strictEqual(
			exportablePlugin.bridgeCommands[0].commandIdentifier,
			'ExecuteScript',
		);
		assert.strictEqual(
			exportablePlugin.bridgeCommands[0].exactToolName,
			'vcp-powershellexecutor-executescript',
		);
		assert.strictEqual(
			exportablePlugin.bridgeCommands[0].sidecar.identity.commandName,
			'ExecuteScript',
		);
		assert.strictEqual(
			exportablePlugin.bridgeCommands[0].sidecar.identity.commandIdentifier,
			'ExecuteScript',
		);
		assert.strictEqual(
			exportablePlugin.bridgeCommands[0].sidecar.identity.exactToolName,
			'vcp-powershellexecutor-executescript',
		);
		assert.strictEqual(exportablePlugin.sidecar.manifest.revision, 7);
		const manifestEnvelope = snowBridge.buildManifestEnvelopeMetadata({
			getManifestReloadMetadata() {
				return {
					revision: 7,
					reloadedAt: '2026-04-04T00:00:00.000Z',
				};
			},
		});
		assert.strictEqual(manifestEnvelope.revision, 7);
		assert.strictEqual(
			manifestEnvelope.metadata.reloadedAt,
			'2026-04-04T00:00:00.000Z',
		);
		fs.mkdirSync(toolConfigsDir, {recursive: true});
		fs.writeFileSync(
			tempProfilePath,
			JSON.stringify(
				{
					selectedExactToolNames: ['vcp-powershellexecutor-executescript'],
				},
				null,
				2,
			),
			'utf8',
		);
		const resolvedFilters = await snowBridge.resolveToolFilters({
			profileName: tempProfileName,
			excludeExactToolNames: ['filesystem-read'],
		});
		assert.deepStrictEqual(
			Array.from(resolvedFilters.includeExactToolNames),
			['vcp-powershellexecutor-executescript'],
		);
		assert.deepStrictEqual(
			Array.from(resolvedFilters.excludeExactToolNames),
			['filesystem-read'],
		);

		const normalizedExecute = normalizeBridgeExecuteEnvelope(
			{
				requestId: 'req-1',
				toolName: 'vcp-dailynote-create',
				arguments: JSON.stringify({
					maid: 'Roo',
					date: '2026-04-04',
					content: 'Tag: SnowBridge',
				}),
			},
			{
				plugins: new Map([
					[
						'DailyNote',
						{
							name: 'DailyNote',
							capabilities: {
								invocationCommands: [
									{
										commandIdentifier: 'create',
										parameters: [
											{name: 'maid', required: true},
											{name: 'Date', required: true},
											{name: 'Content', required: true},
										],
									},
								],
							},
						},
					],
				]),
				getPlugin(name) {
					return this.plugins.get(name);
				},
			},
			{
				buildBridgeToolName(pluginName, commandName) {
					return `vcp-${String(pluginName).toLowerCase()}-${String(
						commandName,
					).toLowerCase()}`;
				},
			},
		);
		assert.strictEqual(normalizedExecute.toolName, 'DailyNote');
		assert.strictEqual(normalizedExecute.toolArgs.command, 'create');
		assert.strictEqual(normalizedExecute.toolArgs.Date, '2026-04-04');
		assert.strictEqual(
			normalizedExecute.toolArgs.Content,
			'Tag: SnowBridge',
		);

		fs.writeFileSync(
			tempResultPath,
			JSON.stringify(
				{
					pluginName: 'AgentAssistant',
					requestId: 'task-selftest',
					status: 'Succeed',
					message: 'bridge ingress ok',
				},
				null,
				2,
			),
			'utf8',
		);
		const ingressEvent = await new Promise((resolve, reject) => {
			const timeoutId = setTimeout(() => {
				reject(new Error('Timed out waiting for plugin_async_callback'));
			}, 5000);
			pluginManager.once('plugin_async_callback', payload => {
				clearTimeout(timeoutId);
				resolve(payload);
			});
			void pluginManager.ingestAsyncResultFilePath(tempResultPath).catch(error => {
				clearTimeout(timeoutId);
				reject(error);
			});
		});
		assert.strictEqual(ingressEvent.taskId, 'task-selftest');
		assert.strictEqual(ingressEvent.status, 'success');
		assert.strictEqual(ingressEvent.pluginName, 'AgentAssistant');
		assert.strictEqual(ingressEvent.result.message, 'bridge ingress ok');

		fs.writeFileSync(
			tempResultPath,
			JSON.stringify(
				{
					pluginName: 'AgentAssistant',
					requestId: 'task-selftest-error',
					status: 'error',
					error: {
						message: 'bridge ingress failed',
					},
				},
				null,
				2,
			),
			'utf8',
		);
		const errorIngressEvent = await new Promise((resolve, reject) => {
			const timeoutId = setTimeout(() => {
				reject(
					new Error('Timed out waiting for plugin_async_callback error'),
				);
			}, 5000);
			pluginManager.once('plugin_async_callback', payload => {
				clearTimeout(timeoutId);
				resolve(payload);
			});
			void pluginManager.ingestAsyncResultFilePath(tempResultPath).catch(error => {
				clearTimeout(timeoutId);
				reject(error);
			});
		});
		assert.strictEqual(errorIngressEvent.taskId, 'task-selftest-error');
		assert.strictEqual(errorIngressEvent.status, 'error');
		assert.strictEqual(
			errorIngressEvent.error.code,
			'plugin_async_callback_failed',
		);
		assert.strictEqual(
			errorIngressEvent.error.message,
			'bridge ingress failed',
		);

		console.log('SnowBridge sidecar self-test passed.');
	} finally {
		approvalManager.shutdown();
		await pluginManager.stopAsyncResultIngressWatcher?.();
		if (fs.existsSync(tempConfigPath)) {
			fs.unlinkSync(tempConfigPath);
		}
		if (fs.existsSync(tempResultPath)) {
			fs.unlinkSync(tempResultPath);
		}
		if (fs.existsSync(tempProfilePath)) {
			fs.unlinkSync(tempProfilePath);
		}
	}
}

main()
	.then(() => {
		process.exit(0);
	})
	.catch(error => {
		console.error(error);
		process.exit(1);
	});
