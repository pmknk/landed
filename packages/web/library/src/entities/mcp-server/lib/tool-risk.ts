import {
    filteredToolNames,
    isReadOnlyTool,
    type AgentMcpServer,
    type McpServerItem,
    type McpServerTool,
} from '@landed/contracts';

/**
 * How risky a tool looks: it only reads (the server says so, or a person marked it), the
 * server says it is destructive, or it says nothing — then it may change things.
 */
export type ToolRisk = 'readOnly' | 'destructive' | 'mayWrite';

export function toolRiskOf(tool: McpServerTool, readOnlyTools: readonly string[]): ToolRisk {
    if (isReadOnlyTool(tool, readOnlyTools)) return 'readOnly';
    return tool.annotations?.destructiveHint === true ? 'destructive' : 'mayWrite';
}

/** The server's tools that only read, by name. */
export function readOnlyToolNames(
    server: Pick<McpServerItem, 'tools' | 'readOnlyTools'>,
): string[] {
    return (server.tools ?? [])
        .filter((tool) => isReadOnlyTool(tool, server.readOnlyTools))
        .map(({ name }) => name);
}

/** How many of the server's tools an agent's filter lets through; null when not known. */
export function allowedToolCount(
    filter: Pick<AgentMcpServer, 'mode' | 'tools'>,
    server: Pick<McpServerItem, 'tools'> | undefined,
): number | null {
    const names = filteredToolNames(filter, server?.tools?.map(({ name }) => name) ?? null);
    return names === null ? null : names.length;
}

/** The tools an agent's filter lets through that may change things. */
export function riskyAllowedTools(
    filter: Pick<AgentMcpServer, 'mode' | 'tools'>,
    server: Pick<McpServerItem, 'tools' | 'readOnlyTools'> | undefined,
): string[] {
    const tools = server?.tools ?? [];
    const allowed = new Set(
        filteredToolNames(
            filter,
            tools.map(({ name }) => name),
        ) ?? [],
    );
    return tools
        .filter(
            (tool) =>
                allowed.has(tool.name) &&
                toolRiskOf(tool, server?.readOnlyTools ?? []) !== 'readOnly',
        )
        .map(({ name }) => name);
}
