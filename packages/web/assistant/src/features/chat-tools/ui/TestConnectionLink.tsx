import { Link } from '@tanstack/react-router';
import type { AttachableMcpServer } from '@landed/web-library';
import { useTranslation } from 'react-i18next';
import { ASSISTANT_NAMESPACE } from '../../../shared/i18n/assistant-messages';

/**
 * "Test connection": a library server's page (where an Owner or an Admin tests it), or the
 * MCP servers page's "From workers" section (List tools) for a server from workers.
 */
export function TestConnectionLink({ server }: { readonly server: AttachableMcpServer }) {
    const { t } = useTranslation(ASSISTANT_NAMESPACE);
    const className = 'text-link underline underline-offset-3';
    return server.worker === undefined ? (
        <Link to="/mcp-servers/$serverId" params={{ serverId: server.id }} className={className}>
            {t('chats.mcp.testConnection')}
        </Link>
    ) : (
        <Link to="/mcp-servers" hash="from-workers" className={className}>
            {t('chats.mcp.listTools')}
        </Link>
    );
}
