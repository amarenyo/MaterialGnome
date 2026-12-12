// Scale is cumulative from BEGIN. Commit only the final intent on END.
export function pinchAction(fingers, scale) {
    if (![3, 4].includes(fingers) || !Number.isFinite(scale) || scale <= 0)
        return null;
    if (scale >= 1.25)
        return fingers === 3 ? 'new-tab' : 'new-window';
    if (scale <= 0.8)
        return fingers === 3 ? 'close-tab' : 'close-window';
    return null;
}
