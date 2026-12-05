function normalizeLookupKey(value) {
	return String(value || '')
		.trim()
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '');
}

function cloneBridgeValue(value) {
	if (Array.isArray(value)) {
		return value.map(item => cloneBridgeValue(item));
	}

	if (value && typeof value === 'object') {
		return Object.fromEntries(
			Object.entries(value).map(([key, entryValue]) => [
				key,
				cloneBridgeValue(entryValue),
			]),
		);
	}

	return value;
}

function coerceObjectLike(value) {
	if (value && typeof value === 'object' && !Array.isArray(value)) {
		return cloneBridgeValue(value);
	}

	if (typeof value !== 'string') {
		return {};
	}

	const trimmed = value.trim();
	if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) {
		return {};
	}

	try {
		const parsed = JSON.parse(trimmed);
		return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
			? cloneBridgeValue(parsed)
			: {};
	} catch {
		return {};
	}
}

function getInvocationCommandName(command) {
	if (!command || typeof command !== 'object') {
		return null;
	}

	return command.commandIdentifier || command.commandName || command.command || null;
}

function getInvocationCommands(plugin) {
	return Array.isArray(plugin?.capabilities?.invocationCommands)
		? plugin.capabilities.invocationCommands
		: [];
}

function matchInvocationCommand(plugin, commandCandidates) {
	const commands = getInvocationCommands(plugin);
	if (commands.length === 0) {
		return null;
	}

	const normalizedCandidates = commandCandidates
		.map(value => String(value || '').trim())
		.filter(Boolean)
		.map(value => value.toLowerCase());

	if (normalizedCandidates.length > 0) {
		const matched = commands.find(command => {
			const names = [
				command.commandIdentifier,
				command.commandName,
				command.command,
			]
				.map(value => String(value || '').trim())
				.filter(Boolean)
				.map(value => value.toLowerCase());

			return names.some(name => normalizedCandidates.includes(name));
		});

		if (matched) {
			return matched;
		}
	}

	return commands.length === 1 ? commands[0] : null;
}

function findPluginByName(pluginManager, pluginName) {
	const normalized = String(pluginName || '').trim();
	if (!normalized) {
		return null;
	}

	const plugin = pluginManager?.getPlugin?.(normalized);
	if (plugin) {
		return {
			pluginName: normalized,
			plugin,
		};
	}

	return null;
}

function findPluginByExactToolName(pluginManager, exactToolName, buildBridgeToolName) {
	const normalizedToolName = String(exactToolName || '').trim().toLowerCase();
	if (!normalizedToolName || !pluginManager?.plugins) {
		return null;
	}

	for (const [pluginName, plugin] of pluginManager.plugins.entries()) {
		for (const command of getInvocationCommands(plugin)) {
			const commandName = getInvocationCommandName(command);
			if (!commandName) {
				continue;
			}

			if (
				buildBridgeToolName(pluginName, commandName).toLowerCase() ===
				normalizedToolName
			) {
				return {
					pluginName,
					plugin,
					command,
				};
			}
		}
	}

	return null;
}

function applyParameterCompatibility(toolArgs, command) {
	const normalizedArgs = cloneBridgeValue(toolArgs);
	const parameters = Array.isArray(command?.parameters) ? command.parameters : [];
	if (parameters.length === 0) {
		return normalizedArgs;
	}

	const keyByLookup = new Map();
	for (const key of Object.keys(normalizedArgs)) {
		keyByLookup.set(normalizeLookupKey(key), key);
	}

	for (const parameter of parameters) {
		const parameterName = String(parameter?.name || '').trim();
		if (!parameterName) {
			continue;
		}

		if (normalizedArgs[parameterName] === undefined) {
			const aliasKey = keyByLookup.get(normalizeLookupKey(parameterName));
			if (aliasKey && normalizedArgs[aliasKey] !== undefined) {
				normalizedArgs[parameterName] = normalizedArgs[aliasKey];
			}
		}

		if (
			normalizedArgs[parameterName] === undefined &&
			Object.prototype.hasOwnProperty.call(parameter || {}, 'default')
		) {
			normalizedArgs[parameterName] = cloneBridgeValue(parameter.default);
		}
	}

	return normalizedArgs;
}

function normalizeBridgeExecuteEnvelope(rawData, pluginManager, options = {}) {
	const buildBridgeToolName =
		typeof options.buildBridgeToolName === 'function'
			? options.buildBridgeToolName
			: (pluginName, commandName) =>
					`vcp-${String(pluginName || '').toLowerCase()}-${String(
						commandName || '',
					).toLowerCase()}`;
	const payload = rawData && typeof rawData === 'object' ? rawData : {};
	const toolArgs = coerceObjectLike(
		payload.toolArgs ??
			payload.args ??
			payload.arguments ??
			payload.parameters ??
			payload.input,
	);

	const bridgeToolName = String(
		payload.toolName ||
			payload.publicName ||
			payload.exactToolName ||
			payload.tool?.toolName ||
			'',
	).trim();
	const explicitPluginName = String(
		payload.originName ||
			payload.pluginName ||
			payload.tool?.originName ||
			'',
	).trim();
	const explicitCommandName = String(
		payload.commandName ||
			payload.commandIdentifier ||
			toolArgs.commandName ||
			toolArgs.commandIdentifier ||
			toolArgs.command ||
			'',
	).trim();

	let matched =
		findPluginByName(pluginManager, explicitPluginName) ||
		findPluginByName(pluginManager, bridgeToolName);
	if (matched) {
		matched.command = matchInvocationCommand(matched.plugin, [explicitCommandName]);
	}

	if (!matched && bridgeToolName) {
		matched = findPluginByExactToolName(
			pluginManager,
			bridgeToolName,
			buildBridgeToolName,
		);
	}

	if (!matched) {
		return {
			requestId: payload.requestId,
			invocationId: payload.invocationId || payload.requestId,
			toolName: explicitPluginName || bridgeToolName,
			publicName: payload.publicName || bridgeToolName || explicitPluginName,
			toolId: payload.toolId,
			toolArgs,
			matchedCommand: null,
		};
	}

	const matchedCommand =
		matched.command ||
		matchInvocationCommand(matched.plugin, [explicitCommandName]) ||
		null;
	const normalizedArgs = applyParameterCompatibility(toolArgs, matchedCommand);
	const resolvedCommandName = getInvocationCommandName(matchedCommand);
	if (resolvedCommandName && !String(normalizedArgs.command || '').trim()) {
		normalizedArgs.command = resolvedCommandName;
	}

	if (
		resolvedCommandName &&
		!String(normalizedArgs.commandIdentifier || '').trim()
	) {
		normalizedArgs.commandIdentifier = resolvedCommandName;
	}

	return {
		requestId: payload.requestId,
		invocationId: payload.invocationId || payload.requestId,
		toolName: matched.pluginName,
		publicName:
			payload.publicName ||
			buildBridgeToolName(matched.pluginName, resolvedCommandName || matched.pluginName),
		toolId: payload.toolId,
		toolArgs: normalizedArgs,
		matchedCommand,
	};
}

function normalizeAsyncCallbackIngress(callbackData, options = {}) {
	const payload =
		callbackData && typeof callbackData === 'object' ? callbackData : {};
	const taskId =
		String(
			options.taskId ||
				payload.taskId ||
				payload.requestId ||
				payload.job_id ||
				'',
		).trim() || null;
	const pluginName =
		String(options.pluginName || payload.pluginName || '').trim() || null;
	const statusText = String(payload.status || payload.state || '').trim();
	const failureTokens = new Set([
		'failed',
		'fail',
		'error',
		'cancelled',
		'canceled',
		'timeout',
		'aborted',
		'rejected',
	]);
	const normalizedStatus = statusText.toLowerCase();
	const isFailure =
		failureTokens.has(normalizedStatus) ||
		typeof payload.error === 'string' ||
		(payload.error && typeof payload.error === 'object') === true;
	const result =
		payload.data !== undefined
			? payload.data
			: payload.result !== undefined
			? payload.result
			: payload;
	const fallbackMessage = `Async callback for ${
		pluginName || 'plugin'
	} task ${taskId || 'unknown'} reported failure.`;
	const errorMessage =
		(typeof payload.reason === 'string' && payload.reason.trim()) ||
		(typeof payload.message === 'string' && payload.message.trim()) ||
		(typeof payload.error === 'string' && payload.error.trim()) ||
		(typeof payload.error?.message === 'string' && payload.error.message.trim()) ||
		fallbackMessage;

	return {
		taskId,
		pluginName,
		status: isFailure ? 'error' : 'success',
		result,
		error: isFailure
			? {
					code: 'plugin_async_callback_failed',
					message: errorMessage,
					source: 'plugin',
					details: {
						status: statusText || undefined,
						filePath: options.filePath || undefined,
						callbackData: payload,
					},
			  }
			: null,
		rawData: payload,
		filePath: options.filePath || null,
	};
}

module.exports = {
	applyParameterCompatibility,
	cloneBridgeValue,
	coerceObjectLike,
	getInvocationCommandName,
	normalizeAsyncCallbackIngress,
	normalizeBridgeExecuteEnvelope,
	normalizeLookupKey,
};
