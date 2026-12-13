import { McpServer, type McpToolInfo } from '@landed/contracts';
import { Button } from '@landed/design-system';
import { List } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { useTestRun } from '../model/useTestRun';
import { TestRunOutcome } from './TestRunOutcome';
import { TestTarget, type TestPlace } from './TestTarget';

export interface ListToolsButtonProps {
    readonly workspaceId: string;
    /** The server as the editor holds it now. */
    readonly server: unknown;
    /** The tool picked from the list, with its input schema. */
    readonly onPick: (tool: McpToolInfo) => void;
}

/**
 * "List tools": a worker that is online starts the server (or reaches it) and lists its tools
 * with their input schemas, to pick one. With no worker online, the tool's name is typed.
 */
export function ListToolsButton({ workspaceId, server, onPick }: ListToolsButtonProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const [place, setPlace] = useState<TestPlace>({ workerId: null, projectId: null });
    const test = useTestRun(workspaceId);
    const parsed = McpServer.safeParse(server);
    const tools = test.run?.tools ?? null;
    return (
        <div className="flex flex-col gap-2 rounded-box border border-line bg-surface px-3.5 py-3">
            <TestTarget workspaceId={workspaceId} value={place} onChange={setPlace} />
            <Button
                type="button"
                variant="secondary"
                size="sm"
                className="self-start"
                disabled={!parsed.success || place.workerId === null || test.running}
                loading={test.running}
                loadingLabel={t('testRun.running')}
                onClick={() => {
                    if (!parsed.success || place.workerId === null) return;
                    test.start({
                        kind: 'listTools',
                        workerId: place.workerId,
                        projectId: null,
                        server: parsed.data,
                        mcpServerId: null,
                    });
                }}
            >
                <List aria-hidden="true" className="size-3.5!" />
                {t('mcp.listTools')}
            </Button>
            {test.run && tools === null && <TestRunOutcome run={test.run} showData={false} />}
            {tools !== null && (
                <ul className="flex flex-col gap-1" aria-label={t('mcp.toolsFound')}>
                    {tools.map((tool) => (
                        <li key={tool.name}>
                            <button
                                type="button"
                                className="flex w-full flex-col rounded-ctl px-2 py-1.5 text-left hover:bg-background focus-visible:shadow-focus focus-visible:outline-none"
                                onClick={() => onPick(tool)}
                            >
                                <span className="font-mono text-mono-sm font-semibold">
                                    {tool.name}
                                </span>
                                {tool.description !== '' && (
                                    <span className="text-small text-muted-foreground">
                                        {tool.description}
                                    </span>
                                )}
                            </button>
                        </li>
                    ))}
                    {tools.length === 0 && (
                        <li className="text-small text-muted-foreground">{t('mcp.noTools')}</li>
                    )}
                </ul>
            )}
        </div>
    );
}
