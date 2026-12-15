import { useNavigate } from '@tanstack/react-router';
import { Button } from '@landed/design-system';
import { desktopBridge } from '@landed/web-shell';
import { Compass } from 'lucide-react';
import { useEffect } from 'react';
import { conductorHref, openConductor } from '../model/open-conductor';

export interface OpenInConductorButtonProps {
    /** The ticket's key (`FCA-12`). */
    readonly ticketKey: string;
}

/**
 * "Open in Conductor" in the ticket header: Landed Desktop opens Conductor in a window of its
 * own (⌘J; ⌥⌘J or ⌥-click opens it here, full screen); the browser goes to its route.
 */
export function OpenInConductorButton({ ticketKey }: OpenInConductorButtonProps) {
    const navigate = useNavigate();
    const here = () => void navigate({ to: conductorHref(ticketKey) });
    useEffect(() => {
        const onKey = (event: KeyboardEvent) => {
            if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'j') return;
            event.preventDefault();
            if (event.altKey || !openConductor(ticketKey)) here();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    });
    return (
        <Button
            variant="secondary"
            size="sm"
            onClick={(event) => {
                if (event.altKey || !openConductor(ticketKey)) here();
            }}
            title={
                desktopBridge() === null
                    ? 'Open in Conductor'
                    : 'Open in Conductor (⌘J) · ⌥ opens it here'
            }
        >
            <Compass aria-hidden="true" className="size-4" />
            Open in Conductor
        </Button>
    );
}
