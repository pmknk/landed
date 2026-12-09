// The product's name is the same in every language, so it is not a message.
const PRODUCT_NAME = 'Landed';

/**
 * The Landed wordmark, one image named "Landed", so a screen reader announces the brand once:
 * "Land" in the mono face, then "ed" in the primary tile, the change that has landed.
 * One design for everyone: no per-workspace branding.
 */
export function Brand() {
    return (
        <span
            role="img"
            aria-label={PRODUCT_NAME}
            className="font-mono text-[1.0625rem] leading-6 font-bold tracking-[-0.02em]"
        >
            Land
            <span className="ms-px rounded-[4px] bg-primary px-[3px] text-primary-foreground">
                ed
            </span>
        </span>
    );
}
