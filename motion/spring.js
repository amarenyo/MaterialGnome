// Solve x'' + 2ζωx' + ω²x = 0 for one frame. Position is relative to the target.
export function stepSpring(offset, velocity, seconds, angularFrequency, dampingRatio) {
    const decay = dampingRatio * angularFrequency;
    let cosine;
    let sine;

    if (dampingRatio < 1) {
        const frequency = angularFrequency * Math.sqrt((1 - dampingRatio) * (1 + dampingRatio));
        const envelope = Math.exp(-decay * seconds);
        cosine = envelope * Math.cos(frequency * seconds);
        sine = envelope * Math.sin(frequency * seconds) / frequency;
    } else if (dampingRatio === 1) {
        cosine = Math.exp(-decay * seconds);
        sine = cosine * seconds;
    } else {
        const root = angularFrequency * Math.sqrt((dampingRatio - 1) * (dampingRatio + 1));
        // Use the slow root in this form to avoid subtracting two nearly equal values.
        const slow = Math.exp((-(angularFrequency ** 2) / (decay + root)) * seconds);
        const ratio = Math.exp(-2 * root * seconds);
        cosine = slow * (1 + ratio) / 2;
        sine = -slow * Math.expm1(-2 * root * seconds) / (2 * root);
    }

    return {
        offset: offset * cosine + (velocity + decay * offset) * sine,
        velocity: velocity * cosine - (decay * velocity + angularFrequency ** 2 * offset) * sine,
    };
}
