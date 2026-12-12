export const COMPACT_HEIGHT = 32;
export const EXPANDED_WIDTH = 356;
export const MEDIA_HEIGHT = 362;
export const EMPTY_HEIGHT = 96;

export function panelLayout(clockWidth, height, presence) {
    const amount = Math.max(0, Math.min(1, presence));
    const size = Math.max(12, height - 8);
    const width = clockWidth + 40 + 2 * (size + 5) * amount;
    return {width, size, inset: 12, opacity: Math.round(255 * Math.max(0, 2 * amount - 1))};
}

export function coverBox(width, height, aspect) {
    const w = Math.max(width, height * aspect);
    const h = w / aspect;
    return [(width - w) / 2, (height - h) / 2, w, h];
}

function lerp(from, to, progress) {
    return from + (to - from) * progress;
}

function lerpBox(from, to, progress, scale) {
    return from.map((value, index) => lerp(value, to[index] * scale, progress));
}

export function capsuleLayout(progress, compactWidth, expandedScale, hasMedia, aspect = 1,
    panelHeight = COMPACT_HEIGHT, presence = 1) {
    const panel = panelLayout(0, panelHeight, presence);
    const compactArt = [panel.inset, 4, panel.size, panel.size];
    const p = Math.max(0, Math.min(1, progress));
    const width = lerp(compactWidth, EXPANDED_WIDTH * expandedScale, p);
    const box = (from, to) => lerpBox(from, to, p, expandedScale);
    const compactPlay = [compactWidth - panel.inset - panel.size, 4, panel.size, panel.size];
    const compactTitle = [0, 0, compactWidth, panelHeight];
    const titleTarget = hasMedia ? [14, 220, 328, 24] : [68, 28, 274, 25];
    const artWidth = Math.min(328, 166 * aspect);
    const artHeight = artWidth / aspect;
    const artTarget = hasMedia
        ? [(EXPANDED_WIDTH - artWidth) / 2, 43 + (166 - artHeight) / 2, artWidth, artHeight]
        : [14, 27, 42, 42];
    const title = box(compactTitle, titleTarget);
    const art = box(compactArt, artTarget);
    const expandedPlay = [156, 306, 44, 44];
    const toggle = box(compactPlay, expandedPlay);
    const reveal = Math.max(0, Math.min(1, (p - 0.72) / 0.28));

    // Give the shared elements room to move apart before the image and title
    // widen into the space that the other controls have just vacated.
    title[2] = lerp(compactTitle[2], titleTarget[2] * expandedScale, p * p);
    art[0] = lerp(compactArt[0], artTarget[0] * expandedScale, p * p);
    art[2] = lerp(compactArt[2], artTarget[2] * expandedScale, p * p);
    art[3] = lerp(compactArt[3], artTarget[3] * expandedScale, p * p);
    const center = Math.min(1, Math.max(0, (p - 0.32) / 0.42));
    const edge = width - toggle[2] - lerp(panel.inset, 14 * expandedScale, p);
    toggle[0] = lerp(edge, expandedPlay[0] * expandedScale, center * center * (3 - 2 * center));

    const side = direction => {
        const size = toggle[2] * 36 / 44;
        const inset = (toggle[2] - size) / 2;
        return [toggle[0] + inset + direction * 60 * expandedScale * center,
            toggle[1] + inset, size, size];
    };

    return {
        width,
        backdropOpacity: Math.round(lerp(130 * presence, 106, p)),
        clockOpacity: Math.round(255 * Math.max(0, 1 - p * 4)),
        sideOpacity: Math.round(panel.opacity * Math.max(0, 1 - p * 4)),
        height: lerp(panelHeight, (hasMedia ? MEDIA_HEIGHT : EMPTY_HEIGHT) * expandedScale, p),
        titleScale: lerp(1, expandedScale, p),
        playIconSize: Math.round(lerp(12, 22 * expandedScale, p)),
        iconScale: lerp(0.57, expandedScale, p),
        detailOpacity: Math.round(255 * reveal * reveal * (3 - 2 * reveal)),
        art,
        title,
        toggle,
        previous: side(-1),
        next: side(1),
        raise: box(compactPlay, [313, 8, 29, 29]),
        state: box(compactTitle, [14, 246, 328, 17]),
        seek: box(compactTitle, [14, 267, 328, 19]),
        elapsed: box(compactTitle, [14, 284, 54, 16]),
        duration: box(compactTitle, [298, 284, 44, 16]),
        empty: box(compactTitle, [68, 56, 274, 20]),
    };
}

// Both layers share a clock. The cover settles early, the tint follows slowly.
// Compensate for source-over so the combined opacity stays constant mid-fade.
export function coverFraction(progress) {
    return 1 - (1 - Math.max(0, Math.min(1, progress))) ** 16;
}

export function artworkFade(progress, opacity, replacing) {
    const color = Math.max(0, Math.min(1, progress));
    const cover = coverFraction(color);
    const alpha = opacity / 255;
    const next = alpha * color;
    const previous = replacing && next < 1 ? alpha * (1 - color) / (1 - next) : alpha * (1 - color);
    return {
        cover,
        oldCover: replacing && cover < 1 ? 1 : 1 - cover,
        next: Math.round(255 * next),
        previous: Math.round(255 * previous),
    };
}
