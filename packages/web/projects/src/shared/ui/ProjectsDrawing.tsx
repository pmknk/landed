import { GitBranch } from 'lucide-react';

/**
 * Projects not added yet, drawn and decorative: three repository cards fanned out, the last
 * dashed, with a branch mark where the next one goes.
 */
export function ProjectsDrawing() {
    return (
        <div aria-hidden="true" className="relative h-22 w-33 shrink-0">
            <div className="absolute top-2.5 left-0 h-[4.375rem] w-15 rounded-[10px] border border-line-2 bg-surface" />
            <div className="absolute top-0 left-9 h-[4.375rem] w-15 rounded-[10px] border border-line-2 bg-raised">
                <span className="absolute inset-x-2.5 top-3 h-1.5 rounded-[3px] bg-line-2" />
                <span className="absolute top-6 left-2.5 h-1.5 w-6 rounded-[3px] bg-line-2" />
            </div>
            <div className="absolute top-2.5 left-18 h-[4.375rem] w-15 rounded-[10px] border border-dashed border-line-3" />
            <div className="absolute right-3 bottom-0 flex size-8 items-center justify-center rounded-full border-[1.5px] border-dashed border-line-3 bg-background text-muted-foreground">
                <GitBranch className="size-4" strokeWidth={2.2} />
            </div>
        </div>
    );
}
