import { File, SquareTerminal } from 'lucide-react';
import { isScript } from '../model/skill-file-kind';

/** A file's icon in a skill's file list: a prompt for a script, a page for the rest. */
export function SkillFileIcon({ path }: { readonly path: string }) {
    const Icon = isScript(path) ? SquareTerminal : File;
    return (
        <Icon
            aria-hidden="true"
            className="size-4 flex-none text-muted-foreground"
            strokeWidth={1.8}
        />
    );
}
